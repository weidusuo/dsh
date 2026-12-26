import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Outline = require('./outline.cjs');

export const MAX_BOARD_NODES = 400;
export const MAX_BOARD_BLOCKS = 12;
export const MAX_DETAIL_CHARS = 6000;
export const DIRECT_AI_LIMIT = 42000;
export const AI_CHUNK_SIZE = 30000;
export const AI_MAX_CHUNKS = 11;

const BOARD_STRUCTURE_RULES = [
  '结构判断规则（必须遵守）：',
  '1. 冒号“：”前是主题，冒号后的内容属于这个主题。',
  '2. 逗号、顿号、分号分隔的并列项默认处于同一级，是兄弟节点，绝不能把后一个并列项放到前一个并列项下面。',
  '3. “和、与、及、以及”连接的同类词，也按并列关系处理。',
  '4. 只有原文明确表达包含、组成、分为、属于、流程先后、因果或依赖时，才建立父子或连接关系。不要为了显得有层次而强行嵌套。',
  '5. 每个节点的 detail 只写与这个节点直接相关的内容；不要把整份文档的摘要放在根节点，也不要把子节点的细节提到父节点。',
  '6. 保留关键事实、数字、专有名词和结论，可以加工、改写、合并重复内容，但不要编造原文没有的内容。',
  '7. 示例：输入“电脑：硬件，软件；”时，必须得到中心主题“电脑”，以及同级的“硬件”“软件”两个子节点，不能把“软件”放到“硬件”下面。',
  '8. 如果原文有章节、标题或编号，按标题层级建立父子关系；同一章下的各小节是兄弟节点，不能合并成一个节点。',
].join('\n');

const BOARD_OUTPUT_RULES = [
  '你是“墨图”的知识结构化助手。请把用户的文字或文档内容整理成清晰、可逐层展开的知识树。',
  '只输出一个合法 JSON 对象，不要输出解释、Markdown 或代码块。',
  'JSON 必须完整合法：字符串使用双引号，括号和方括号成对，数组元素之间用逗号分隔，不要多写或少写括号。',
  'JSON 结构如下：',
  '{"title":"总主题","blocks":[',
  '  {"type":"tree","title":"模块标题","root":{"text":"中心主题","detail":"中心主题的详细描述","children":[{"text":"分支","detail":"分支的详细描述","children":[]}]}},',
  '  {"type":"chain","title":"流程标题","nodes":[{"text":"步骤一","detail":"步骤一的详细说明"},{"text":"步骤二","detail":"步骤二的详细说明"}]},',
  '  {"type":"network","title":"关系标题","nodes":[{"id":"n1","text":"核心概念","detail":"核心概念的详细说明"},{"id":"n2","text":"相关概念","detail":"相关概念的详细说明"}],"edges":[{"from":"n1","to":"n2","label":"影响","directed":true}]},',
  '  {"type":"card","title":"独立知识点","items":[{"text":"要点一","detail":"要点一的详细说明"},{"text":"要点二","detail":"要点二的详细说明"}]}',
  ']}',
  '每个节点的写法：',
  '- text 是简洁的标题，建议 2 到 18 个汉字，只用于在导图上显示。',
  '- detail 是这个节点知识点的加工说明：用清晰、简洁的语言解释定义、原理、步骤、公式、对比、例子、原因、结论和易错点。保留原意和关键事实，但不要逐字抄写原文；detail 只写与这个节点直接相关的内容。',
  '- 可以改写、合并重复内容，但原文的知识点、公式、步骤、对比、例子和易错点不能少；不要编造原文没有的内容。',
  '- detail 使用纯文本，不要 Markdown 标记、不要 HTML、不要代码块。',
  '- detail 要具体、自包含，能让读者不看原文就理解这个知识点；不要只写一句空泛的概括。',
  '- 如果原文对这个节点没有更多可说的，detail 可以为空字符串。',
  '- 如果某个节点的 detail 会超过约 1200 字，请把它拆成多个子节点，把知识点分到子节点中；单个节点最多保留约 6000 字作为安全上限，不要在一个节点里塞入整章。',
  '结构类型的含义与选择：',
  '- "tree"：分类、组成、总分、层级关系。root 是中心主题，children 是子节点。',
  '- "chain"：步骤、流程、时间顺序、因果链。nodes 按从头到尾的顺序排列。',
  '- "network"：并列概念之间的多向关系、依赖、影响、关联。nodes 的第一个节点作为视觉中心；edges 用 label 说明关系，有方向时把 directed 设为 true。',
  '- "card"：独立于其他内容之外的知识点、术语解释、提醒、引用或补充说明。card 不需要连线，也不要强行放进其他结构。',
  '- 内容较多或需要逐层展开时，优先使用 tree；chain、network、card 只用于少量、确实适合的内容。一个 network 建议不超过 30 个节点。',
  '拆分成多张图：',
  '- 内容明显包含多个独立主题时，可以拆成多个 tree / chain / network / card；每个块通常只解决一个主题。',
  '- 一份文档的不同章节、不同分析角度可以拆成多个块，但不要为了数量而拆分。',
  '- 简单的短输入通常只需要一个 tree。',
  '限制与质量要求：',
  '- blocks 为 1 到 12 个；全部节点（含卡片要点）合计不超过 400 个；tree 深度不超过 6。',
  '- 如果原文有章节、标题或编号结构，必须覆盖这些标题：每个一级标题、二级标题、三级标题至少对应一个节点，不能把一整章压缩成一个节点。',
  '- 每个标题下按原文的并列或包含关系放具体知识点；一个节点只写一个明确的知识点，内容多就拆成子节点。',
  '- 如果标题很多（例如超过 50 个），优先保证所有标题都有节点；可以精简 detail 的措辞，但不能省略标题或知识点。',
  '- 不要逐字复制原文；用自己的话加工，但原文的知识点、公式、步骤、对比、例子和易错点一个都不能少。',
  '- 不得为了压缩输出而丢弃原文的关键内容。原文较长时，把内容合理地分配到各个节点的 detail 中；不要只给一个概括性的总览。',
  '- 输出要控制长度并保证 JSON 完整：优先保证结构和知识点完整，detail 简洁准确；不要为了写长 detail 导致 JSON 被截断。',
  '- 不要重复相同的内容；不要让无关的概念强行产生连线。',
  '- network 的 from/to 必须引用本块 nodes 中的 id；每个节点都需要一个 id。',
  '- chain 的 nodes 和 tree 的节点不需要 id。',
  '- 使用与用户输入相同的语言。',
  '- 如果原文已经是一份清晰的结构，保留原结构的基础上润色和补充 detail；原文的标题层级就是导图的结构依据，不要无谓重排或合并标题。',
  BOARD_STRUCTURE_RULES,
  '- 如果输入是“电脑：硬件，软件”，只输出一个 tree 块，root 为电脑，两个 children 为硬件、软件；如果原文在软件下继续列出微信、QQ，则它们是软件的子节点，每个节点的 detail 写原文中对应的详细说明。',
].join('\n');

const CHUNK_SYSTEM_PROMPT = [
  '你是长文档分析助手。请把所给片段整理成一份详细的结构化大纲，供后续合并成可逐层展开的知识树。',
  '只输出 Markdown 大纲，不要解释、不要开场白、不要代码块。',
  '格式：第一行使用“# 片段主题”；一级要点使用“##”；细节使用“- ”，每向下一层缩进两个空格。',
  '用自己的话加工原文，保留原文的知识点、定义、事实、数字、例子、原因、结论和注意事项；不要逐字抄写原文，也不要只写关键词。',
  '尽量保留原文的层级和并列关系。最多 36 个节点，层级不超过 5 层。使用与原文相同的语言。',
  BOARD_STRUCTURE_RULES,
].join('\n');

const SYNTHESIS_SYSTEM_PROMPT = [
  BOARD_OUTPUT_RULES,
  '补充任务：你收到的不是原始文档，而是同一份文档不同片段的大纲片段。',
  '请把这些片段合并成一张完整的知识树：合并重复内容，建立片段之间的逻辑联系，保留每个片段的知识点、关键事实、结论和细节。',
  '把片段中的详细内容放进对应节点的 detail，不要只保留标题；不要让根节点的 detail 变成整份文档的摘要。',
  '不要保留“片段 1”“第 2 部分”之类的临时标记；如内容自然分成多个主题，可以使用多个块或独立卡片。',
].join('\n');

const FRAGMENT_SYSTEM_PROMPT = [
  '你是“墨图”的知识提取助手。你收到的是文档的一个章节片段。',
  '只输出一个合法 JSON 对象，不要输出解释、Markdown 或代码块。',
  'JSON 结构如下：',
  '{"title":"章节标题","blocks":[{"type":"tree","title":"章节标题","root":{"text":"章节标题","detail":"章节总述","children":[{"text":"小节标题","detail":"该小节知识点的加工说明","children":[]}]}}]}',
  '必须覆盖片段中的每一个标题/小节：标题清单中的每个标题至少对应一个节点，不能合并或遗漏。',
  '每个节点的 detail 要用自己的话加工原文：解释定义、原理、步骤、公式、对比、例子、易错点；保留原意和关键事实，但不要逐字抄写，不要整段贴原文。',
  'detail 通常 50 到 400 字；内容多就拆成子节点，不要在一个节点里塞入整章。',
  '每个节点的 text 是简洁标题，建议 2 到 18 个字。',
  '使用与原文相同的语言；不要编造原文没有的内容。',
  '可以合并重复内容、精简措辞，但知识点、公式、步骤、对比、例子和易错点一个都不能少。',
  '只使用 tree 结构；不要输出 chain、network 或 card。',
  '输出必须完整合法；如果内容较多，优先保证标题和知识点完整，detail 保持简洁，避免 JSON 被截断。',
].join('\n');

const BLOCK_TYPE_ZH = {
  tree: '树状图',
  chain: '链式流程',
  network: '关系网络',
  card: '知识卡片',
};

export function normalizeAIOutline(text) {
  const firstHeading = /^[ \t]*#{1,6}[ \t]+/m.exec(text);
  return firstHeading ? text.slice(firstHeading.index) : text;
}

export function normalizeCompare(value) {
  return String(value || '')
    .replace(/[\s，,。.!！?？；;：:、（）()【】\[\]“”"'《》]/g, '')
    .toLowerCase();
}

export function countTreeNodes(node) {
  if (!node) return 0;
  let total = 1;
  for (const child of node.children || []) total += countTreeNodes(child);
  return total;
}

export function countBoardNodes(board) {
  if (!board || !Array.isArray(board.blocks)) return 0;
  let total = 0;
  for (const block of board.blocks) {
    if (block.type === 'tree') total += countTreeNodes(block.root);
    else if (block.type === 'card') total += (block.items || []).length;
    else total += (block.nodes || []).length;
  }
  return total;
}

export function countBoardDetails(board) {
  if (!board || !Array.isArray(board.blocks)) return 0;
  let total = 0;
  const visit = (node) => {
    if (!node) return;
    if (node.detail) total++;
    for (const child of node.children || []) visit(child);
  };
  for (const block of board.blocks) {
    if (block.type === 'tree') visit(block.root);
    else if (block.type === 'card') {
      for (const item of block.items || []) if (item.detail) total++;
    } else {
      for (const node of block.nodes || []) if (node.detail) total++;
    }
  }
  return total;
}

export function splitLocalSections(text) {
  const normalized = String(text || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  let inFence = false;
  let h1Count = 0;
  for (const line of lines) {
    if (/^[ \t]*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence && /^#[ \t]+\S/.test(line)) h1Count++;
  }
  if (h1Count < 2) return [normalized];

  const sections = [];
  let current = [];
  inFence = false;
  for (const line of lines) {
    if (/^[ \t]*```/.test(line)) {
      inFence = !inFence;
      current.push(line);
      continue;
    }
    if (!inFence && /^#[ \t]+\S/.test(line) && current.some((item) => item.trim())) {
      sections.push(current.join('\n'));
      current = [];
    }
    current.push(line);
  }
  if (current.some((item) => item.trim())) sections.push(current.join('\n'));
  return sections;
}

export function boardFromInferred(inferred) {
  if (!inferred) return null;
  const parsed = Outline.parseOutline(Outline.simpleOutlineToMarkdown(inferred));
  if (!parsed.root) return null;
  return {
    title: inferred.topic,
    blocks: [{ id: 'b1', type: 'tree', title: inferred.topic, root: parsed.root }],
  };
}

export function parseLocalBoard(text) {
  const inferred = Outline.inferSimpleOutline(text);
  if (inferred) return boardFromInferred(inferred);

  const sections = splitLocalSections(text);
  const blocks = [];
  for (const section of sections) {
    const parsed = Outline.parseOutline(section);
    if (!parsed.root) continue;
    blocks.push({
      id: 'local-' + (blocks.length + 1),
      type: 'tree',
      title: parsed.root.text,
      root: parsed.root,
    });
  }
  if (!blocks.length) return null;
  return { title: blocks.length === 1 ? blocks[0].root.text : '', blocks };
}

export function cleanBoardText(value, limit) {
  return Outline.cleanInline(String(value == null ? '' : value)).slice(0, limit || 120);
}

export function cleanBoardDetail(value, limit) {
  let text = String(value == null ? '' : value);
  text = text.replace(/\r\n?/g, '\n');
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  text = text.replace(/```[a-zA-Z0-9_-]*\s*/g, '');
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/(\*\*|__)(.*?)\1/g, '$2');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2');
  text = text.replace(/[ \t]+\n/g, '\n');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim().slice(0, limit || MAX_DETAIL_CHARS);
}

export function normalizeBoardType(value) {
  const type = String(value || '').toLowerCase().trim();
  if (['tree', 'mindmap', 'map', 'mind', 'hierarchy'].includes(type)) return 'tree';
  if (['chain', 'flow', 'sequence', 'process', 'timeline', 'steps'].includes(type)) return 'chain';
  if (['network', 'graph', 'relations', 'relation', 'conceptmap', 'web'].includes(type)) return 'network';
  if (['card', 'note', 'knowledge', 'cards'].includes(type)) return 'card';
  return '';
}

export function extractJsonCandidate(text) {
  let value = String(text || '').trim();
  value = value.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = value.search(/[\[{]/);
  const end = Math.max(value.lastIndexOf('}'), value.lastIndexOf(']'));
  if (start < 0 || end <= start) return '';
  const candidate = value.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1');
  return Outline.repairJsonText(candidate);
}

function sanitizeTreeNode(raw, depth, budget) {
  let source = raw;
  if (typeof source === 'string') source = { text: source };
  if (!source || typeof source !== 'object') return null;

  const text = cleanBoardText(
    source.text != null ? source.text : source.name != null ? source.name : source.label != null ? source.label : source.title,
    120
  );
  if (!text) return null;
  if (budget.total >= MAX_BOARD_NODES) return null;

  const detail = cleanBoardDetail(
    source.detail != null
      ? source.detail
      : source.description != null
        ? source.description
        : source.content != null
          ? source.content
          : source.summary
  );

  budget.total++;
  const node = { id: 'n' + ++budget.id, text, children: [] };
  if (detail) node.detail = detail;
  if (depth < 6 && Array.isArray(source.children)) {
    const limit = Math.min(source.children.length, 400);
    for (let index = 0; index < limit; index++) {
      if (budget.total >= MAX_BOARD_NODES) break;
      const child = sanitizeTreeNode(source.children[index], depth + 1, budget);
      if (child) node.children.push(child);
    }
  }
  return node;
}

function sanitizeSequence(rawNodes, budget) {
  if (!Array.isArray(rawNodes)) return [];
  const nodes = [];
  for (const rawNode of rawNodes.slice(0, 400)) {
    if (budget.total >= MAX_BOARD_NODES) break;
    let text = '';
    let detail = '';
    if (typeof rawNode === 'string') text = rawNode;
    else if (rawNode && typeof rawNode === 'object') {
      text = rawNode.text != null ? rawNode.text : rawNode.name != null ? rawNode.name : rawNode.label;
      detail = cleanBoardDetail(
        rawNode.detail != null
          ? rawNode.detail
          : rawNode.description != null
            ? rawNode.description
            : rawNode.content != null
              ? rawNode.content
              : rawNode.summary
      );
    }
    text = cleanBoardText(text, 120);
    if (!text) continue;
    budget.total++;
    const node = { id: 'n' + ++budget.id, text };
    if (detail) node.detail = detail;
    nodes.push(node);
  }
  return nodes;
}

function sanitizeNetwork(rawBlock, budget) {
  if (!Array.isArray(rawBlock.nodes)) return null;
  const nodes = [];
  const idMap = new Map();
  const textMap = new Map();

  for (const rawNode of rawBlock.nodes.slice(0, 400)) {
    if (budget.total >= MAX_BOARD_NODES) break;
    let text = '';
    let detail = '';
    let originalId = '';
    if (typeof rawNode === 'string') text = rawNode;
    else if (rawNode && typeof rawNode === 'object') {
      text = rawNode.text != null ? rawNode.text : rawNode.name != null ? rawNode.name : rawNode.label;
      detail = cleanBoardDetail(
        rawNode.detail != null
          ? rawNode.detail
          : rawNode.description != null
            ? rawNode.description
            : rawNode.content != null
              ? rawNode.content
              : rawNode.summary
      );
      if (rawNode.id != null) originalId = String(rawNode.id);
    }
    text = cleanBoardText(text, 120);
    if (!text) continue;
    budget.total++;
    const node = { id: 'n' + ++budget.id, text };
    if (detail) node.detail = detail;
    nodes.push(node);
    if (originalId) idMap.set(originalId, node.id);
    const key = normalizeCompare(text);
    if (key && !textMap.has(key)) textMap.set(key, node.id);
  }

  const edges = [];
  if (Array.isArray(rawBlock.edges)) {
    for (const rawEdge of rawBlock.edges.slice(0, 800)) {
      if (!rawEdge || typeof rawEdge !== 'object') continue;
      const rawFrom = rawEdge.from != null ? rawEdge.from : rawEdge.source != null ? rawEdge.source : rawEdge.start;
      const rawTo = rawEdge.to != null ? rawEdge.to : rawEdge.target != null ? rawEdge.target : rawEdge.end;
      const fromKey = rawFrom != null ? String(rawFrom) : '';
      const toKey = rawTo != null ? String(rawTo) : '';
      const from = idMap.get(fromKey) || textMap.get(normalizeCompare(fromKey));
      const to = idMap.get(toKey) || textMap.get(normalizeCompare(toKey));
      if (!from || !to || from === to) continue;
      edges.push({
        from,
        to,
        label: cleanBoardText(rawEdge.label != null ? rawEdge.label : rawEdge.relation, 40),
        directed: rawEdge.directed === true || rawEdge.directed === 'true',
      });
    }
  }
  if (!nodes.length) return null;
  return { nodes, edges };
}

function sanitizeCardItems(rawBlock, budget) {
  let rawItems = rawBlock.items != null ? rawBlock.items : rawBlock.points;
  if (rawItems == null && rawBlock.content != null) rawItems = rawBlock.content;
  if (typeof rawItems === 'string') rawItems = rawItems.split(/\n+/);
  if (!Array.isArray(rawItems)) return [];
  const items = [];
  for (const rawItem of rawItems.slice(0, 400)) {
    if (budget.total >= MAX_BOARD_NODES) break;
    let text = '';
    let detail = '';
    if (typeof rawItem === 'string') text = rawItem;
    else if (rawItem && typeof rawItem === 'object') {
      text = rawItem.text != null ? rawItem.text : rawItem.content != null ? rawItem.content : rawItem.name;
      detail = cleanBoardDetail(
        rawItem.detail != null
          ? rawItem.detail
          : rawItem.description != null
            ? rawItem.description
            : rawItem.summary
      );
    }
    text = cleanBoardText(text, 220);
    if (!text) continue;
    budget.total++;
    const item = { id: 'n' + ++budget.id, text };
    if (detail) item.detail = detail;
    items.push(item);
  }
  return items;
}

export function sanitizeBoard(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let rawBlocks = Array.isArray(raw) ? raw : Array.isArray(raw.blocks) ? raw.blocks : null;
  if (!rawBlocks && raw.type) rawBlocks = [raw];
  if (!rawBlocks) return null;
  if (raw.board && Array.isArray(raw.board.blocks)) rawBlocks = raw.board.blocks;
  if (!rawBlocks.length) return null;

  const budget = { total: 0, id: 0 };
  const blocks = [];
  for (const rawBlock of rawBlocks.slice(0, MAX_BOARD_BLOCKS)) {
    if (!rawBlock || typeof rawBlock !== 'object') continue;
    const type = normalizeBoardType(rawBlock.type);
    if (!type) continue;
    const title = cleanBoardText(rawBlock.title != null ? rawBlock.title : rawBlock.name, 80);
    let block = null;

    if (type === 'tree') {
      const root = sanitizeTreeNode(rawBlock.root || rawBlock.node || rawBlock.tree, 0, budget);
      if (root) block = { type: 'tree', title, root };
    } else if (type === 'chain') {
      const nodes = sanitizeSequence(rawBlock.nodes || rawBlock.steps || rawBlock.items, budget);
      if (nodes.length) block = { type: 'chain', title, nodes };
    } else if (type === 'network') {
      const network = sanitizeNetwork(rawBlock, budget);
      if (network) block = { type: 'network', title, nodes: network.nodes, edges: network.edges };
    } else if (type === 'card') {
      const items = sanitizeCardItems(rawBlock, budget);
      if (items.length) block = { type: 'card', title, items };
    }

    if (block) {
      block.id = 'b' + (blocks.length + 1);
      blocks.push(block);
    }
  }

  if (!blocks.length) return null;
  return {
    title: cleanBoardText(raw.title != null ? raw.title : raw.name, 100),
    blocks,
  };
}

function looksLikeOutline(text) {
  if (Outline.inferSimpleOutline(text)) return true;
  if (/^[ \t]*(?:#{1,6}[ \t]+|[-*+•][ \t]+|\d+[.)、][ \t]*)/m.test(text)) return true;
  return String(text || '')
    .split('\n')
    .filter((line) => line.trim()).length >= 2;
}

export function parseBoardFromAI(text) {
  const candidate = extractJsonCandidate(text);
  if (candidate) {
    try {
      const board = sanitizeBoard(JSON.parse(candidate));
      if (board) return board;
    } catch {
      // Fall through to the Markdown outline fallback.
    }
    const probe = normalizeAIOutline(String(text || '').trim());
    if (
      !Outline.inferSimpleOutline(probe) &&
      !/^[ \t]*(?:#{1,6}[ \t]+|[-*+•][ \t]+|\d+[.)、][ \t]*)/m.test(probe)
    ) {
      return null;
    }
  }

  const outlineSource = normalizeAIOutline(String(text || '').trim());
  if (!looksLikeOutline(outlineSource)) return null;
  const sections = splitLocalSections(outlineSource);
  const blocks = [];
  for (const section of sections) {
    const parsed = Outline.parseOutline(section);
    if (!parsed.root) continue;
    blocks.push({ id: 'b' + (blocks.length + 1), type: 'tree', title: '', root: parsed.root });
  }
  if (blocks.length) {
    return { title: blocks.length === 1 ? blocks[0].root.text : '', blocks };
  }
  return null;
}

export function boardPreservesInferred(board, inferred) {
  if (!board || !inferred) return true;
  const topic = normalizeCompare(inferred.topic);
  const items = inferred.items.map(normalizeCompare);
  return board.blocks.some((block) => {
    if (block.type !== 'tree') return false;
    const root = normalizeCompare(block.root.text);
    if (!root || !(root === topic || root.includes(topic) || topic.includes(root))) return false;
    const direct = block.root.children.map((child) => normalizeCompare(child.text));
    return items.every((item) =>
      direct.some((child) => child === item || child.includes(item) || item.includes(child))
    );
  });
}

export function splitTextForAI(text, chunkSize = AI_CHUNK_SIZE, maxChunks = AI_MAX_CHUNKS) {
  const normalized = String(text || '').replace(/\r\n?/g, '\n').trim();
  const lines = normalized.split('\n');
  const chunks = [];
  let current = '';
  let currentLength = 0;

  function flush() {
    if (current.trim()) chunks.push(current.trim());
    current = '';
    currentLength = 0;
  }

  for (const rawLine of lines) {
    const line = rawLine.replace(/[ \t]+$/, '');
    if (!line.trim()) {
      if (current) {
        current += '\n';
        currentLength += 1;
      }
      continue;
    }
    if (line.length > chunkSize) {
      flush();
      for (let index = 0; index < line.length; index += chunkSize) {
        chunks.push(line.slice(index, index + chunkSize));
      }
      continue;
    }
    const separator = current ? 1 : 0;
    if (current && currentLength + separator + line.length > chunkSize) flush();
    if (current) {
      current += '\n';
      currentLength += 1;
    }
    current += line;
    currentLength += line.length;
  }
  flush();

  const totalChunks = chunks.length;
  const selected = chunks.slice(0, Math.max(1, maxChunks));
  return {
    chunks: selected,
    truncated: totalChunks > maxChunks,
    totalChunks,
    usedChars: selected.reduce((sum, chunk) => sum + chunk.length, 0),
  };
}

function typePreferencePrompt(type) {
  if (!type || type === 'auto') return '';
  const label = BLOCK_TYPE_ZH[type];
  if (!label) return '';
  return `\n\n【结构偏好】请优先使用 "${type}"（${label}）结构；如果内容确实不适合，也可以使用其他结构，但请至少保留一个 ${type} 模块。`;
}

function instructionPrompt(instructions) {
  const value = String(instructions || '').trim();
  if (!value) return '';
  return `\n\n【额外要求】\n${value.slice(0, 1200)}`;
}

export function buildBoardMessages(input, inferred, options = {}) {
  let hint = '';
  if (inferred) {
    hint =
      '\n\n【已识别出的基础结构，请务必保留这些并列关系】\n' +
      Outline.simpleOutlineToMarkdown(inferred).trim() +
      '\n';
  }
  return [
    { role: 'system', content: BOARD_OUTPUT_RULES },
    {
      role: 'user',
      content:
        '请把下面的内容整理成知识树：\n\n' +
        input +
        hint +
        typePreferencePrompt(options.type) +
        instructionPrompt(options.instructions),
    },
  ];
}

export function buildChunkMessages(chunk, index, total, title, options = {}) {
  return [
    { role: 'system', content: CHUNK_SYSTEM_PROMPT },
    {
      role: 'user',
      content:
        '文档标题：' +
        title +
        '\n这是第 ' +
        (index + 1) +
        ' / ' +
        total +
        ' 个片段。\n\n' +
        chunk +
        instructionPrompt(options.instructions),
    },
  ];
}

export function buildSynthesisMessages(summaries, title, options = {}) {
  const sections = summaries.map((summary, index) => '===== 片段 ' + (index + 1) + ' =====\n' + summary);
  return [
    { role: 'system', content: SYNTHESIS_SYSTEM_PROMPT },
    {
      role: 'user',
      content:
        '文档标题：' +
        title +
        '\n\n下面是同一份文档各片段的大纲片段，请合并并按 JSON 结构输出最终知识树：\n\n' +
        sections.join('\n\n') +
        typePreferencePrompt(options.type) +
        instructionPrompt(options.instructions),
    },
  ];
}

function isCodeOnlyHeading(level, title) {
  if (level !== 1) return false;
  if (!title) return true;
  if (/^\$|^\(|^代码(?:\s|$)|^export\b|^import\b|^public\b|^private\b|^package\b|^class\b|^def\b|^#/.test(title)) {
    return true;
  }
  if (title.length > 20 && /[，。；]/.test(title)) return true;
  if (/[=;{}]/.test(title)) return true;
  return false;
}

/**
 * Extract Markdown headings that are likely real section titles. The source may
 * come from a DOCX with flattened code blocks, where shell comments such as
 * `# $HADOOP_HOME/...` look like level-1 headings. Those are filtered out.
 */
export function extractHeadingBlocks(text) {
  const normalized = String(text || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const headings = [];
  let fence = null;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const fenceMatch = /^\s*(```+|~~~+)/.exec(line);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1].slice(0, 3);
      else if (line.trim().startsWith(fence)) fence = null;
      continue;
    }
    if (fence) continue;
    const match = /^(#{1,6})[ \t]+(.*?)\s*$/.exec(line);
    if (!match) continue;
    const level = match[1].length;
    const title = match[2].replace(/[ \t]+#+[ \t]*$/, '').trim();
    if (!title) continue;
    if (isCodeOnlyHeading(level, title)) continue;
    headings.push({ index, level, title });
  }
  return headings;
}

/**
 * Split a long document at its real top-level headings. Each chunk keeps its
 * chapter text and the full heading checklist, so the model can cover every
 * section instead of compressing a chapter into one node.
 */
export function splitTextIntoSectionChunks(text, options = {}) {
  const maxChars = Math.max(4000, options.maxChars || 16000);
  const maxChunks = Math.max(1, options.maxChunks || 30);
  const normalized = String(text || '').replace(/\r\n?/g, '\n').trim();
  const lines = normalized.split('\n');
  const headings = extractHeadingBlocks(normalized);
  const top = headings.filter((heading) => heading.level === 1);
  if (top.length < 2) return null;

  const chunks = [];
  for (let index = 0; index < top.length; index++) {
    const start = index === 0 ? 0 : top[index].index;
    const end = index + 1 < top.length ? top[index + 1].index : lines.length;
    const chunkText = lines.slice(start, end).join('\n').trim();
    if (!chunkText) continue;
    const chunkHeadings = headings
      .filter((heading) => heading.index >= top[index].index && heading.index < end)
      .map((heading) => ({ level: heading.level, title: heading.title }));
    if (
      !chunkHeadings.length ||
      normalizeCompare(chunkHeadings[0].title) !== normalizeCompare(top[index].title)
    ) {
      chunkHeadings.unshift({ level: 1, title: top[index].title });
    }
    const chunkTitle = top[index].title;
    if (chunkText.length <= maxChars) {
      chunks.push({ title: chunkTitle, text: chunkText, headings: chunkHeadings });
    } else {
      const pieces = splitTextForAI(chunkText, maxChars, maxChunks);
      for (const piece of pieces.chunks) {
        chunks.push({ title: chunkTitle, text: piece, headings: chunkHeadings, partial: true });
      }
    }
  }
  if (!chunks.length) return null;
  return {
    chunks: chunks.slice(0, maxChunks),
    totalChunks: chunks.length,
    truncated: chunks.length > maxChunks,
    headingCount: headings.length,
    topLevelCount: top.length,
  };
}

function fallbackBody(lines) {
  return cleanBoardDetail(lines.join('\n'), 1200);
}

function buildFallbackChunkRoot(chunk) {
  const headings = extractHeadingBlocks(chunk.text);
  const lines = String(chunk.text || '').split('\n');
  const virtualRoot = { text: chunk.title || '片段', detail: '', children: [] };
  const stack = [{ level: 0, node: virtualRoot }];
  const firstHeadingIndex = headings.length ? headings[0].index : -1;
  const preamble = firstHeadingIndex > 0 ? fallbackBody(lines.slice(0, firstHeadingIndex)) : '';

  for (let index = 0; index < headings.length; index++) {
    const heading = headings[index];
    const nextIndex = index + 1 < headings.length ? headings[index + 1].index : lines.length;
    const body = fallbackBody(lines.slice(heading.index + 1, nextIndex));
    const node = { text: heading.title, detail: body, children: [] };
    while (stack.length > 1 && stack[stack.length - 1].level >= heading.level) stack.pop();
    stack[stack.length - 1].node.children.push(node);
    stack.push({ level: heading.level, node });
  }

  let root = virtualRoot;
  if (virtualRoot.children.length === 1) {
    root = virtualRoot.children[0];
    root.text = chunk.title || root.text;
  } else if (virtualRoot.children.length > 1) {
    root = virtualRoot;
    root.text = chunk.title || root.text;
  }
  if (preamble) {
    root.detail = [preamble, root.detail].filter(Boolean).join('\n\n');
  }
  return root;
}

export function buildFragmentMessages(chunk, title, index, total, options = {}) {
  const headings = Array.isArray(chunk.headings) ? chunk.headings : [];
  const checklist = headings.length
    ? headings
        .map((heading) => '#'.repeat(Math.max(1, Math.min(6, heading.level))) + ' ' + heading.title)
        .join('\n')
    : '（本片段没有标题，请按内容主题建立层级）';
  const maxNodes = Math.min(
    80,
    Math.max(headings.length + 8, Math.ceil(Math.max(1, headings.length) * 2.5))
  );
  const nodeHint = headings.length
    ? '本片段标题清单共 ' +
      headings.length +
      ' 个标题；输出至少要有 ' +
      headings.length +
      ' 个节点（根节点也计入），优先保证每个标题都有节点，建议总节点数控制在 ' +
      maxNodes +
      ' 个以内。'
    : '请按内容主题覆盖片段中的知识点，建议总节点数控制在 ' + maxNodes + ' 个以内。';
  return [
    { role: 'system', content: FRAGMENT_SYSTEM_PROMPT },
    {
      role: 'user',
      content:
        '文档标题：' +
        title +
        '\n这是第 ' +
        (index + 1) +
        ' / ' +
        total +
        ' 个章节片段。\n' +
        '章节标题：' +
        (chunk.title || '第 ' + (index + 1) + ' 部分') +
        '\n\n【必须覆盖的标题清单】\n' +
        checklist +
        '\n' +
        nodeHint +
        '\n\n【片段正文】\n' +
        chunk.text +
        instructionPrompt(options.instructions),
    },
  ];
}

function mergeSectionChildren(target, source) {
  if (!target || !source) return;
  if (!target.detail && source.detail) target.detail = source.detail;
  if (!Array.isArray(target.children)) target.children = [];
  for (const child of source.children || []) {
    const key = normalizeCompare(child.text);
    const existing = target.children.find((item) => normalizeCompare(item.text) === key);
    if (existing) mergeSectionChildren(existing, child);
    else target.children.push(child);
  }
}

function chunkRootFromFragment(fragment, chunkTitle) {
  const blocks = (fragment.board && fragment.board.blocks) || [];
  const treeBlocks = blocks.filter((block) => block.type === 'tree' && block.root);
  if (!treeBlocks.length) return null;
  const root = treeBlocks[0].root;
  root.text = chunkTitle || root.text;
  root.children = Array.isArray(root.children) ? root.children : [];
  for (let index = 1; index < treeBlocks.length; index++) {
    root.children.push(treeBlocks[index].root);
  }
  // The checklist includes the chapter heading itself. If the model repeated it
  // as a child, fold that child back into the chapter node.
  const rootKey = normalizeCompare(root.text);
  const kept = [];
  for (const child of root.children) {
    if (normalizeCompare(child.text) === rootKey) {
      if (!root.detail && child.detail) root.detail = child.detail;
      for (const grandchild of child.children || []) kept.push(grandchild);
    } else {
      kept.push(child);
    }
  }
  root.children = kept;
  return root;
}

export function assembleSectionBoard(fragments, title, headingCount) {
  let documentTitle = String(title || '').trim() || '文档';
  if (
    fragments &&
    fragments.length &&
    normalizeCompare(documentTitle) === normalizeCompare(fragments[0].chunk && fragments[0].chunk.title)
  ) {
    documentTitle = '文档';
  }
  const root = { text: documentTitle, detail: '', children: [] };
  const chapters = new Map();
  let fallbackCount = 0;

  for (const fragment of fragments || []) {
    const chunk = fragment.chunk || {};
    const chunkTitle = chunk.title || '第 ' + ((fragment.index || 0) + 1) + ' 部分';
    let chunkRoot = chunkRootFromFragment(fragment, chunkTitle);
    let usedFallback = Boolean(fragment.fallback);
    if (!chunkRoot) {
      chunkRoot = buildFallbackChunkRoot(chunk);
      usedFallback = true;
    }
    if (usedFallback) {
      fallbackCount += 1;
      chunkRoot.detail = ['模型未完成本片段加工，以下为原文摘录。', chunkRoot.detail]
        .filter(Boolean)
        .join('\n\n');
      chunkRoot.text = chunkTitle;
    }
    const key = normalizeCompare(chunkTitle);
    if (chapters.has(key)) mergeSectionChildren(chapters.get(key), chunkRoot);
    else {
      chapters.set(key, chunkRoot);
      root.children.push(chunkRoot);
    }
  }

  const nodeCount = countTreeNodes(root);
  root.detail =
    '共 ' +
    root.children.length +
    ' 个章节、' +
    (headingCount || 0) +
    ' 个标题、' +
    nodeCount +
    ' 个节点。';
  return {
    board: {
      title: documentTitle,
      blocks: [{ type: 'tree', title: documentTitle, root }],
    },
    fallbackCount,
  };
}

export function generateBoardLocal(text) {
  const raw = parseLocalBoard(text);
  if (!raw) {
    return {
      board: null,
      inferred: null,
      error: '没有识别出可用的结构。请使用 # 标题、- 列表、缩进，或“主题：A，B”这样的短句。',
    };
  }
  const inferred = Outline.inferSimpleOutline(text);
  const before = countBoardNodes(raw);
  const board = sanitizeBoard(raw);
  if (!board) {
    return {
      board: null,
      inferred,
      error: '没有识别出可用的结构，请检查输入格式。',
    };
  }
  return {
    board,
    inferred,
    nodeCount: countBoardNodes(board),
    truncated: before > MAX_BOARD_NODES,
  };
}

export function preferredType(value) {
  const type = String(value || 'auto').toLowerCase();
  return ['tree', 'chain', 'network', 'card'].includes(type) ? type : 'auto';
}

export {
  Outline,
  BOARD_OUTPUT_RULES,
  CHUNK_SYSTEM_PROMPT,
  SYNTHESIS_SYSTEM_PROMPT,
  FRAGMENT_SYSTEM_PROMPT,
};
