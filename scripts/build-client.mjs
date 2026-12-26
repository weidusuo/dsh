import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(here, '..');
const workspaceDir = path.resolve(pluginDir, '..');
const appPath = path.join(workspaceDir, 'public', 'app.js');
let appSource;
try {
  appSource = (await fs.readFile(appPath, 'utf8')).replace(/\r\n?/g, '\n');
} catch {
  console.error('未找到 ' + appPath + '：重新生成 client.js 需要上级工作区的 public/app.js（本仓库只带已构建的 client.js 和 client-ui.js）。');
  process.exit(1);
}
const uiSource = (await fs.readFile(path.join(pluginDir, 'client-ui.js'), 'utf8')).replace(/\r\n?/g, '\n');

function extractBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) throw new Error('Extraction start not found: ' + startMarker);
  const end = text.indexOf(endMarker, start + startMarker.length);
  if (end < 0) throw new Error('Extraction end not found: ' + endMarker);
  return text.slice(start, end).trimEnd();
}

const nodeStyles = extractBetween(appSource, 'const NODE_STYLES = {', 'const dom = {};');
const blockLabels = '';
const helpers = extractBetween(appSource, 'function clamp(', 'function showToast(');
const counters = extractBetween(appSource, 'function countTreeNodes(', 'function splitLocalSections(');
let renderer = extractBetween(appSource, 'function styleForDepth(', 'function renderBoard(');

const checks = [
  ['NODE_STYLES', /const NODE_STYLES = \{/],
  ['BOARD_LAYOUT', /const BOARD_LAYOUT = \{/],
  ['BLOCK_TYPE_LABELS', /const BLOCK_TYPE_LABELS = \{/],
  ['clamp', /function clamp\(/],
  ['createSvgElement', /function createSvgElement\(/],
  ['countBoardNodes', /function countBoardNodes\(/],
  ['styleForDepth', /function styleForDepth\(/],
  ['drawBlock', /function drawBlock\(/],
];
const combined = [nodeStyles, blockLabels, helpers, counters, renderer].join('\n\n');
for (const [name, pattern] of checks) {
  if (!pattern.test(combined)) {
    throw new Error('Extraction check failed: ' + name);
  }
}

const replacements = [
  ["if (block.type === 'chain') return '流程';", 'if (block.type === \'chain\') return state.labels.defaultChain;'],
  ["if (block.type === 'network') return '关系网络';", 'if (block.type === \'network\') return state.labels.defaultNetwork;'],
  ["return '知识卡片';", 'return state.labels.defaultCard;'],
  ["(config.collapsed ? '（已折叠）' : '')", '(config.collapsed ? state.labels.collapsedSuffix : \'\')'],
  ["(config.collapsed ? '展开分支：' : '折叠分支：')", '(config.collapsed ? state.labels.expand : state.labels.collapse)'],
  ["toggleTitle.textContent = config.collapsed ? '展开分支' : '折叠分支';", 'toggleTitle.textContent = config.collapsed ? state.labels.expand : state.labels.collapse;'],
];
for (const [from, to] of replacements) {
  if (!renderer.includes(from)) {
    throw new Error('Renderer replacement not found: ' + from);
  }
  renderer = renderer.split(from).join(to);
}

const rendererReplacements = [
  [
    `    const group = createSvgElement('g', {
      class: 'node-group',
      'data-depth': config.depth == null ? null : config.depth,
      transform: 'translate(' + number(config.x) + ' ' + number(config.y) + ')'
    });`,
    `    const nodeClasses = ['node-group'];
    if (config.nodeKey) nodeClasses.push('node-clickable');
    if (config.hasDetail) nodeClasses.push('node-has-detail');
    if (config.nodeKey && state.selectedKey === config.nodeKey) nodeClasses.push('node-selected');
    const group = createSvgElement('g', {
      class: nodeClasses.join(' '),
      'data-node-key': config.nodeKey || null,
      tabindex: config.nodeKey ? '0' : null,
      role: config.nodeKey ? 'group' : null,
      'aria-label': config.nodeKey
        ? config.text +
          ' · ' +
          (state.labels.nodeHint || '按 Enter 查看详情') +
          (config.hasDetail ? ' · ' + (state.labels.hasDetail || '有详情') : '')
        : null,
      'data-depth': config.depth == null ? null : config.depth,
      transform: 'translate(' + number(config.x) + ' ' + number(config.y) + ')'
    });`,
  ],
  [
    `    const rectangle = createSvgElement('rect', {
      x: number(-config.boxWidth / 2),`,
    `    const rectangle = createSvgElement('rect', {
      class: 'node-box',
      x: number(-config.boxWidth / 2),`,
  ],
  [
    `    if (config.toggleKey) {`,
    `    if (config.hasDetail) {
      group.appendChild(createSvgElement('circle', {
        class: 'detail-dot',
        cx: number(config.boxWidth / 2 - 5),
        cy: number(config.boxHeight / 2 - 5),
        r: 2.4,
        fill: '#2f6df6'
      }));
    }

    if (config.toggleKey) {`,
  ],
  [
    `      toggle.appendChild(
        createSvgElement('circle', {
          cx: number(toggleX),
          cy: 0,
          r: BOARD_LAYOUT.toggleRadius,
          fill: '#ffffff',
          stroke: '#111111',
          'stroke-width': 1
        })
      );`,
    `      toggle.appendChild(
        createSvgElement('circle', {
          cx: number(toggleX),
          cy: 0,
          r: BOARD_LAYOUT.toggleRadius + 9,
          fill: 'transparent',
          'pointer-events': 'all'
        })
      );
      toggle.appendChild(
        createSvgElement('circle', {
          cx: number(toggleX),
          cy: 0,
          r: BOARD_LAYOUT.toggleRadius,
          fill: '#ffffff',
          stroke: '#111111',
          'stroke-width': 1
        })
      );`,
  ],
  [
    `        style: style,
        depth: depth,
        toggleKey: measurement.hasChildren ? blockId + ':' + node.id : null,
        collapsed: measurement.collapsed
      });`,
    `        style: style,
        depth: depth,
        nodeKey: blockId + ':' + node.id,
        hasDetail: Boolean(node.detail),
        toggleKey: measurement.hasChildren ? blockId + ':' + node.id : null,
        collapsed: measurement.collapsed
      });`,
  ],
  [
    `      return {
        id: node.id,
        text: node.text,
        style: style,`,
    `      return {
        id: node.id,
        text: node.text,
        detail: node.detail,
        style: style,`,
  ],
  [
    `      items.push({
        id: item.id,
        text: item.text,
        lines: lines,`,
    `      items.push({
        id: item.id,
        text: item.text,
        detail: item.detail,
        lines: lines,`,
  ],
  [`        width: widest + 16`, `        width: widest + 16 + (item.detail ? 12 : 0)`],
  [`  function drawChain(layout, parent) {`, `  function drawChain(layout, parent, blockId) {`],
  [`  function drawNetwork(layout, parent) {`, `  function drawNetwork(layout, parent, blockId) {`],
  [
    `        createNodeGroup({
          x: node.x,
          y: node.y,
          text: node.text,
          lines: node.lines,
          boxWidth: node.boxWidth,
          boxHeight: node.boxHeight,
          style: node.style
        })`,
    `        createNodeGroup({
          x: node.x,
          y: node.y,
          text: node.text,
          nodeKey: blockId + ':' + node.id,
          hasDetail: Boolean(node.detail),
          lines: node.lines,
          boxWidth: node.boxWidth,
          boxHeight: node.boxHeight,
          style: node.style
        })`,
  ],
  [
    `  function drawCard(layout, parent) {
    for (const item of layout.items) {
      const style = NODE_STYLES.cardItem;
      parent.appendChild(
        createSvgElement('circle', {
          cx: 4,
          cy: number(item.yTop + style.lineHeight / 2),
          r: 2.1,
          fill: '#111111'
        })
      );

      const text = createSvgElement('text', {
        x: 16,
        fill: '#262626',
        'font-family': FONT_STACK,
        'font-size': style.fontSize,
        'font-weight': style.fontWeight,
        'dominant-baseline': 'central',
        'text-anchor': 'start'
      });
      for (let index = 0; index < item.lines.length; index++) {
        const tspan = createSvgElement('tspan', {
          x: 16,
          y: number(item.yTop + style.lineHeight * (index + 0.5))
        });
        tspan.textContent = item.lines[index];
        text.appendChild(tspan);
      }
      parent.appendChild(text);
    }
  }`,
    `  function drawCard(layout, parent, blockId) {
    for (const item of layout.items) {
      const style = NODE_STYLES.cardItem;
      const nodeKey = blockId + ':' + item.id;
      const group = createSvgElement('g', {
        class:
          'node-group node-clickable card-node' +
          (item.detail ? ' node-has-detail' : '') +
          (state.selectedKey === nodeKey ? ' node-selected' : ''),
        'data-node-key': nodeKey,
        tabindex: '0',
        role: 'group',
        'aria-label':
          item.text +
          ' · ' +
          (state.labels.nodeHint || '按 Enter 查看详情') +
          (item.detail ? ' · ' + (state.labels.hasDetail || '有详情') : '')
      });
      group.appendChild(
        createSvgElement('rect', {
          class: 'card-hit',
          x: 0,
          y: number(item.yTop - 2),
          width: number(Math.max(24, item.width)),
          height: number(item.height + 4),
          fill: 'transparent'
        })
      );
      group.appendChild(
        createSvgElement('circle', {
          cx: 4,
          cy: number(item.yTop + style.lineHeight / 2),
          r: 2.1,
          fill: '#111111'
        })
      );

      const text = createSvgElement('text', {
        x: 16,
        fill: '#262626',
        'font-family': FONT_STACK,
        'font-size': style.fontSize,
        'font-weight': style.fontWeight,
        'dominant-baseline': 'central',
        'text-anchor': 'start'
      });
      for (let index = 0; index < item.lines.length; index++) {
        const tspan = createSvgElement('tspan', {
          x: 16,
          y: number(item.yTop + style.lineHeight * (index + 0.5))
        });
        tspan.textContent = item.lines[index];
        text.appendChild(tspan);
      }
      group.appendChild(text);
      if (item.detail) {
        group.appendChild(createSvgElement('circle', {
          class: 'detail-dot',
          cx: number(item.width - 6),
          cy: number(item.yTop + style.lineHeight / 2),
          r: 2.2,
          fill: '#2f6df6'
        }));
      }
      parent.appendChild(group);
    }
  }`,
  ],
  [
    `      drawChain(layout.content, content);
    } else if (block.type === 'network') {
      drawNetwork(layout.content, content);
    } else {
      drawCard(layout.content, content);
    }`,
    `      drawChain(layout.content, content, block.id);
    } else if (block.type === 'network') {
      drawNetwork(layout.content, content, block.id);
    } else {
      drawCard(layout.content, content, block.id);
    }`,
  ],
];
for (const [from, to] of rendererReplacements) {
  if (!renderer.includes(from)) {
    throw new Error('Renderer detail replacement not found: ' + from.slice(0, 120));
  }
  renderer = renderer.split(from).join(to);
}

// The page has no double-click focus gesture, so do not show a tooltip that
// promises one. Remove the whole title block produced for multi-block boards.
renderer = renderer.replace(
  /\n\s*if \(state\.blockCount > 1\) \{\s*const hint = createSvgElement\('title'\);\s*hint\.textContent = '双击放大此模块';\s*container\.appendChild\(hint\);\s*\}/,
  ''
);

const header = `window.__ModuleLoader__.load({
  id: 'dsh-mindmap-studio',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useMemo, useRef, useCallback } = React;

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const FONT_STACK =
      '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Segoe UI", sans-serif';
    const H_GAP = 50;
    const V_GAP = 13;

    /* ------------------------------------------------------------------ *
     *  Mind-map layout and SVG drawing (from the original MoTu renderer)
     * ------------------------------------------------------------------ */
`;

const body = [
  nodeStyles,
  blockLabels,
  helpers,
  counters,
  renderer,
  '\n    /* ------------------------------------------------------------------ *\n     *  DSH page, hooks, API access and interaction\n     * ------------------------------------------------------------------ */\n',
  uiSource,
].join('\n');

const footer = `\n  },\n});\n`;
const output = header + body + footer;
await fs.writeFile(path.join(pluginDir, 'client.js'), output, 'utf8');
console.log('Wrote client.js:', output.length, 'chars');
