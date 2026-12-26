import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  extractDocxText,
  extractPdfText,
  extractDocumentBuffer,
  extractFromSource,
  htmlToText,
  decodeTextFile,
  ExtractError,
  __test,
} from '../lib/extract.js';

function makeStoredZip(name, data) {
  const filename = Buffer.from(name, 'utf8');
  const content = Buffer.from(data, 'utf8');
  const crc = zlib.crc32(content);

  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(content.length, 18);
  localHeader.writeUInt32LE(content.length, 22);
  localHeader.writeUInt16LE(filename.length, 26);

  const centralHeader = Buffer.alloc(46);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt32LE(crc, 16);
  centralHeader.writeUInt32LE(content.length, 20);
  centralHeader.writeUInt32LE(content.length, 24);
  centralHeader.writeUInt16LE(filename.length, 28);

  const local = Buffer.concat([localHeader, filename, content]);
  const central = Buffer.concat([centralHeader, filename]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, end]);
}

function makeMinimalPdf(content = 'BT /F1 18 Tf 72 720 Td (Hello Mind Map) Tj ET') {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(content) + ' >>\nstream\n' + content + '\nendstream',
  ];
  const chunks = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary')];
  const offsets = [0];
  let length = chunks[0].length;
  objects.forEach((object, index) => {
    offsets.push(length);
    const data = Buffer.from(index + 1 + ' 0 obj\n' + object + '\nendobj\n', 'binary');
    chunks.push(data);
    length += data.length;
  });
  const xrefOffset = length;
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (let index = 1; index <= objects.length; index++) {
    xref += String(offsets[index]).padStart(10, '0') + ' 00000 n \n';
  }
  xref +=
    'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n';
  chunks.push(Buffer.from(xref, 'binary'));
  return Buffer.concat(chunks);
}

test('DOCX 提取标题、列表和正文', () => {
  const xml = [
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>',
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>总标题</w:t></w:r></w:p>',
    '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>列表项</w:t></w:r></w:p>',
    '<w:p><w:r><w:t>正文 &amp; 内容</w:t></w:r></w:p>',
    '</w:body></w:document>',
  ].join('');
  const buffer = makeStoredZip('word/document.xml', xml);
  const result = extractDocxText(buffer);
  assert.match(result.text, /^# 总标题/);
  assert.match(result.text, /- 列表项/);
  assert.match(result.text, /正文 & 内容/);
});

test('PDF 提取文本、页数', async () => {
  const result = await extractPdfText(makeMinimalPdf());
  assert.equal(result.pages, 1);
  assert.equal(result.pagesWithText, 1);
  assert.match(result.text, /Hello Mind Map/);
  assert.equal(result.scanned, false);
});

test('扫描版 PDF 给出明确错误', async () => {
  const pdf = makeMinimalPdf('0 0 100 100 re f');
  await assert.rejects(
    () => extractPdfText(pdf),
    (error) => error instanceof ExtractError && error.code === 'scanned_pdf' && /扫描版/.test(error.message)
  );
});

test('PDF 版面重建：同一行补空格、按行排序', () => {
  const items = [
    { str: 'Second', transform: [12, 0, 0, 12, 200, 700], width: 40, height: 12 },
    { str: 'line', transform: [12, 0, 0, 12, 245, 700], width: 20, height: 12 },
    { str: 'First', transform: [12, 0, 0, 12, 50, 720], width: 40, height: 12 },
  ];
  const text = __test.reconstructPageText(items, 612);
  assert.equal(text, 'First\nSecond line');
});

test('中文 PDF 字符项不强行插入空格', () => {
  const items = [
    { str: '思', transform: [12, 0, 0, 12, 50, 700], width: 12, height: 12 },
    { str: '维', transform: [12, 0, 0, 12, 62.5, 700], width: 12, height: 12 },
    { str: '导', transform: [12, 0, 0, 12, 75, 700], width: 12, height: 12 },
  ];
  assert.equal(__test.reconstructPageText(items, 612), '思维导');
});

test('重复页眉页脚会被清理', () => {
  const pages = [
    { text: '某某报告\n正文一\n第 1 页' },
    { text: '某某报告\n正文二\n第 2 页' },
    { text: '某某报告\n正文三\n第 3 页' },
  ];
  const cleaned = __test.removeRepeatedMargins(pages);
  assert.equal(cleaned[0].text, '正文一');
  assert.equal(cleaned[1].text, '正文二');
  assert.equal(cleaned[2].text, '正文三');
});

test('双栏版面按左右栏顺序重建', () => {
  const items = [];
  for (let index = 0; index < 12; index++) {
    items.push({
      str: 'L' + index,
      transform: [10, 0, 0, 10, 40, 700 - index * 16],
      width: 14,
      height: 10,
    });
    items.push({
      str: 'R' + index,
      transform: [10, 0, 0, 10, 340, 700 - index * 16],
      width: 14,
      height: 10,
    });
  }
  const text = __test.reconstructPageText(items, 612);
  const lines = text.split('\n');
  assert.ok(lines.indexOf('L0') < lines.indexOf('L1'));
  assert.ok(lines.indexOf('L11') < lines.indexOf('R0'));
});

test('HTML 提取标题和正文', () => {
  const html = '<html><head><title>文档标题</title><style>.x{}</style></head><body><h1>大标题</h1><p>第一段 &amp; 第二段</p><script>alert(1)</script></body></html>';
  const result = htmlToText(html);
  assert.equal(result.title, '文档标题');
  assert.match(result.text, /大标题/);
  assert.match(result.text, /第一段 & 第二段/);
  assert.doesNotMatch(result.text, /alert/);
});

test('TXT 支持 UTF-8 与 GB18030', () => {
  assert.equal(decodeTextFile(Buffer.from('中文文本', 'utf8')), '中文文本');
  assert.equal(decodeTextFile(Buffer.from([0xd6, 0xd0, 0xce, 0xc4])), '中文');
});

test('本地路径支持 @ 前缀、Markdown 链接和 file URL', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mindmap-extract-'));
  try {
    const file = path.join(directory, 'note.txt');
    await fs.writeFile(file, '中心：A，B', 'utf8');
    for (const value of ['@' + file, '[note](' + file + ')', pathToFileURL(file).href]) {
      const result = await extractFromSource({ kind: 'file', value });
      assert.equal(result.text, '中心：A，B');
      assert.equal(result.source.kind, 'file');
    }
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('不支持的格式给出明确错误', async () => {
  assert.throws(
    () => extractDocumentBuffer(Buffer.from('not a docx'), 'legacy.doc'),
    /暂不支持旧版 \.doc/
  );
  assert.throws(
    () => extractDocumentBuffer(Buffer.from('hello'), 'image.png'),
    /只支持 PDF、Word/
  );
});
