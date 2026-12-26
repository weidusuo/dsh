import fs from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// The installed plugin is linked into the profile. Resolve its dependencies
// from the real package path so that pdfjs-dist is found in the plugin's own
// node_modules, or in the workspace that hosts a locally linked plugin.
const realModulePath = realpathSync(fileURLToPath(import.meta.url));
const require = createRequire(realModulePath);

export const MAX_SOURCE_BYTES = 30 * 1024 * 1024;
export const MAX_EXTRACTED_CHARS = 300000;
const MAX_DOCX_XML_BYTES = 40 * 1024 * 1024;
const MAX_PDF_PAGES = 500;
const PDF_FETCH_TIMEOUT_MS = 45000;

let pdfModulePromise = null;

export class ExtractError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = 'ExtractError';
    this.code = options.code || 'extract_failed';
    this.status = options.status || 422;
    this.hint = options.hint || '';
  }
}

export function cleanExtractedText(text) {
  return String(text == null ? '' : text)
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function decodeTextFile(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(buffer.subarray(3));
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buffer.subarray(2));
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buffer.subarray(2));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(buffer);
    } catch {
      return new TextDecoder('utf-8').decode(buffer);
    }
  }
}

/* ------------------------------------------------------------------ *
 * ZIP / DOCX
 * ------------------------------------------------------------------ */

function findZipEnd(buffer) {
  const minimum = Math.max(0, buffer.length - 65557);
  for (let offset = buffer.length - 22; offset >= minimum; offset--) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  return -1;
}

function readZipEntry(buffer, wantedName) {
  const end = findZipEnd(buffer);
  if (end < 0) throw new ExtractError('这个 Word 文档不是有效的 .docx 文件。', { code: 'bad_docx' });

  const entryCount = buffer.readUInt16LE(end + 10);
  const centralOffset = buffer.readUInt32LE(end + 16);
  if (entryCount === 0xffff || centralOffset === 0xffffffff) {
    throw new ExtractError('这个 .docx 文件使用了暂不支持的压缩格式。', { code: 'bad_docx' });
  }

  let offset = centralOffset;
  for (let index = 0; index < entryCount; index++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const nameStart = offset + 46;
    const name = buffer
      .subarray(nameStart, nameStart + nameLength)
      .toString(flags & 0x800 ? 'utf8' : 'latin1');

    offset = nameStart + nameLength + extraLength + commentLength;
    if (name !== wantedName) continue;

    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new ExtractError('这个 .docx 文件内容已损坏。', { code: 'bad_docx' });
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > buffer.length) {
      throw new ExtractError('这个 .docx 文件内容不完整。', { code: 'bad_docx' });
    }
    if (uncompressedSize > MAX_DOCX_XML_BYTES) {
      throw new ExtractError('这个 Word 文档正文过大，无法处理。', { code: 'too_large', status: 413 });
    }

    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    if (method === 0) return compressed;
    if (method === 8) {
      try {
        return zlib.inflateRawSync(compressed, { maxOutputLength: MAX_DOCX_XML_BYTES });
      } catch {
        throw new ExtractError('无法解压这个 .docx 文件。', { code: 'bad_docx' });
      }
    }
    throw new ExtractError('这个 .docx 文件使用了暂不支持的压缩方式。', { code: 'bad_docx' });
  }

  throw new ExtractError('没有找到 Word 文档正文，请确认文件是 .docx 格式。', { code: 'bad_docx' });
}

function decodeXmlEntities(value) {
  return String(value).replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (match, code) => {
    if (code === 'amp') return '&';
    if (code === 'lt') return '<';
    if (code === 'gt') return '>';
    if (code === 'quot') return '"';
    if (code === 'apos') return "'";
    if (code[0] === '#') {
      const number = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      if (Number.isFinite(number) && number >= 0 && number <= 0x10ffff) {
        try {
          return String.fromCodePoint(number);
        } catch {
          return '';
        }
      }
    }
    return match;
  });
}

function headingLevelFromStyle(styleId) {
  if (!styleId) return 0;
  if (/^(?:Title|标题)$/i.test(styleId)) return 1;
  const match = styleId.match(/^(?:Heading|标题)\s*([1-6])$/i);
  return match ? Number(match[1]) : 0;
}

function readDocxXml(buffer, name) {
  try {
    return readZipEntry(buffer, name).toString('utf8');
  } catch {
    return '';
  }
}

export function extractDocxText(buffer) {
  const xml = readZipEntry(buffer, 'word/document.xml').toString('utf8');
  const paragraphs = [];
  const paragraphPattern = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let paragraphMatch;

  while ((paragraphMatch = paragraphPattern.exec(xml))) {
    const paragraphXml = paragraphMatch[1];
    const tokenPattern =
      /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>/g;
    let text = '';
    let tokenMatch;
    while ((tokenMatch = tokenPattern.exec(paragraphXml))) {
      if (tokenMatch[1] !== undefined) {
        text += decodeXmlEntities(tokenMatch[1]);
      } else if (tokenMatch[0].startsWith('<w:tab')) {
        text += '\t';
      } else {
        text += '\n';
      }
    }

    text = text
      .replace(/_x000D_/g, '\n')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/[ \t]+/g, ' ')
      .trim();
    if (!text) continue;

    const styleMatch = paragraphXml.match(/<w:pStyle[^>]*w:val="([^"]*)"/);
    const styleId = styleMatch ? styleMatch[1] : '';
    const headingLevel = headingLevelFromStyle(styleId);

    if (headingLevel > 0) {
      paragraphs.push('#'.repeat(headingLevel) + ' ' + text.replace(/\s*\n\s*/g, ' '));
      continue;
    }

    const numberOfList = /<w:numPr\b[^>]*>([\s\S]*?)<\/w:numPr>/.exec(paragraphXml);
    if (numberOfList) {
      const levelMatch = numberOfList[1].match(/<w:ilvl[^>]*w:val="(\d+)"/);
      const level = levelMatch ? Number(levelMatch[1]) : 0;
      paragraphs.push('  '.repeat(Math.min(level, 6)) + '- ' + text.replace(/\s*\n\s*/g, ' '));
    } else {
      paragraphs.push(text);
    }
  }

  const text = cleanExtractedText(paragraphs.join('\n'));
  if (!text) throw new ExtractError('这个 Word 文档里没有可读取的文字内容。', { code: 'empty_document' });

  let title = '';
  const core = readDocxXml(buffer, 'docProps/core.xml');
  const titleMatch = core.match(/<dc:title[^>]*>([\s\S]*?)<\/dc:title>/i);
  if (titleMatch) title = decodeXmlEntities(titleMatch[1]).trim();

  return { text, pages: null, title };
}

/* ------------------------------------------------------------------ *
 * PDF text layout
 * ------------------------------------------------------------------ */

function pdfPackageDir() {
  return path.dirname(require.resolve('pdfjs-dist/package.json'));
}

async function loadPdfJs() {
  if (!pdfModulePromise) {
    pdfModulePromise = (async () => {
      try {
        const entry = path.join(pdfPackageDir(), 'legacy', 'build', 'pdf.mjs');
        return await import(pathToFileURL(entry).href);
      } catch (error) {
        throw new ExtractError(
          'PDF 解析组件不可用，请确认插件依赖 pdfjs-dist 已安装（在插件目录运行 npm install 可补齐）。',
          { code: 'pdf_engine_missing', status: 500 }
        );
      }
    })();
  }
  return pdfModulePromise;
}

function getPdfResourcePath(folder) {
  const resourcePath = path.join(pdfPackageDir(), folder);
  return pathToFileURL(resourcePath + path.sep).href;
}

function isCjkCharacter(character) {
  return /[\u2e80-\u2fff\u3000-\u303f\u3040-\u30ff\u3100-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(
    character
  );
}

function isCjkText(text) {
  return isCjkCharacter(String(text || '').slice(0, 1));
}

function shouldJoinWithSpace(previousText, nextText, gap, fontSize) {
  if (!previousText || !nextText) return false;
  if (gap <= Math.max(0.5, fontSize * 0.08)) return false;
  const previousCharacter = previousText[previousText.length - 1];
  const nextCharacter = nextText[0];
  if (/\s/.test(previousCharacter) || /\s/.test(nextCharacter)) return false;
  const cjk = isCjkCharacter(previousCharacter) || isCjkCharacter(nextCharacter);
  if (cjk) return gap > fontSize * 1.1;
  if (/[([{“‘'"'\-/]$/.test(previousCharacter)) return false;
  if (/[.,;:!?)\]}>”。，；：！？、]/.test(nextCharacter)) return false;
  return gap > Math.max(0.8, fontSize * 0.16);
}

function buildLineText(glyphs) {
  const sorted = glyphs.slice().sort((a, b) => a.x - b.x || a.order - b.order);
  let text = '';
  let previousEnd = null;
  let previousGlyph = null;
  for (const glyph of sorted) {
    if (previousGlyph) {
      const gap = glyph.x - previousEnd;
      if (shouldJoinWithSpace(previousGlyph.text, glyph.text, gap, Math.max(previousGlyph.fontSize, glyph.fontSize))) {
        text += ' ';
      }
    }
    text += glyph.text;
    previousEnd = previousEnd == null ? glyph.x + glyph.width : Math.max(previousEnd, glyph.x + glyph.width);
    previousGlyph = glyph;
  }
  return text.replace(/[ \t]+/g, ' ').trim();
}

function groupGlyphsIntoLines(glyphs) {
  const sorted = glyphs.slice().sort((a, b) => b.y - a.y || a.x - b.x || a.order - b.order);
  const lines = [];
  let current = null;

  for (const glyph of sorted) {
    const tolerance = current
      ? Math.max(2, Math.min(6, Math.max(current.fontSize, glyph.fontSize) * 0.42))
      : 2;
    if (!current || Math.abs(glyph.y - current.y) > tolerance) {
      if (current) lines.push(current);
      current = { y: glyph.y, fontSize: glyph.fontSize, glyphs: [glyph] };
      continue;
    }
    current.glyphs.push(glyph);
    const count = current.glyphs.length;
    current.y = (current.y * (count - 1) + glyph.y) / count;
    current.fontSize = Math.max(current.fontSize, glyph.fontSize);
  }
  if (current) lines.push(current);

  return lines
    .map((line) => ({ y: line.y, text: buildLineText(line.glyphs) }))
    .filter((line) => line.text);
}

function detectColumnGutter(glyphs, pageWidth) {
  if (!Number.isFinite(pageWidth) || pageWidth < 360 || glyphs.length < 24) return null;
  const candidates = [];
  const minimumSide = Math.max(8, Math.ceil(glyphs.length * 0.12));
  for (let fraction = 0.32; fraction <= 0.68; fraction += 0.02) {
    const gutter = pageWidth * fraction;
    let left = 0;
    let right = 0;
    let crossing = 0;
    for (const glyph of glyphs) {
      if (glyph.width > pageWidth * 0.55) {
        crossing++;
        continue;
      }
      if (glyph.x + glyph.width <= gutter - 0.5) left++;
      else if (glyph.x >= gutter + 0.5) right++;
      else crossing++;
    }
    if (left >= minimumSide && right >= minimumSide && crossing <= Math.max(2, glyphs.length * 0.04)) {
      candidates.push({ gutter, left, right, crossing, distance: Math.abs(fraction - 0.5) });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance || b.crossing - a.crossing);
  return candidates.length ? candidates[0].gutter : null;
}

function reconstructPageText(items, pageWidth) {
  const glyphs = [];
  let order = 0;
  for (const item of items) {
    if (!item || typeof item.str !== 'string' || !item.str.trim()) continue;
    const transform = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
    const x = Number(transform[4]) || 0;
    const y = Number(transform[5]) || 0;
    const fontSize = Math.max(1, Math.hypot(Number(transform[2]) || 0, Number(transform[3]) || 0) || Number(item.height) || 10);
    glyphs.push({
      text: item.str,
      x,
      y,
      width: Math.max(0, Number(item.width) || 0),
      fontSize,
      order: order++,
    });
  }
  if (!glyphs.length) return '';

  const gutter = detectColumnGutter(glyphs, pageWidth);
  if (!gutter) {
    return groupGlyphsIntoLines(glyphs)
      .map((line) => line.text)
      .join('\n');
  }

  const left = [];
  const right = [];
  const full = [];
  for (const glyph of glyphs) {
    if (glyph.width > pageWidth * 0.55 || (glyph.x < gutter - 0.5 && glyph.x + glyph.width > gutter + 0.5)) {
      full.push(glyph);
    } else if (glyph.x + glyph.width <= gutter + 0.5) {
      left.push(glyph);
    } else {
      right.push(glyph);
    }
  }
  if (left.length < 8 || right.length < 8) {
    return groupGlyphsIntoLines(glyphs)
      .map((line) => line.text)
      .join('\n');
  }

  const medianY = full.length
    ? full.slice().sort((a, b) => a.y - b.y)[Math.floor(full.length / 2)].y
    : 0;
  const fullTop = full.filter((glyph) => glyph.y >= medianY);
  const fullBottom = full.filter((glyph) => glyph.y < medianY);

  const parts = [];
  for (const group of [fullTop, left, right, fullBottom]) {
    const text = groupGlyphsIntoLines(group)
      .map((line) => line.text)
      .join('\n');
    if (text) parts.push(text);
  }
  return parts.join('\n');
}

function normalizeMarginLine(line) {
  return String(line || '')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isPageNumberLine(line) {
  return /^\s*(?:[-–—]\s*)?(?:第\s*)?\d{1,4}\s*(?:页)?(?:\s*[-–—])?\s*$/.test(line || '');
}

function removeRepeatedMargins(pageTexts) {
  if (pageTexts.length < 3) return pageTexts;
  const counts = new Map();
  for (const page of pageTexts) {
    const lines = page.text.split('\n').filter((line) => line.trim());
    const edgeIndexes = new Set([0, 1, lines.length - 1, lines.length - 2].filter((index) => index >= 0));
    const seen = new Set();
    for (const index of edgeIndexes) {
      const key = normalizeMarginLine(lines[index]);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }

  const threshold = Math.max(3, Math.ceil(pageTexts.length * 0.6));
  const repeated = new Set();
  for (const [key, count] of counts) {
    if (count >= threshold) repeated.add(key);
  }
  if (!repeated.size) return pageTexts;

  return pageTexts.map((page) => {
    const lines = page.text.split('\n');
    const kept = lines.filter((line, index) => {
      const edge = index <= 1 || index >= lines.length - 2;
      if (!edge) return true;
      const key = normalizeMarginLine(line);
      return !repeated.has(key);
    });
    return { ...page, text: kept.join('\n').trim() };
  });
}

export async function extractPdfText(buffer, options = {}) {
  const maxChars = options.maxChars || MAX_EXTRACTED_CHARS;
  const maxPages = options.maxPages || MAX_PDF_PAGES;
  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useWorkerFetch: false,
    cMapUrl: getPdfResourcePath('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: getPdfResourcePath('standard_fonts'),
    verbosity: 0,
  });

  let doc = null;
  try {
    doc = await loadingTask.promise;
    const pageCount = doc.numPages;
    const pageTexts = [];
    let pagesWithText = 0;
    let totalChars = 0;
    let truncated = false;
    const lastPage = Math.min(pageCount, maxPages);

    for (let pageNumber = 1; pageNumber <= lastPage; pageNumber++) {
      if (totalChars >= maxChars) {
        truncated = true;
        break;
      }
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const pageText = reconstructPageText(content.items, viewport.width);
      if (pageText) pagesWithText++;
      totalChars += pageText.length;
      pageTexts.push({ page: pageNumber, text: pageText });
      page.cleanup();
    }

    let cleanedPages = removeRepeatedMargins(pageTexts);
    let text = cleanedPages
      .map((page) => page.text)
      .filter((pageText) => pageText.trim())
      .join('\n\n');
    text = cleanExtractedText(text);
    if (text.length > maxChars) {
      text = text.slice(0, maxChars).trimEnd();
      truncated = true;
    }

    let title = '';
    try {
      const metadata = await doc.getMetadata();
      title = metadata && metadata.info && metadata.info.Title ? String(metadata.info.Title).trim() : '';
    } catch {
      title = '';
    }

    if (!text) {
      throw new ExtractError(
        '没有从这个 PDF 中提取到文字。它可能是扫描版或图片版 PDF；当前版本不做 OCR。可以改用可复制文字的 PDF、直接粘贴文字，或先在 DSH 对话里把页面渲染成图片再处理。',
        { code: 'scanned_pdf', hint: 'scanned_pdf' }
      );
    }

    return {
      text,
      pages: pageCount,
      pagesWithText,
      processedPages: cleanedPages.length,
      truncated: truncated || pageCount > lastPage,
      title,
      scanned: false,
      warnings:
        pagesWithText < pageCount && pageCount > 0
          ? [`PDF 共 ${pageCount} 页，其中 ${pageCount - pagesWithText} 页没有可提取文字。`]
          : [],
    };
  } catch (error) {
    if (error instanceof ExtractError) throw error;
    const message = error && error.message ? String(error.message) : '';
    const name = error && error.name ? String(error.name) : '';
    if (/password/i.test(message) || /PasswordException/i.test(name)) {
      throw new ExtractError('这个 PDF 有密码保护，请先解除密码后再导入。', { code: 'password_pdf' });
    }
    if (/Invalid PDF|bad XRef|FormatError/i.test(message) || /InvalidPDFException|FormatError/i.test(name)) {
      throw new ExtractError('这个 PDF 文件无法解析，可能已损坏。', { code: 'bad_pdf' });
    }
    throw new ExtractError('读取 PDF 失败，请确认文件未损坏且不是加密文件。', { code: 'bad_pdf' });
  } finally {
    try {
      await loadingTask.destroy();
    } catch {
      // already destroyed
    }
  }
}

/* ------------------------------------------------------------------ *
 * Plain text / HTML / sources
 * ------------------------------------------------------------------ */

export function htmlToText(html) {
  const source = String(html || '');
  let title = '';
  const titleMatch = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch) title = decodeXmlEntities(titleMatch[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

  let text = source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|header|footer|h[1-6]|li|tr|blockquote|pre|table)\s*>/gi, '\n')
    .replace(/<(p|div|section|article|header|footer|h[1-6]|tr|blockquote|pre|table)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<td\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  text = decodeXmlEntities(text)
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n');
  return { text: cleanExtractedText(text), title };
}

export function extensionOf(filename) {
  return path.extname(String(filename || '').split('?')[0]).toLowerCase();
}

export function extractDocumentBuffer(buffer, filename, options = {}) {
  const maxChars = options.maxChars || MAX_EXTRACTED_CHARS;
  if (!buffer || !buffer.length) throw new ExtractError('文件是空的。', { code: 'empty_file' });
  if (buffer.length > (options.maxBytes || MAX_SOURCE_BYTES)) {
    throw new ExtractError('文件过大，单个文件最大约 30MB。', { code: 'too_large', status: 413 });
  }

  const extension = extensionOf(filename);
  if (extension === '.doc') {
    throw new ExtractError('暂不支持旧版 .doc；请在 Word 中另存为 .docx，或先在 DSH 里转换后导入。', {
      code: 'unsupported_doc',
      status: 415,
    });
  }

  const kind =
    extension === '.pdf'
      ? 'pdf'
      : extension === '.docx'
        ? 'docx'
        : extension === '.html' || extension === '.htm'
          ? 'html'
          : extension === '.txt' || extension === '.md' || extension === '.markdown'
            ? 'text'
            : '';

  if (!kind) {
    throw new ExtractError('只支持 PDF、Word（.docx）、TXT、Markdown 和网页链接。', {
      code: 'unsupported_format',
      status: 415,
    });
  }

  if (kind === 'pdf') {
    return extractPdfText(buffer, options).then((result) => ({
      ...result,
      extension,
      truncated: result.truncated || result.text.length >= maxChars,
    }));
  }
  if (kind === 'docx') {
    const result = extractDocxText(buffer);
    const text = result.text.length > maxChars ? result.text.slice(0, maxChars).trimEnd() : result.text;
    return {
      ...result,
      text,
      truncated: text.length < result.text.length,
      extension,
    };
  }

  const decoded = decodeTextFile(buffer);
  if (kind === 'html') {
    const html = htmlToText(decoded);
    if (!html.text) throw new ExtractError('这个网页里没有可读取的正文。', { code: 'empty_document' });
    const text = html.text.length > maxChars ? html.text.slice(0, maxChars).trimEnd() : html.text;
    return {
      text,
      title: html.title,
      pages: null,
      truncated: text.length < html.text.length,
      extension,
    };
  }

  const text = cleanExtractedText(decoded);
  if (!text) throw new ExtractError('这个文本文件里没有可读取的文字内容。', { code: 'empty_document' });
  const clipped = text.length > maxChars ? text.slice(0, maxChars).trimEnd() : text;
  return {
    text: clipped,
    title: '',
    pages: null,
    truncated: clipped.length < text.length,
    extension,
  };
}

async function readResponseLimited(response, maxBytes) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > maxBytes) {
    throw new ExtractError('链接内容过大，超过 30MB 上限。', { code: 'too_large', status: 413 });
  }
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    total += bytes.length;
    if (total > maxBytes) {
      throw new ExtractError('链接内容过大，超过 30MB 上限。', { code: 'too_large', status: 413 });
    }
    chunks.push(bytes);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

function filenameFromUrl(url) {
  try {
    const parsed = new URL(url);
    return path.basename(parsed.pathname) || 'webpage';
  } catch {
    return 'webpage';
  }
}

async function fetchUrl(url, signal, maxBytes) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new ExtractError('文档链接格式不正确。', { code: 'bad_url', status: 400 });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ExtractError('文档链接只支持 http 或 https。', { code: 'bad_url', status: 400 });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('fetch_timeout')), PDF_FETCH_TIMEOUT_MS);
  const forwardAbort = () => controller.abort(signal && signal.reason ? signal.reason : new Error('aborted'));
  if (signal) {
    if (signal.aborted) forwardAbort();
    else signal.addEventListener('abort', forwardAbort, { once: true });
  }
  try {
    const response = await fetch(parsed, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': 'DSH-Mindmap/0.1' },
    });
    if (!response.ok) {
      throw new ExtractError(`读取链接失败：服务器返回 ${response.status}。`, {
        code: 'fetch_failed',
        status: 502,
      });
    }
    const bytes = await readResponseLimited(response, maxBytes);
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    return { bytes, contentType, filename: filenameFromUrl(parsed.pathname ? parsed.href : url) };
  } catch (error) {
    if (error instanceof ExtractError) throw error;
    if (controller.signal.aborted) {
      throw new ExtractError('读取链接超时或被取消。', { code: 'fetch_failed', status: 504 });
    }
    throw new ExtractError('无法读取这个链接，请检查网络或链接地址。', { code: 'fetch_failed', status: 502 });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', forwardAbort);
  }
}

function extensionFromContentType(contentType, filename) {
  if (contentType.includes('application/pdf')) return '.pdf';
  if (contentType.includes('wordprocessingml') || contentType.includes('msword')) return '.docx';
  if (contentType.includes('text/html')) return '.html';
  if (contentType.includes('text/markdown')) return '.md';
  if (contentType.includes('text/plain')) return '.txt';
  const extension = extensionOf(filename);
  if (extension) return extension;
  return '.html';
}

function decodeUrlBytes(bytes, contentType) {
  const charsetMatch = String(contentType || '').match(/charset=([^;]+)/i);
  if (charsetMatch) {
    const label = charsetMatch[1].trim().replace(/^["']|["']$/g, '').toLowerCase();
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      // Fall through to the shared detector.
    }
  }
  return decodeTextFile(Buffer.from(bytes));
}

export async function extractFromSource(source, options = {}) {
  const maxChars = options.maxChars || MAX_EXTRACTED_CHARS;
  const maxBytes = options.maxBytes || MAX_SOURCE_BYTES;
  const signal = options.signal;
  let kind = source && source.kind;
  let sourceValue = String((source && (source.value || source.path)) || '').trim();

  if (sourceValue && kind !== 'upload') {
    const markdownLink = sourceValue.match(/^\[[^\]]*\]\(([^)]+)\)$/);
    if (markdownLink) sourceValue = markdownLink[1].trim();
    if (
      (sourceValue.startsWith('"') && sourceValue.endsWith('"')) ||
      (sourceValue.startsWith("'") && sourceValue.endsWith("'"))
    ) {
      sourceValue = sourceValue.slice(1, -1).trim();
    }
    if (sourceValue.startsWith('@') && /[\\/:]/.test(sourceValue.slice(1))) {
      sourceValue = sourceValue.slice(1).trim();
    }
    if (/^file:\/\//i.test(sourceValue)) {
      try {
        sourceValue = fileURLToPath(sourceValue);
        kind = 'file';
      } catch {
        // Keep the original value so the file lookup reports a clear error.
      }
    } else if (/^https?:\/\//i.test(sourceValue)) {
      kind = 'url';
    }
  }

  if (kind === 'url') {
    const fetched = await fetchUrl(sourceValue, signal, maxBytes);
    const extension = extensionFromContentType(fetched.contentType, fetched.filename);
    if (extension === '.pdf') {
      const result = await extractPdfText(Buffer.from(fetched.bytes), { maxChars, maxBytes });
      return { ...result, source: { kind: 'url', value: sourceValue, name: fetched.filename } };
    }
    if (extension === '.docx') {
      const result = await extractDocumentBuffer(Buffer.from(fetched.bytes), fetched.filename, { maxChars, maxBytes });
      return { ...result, source: { kind: 'url', value: sourceValue, name: fetched.filename } };
    }
    if (extension === '.html' || extension === '.htm') {
      const html = htmlToText(decodeUrlBytes(fetched.bytes, fetched.contentType));
      if (!html.text) throw new ExtractError('这个网页里没有可读取的正文。', { code: 'empty_document' });
      const text = html.text.length > maxChars ? html.text.slice(0, maxChars).trimEnd() : html.text;
      return {
        text,
        title: html.title || fetched.filename,
        pages: null,
        truncated: text.length < html.text.length,
        source: { kind: 'url', value: sourceValue, name: fetched.filename },
        warnings: [],
      };
    }
    if (extension === '.md' || extension === '.txt') {
      const text = cleanExtractedText(decodeUrlBytes(fetched.bytes, fetched.contentType));
      if (!text) throw new ExtractError('这个链接里没有可读取的文字内容。', { code: 'empty_document' });
      const clipped = text.length > maxChars ? text.slice(0, maxChars).trimEnd() : text;
      return {
        text: clipped,
        title: fetched.filename,
        pages: null,
        truncated: clipped.length < text.length,
        source: { kind: 'url', value: sourceValue, name: fetched.filename },
        warnings: [],
      };
    }
    throw new ExtractError('这个链接返回的类型暂不支持（当前支持网页、PDF、DOCX 和纯文本）。', {
      code: 'unsupported_format',
      status: 415,
    });
  }

  let buffer;
  let filename;
  let sourceInfo;

  if (kind === 'upload' || (source && source.base64)) {
    const raw = String(source.base64 || '').replace(/^data:[^,]*,/, '');
    buffer = Buffer.from(raw, 'base64');
    filename = String(source.fileName || source.name || 'upload.bin');
    sourceInfo = { kind: 'upload', name: filename };
  } else if (kind === 'file' || (source && (source.value || source.path))) {
    const value = sourceValue;
    if (!value) throw new ExtractError('请填写文档路径或链接。', { code: 'bad_source', status: 400 });
    let resolved = value;
    if (resolved === '~' || resolved.startsWith('~/') || resolved.startsWith('~\\')) {
      const os = await import('node:os');
      resolved = path.join(os.homedir(), resolved.slice(1));
    }
    filename = path.basename(resolved);
    const stat = await fs.stat(resolved).catch(() => null);
    if (!stat) throw new ExtractError(`找不到文件：${resolved}`, { code: 'not_found', status: 404 });
    if (!stat.isFile()) throw new ExtractError(`不是文件：${resolved}`, { code: 'not_found', status: 404 });
    if (stat.size > maxBytes) throw new ExtractError('文件过大，单个文件最大约 30MB。', { code: 'too_large', status: 413 });
    buffer = await fs.readFile(resolved);
    sourceInfo = { kind: 'file', value: resolved, name: filename };
  } else {
    throw new ExtractError('请提供文字、文档路径、链接或文件。', { code: 'bad_source', status: 400 });
  }

  const result = await extractDocumentBuffer(buffer, filename, { maxChars, maxBytes });
  return { ...result, source: sourceInfo };
}

export function placeholderName() {
  return '未命名导图';
}

/* ------------------------------------------------------------------ *
 * Exposed helpers for tests
 * ------------------------------------------------------------------ */

export const __test = {
  reconstructPageText,
  groupGlyphsIntoLines,
  detectColumnGutter,
  removeRepeatedMargins,
  normalizeMarginLine,
  isPageNumberLine,
  htmlToText,
  cleanExtractedText,
  decodeTextFile,
};
