/*
 * 墨图 · 大纲解析器
 * 把纯文本 / Markdown 大纲解析成一棵思维导图树。
 * 同时支持浏览器和 Node.js，便于单独测试。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Outline = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const HEADING_RE = /^[ \t]*(#{1,6})[ \t]+(.*?)(?:[ \t]+#+[ \t]*)?$/;
  const SYMBOL_BULLET_RE = /^([ \t]*)([-*+•])[ \t]+(.*)$/;
  const NUMBER_BULLET_RE = /^([ \t]*)(\d+)(?:[.)][ \t]+|[)）、][ \t]*)(.*)$/;
  const HORIZONTAL_RULE_RE = /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  const FENCE_RE = /^[ \t]*```/;
  const INDENT_WIDTH = 2;

  function indentDepth(whitespace) {
    let columns = 0;
    for (const character of whitespace) {
      columns += character === '\t' ? INDENT_WIDTH : 1;
    }
    return Math.floor(columns / INDENT_WIDTH);
  }

  function cleanInline(value) {
    let text = String(value);
    // 图片与链接：只保留可见文字
    text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
    text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    text = text.replace(/`([^`]+)`/g, '$1');
    text = text.replace(/~~([^~]+)~~/g, '$1');
    text = text.replace(/(\*\*|__)(.*?)\1/g, '$2');
    text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2');
    return text.replace(/\s+/g, ' ').trim();
  }

  function stripItemWrapping(value) {
    return String(value)
      .trim()
      .replace(/^[“”"'‘’《》【】\[\]（）()]+/, '')
      .replace(/[”"'‘’《》【】\[\]（）()]+$/, '')
      .trim();
  }

  /**
   * 识别非常简单的单行结构：“主题：A，B，C”。
   * 这是确定性的兜底，不代替 AI；作用是保证最基础的并列关系不会丢。
   */
  function inferSimpleOutline(source) {
    const text = String(source == null ? '' : source).replace(/\r\n?/g, '\n').trim();
    if (!text || text.includes('\n')) return null;

    // 已经是显式大纲或带缩进时，交给正常解析器
    if (/^(?:#{1,6}[ \t]+|[-*+•][ \t]+|\d+[.)、][ \t]*)/.test(text)) return null;
    if (/^[ \t]/.test(text)) return null;

    const cleaned = text.replace(/[。．.!！?？；;]+$/g, '').trim();
    if (cleaned.length > 80) return null;
    const colonIndex = cleaned.search(/[：:]/);
    if (colonIndex <= 0) return null;

    const topic = stripItemWrapping(
      cleaned.slice(0, colonIndex).replace(/[，,、；;]+$/g, '')
    );
    const rest = cleaned
      .slice(colonIndex + 1)
      .trim()
      .replace(/[。．.!！?？；;]+$/g, '');
    if (!topic || !rest) return null;

    const items = rest
      .split(/[，,、；;]+/)
      .map(function (item) {
        return stripItemWrapping(item).replace(/[。．.!！?？]+$/g, '');
      })
      .filter(Boolean);

    if (items.length < 2 || items.length > 8) return null;
    if (topic.length > 18) return null;
    if (items.some(function (item) { return item.length > 16; })) return null;
    if (items.some(function (item) { return /[。．.!！?？：:]/.test(item); })) return null;
    if (/^[\d\s.:/\\-]+$/.test(topic)) return null;

    return { topic: topic, items: items };
  }

  function simpleOutlineToMarkdown(inferred) {
    if (!inferred || !inferred.topic || !inferred.items || !inferred.items.length) return '';
    return (
      ['# ' + inferred.topic]
        .concat(inferred.items.map(function (item) { return '## ' + item; }))
        .join('\n') + '\n'
    );
  }

  /**
   * 修复模型常见的小型 JSON 结构错误：
   * 去掉多余的右括号/右方括号，并补齐被截断的结尾。
   * 对合法 JSON 不产生任何影响。
   */
  function repairJsonText(text) {
    const characters = Array.from(String(text || ''));
    const output = [];
    const stack = [];
    let inString = false;
    let escaped = false;

    for (const character of characters) {
      if (inString) {
        output.push(character);
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') {
        inString = true;
        output.push(character);
        continue;
      }
      if (character === '{') {
        stack.push('}');
        output.push(character);
        continue;
      }
      if (character === '[') {
        stack.push(']');
        output.push(character);
        continue;
      }
      if (character === '}' || character === ']') {
        if (stack.length && stack[stack.length - 1] === character) {
          stack.pop();
          output.push(character);
        }
        continue;
      }
      output.push(character);
    }

    while (stack.length) output.push(stack.pop());
    return output.join('');
  }

  function makeNode(text, depth, meta) {
    return {
      id: 'n' + (meta.id++),
      text: text,
      depth: depth,
      children: [],
      lineIndex: meta.lineIndex
    };
  }

  /**
   * @param {string} source
   * @returns {{root: object|null, nodes: number, maxDepth: number}}
   */
  function parseOutline(source) {
    const text = String(source == null ? '' : source).replace(/\r\n?/g, '\n');
    const stack = [];
    let rootNode = null;
    let count = 0;
    let maxDepth = 0;
    let seenHeading = false;
    let headingDepth = 0;
    let inFence = false;
    const meta = { id: 0 };

    const lines = text.split('\n');
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const rawLine = lines[lineIndex].replace(/[ \t]+$/, '');
      if (!rawLine.trim()) continue;
      if (FENCE_RE.test(rawLine)) {
        inFence = !inFence;
        continue;
      }
      if (inFence || HORIZONTAL_RULE_RE.test(rawLine)) continue;

      let kind = 'plain';
      let depthHint = 0;
      let headingLevel = 0;
      let content = '';
      let indent = 0;

      const headingMatch = rawLine.match(HEADING_RE);
      if (headingMatch) {
        kind = 'heading';
        headingLevel = headingMatch[1].length;
        content = cleanInline(headingMatch[2]);
      } else {
        const symbolMatch = rawLine.match(SYMBOL_BULLET_RE);
        const numberMatch = symbolMatch ? null : rawLine.match(NUMBER_BULLET_RE);
        if (symbolMatch || numberMatch) {
          kind = 'bullet';
          indent = indentDepth(symbolMatch ? symbolMatch[1] : numberMatch[1]);
          content = cleanInline(symbolMatch ? symbolMatch[3] : numberMatch[3]);
        } else {
          const plainMatch = rawLine.match(/^([ \t]*)(.*)$/);
          indent = indentDepth(plainMatch[1]);
          content = cleanInline(plainMatch[2]);
        }
      }

      if (!content) continue;

      if (kind === 'heading') {
        depthHint = headingLevel - 1;
      } else if (seenHeading) {
        depthHint = headingDepth + 1 + indent;
      } else {
        depthHint = 1 + indent;
      }

      // 第一行始终是中心主题
      if (!rootNode) {
        rootNode = makeNode(content, 0, { id: meta.id++, lineIndex });
        count = 1;
        maxDepth = 0;
        stack.push(rootNode);
        if (kind === 'heading') {
          seenHeading = true;
          headingDepth = headingLevel - 1;
        }
        continue;
      }

      if (kind === 'heading') {
        seenHeading = true;
        headingDepth = headingLevel - 1;
      }

      // 不能跳过层级：如果缺少父节点，就挂到当前最深的节点上
      const depth = Math.max(1, Math.min(depthHint, stack.length));
      const parent = stack[depth - 1];
      const node = makeNode(content, depth, { id: meta.id++, lineIndex });
      parent.children.push(node);
      count++;
      maxDepth = Math.max(maxDepth, depth);

      stack.length = depth;
      stack.push(node);
    }

    return { root: rootNode, nodes: count, maxDepth: maxDepth };
  }

  function walk(node, visit, depth) {
    if (!node) return;
    visit(node, depth);
    for (const child of node.children) walk(child, visit, depth + 1);
  }

  function countNodes(root) {
    let total = 0;
    walk(root, function () { total++; }, 0);
    return total;
  }

  function maxDepth(root) {
    let deepest = 0;
    walk(root, function (_node, depth) { deepest = Math.max(deepest, depth); }, 0);
    return deepest;
  }

  /**
   * 把当前思维导图导出为 Markdown 大纲。
   * 中心主题用 #，一级分支用 ##，更深层用缩进的 - 列表。
   */
  function toMarkdown(root) {
    if (!root) return '';
    const lines = ['# ' + root.text];

    function emitBullets(node, childDepth) {
      for (const child of node.children) {
        lines.push('  '.repeat(childDepth - 2) + '- ' + child.text);
        emitBullets(child, childDepth + 1);
      }
    }

    for (const branch of root.children) {
      lines.push('', '## ' + branch.text);
      emitBullets(branch, 2);
    }

    return lines.join('\n') + '\n';
  }

  return {
    parseOutline: parseOutline,
    toMarkdown: toMarkdown,
    countNodes: countNodes,
    maxDepth: maxDepth,
    cleanInline: cleanInline,
    inferSimpleOutline: inferSimpleOutline,
    simpleOutlineToMarkdown: simpleOutlineToMarkdown,
    repairJsonText: repairJsonText
  };
});
