import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateBoardAI, AiGenerationError } from '../lib/ai.js';
import { createDocumentStore } from '../lib/store.js';

function fakeLlm(responses) {
  let index = 0;
  return {
    stream(options) {
      const response = responses[Math.min(index++, responses.length - 1)];
      return (async function* () {
        if (response && response.error) {
          yield { type: 'finish', reason: { kind: 'error', failure: { message: response.error, code: 'fake' } } };
          return;
        }
        if (response && response.text) yield { type: 'text-delta', text: response.text };
        if (response && response.reasoning) yield { type: 'reasoning-delta', text: response.reasoning };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
  };
}

const selection = { provider: 'deepseek-account', model: 'deepseek-flash' };

const boardJson = JSON.stringify({
  title: '测试主题',
  blocks: [
    {
      type: 'tree',
      root: {
        text: '中心',
        detail: '中心的详细说明',
        children: [{ text: '分支一', children: [] }, { text: '分支二', children: [] }],
      },
    },
  ],
});

test('AI 生成：使用 DSH 模型并解析 JSON', async () => {
  const result = await generateBoardAI({
    text: '中心：分支一，分支二',
    llm: fakeLlm([{ text: boardJson }]),
    selection,
  });
  assert.equal(result.board.title, '测试主题');
  assert.equal(result.board.blocks[0].root.text, '中心');
  assert.equal(result.stats.provider, 'deepseek-account');
  assert.equal(result.stats.model, 'deepseek-flash');
  assert.equal(result.stats.detailCount, 1);
});

test('AI 生成：模型只返回思考内容时也可解析', async () => {
  const result = await generateBoardAI({
    text: '一段没有明显结构的长文字，需要模型理解。',
    llm: fakeLlm([{ reasoning: boardJson }]),
    selection,
  });
  assert.equal(result.board.blocks[0].root.text, '中心');
});

test('AI 生成：长文分段并合并', async () => {
  const longText = Array.from({ length: 18000 }, (_, index) => '第 ' + index + ' 段内容，包含一些关键事实。').join('\n');
  const chunkSummary = '# 片段\n## 要点\n- 关键事实';
  const chunkLlm = {
    stream(options) {
      const isChunk = /长文档分析助手/.test(String(options.system || ''));
      return (async function* () {
        yield { type: 'text-delta', text: isChunk ? chunkSummary : boardJson };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
  };
  const result = await generateBoardAI({ text: longText, llm: chunkLlm, selection });
  assert.equal(result.stats.totalChunks > 1, true);
  assert.equal(result.board.title, '测试主题');
  assert.ok(result.warningCodes.includes('truncated'));
  assert.ok(result.warningCodes.includes('chunked_compressed'));
});

test('AI 生成：上下文足够时整篇分析长文，不分段', async () => {
  const longText = '这是一段用于验证整篇分析的长文本。'.repeat(4000);
  const llm = {
    ...fakeLlm([{ text: boardJson }]),
    resolveModelInfo: async () => ({
      defaultMaxTokens: 256000,
      context: { contextWindow: 1000000 },
    }),
  };
  let calls = 0;
  const originalStream = llm.stream;
  llm.stream = (options) => {
    calls++;
    return originalStream(options);
  };
  const result = await generateBoardAI({ text: longText, llm, selection });
  assert.equal(calls, 1);
  assert.equal(result.stats.totalChunks, 1);
  assert.equal(result.stats.usedChunks, 1);
  assert.equal(result.board.title, '测试主题');
});

test('AI 生成：未保留并列关系时给出回退警告', async () => {
  const result = await generateBoardAI({
    text: '中心：A，B',
    llm: fakeLlm([{ text: boardJson }]),
    selection,
  });
  assert.ok(result.warningCodes.includes('fallback_inferred'));
  assert.ok(result.warnings.some((warning) => /并列关系/.test(warning)));
  assert.deepEqual(
    result.board.blocks[0].root.children.map((child) => child.text),
    ['A', 'B']
  );
  assert.equal(result.board.blocks[0].root.detail, '中心的详细说明');
});

test('AI 生成：缺少模型时给出提示', async () => {
  await assert.rejects(
    () => generateBoardAI({ text: '内容', llm: fakeLlm([{ text: boardJson }]), selection: null }),
    (error) => error instanceof AiGenerationError && error.code === 'no_model'
  );
});

test('AI 生成：模型错误转成可读信息', async () => {
  await assert.rejects(
    () => generateBoardAI({ text: '内容', llm: fakeLlm([{ error: 'provider is down' }]), selection }),
    (error) => error instanceof AiGenerationError && /provider is down/.test(error.message)
  );
});

test('AI 生成：无法解析的回复给出提示', async () => {
  await assert.rejects(
    () => generateBoardAI({ text: '内容', llm: fakeLlm([{ text: '完全不是结构化的内容' }]), selection }),
    (error) => error instanceof AiGenerationError && error.code === 'unparseable_reply'
  );
});

test('AI 生成：模型输出达到上限时给出警告', async () => {
  const llm = {
    stream() {
      return (async function* () {
        yield { type: 'text-delta', text: boardJson };
        yield { type: 'finish', reason: { kind: 'max-tokens' } };
      })();
    },
  };
  const result = await generateBoardAI({ text: '中心：分支一，分支二', llm, selection });
  assert.ok(result.warningCodes.includes('output_truncated'));
  assert.equal(result.board.blocks[0].root.text, '中心');
});

test('本地历史：保存、列出、读取、删除', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mindmap-store-'));
  try {
    const store = createDocumentStore({ directory });
    const saved = await store.save({
      title: '测试图',
      sourceText: '中心：A，B',
      source: { kind: 'text', name: '粘贴文字' },
      board: {
        title: '测试图',
        blocks: [
        {
          type: 'tree',
          title: '测试图',
          root: { text: '中心', detail: '中心的详细说明', children: [{ text: 'A', children: [] }] },
        },
      ],
      },
    });
    assert.equal(saved.title, '测试图');
    assert.equal(saved.nodeCount, 2);
    assert.equal(saved.detailCount, 1);

    const list = await store.list();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, saved.id);

    const loaded = await store.get(saved.id);
    assert.equal(loaded.board.blocks[0].root.text, '中心');
    assert.equal(loaded.sourceText, '中心：A，B');

    const updated = await store.save({
      id: saved.id,
      title: '更新后的图',
      sourceText: '中心：C',
      board: { title: '更新后的图', blocks: [{ type: 'card', items: ['要点'] }] },
    });
    assert.equal(updated.title, '更新后的图');
    assert.equal((await store.list()).length, 1);

    await store.remove(saved.id);
    assert.equal((await store.list()).length, 0);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('本地历史：拒绝无效导图', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mindmap-store-'));
  try {
    const store = createDocumentStore({ directory });
    await assert.rejects(() => store.save({ board: { blocks: [] } }), /导图数据无效/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
