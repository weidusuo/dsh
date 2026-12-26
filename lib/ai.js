import {
  AI_CHUNK_SIZE,
  AI_MAX_CHUNKS,
  DIRECT_AI_LIMIT,
  MAX_BOARD_BLOCKS,
  MAX_BOARD_NODES,
  MAX_DETAIL_CHARS,
  Outline,
  assembleSectionBoard,
  boardFromInferred,
  boardPreservesInferred,
  buildBoardMessages,
  buildChunkMessages,
  buildFragmentMessages,
  buildSynthesisMessages,
  countBoardDetails,
  countBoardNodes,
  extractHeadingBlocks,
  normalizeCompare,
  parseBoardFromAI,
  preferredType,
  sanitizeBoard,
  splitTextIntoSectionChunks,
  splitTextForAI,
} from './board.js';

export class AiGenerationError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = 'AiGenerationError';
    this.code = options.code || 'ai_failed';
    this.hint = options.hint || '';
  }
}

function modelSelectionError(selection) {
  if (!selection || !selection.provider || !selection.model) {
    return 'DSH 还没有可用的默认模型。请先在 DSH 里登录或选择一个模型。';
  }
  return '';
}

function friendlyError(error, selection) {
  if (error instanceof AiGenerationError) return error;
  if (error && error.name === 'AbortError') {
    return new AiGenerationError('已取消。', { code: 'aborted' });
  }
  const message = error && error.message ? String(error.message) : '模型调用失败';
  if (/abort|cancel/i.test(message)) return new AiGenerationError('已取消。', { code: 'aborted' });
  if (/401|403|unauthor|invalid.*(?:key|token)|api key|凭证|登录/i.test(message)) {
    return new AiGenerationError(
      '无法调用 DSH 模型：请确认 DSH 已登录并选择了可用模型。原始信息：' + message,
      { code: 'model_auth', hint: 'model_auth' }
    );
  }
  const provider = selection && selection.provider ? selection.provider : 'DSH';
  return new AiGenerationError(`DSH 模型（${provider}）调用失败：${message}`, { code: 'ai_failed' });
}

function normaliseRequestMessages(messages) {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');
  const rest = messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: [{ type: 'text', text: String(message.content || '') }],
    }));
  return { system, messages: rest };
}

async function callModel({ llm, selection, messages, maxTokens, signal, sessionId, onText }) {
  const prepared = normaliseRequestMessages(messages);
  let text = '';
  let reasoning = '';
  let truncated = false;
  let lastTextReport = 0;
  const stream = llm.stream({
    provider: selection.provider,
    model: selection.model,
    ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
    ...(sessionId ? { sessionId } : {}),
    system: prepared.system,
    messages: prepared.messages,
    maxTokens,
    ...(signal ? { signal } : {}),
  });

  try {
  for await (const chunk of stream) {
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
      text += chunk.text;
      if (onText) {
        const now = Date.now();
        if (now - lastTextReport >= 400) {
          lastTextReport = now;
          try {
            onText(text.length);
          } catch {
            // Progress reporting is best-effort.
          }
        }
      }
    } else if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') reasoning += chunk.text;
    else if (chunk.type === 'finish') {
      const reason = chunk.reason;
      if (reason && reason.kind === 'error') {
        const failure = reason.failure || {};
        const message = typeof failure.message === 'string' && failure.message ? failure.message : '模型调用失败';
        throw new AiGenerationError(message, { code: typeof failure.code === 'string' ? failure.code : 'ai_failed' });
      }
      if (reason && reason.kind === 'aborted') {
        throw new AiGenerationError('已取消。', { code: 'aborted' });
      }
      if (reason && (reason.kind === 'max-tokens' || reason.kind === 'length')) {
        truncated = true;
      }
    }
  }
  } catch (error) {
    if (error && typeof error === 'object') {
      try {
        error.partialText = text;
        error.partialReasoning = reasoning;
      } catch {
        // Ignore read-only error objects.
      }
    }
    throw error;
  }

  return {
    text: text.trim(),
    reasoning: reasoning.trim(),
    truncated,
  };
}

function titleHint(text, explicitTitle) {
  const explicit = String(explicitTitle || '').trim();
  if (explicit) return explicit.slice(0, 80);
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8);
  const titled = [];
  for (const line of lines) {
    if (/^#{1,6}\s+/.test(line) || /^[-*+]\s+/.test(line)) continue;
    if (/[\u4e00-\u9fff]/.test(line) && line.length <= 30 && !/[·/]/.test(line)) {
      titled.push(line);
      if (titled.length >= 2) break;
    }
  }
  if (titled.length) return titled.join(' ').slice(0, 80);
  const headingLine = lines.find((line) => /^#{1,6}\s+/.test(line));
  if (headingLine) return headingLine.replace(/^#{1,6}\s+/, '').slice(0, 80);
  const first = lines[0] || '';
  return first && first.length <= 60 ? first : '文档';
}

function pickText(result) {
  if (result.text) return result.text;
  if (result.reasoning) return result.reasoning;
  return '';
}

function collectDetails(board) {
  const details = new Map();
  const remember = (node) => {
    if (!node || !node.detail) return;
    const key = normalizeCompare(node.text);
    if (key && !details.has(key)) details.set(key, node.detail);
  };
  const visit = (node) => {
    if (!node) return;
    remember(node);
    for (const child of node.children || []) visit(child);
  };
  for (const block of (board && board.blocks) || []) {
    if (block.type === 'tree') visit(block.root);
    else if (block.type === 'card') for (const item of block.items || []) remember(item);
    else for (const node of block.nodes || []) remember(node);
  }
  return details;
}

function applyDetails(board, details) {
  if (!board || !details || !details.size) return;
  const fill = (node) => {
    if (!node) return;
    if (!node.detail) {
      const detail = details.get(normalizeCompare(node.text));
      if (detail) node.detail = detail;
    }
    for (const child of node.children || []) fill(child);
  };
  for (const block of board.blocks || []) {
    if (block.type === 'tree') fill(block.root);
    else if (block.type === 'card') {
      for (const item of block.items || []) {
        if (!item.detail) {
          const detail = details.get(normalizeCompare(item.text));
          if (detail) item.detail = detail;
        }
      }
    } else {
      for (const node of block.nodes || []) {
        if (!node.detail) {
          const detail = details.get(normalizeCompare(node.text));
          if (detail) node.detail = detail;
        }
      }
    }
  }
}

function hasDetailAtLimit(board) {
  let found = false;
  const check = (node) => {
    if (!node || found) return;
    if (typeof node.detail === 'string' && node.detail.length >= MAX_DETAIL_CHARS) {
      found = true;
      return;
    }
    for (const child of node.children || []) check(child);
  };
  for (const block of (board && board.blocks) || []) {
    if (block.type === 'tree') check(block.root);
    else if (block.type === 'card') {
      for (const item of block.items || []) {
        if (typeof item.detail === 'string' && item.detail.length >= MAX_DETAIL_CHARS) {
          found = true;
          break;
        }
      }
    } else {
      for (const node of block.nodes || []) {
        if (typeof node.detail === 'string' && node.detail.length >= MAX_DETAIL_CHARS) {
          found = true;
          break;
        }
      }
    }
    if (found) break;
  }
  return found;
}

function parseFinal(text, inferred) {
  let board = parseBoardFromAI(text);
  let fellBack = false;
  if (inferred && (!board || !boardPreservesInferred(board, inferred))) {
    const modelDetails = board ? collectDetails(board) : new Map();
    board = boardFromInferred(inferred);
    applyDetails(board, modelDetails);
    fellBack = true;
  }
  return { board, fellBack };
}

async function generateSectionBoardAI(options) {
  const text = String(options.text || '').replace(/\r\n?/g, '\n').trim();
  const title = options.title;
  const split = splitTextIntoSectionChunks(text, { maxChars: 16000, maxChunks: 30 });
  if (!split) return null;
  const chunks = split.chunks;
  const warnings = [];
  const warningCodes = [];
  const report = (payload) => {
    try {
      if (typeof options.onProgress === 'function') options.onProgress(payload);
    } catch {
      // Progress reporting is best-effort.
    }
  };
  const fragments = [];
  const rawOutputs = [];
  let outputTruncated = false;
  let partialReply = false;
  const chunkMaxTokens = Math.min(options.modelMaxOutput || 12000, 12000);

  for (let index = 0; index < chunks.length; index++) {
    const chunk = chunks[index];
    report({
      stage: 'chunk',
      message: `正在分析第 ${index + 1} / ${chunks.length} 个章节片段…`,
      current: index + 1,
      total: chunks.length,
    });
    const messages = buildFragmentMessages(chunk, title, index, chunks.length, {
      instructions: options.instructions || '',
    });
    let parsedBoard = null;
    for (let attempt = 0; attempt < 2 && !parsedBoard; attempt++) {
      if (attempt > 0) {
        report({
          stage: 'chunk',
          message: `第 ${index + 1} 个章节片段格式不完整，正在重试…`,
          current: index + 1,
          total: chunks.length,
        });
      }
      try {
        const result = await callModel({
          llm: options.llm,
          selection: options.selection,
          messages,
          maxTokens: chunkMaxTokens,
          signal: options.signal,
          sessionId: options.sessionId,
          onText: (chars) => report({ stage: 'writing', chars }),
        });
        if (result.truncated) outputTruncated = true;
        const output = pickText(result);
        rawOutputs.push(output);
        const board = parseBoardFromAI(output);
        if (board) {
          parsedBoard = board;
          break;
        }
      } catch (error) {
        if (
          error &&
          (error.code === 'aborted' ||
            error.code === 'no_model' ||
            error.code === 'no_llm' ||
            error.code === 'model_auth')
        ) {
          throw error;
        }
        if (error && error.partialText) {
          rawOutputs.push(error.partialText);
          const board = parseBoardFromAI(error.partialText);
          if (board) {
            parsedBoard = board;
            partialReply = true;
            break;
          }
        }
      }
    }
    const fallback = !parsedBoard;
    if (fallback) {
      warnings.push(`第 ${index + 1} 个章节片段未能完成模型加工，已用原文摘录保留。`);
    }
    fragments.push({ chunk, board: parsedBoard, fallback, index });
  }

  const headingCount = chunks.reduce(
    (total, chunk) => total + (chunk.headings ? chunk.headings.length : 0),
    0
  );
  const assembled = assembleSectionBoard(fragments, title, headingCount);
  const beforeNodes = countBoardNodes(assembled.board);
  const board = sanitizeBoard(assembled.board);
  if (!board) {
    throw new AiGenerationError('无法合并章节结果，请重试。', { code: 'assemble_failed' });
  }

  warningCodes.push('sectioned');
  warnings.push(`文档较长，已按章节分成 ${chunks.length} 个片段提取知识点，并合并为一张导图。`);
  if (assembled.fallbackCount > 0) {
    warningCodes.push('chunk_fallback');
  }
  if (partialReply) {
    warningCodes.push('partial_reply');
    warnings.push('部分片段的模型输出不完整，已用已有内容生成；可以重试以获得更完整的加工结果。');
  }
  if (outputTruncated) {
    warningCodes.push('output_truncated');
    warnings.push('部分片段的模型输出达到上限，内容可能不完整。');
  }
  if (split.truncated) {
    warningCodes.push('truncated');
    warnings.push(`文档过长，只处理了前 ${chunks.length} 个章节片段。`);
  }
  const finalNodes = countBoardNodes(board);
  if (
    beforeNodes > MAX_BOARD_NODES ||
    finalNodes < beforeNodes ||
    finalNodes >= MAX_BOARD_NODES ||
    board.blocks.length >= MAX_BOARD_BLOCKS
  ) {
    warningCodes.push('board_limit');
    warnings.push('导图节点或内容达到上限，可能有内容被截断。');
  }
  if (hasDetailAtLimit(board)) {
    warningCodes.push('detail_limit');
    warnings.push('有节点的 detail 已达到约 6000 字上限。');
  }

  return {
    board,
    inferred: null,
    stats: {
      provider: options.selection.provider,
      model: options.selection.model,
      nodeCount: countBoardNodes(board),
      detailCount: countBoardDetails(board),
      blockCount: board.blocks.length,
      usedChunks: chunks.length,
      totalChunks: split.totalChunks,
      chunkLimit: 30,
      usedChars: chunks.reduce((total, chunk) => total + chunk.text.length, 0),
      truncated: split.truncated,
      inputChars: text.length,
      mode: 'sections',
      fallbackChunks: assembled.fallbackCount,
      headingCount,
    },
    warnings,
    warningCodes,
    ...(options.debugRaw ? { rawText: rawOutputs.join('\n\n===== 章节片段 =====\n\n') } : {}),
  };
}

export async function generateBoardAI(options) {
  const text = String(options.text || '').replace(/\r\n?/g, '\n').trim();
  if (!text) {
    throw new AiGenerationError('请先输入文字或读取一份文档。', { code: 'empty_input' });
  }
  const selection = options.selection;
  const selectionProblem = modelSelectionError(selection);
  if (selectionProblem) throw new AiGenerationError(selectionProblem, { code: 'no_model', hint: 'no_model' });

  const llm = options.llm;
  if (!llm || typeof llm.stream !== 'function') {
    throw new AiGenerationError('DSH 的模型服务当前不可用。', { code: 'no_llm', hint: 'no_model' });
  }

  const signal = options.signal;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const type = preferredType(options.type);
  const instructions = options.instructions || '';
  const title = titleHint(text, options.title);
  const inferred = Outline.inferSimpleOutline(text);
  const sessionId = options.sessionId || 'mindmap-studio';

  let modelMaxOutput = 8192;
  let modelContextWindow = 0;
  try {
    if (typeof llm.resolveModelInfo === 'function') {
      const info = await llm.resolveModelInfo(selection.provider, selection.model, signal);
      if (info && typeof info.defaultMaxTokens === 'number' && info.defaultMaxTokens > 0) {
        modelMaxOutput = info.defaultMaxTokens;
      } else if (info && typeof info.maxTokens === 'number' && info.maxTokens > 0) {
        modelMaxOutput = info.maxTokens;
      }
      if (info && info.context && typeof info.context.contextWindow === 'number' && info.context.contextWindow > 0) {
        modelContextWindow = info.context.contextWindow;
      }
    }
  } catch {
    // Falling back to a conservative output budget still keeps the feature usable.
  }

  const fullOutputBudget = Math.min(modelMaxOutput, 250000);
  // Conservative: one token per source character. This keeps the full-text
  // shortcut safe for Chinese text, where the ratio is close to one.
  const estimatedInputTokens = text.length;
  const fullTextMode =
    text.length > DIRECT_AI_LIMIT &&
    modelContextWindow > 0 &&
    estimatedInputTokens + fullOutputBudget + 8192 <= modelContextWindow;
  const useChunks = text.length > DIRECT_AI_LIMIT && !fullTextMode;
  const chunkMaxTokens = Math.min(modelMaxOutput, 8192);
  const chunkSize =
    modelContextWindow > 0
      ? Math.max(4000, Math.min(AI_CHUNK_SIZE, Math.floor((modelContextWindow - 8192) / 2)))
      : AI_CHUNK_SIZE;
  const chunkLimit = useChunks
    ? modelContextWindow > 0
      ? Math.max(
          1,
          Math.min(AI_MAX_CHUNKS, Math.floor((modelContextWindow - 8192) / chunkMaxTokens) - 1)
        )
      : AI_MAX_CHUNKS
    : AI_MAX_CHUNKS;
  const chunkedContextBudget = Math.max(
    8192,
    (modelContextWindow || 256000) - chunkLimit * chunkMaxTokens - 8192
  );
  const boardMaxTokens = Math.min(
    modelMaxOutput,
    useChunks ? chunkedContextBudget : fullTextMode ? 250000 : 65536
  );

  const report = (payload) => {
    try {
      onProgress(payload);
    } catch {
      // Progress reporting is best-effort.
    }
  };

  try {
    const headingBlocks = extractHeadingBlocks(text);
    const useSectionFragments =
      Boolean(options.forceSectionFragments) ||
      (text.length > 15000 && headingBlocks.length >= 3);
    if (useSectionFragments) {
      const sectionResult = await generateSectionBoardAI({
        text,
        title,
        selection,
        llm,
        signal,
        sessionId,
        instructions,
        onProgress,
        modelMaxOutput,
        debugRaw: Boolean(options.debugRaw),
      });
      if (sectionResult) return sectionResult;
    }

    let finalText = '';
    let splitInfo = null;
    const warnings = [];
    const warningCodes = [];
    const noteTruncated = (result) => {
      if (!result || !result.truncated) return;
      if (!warningCodes.includes('output_truncated')) warningCodes.push('output_truncated');
      if (!warnings.some((warning) => warning.includes('模型输出达到上限'))) {
        warnings.push('模型输出达到上限，内容可能不完整。');
      }
    };

    if (!useChunks) {
      report({ stage: 'understand', message: 'DSH 正在理解内容并选择结构…', current: 0, total: 1 });
      const result = await callModel({
        llm,
        selection,
        messages: buildBoardMessages(text, inferred, { type, instructions }),
        maxTokens: boardMaxTokens,
        signal,
        sessionId,
        onText: (chars) => report({ stage: 'writing', chars }),
      });
      noteTruncated(result);
      finalText = pickText(result);
    } else {
      splitInfo = splitTextForAI(text, chunkSize, chunkLimit);
      warningCodes.push('chunked_compressed');
      warnings.push('当前模型上下文不足，已分段分析并压缩细节。');
      const summaries = [];
      for (let index = 0; index < splitInfo.chunks.length; index++) {
        report({
          stage: 'chunk',
          message: `正在分析第 ${index + 1} / ${splitInfo.chunks.length} 段…`,
          current: index + 1,
          total: splitInfo.chunks.length,
        });
        const result = await callModel({
          llm,
          selection,
          messages: buildChunkMessages(splitInfo.chunks[index], index, splitInfo.chunks.length, title, {
            instructions,
          }),
          maxTokens: chunkMaxTokens,
          signal,
          sessionId,
        });
        noteTruncated(result);
        const summary = pickText(result);
        if (!summary) {
          throw new AiGenerationError(`DSH 对第 ${index + 1} 段没有返回内容，请重试。`, {
            code: 'empty_chunk',
          });
        }
        summaries.push(summary);
      }
      report({ stage: 'merge', message: '正在把各段合并成完整知识板…', current: 0, total: 1 });
      const result = await callModel({
        llm,
        selection,
        messages: buildSynthesisMessages(summaries, title, { type, instructions }),
        maxTokens: boardMaxTokens,
        signal,
        sessionId,
        onText: (chars) => report({ stage: 'writing', chars }),
      });
      noteTruncated(result);
      finalText = pickText(result);
    }

    if (!finalText) {
      throw new AiGenerationError('DSH 模型没有返回可用内容，请稍后重试。', { code: 'empty_reply' });
    }

    const parsed = parseFinal(finalText, inferred);
    const board = parsed.board;
    if (!board) {
      const error = new AiGenerationError('DSH 返回的内容无法生成导图，请重试；也可以改用本地规则。', {
        code: 'unparseable_reply',
      });
      if (options.debugRaw) error.rawText = finalText;
      throw error;
    }

    const filteredWarnings = warnings.slice();
    if (splitInfo && splitInfo.truncated) {
      filteredWarnings.push(
        `内容较长，只分析了前约 ${splitInfo.usedChars.toLocaleString()} 字（共 ${splitInfo.totalChunks} 段，最多分析 ${chunkLimit} 段）。`
      );
      warningCodes.push('truncated');
    }
    if (parsed.fellBack) {
      filteredWarnings.push('模型没有完整保留输入中的并列关系，已回退到本地识别出的结构。');
      warningCodes.push('fallback_inferred');
    }
    if (countBoardNodes(board) >= MAX_BOARD_NODES || board.blocks.length >= MAX_BOARD_BLOCKS) {
      warnings.push('导图已达到节点或模块上限，可能有内容被截断。');
      warningCodes.push('board_limit');
    }
    if (hasDetailAtLimit(board)) {
      warnings.push('有节点的 detail 已达到约 6000 字上限。');
      warningCodes.push('detail_limit');
    }

    return {
      board,
      inferred,
      stats: {
        provider: selection.provider,
        model: selection.model,
        nodeCount: countBoardNodes(board),
        detailCount: countBoardDetails(board),
        blockCount: board.blocks.length,
        usedChunks: splitInfo ? splitInfo.chunks.length : 1,
        totalChunks: splitInfo ? splitInfo.totalChunks : 1,
        chunkLimit,
        usedChars: splitInfo ? splitInfo.usedChars : text.length,
        truncated: Boolean(splitInfo && splitInfo.truncated),
        inputChars: text.length,
      },
      warnings: filteredWarnings,
      warningCodes,
      ...(options.debugRaw ? { rawText: finalText } : {}),
    };
  } catch (error) {
    throw friendlyError(error, selection);
  }
}
