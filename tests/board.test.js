import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateBoardLocal,
  parseBoardFromAI,
  parseLocalBoard,
  sanitizeBoard,
  splitTextForAI,
  buildBoardMessages,
  countBoardDetails,
  countBoardNodes,
  MAX_BOARD_NODES,
} from '../lib/board.js';

test('本地生成：短并列句得到中心主题和同级子节点', () => {
  const result = generateBoardLocal('电脑：硬件，软件；');
  assert.equal(result.board.blocks.length, 1);
  const block = result.board.blocks[0];
  assert.equal(block.type, 'tree');
  assert.equal(block.root.text, '电脑');
  assert.deepEqual(block.root.children.map((child) => child.text), ['硬件', '软件']);
});

test('本地生成：Markdown 大纲保留层级', () => {
  const board = parseLocalBoard(['# 中心主题', '## 分支 A', '- 二级 1', '  - 三级 1', '- 二级 2', '## 分支 B'].join('\n'));
  assert.equal(board.blocks.length, 1);
  const root = board.blocks[0].root;
  assert.equal(root.text, '中心主题');
  assert.equal(root.children.length, 2);
  assert.equal(root.children[0].children.length, 2);
  assert.equal(root.children[0].children[0].children[0].text, '三级 1');
});

test('本地生成：多个 H1 拆成多张图', () => {
  const board = parseLocalBoard(['# 第一部分', '## A', '- a', '# 第二部分', '## B', '- b'].join('\n'));
  assert.equal(board.blocks.length, 2);
  assert.equal(board.blocks[0].root.text, '第一部分');
  assert.equal(board.blocks[1].root.text, '第二部分');
});

test('本地生成：空输入给出明确错误', () => {
  const result = generateBoardLocal('   \n  ');
  assert.equal(result.board, null);
  assert.match(result.error, /没有识别/);
});

test('AI JSON：多余括号可修复并清洗', () => {
  const text =
    '{"title":"总主题","blocks":[{"type":"tree","root":{"text":"中心","children":[{"text":"分支","children":[]}]}}]}';
  const broken = text.slice(0, -1) + ']}';
  const board = parseBoardFromAI(broken);
  assert.equal(board.title, '总主题');
  assert.equal(board.blocks[0].root.text, '中心');
  assert.equal(board.blocks[0].root.children[0].text, '分支');
});

test('AI 返回 Markdown 大纲时回退成树状图', () => {
  const board = parseBoardFromAI('# 产品规划\n## 目标\n- 增长\n## 里程碑\n- 发布');
  assert.equal(board.blocks[0].type, 'tree');
  assert.equal(board.blocks[0].root.text, '产品规划');
  assert.deepEqual(board.blocks[0].root.children.map((child) => child.text), ['目标', '里程碑']);
});

test('AI 返回纯缩进大纲时回退成树状图', () => {
  const board = parseBoardFromAI('主题\n分支一\n  子项\n分支二');
  assert.equal(board.blocks[0].root.text, '主题');
  assert.deepEqual(board.blocks[0].root.children.map((child) => child.text), ['分支一', '分支二']);
  assert.equal(board.blocks[0].root.children[0].children[0].text, '子项');
});

test('AI JSON：保留节点 detail 并清理 Markdown', () => {
  const board = parseBoardFromAI(
    JSON.stringify({
      title: '详情',
      blocks: [
        {
          type: 'tree',
          root: {
            text: '根',
            detail: '**根的**详细说明\n\n第二段',
            children: [{ text: '子', detail: '子的说明', children: [] }],
          },
        },
      ],
    })
  );
  assert.equal(board.blocks[0].root.detail, '根的详细说明\n\n第二段');
  assert.equal(board.blocks[0].root.children[0].detail, '子的说明');
  assert.equal(countBoardDetails(board), 2);
});

test('AI JSON：流程、关系和卡片的 detail 也会保留', () => {
  const board = parseBoardFromAI(
    JSON.stringify({
      title: '详情',
      blocks: [
        { type: 'chain', nodes: [{ text: 'A', detail: 'A 的说明' }] },
        { type: 'network', nodes: [{ id: 'a', text: '甲', detail: '甲的说明' }], edges: [] },
        { type: 'card', items: [{ text: '要点', detail: '要点的说明' }] },
      ],
    })
  );
  assert.equal(board.blocks[0].nodes[0].detail, 'A 的说明');
  assert.equal(board.blocks[1].nodes[0].detail, '甲的说明');
  assert.equal(board.blocks[2].items[0].detail, '要点的说明');
  assert.equal(countBoardDetails(board), 3);
});

test('生成提示要求节点保留 detail', () => {
  const messages = buildBoardMessages('一段内容', null);
  assert.match(messages[0].content, /detail/);
  assert.match(messages[1].content, /知识树/);
});

test('AI JSON：节点数量和模块数受控', () => {
  const children = Array.from({ length: 200 }, (_, index) => ({ text: '节点 ' + index, children: [] }));
  const raw = {
    title: '大图',
    blocks: [{ type: 'tree', root: { text: '根', children } }],
  };
  const board = sanitizeBoard(raw);
  assert.ok(countBoardNodes(board) <= MAX_BOARD_NODES);
  assert.ok(board.blocks.length <= 8);
});

test('network 关系保留合法连线', () => {
  const board = parseBoardFromAI(
    JSON.stringify({
      title: '关系',
      blocks: [
        {
          type: 'network',
          nodes: [
            { id: 'a', text: '甲' },
            { id: 'b', text: '乙' },
            { id: 'c', text: '丙' },
          ],
          edges: [
            { from: 'a', to: 'b', label: '影响', directed: true },
            { from: 'a', to: 'x', label: '无效' },
          ],
        },
      ],
    })
  );
  assert.equal(board.blocks[0].type, 'network');
  assert.equal(board.blocks[0].edges.length, 1);
  assert.equal(board.blocks[0].edges[0].label, '影响');
});

test('长文切分保留完整段落并标记截断', () => {
  const lines = Array.from({ length: 100 }, (_, index) => '这是第 ' + index + ' 行内容');
  const text = lines.join('\n');
  const result = splitTextForAI(text, 100, 3);
  assert.equal(result.chunks.length, 3);
  assert.equal(result.truncated, true);
  for (const chunk of result.chunks) assert.ok(chunk.length <= 100);
});

test('生成提示包含结构偏好和额外要求', () => {
  const messages = buildBoardMessages('一些内容', null, {
    type: 'chain',
    instructions: '用英文输出，突出风险',
  });
  assert.match(messages[0].content, /知识结构化助手/);
  assert.match(messages[1].content, /chain/);
  assert.match(messages[1].content, /用英文输出/);
});
