import test from 'node:test';
import assert from 'node:assert/strict';
import { generateBoardAI } from '../lib/ai.js';

const selection = { provider: 'deepseek-account', model: 'deepseek-flash' };
const filler = '这是用于填充章节内容的说明文字，包含定义、步骤和注意事项。'.repeat(100);
const sectionText = [
  '# 第 1 章 基础',
  '## 1.1 概念',
  filler,
  '## 1.2 步骤',
  filler,
  '# 第 2 章 进阶',
  '## 2.1 方法',
  filler,
  '## 2.2 对比',
  filler,
  '# 第 3 章 应用',
  '## 3.1 案例',
  filler,
  '## 3.2 注意',
  filler,
].join('\n');

function fragmentLlm({ failChapters = [] } = {}) {
  return {
    stream(options) {
      const user = (options.messages || [])
        .filter((message) => message.role === 'user')
        .map((message) => (message.content || []).map((part) => part.text || '').join('\n'))
        .join('\n');
      const titleMatch = /章节标题：([^\n]+)/.exec(user);
      const chapterTitle = titleMatch ? titleMatch[1].trim() : '章节';
      return (async function* () {
        if (failChapters.includes(chapterTitle)) {
          yield {
            type: 'finish',
            reason: { kind: 'error', failure: { message: 'DeepSeek Messages transport failed', code: 'TRANSPORT' } },
          };
          return;
        }
        const lines = user.split('\n');
        const checklistStart = lines.indexOf('【必须覆盖的标题清单】');
        const bodyStart = lines.indexOf('【片段正文】');
        const headings = [];
        if (checklistStart >= 0 && bodyStart > checklistStart) {
          for (let index = checklistStart + 1; index < bodyStart; index++) {
            const match = /^(#{1,6})\s+(.+)$/.exec(lines[index]);
            if (match) headings.push({ level: match[1].length, title: match[2].trim() });
          }
        }
        const root = { text: chapterTitle, detail: '章节总述', children: [] };
        const stack = [{ level: 1, node: root }];
        for (const heading of headings) {
          if (heading.title === chapterTitle) continue;
          while (stack.length > 1 && stack[stack.length - 1].level >= heading.level) stack.pop();
          const node = { text: heading.title, detail: '加工说明：' + heading.title, children: [] };
          stack[stack.length - 1].node.children.push(node);
          stack.push({ level: heading.level, node });
        }
        const board = {
          title: chapterTitle,
          blocks: [{ type: 'tree', title: chapterTitle, root }],
        };
        yield { type: 'text-delta', text: JSON.stringify(board) };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
  };
}

test('长文按章节分段提取，并合并为一张导图', async () => {
  const result = await generateBoardAI({
    text: sectionText,
    title: '测试文档',
    llm: fragmentLlm(),
    selection,
  });
  assert.equal(result.stats.mode, 'sections');
  assert.equal(result.stats.usedChunks, 3);
  assert.equal(result.stats.totalChunks, 3);
  assert.ok(result.warningCodes.includes('sectioned'));
  const root = result.board.blocks[0].root;
  assert.equal(root.text, '测试文档');
  assert.equal(root.children.length, 3);
  assert.equal(root.children[0].text, '第 1 章 基础');
  assert.equal(root.children[0].children.length, 2);
  assert.match(root.children[0].children[0].detail, /加工说明/);
  assert.equal(root.children[0].children[0].text, '1.1 概念');
});

test('某个章节连续失败时用原文保留该章并给出警告', async () => {
  const result = await generateBoardAI({
    text: sectionText,
    title: '测试文档',
    llm: fragmentLlm({ failChapters: ['第 2 章 进阶'] }),
    selection,
  });
  assert.ok(result.warningCodes.includes('chunk_fallback'));
  assert.equal(result.stats.fallbackChunks, 1);
  const root = result.board.blocks[0].root;
  assert.equal(root.children.length, 3);
  const chapter = root.children.find((item) => item.text === '第 2 章 进阶');
  assert.ok(chapter);
  assert.match(chapter.detail, /模型未完成/);
  assert.equal(chapter.children.length, 2);
});
