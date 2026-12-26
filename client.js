window.__ModuleLoader__.load({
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
const NODE_STYLES = {
    root: {
      fontSize: 17,
      fontWeight: 700,
      lineHeight: 25,
      padX: 16,
      padY: 11,
      maxTextWidth: 250,
      maxLines: 4,
      radius: 11,
      fill: '#101010',
      stroke: '#101010',
      strokeWidth: 1,
      textFill: '#ffffff'
    },
    branch: {
      fontSize: 14,
      fontWeight: 650,
      lineHeight: 21,
      padX: 13,
      padY: 8,
      maxTextWidth: 225,
      maxLines: 4,
      radius: 8,
      fill: '#ffffff',
      stroke: '#101010',
      strokeWidth: 1.15,
      textFill: '#101010'
    },
    leaf: {
      fontSize: 13,
      fontWeight: 500,
      lineHeight: 20,
      padX: 11,
      padY: 7,
      maxTextWidth: 215,
      maxLines: 4,
      radius: 7,
      fill: '#fbfbfb',
      stroke: '#c9c9c9',
      strokeWidth: 1,
      textFill: '#101010'
    },
    chain: {
      fontSize: 13.5,
      fontWeight: 600,
      lineHeight: 21,
      padX: 14,
      padY: 9,
      maxTextWidth: 260,
      maxLines: 3,
      radius: 9,
      fill: '#ffffff',
      stroke: '#101010',
      strokeWidth: 1.1,
      textFill: '#101010'
    },
    network: {
      fontSize: 13,
      fontWeight: 550,
      lineHeight: 20,
      padX: 12,
      padY: 8,
      maxTextWidth: 180,
      maxLines: 3,
      radius: 8,
      fill: '#ffffff',
      stroke: '#101010',
      strokeWidth: 1.05,
      textFill: '#101010'
    },
    cardItem: {
      fontSize: 13,
      fontWeight: 500,
      lineHeight: 21,
      maxTextWidth: 290,
      maxLines: 6,
      padX: 0,
      padY: 0
    },
    blockTitle: {
      fontSize: 16,
      fontWeight: 700,
      lineHeight: 22,
      maxTextWidth: 500,
      maxLines: 1,
      padX: 0,
      padY: 0
    },
    edgeLabel: {
      fontSize: 10.5,
      fontWeight: 500,
      lineHeight: 15,
      maxTextWidth: 110,
      maxLines: 1,
      padX: 0,
      padY: 0
    }
  };

  const BOARD_LAYOUT = {
    gapX: 30,
    gapY: 30,
    maxRowWidth: 1320,
    padX: 24,
    headerHeight: 58,
    padBottom: 22,
    frameRadius: 16,
    minBlockWidth: 250,
    cardMinWidth: 280,
    toggleRadius: 7.5,
    toggleOffset: 10
  };

  const BLOCK_TYPE_LABELS = {
    tree: 'MIND MAP',
    chain: 'CHAIN',
    network: 'NETWORK',
    card: 'KNOWLEDGE CARD'
  };

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function number(value) {
    return Math.round(value * 100) / 100;
  }

  function createSvgElement(tag, attributes) {
    const element = document.createElementNS(SVG_NS, tag);
    if (attributes) {
      for (const [key, value] of Object.entries(attributes)) {
        if (value !== null && value !== undefined) element.setAttribute(key, String(value));
      }
    }
    return element;
  }
function countTreeNodes(node) {
    if (!node) return 0;
    let total = 1;
    for (const child of node.children) total += countTreeNodes(child);
    return total;
  }

  function countBoardNodes(board) {
    if (!board || !Array.isArray(board.blocks)) return 0;
    let total = 0;
    for (const block of board.blocks) {
      if (block.type === 'tree') total += countTreeNodes(block.root);
      else if (block.type === 'card') total += block.items.length;
      else total += block.nodes.length;
    }
    return total;
  }
function styleForDepth(depth) {
    if (depth === 0) return NODE_STYLES.root;
    if (depth === 1) return NODE_STYLES.branch;
    return NODE_STYLES.leaf;
  }

  function fontString(style) {
    return style.fontWeight + ' ' + style.fontSize + 'px ' + FONT_STACK;
  }

  function measureTextWidth(text, style) {
    measureContext.font = fontString(style);
    return measureContext.measureText(text).width;
  }

  function elideLine(line, style, maxWidth) {
    measureContext.font = fontString(style);
    if (measureContext.measureText(line + '…').width <= maxWidth) return line + '…';
    const characters = Array.from(line);
    while (
      characters.length > 0 &&
      measureContext.measureText(characters.join('') + '…').width > maxWidth
    ) {
      characters.pop();
    }
    return characters.join('').trimEnd() + '…';
  }

  function wrapText(text, style) {
    measureContext.font = fontString(style);
    const maxWidth = style.maxTextWidth;
    const lines = [];
    const paragraphs = String(text).split(/\n+/);

    for (const paragraph of paragraphs) {
      const cleaned = paragraph.replace(/\s+/g, ' ').trim();
      if (!cleaned) continue;
      let line = '';
      for (const character of Array.from(cleaned)) {
        const candidate = line + character;
        if (line && measureContext.measureText(candidate).width > maxWidth) {
          lines.push(line.trimEnd());
          line = character === ' ' ? '' : character;
        } else {
          line = candidate;
        }
      }
      if (line.trim()) lines.push(line.trimEnd());
    }

    if (lines.length === 0) lines.push('·');

    if (lines.length > style.maxLines) {
      const kept = lines.slice(0, style.maxLines);
      kept[kept.length - 1] = elideLine(kept[kept.length - 1], style, maxWidth);
      return kept;
    }
    return lines;
  }

  function layoutTree(root, options) {
    const settings = options || {};
    const isCollapsed = settings.isCollapsed || function () { return false; };
    const metrics = new Map();

    function measureNode(node, depth) {
      const style = styleForDepth(depth);
      const lines = wrapText(node.text, style);
      let widest = 0;
      for (const line of lines) widest = Math.max(widest, measureTextWidth(line, style));
      const boxWidth = Math.max(44, Math.ceil(widest + style.padX * 2));
      const boxHeight = lines.length * style.lineHeight + style.padY * 2;
      const hasChildren = node.children.length > 0;
      const collapsed = hasChildren && isCollapsed(node);

      let childrenHeight = 0;
      if (!collapsed) {
        for (const child of node.children) {
          childrenHeight += measureNode(child, depth + 1).height;
        }
        if (node.children.length > 1) childrenHeight += (node.children.length - 1) * V_GAP;
      }

      const measurement = {
        style: style,
        lines: lines,
        boxWidth: boxWidth,
        boxHeight: boxHeight,
        childrenHeight: childrenHeight,
        height: Math.max(boxHeight, childrenHeight),
        hasChildren: hasChildren,
        collapsed: collapsed,
        x: 0,
        y: 0
      };
      metrics.set(node, measurement);
      return measurement;
    }

    const rootMeasurement = measureNode(root, 0);

    function placeNode(node, depth, top, left) {
      const measurement = metrics.get(node);
      measurement.x = left;
      measurement.y = top + measurement.height / 2;

      if (measurement.collapsed) return;
      let childTop = measurement.y - measurement.childrenHeight / 2;
      for (const child of node.children) {
        const childMeasurement = metrics.get(child);
        placeNode(child, depth + 1, childTop, measurement.x + measurement.boxWidth + H_GAP);
        childTop += childMeasurement.height + V_GAP;
      }
    }

    placeNode(root, 0, 0, 0);

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [node, measurement] of metrics) {
      minX = Math.min(minX, measurement.x);
      maxX = Math.max(maxX, measurement.x + measurement.boxWidth);
      minY = Math.min(minY, measurement.y - measurement.boxHeight / 2);
      maxY = Math.max(maxY, measurement.y + measurement.boxHeight / 2);

      if (node.children.length > 0) {
        const toggleX = measurement.x + measurement.boxWidth + BOARD_LAYOUT.toggleOffset;
        maxX = Math.max(maxX, toggleX + BOARD_LAYOUT.toggleRadius + 1);
        minY = Math.min(minY, measurement.y - BOARD_LAYOUT.toggleRadius - 1);
        maxY = Math.max(maxY, measurement.y + BOARD_LAYOUT.toggleRadius + 1);
      }
    }

    return {
      root: root,
      rootMeasurement: rootMeasurement,
      metrics: metrics,
      bounds: { minX: minX, minY: minY, maxX: maxX, maxY: maxY }
    };
  }

  /* ------------------------------------------------------------------ *
   *  SVG rendering
   * ------------------------------------------------------------------ */

  function createLinkPath(parentMeasurement, childMeasurement) {
    const x1 = parentMeasurement.x + parentMeasurement.boxWidth;
    const y1 = parentMeasurement.y;
    const x2 = childMeasurement.x;
    const y2 = childMeasurement.y;
    const curve = Math.max(24, (x2 - x1) * 0.5);
    return (
      'M ' +
      number(x1) +
      ' ' +
      number(y1) +
      ' C ' +
      number(x1 + curve) +
      ' ' +
      number(y1) +
      ', ' +
      number(x2 - curve) +
      ' ' +
      number(y2) +
      ', ' +
      number(x2) +
      ' ' +
      number(y2)
    );
  }

  function createNodeGroup(config) {
    const style = config.style;
    const nodeClasses = ['node-group'];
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
    });

    const title = createSvgElement('title');
    title.textContent = config.text + (config.collapsed ? state.labels.collapsedSuffix : '');
    group.appendChild(title);

    const rectangle = createSvgElement('rect', {
      class: 'node-box',
      x: number(-config.boxWidth / 2),
      y: number(-config.boxHeight / 2),
      width: number(config.boxWidth),
      height: number(config.boxHeight),
      rx: style.radius,
      ry: style.radius,
      fill: style.fill,
      stroke: style.stroke,
      'stroke-width': style.strokeWidth
    });
    group.appendChild(rectangle);

    const textX = -config.boxWidth / 2 + style.padX;
    const text = createSvgElement('text', {
      class: 'node-text',
      x: number(textX),
      fill: style.textFill,
      'font-family': FONT_STACK,
      'font-size': style.fontSize,
      'font-weight': style.fontWeight,
      'dominant-baseline': 'central',
      'text-anchor': 'start'
    });

    const textHeight = config.lines.length * style.lineHeight;
    const textTop = -textHeight / 2;
    for (let index = 0; index < config.lines.length; index++) {
      const tspan = createSvgElement('tspan', {
        x: number(textX),
        y: number(textTop + style.lineHeight * (index + 0.5))
      });
      tspan.textContent = config.lines[index];
      text.appendChild(tspan);
    }
    group.appendChild(text);

    if (config.hasDetail) {
      group.appendChild(createSvgElement('circle', {
        class: 'detail-dot',
        cx: number(config.boxWidth / 2 - 5),
        cy: number(config.boxHeight / 2 - 5),
        r: 2.4,
        fill: '#2f6df6'
      }));
    }

    if (config.toggleKey) {
      const toggleX = config.boxWidth / 2 + BOARD_LAYOUT.toggleOffset;
      const toggle = createSvgElement('g', {
        class: 'collapse-toggle',
        'data-collapse-key': config.toggleKey,
        tabindex: '0',
        role: 'button',
        'aria-label': (config.collapsed ? state.labels.expand : state.labels.collapse) + config.text
      });
      const toggleTitle = createSvgElement('title');
      toggleTitle.textContent = config.collapsed ? state.labels.expand : state.labels.collapse;
      toggle.appendChild(toggleTitle);

      toggle.appendChild(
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
      );
      toggle.appendChild(
        createSvgElement('path', {
          d: 'M ' + number(toggleX - 3.4) + ' 0 L ' + number(toggleX + 3.4) + ' 0',
          fill: 'none',
          stroke: '#111111',
          'stroke-width': 1.3,
          'stroke-linecap': 'round'
        })
      );
      if (config.collapsed) {
        toggle.appendChild(
          createSvgElement('path', {
            d: 'M ' + number(toggleX) + ' -3.4 L ' + number(toggleX) + ' 3.4',
            fill: 'none',
            stroke: '#111111',
            'stroke-width': 1.3,
            'stroke-linecap': 'round'
          })
        );
      }
      group.appendChild(toggle);
    }

    return group;
  }

  function drawTree(layout, linksTarget, nodesTarget, options) {
    const settings = options || {};
    const blockId = settings.blockId || 'local';

    function visit(node, depth, parentMeasurement) {
      const measurement = layout.metrics.get(node);
      const style = measurement.style;

      if (parentMeasurement) {
        const link = createSvgElement('path', {
          d: createLinkPath(parentMeasurement, measurement),
          class: 'map-link',
          fill: 'none',
          stroke: '#111111',
          'stroke-width': depth === 1 ? '1.5' : '1.15',
          'stroke-opacity': depth <= 2 ? '1' : '0.72',
          'stroke-linecap': 'round'
        });
        linksTarget.appendChild(link);
      }

      const group = createNodeGroup({
        x: measurement.x + measurement.boxWidth / 2,
        y: measurement.y,
        text: node.text,
        lines: measurement.lines,
        boxWidth: measurement.boxWidth,
        boxHeight: measurement.boxHeight,
        style: style,
        depth: depth,
        nodeKey: blockId + ':' + node.id,
        hasDetail: Boolean(node.detail),
        toggleKey: measurement.hasChildren ? blockId + ':' + node.id : null,
        collapsed: measurement.collapsed
      });
      nodesTarget.appendChild(group);

      if (!measurement.collapsed) {
        for (const child of node.children) visit(child, depth + 1, measurement);
      }
    }

    visit(layout.root, 0, null);
  }

  function measureBox(text, style) {
    const lines = wrapText(text, style);
    let widest = 0;
    for (const line of lines) widest = Math.max(widest, measureTextWidth(line, style));
    return {
      lines: lines,
      boxWidth: Math.max(44, Math.ceil(widest + style.padX * 2)),
      boxHeight: lines.length * style.lineHeight + style.padY * 2,
      textWidth: widest
    };
  }

  function layoutChain(block) {
    const style = NODE_STYLES.chain;
    const nodes = block.nodes.map(function (node) {
      const box = measureBox(node.text, style);
      return {
        id: node.id,
        text: node.text,
        detail: node.detail,
        style: style,
        lines: box.lines,
        boxWidth: box.boxWidth,
        boxHeight: box.boxHeight,
        x: 0,
        y: 0
      };
    });

    let contentWidth = 180;
    for (const node of nodes) contentWidth = Math.max(contentWidth, node.boxWidth);
    let y = 0;
    for (const node of nodes) {
      node.x = contentWidth / 2;
      node.y = y + node.boxHeight / 2;
      y += node.boxHeight + 36;
    }
    return {
      type: 'chain',
      nodes: nodes,
      contentWidth: contentWidth,
      contentHeight: Math.max(0, y - 36)
    };
  }

  function boxEdgePoint(node, towardX, towardY) {
    const dx = towardX - node.x;
    const dy = towardY - node.y;
    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
      return { x: node.x, y: node.y };
    }
    const tx = Math.abs(dx) > 0.001 ? node.boxWidth / 2 / Math.abs(dx) : Infinity;
    const ty = Math.abs(dy) > 0.001 ? node.boxHeight / 2 / Math.abs(dy) : Infinity;
    const scale = Math.min(tx, ty);
    return { x: node.x + dx * scale, y: node.y + dy * scale };
  }

  function layoutNetwork(block) {
    const nodes = block.nodes.map(function (node, index) {
      const style = index === 0 ? NODE_STYLES.root : NODE_STYLES.network;
      const box = measureBox(node.text, style);
      return {
        id: node.id,
        text: node.text,
        detail: node.detail,
        style: style,
        lines: box.lines,
        boxWidth: box.boxWidth,
        boxHeight: box.boxHeight,
        x: 0,
        y: 0
      };
    });

    if (nodes.length === 1) {
      nodes[0].x = 0;
      nodes[0].y = 0;
    } else if (nodes.length === 2) {
      nodes[0].x = 0;
      nodes[0].y = 0;
      nodes[1].x = nodes[0].boxWidth / 2 + 96 + nodes[1].boxWidth / 2;
      nodes[1].y = 0;
    } else {
      let maxDiagonal = 0;
      for (const node of nodes) {
        maxDiagonal = Math.max(maxDiagonal, Math.hypot(node.boxWidth, node.boxHeight));
      }
      const radius = Math.max(
        150,
        (maxDiagonal + 54) / (2 * Math.sin(Math.PI / (nodes.length - 1)))
      );
      nodes[0].x = 0;
      nodes[0].y = 0;
      for (let index = 1; index < nodes.length; index++) {
        const angle = -Math.PI / 2 + ((index - 1) * 2 * Math.PI) / (nodes.length - 1);
        nodes[index].x = Math.cos(angle) * radius;
        nodes[index].y = Math.sin(angle) * radius;
      }
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of nodes) {
      minX = Math.min(minX, node.x - node.boxWidth / 2);
      maxX = Math.max(maxX, node.x + node.boxWidth / 2);
      minY = Math.min(minY, node.y - node.boxHeight / 2);
      maxY = Math.max(maxY, node.y + node.boxHeight / 2);
    }

    const margin = 20;
    for (const node of nodes) {
      node.x = node.x - minX + margin;
      node.y = node.y - minY + margin;
    }

    return {
      type: 'network',
      nodes: nodes,
      edges: block.edges.slice(),
      contentWidth: Math.max(160, maxX - minX + margin * 2),
      contentHeight: Math.max(120, maxY - minY + margin * 2)
    };
  }

  function layoutCard(block) {
    const style = NODE_STYLES.cardItem;
    const items = [];
    let y = 0;
    let contentWidth = 180;
    for (const item of block.items) {
      const lines = wrapText(item.text, style);
      let widest = 0;
      for (const line of lines) widest = Math.max(widest, measureTextWidth(line, style));
      const height = lines.length * style.lineHeight;
      items.push({
        id: item.id,
        text: item.text,
        detail: item.detail,
        lines: lines,
        yTop: y,
        height: height,
        width: widest + 16 + (item.detail ? 12 : 0)
      });
      contentWidth = Math.max(contentWidth, widest + 16);
      y += height + 9;
    }
    return {
      type: 'card',
      items: items,
      contentWidth: contentWidth,
      contentHeight: Math.max(0, y - 9)
    };
  }

  function defaultBlockTitle(block) {
    if (block.title) return block.title;
    if (block.type === 'tree') return block.root.text;
    if (block.type === 'chain') return state.labels.defaultChain;
    if (block.type === 'network') return state.labels.defaultNetwork;
    return state.labels.defaultCard;
  }

  function layoutBlock(block, framed) {
    let content = null;
    let contentWidth = 0;
    let contentHeight = 0;
    let contentOffsetX = 0;
    let contentOffsetY = 0;

    if (block.type === 'tree') {
      const tree = layoutTree(block.root, {
        isCollapsed: function (node) {
          return state.collapsed.has(block.id + ':' + node.id);
        }
      });
      content = { type: 'tree', tree: tree };
      contentWidth = Math.max(1, tree.bounds.maxX - tree.bounds.minX);
      contentHeight = Math.max(1, tree.bounds.maxY - tree.bounds.minY);
      contentOffsetX = -tree.bounds.minX;
      contentOffsetY = -tree.bounds.minY;
    } else if (block.type === 'chain') {
      content = layoutChain(block);
      contentWidth = content.contentWidth;
      contentHeight = content.contentHeight;
    } else if (block.type === 'network') {
      content = layoutNetwork(block);
      contentWidth = content.contentWidth;
      contentHeight = content.contentHeight;
    } else {
      content = layoutCard(block);
      contentWidth = content.contentWidth;
      contentHeight = content.contentHeight;
    }

    if (!framed) {
      return {
        block: block,
        type: block.type,
        framed: false,
        width: contentWidth,
        height: contentHeight,
        contentX: contentOffsetX,
        contentY: contentOffsetY,
        content: content,
        x: 0,
        y: 0
      };
    }

    const paddingX = BOARD_LAYOUT.padX;
    const minimumWidth = block.type === 'card' ? BOARD_LAYOUT.cardMinWidth : BOARD_LAYOUT.minBlockWidth;
    const width = Math.max(minimumWidth, contentWidth + paddingX * 2);
    const height = BOARD_LAYOUT.headerHeight + contentHeight + BOARD_LAYOUT.padBottom;
    const innerWidth = width - paddingX * 2;
    const title = defaultBlockTitle(block);
    const titleStyle = Object.assign({}, NODE_STYLES.blockTitle, {
      maxTextWidth: Math.max(80, innerWidth)
    });
    const titleLine = wrapText(title, titleStyle)[0] || title;

    let finalContentX;
    let finalContentY;
    if (block.type === 'tree') {
      finalContentX = paddingX + (innerWidth - contentWidth) / 2 - content.tree.bounds.minX;
      finalContentY = BOARD_LAYOUT.headerHeight - content.tree.bounds.minY;
    } else {
      finalContentX = paddingX + (innerWidth - contentWidth) / 2;
      finalContentY = BOARD_LAYOUT.headerHeight;
    }

    return {
      block: block,
      type: block.type,
      framed: true,
      title: titleLine,
      kicker: BLOCK_TYPE_LABELS[block.type] || 'MIND MAP',
      width: width,
      height: height,
      contentX: finalContentX,
      contentY: finalContentY,
      content: content,
      x: 0,
      y: 0
    };
  }

  function layoutBoard(board) {
    const blocks = board.blocks;
    const singleTree = blocks.length === 1 && blocks[0].type === 'tree';
    const framed = !singleTree;
    const layouts = blocks.map(function (block) {
      return layoutBlock(block, framed);
    });

    if (layouts.length === 1) {
      layouts[0].x = 0;
      layouts[0].y = 0;
      return {
        layouts: layouts,
        framed: framed,
        bounds: {
          minX: 0,
          minY: 0,
          maxX: layouts[0].width,
          maxY: layouts[0].height
        }
      };
    }

    const rows = [];
    let row = [];
    let rowWidth = 0;
    for (const layout of layouts) {
      const extraWidth = row.length ? BOARD_LAYOUT.gapX + layout.width : layout.width;
      if (row.length && rowWidth + extraWidth > BOARD_LAYOUT.maxRowWidth) {
        rows.push({
          layouts: row,
          width: rowWidth,
          height: Math.max.apply(
            null,
            row.map(function (item) { return item.height; })
          )
        });
        row = [];
        rowWidth = 0;
      }
      row.push(layout);
      rowWidth += row.length === 1 ? layout.width : BOARD_LAYOUT.gapX + layout.width;
    }
    if (row.length) {
      rows.push({
        layouts: row,
        width: rowWidth,
        height: Math.max.apply(
          null,
          row.map(function (item) { return item.height; })
        )
      });
    }

    let y = 0;
    let boardWidth = 0;
    for (const currentRow of rows) {
      let x = 0;
      for (const layout of currentRow.layouts) {
        layout.x = x;
        layout.y = y;
        x += layout.width + BOARD_LAYOUT.gapX;
      }
      boardWidth = Math.max(boardWidth, currentRow.width);
      y += currentRow.height + BOARD_LAYOUT.gapY;
    }

    return {
      layouts: layouts,
      framed: framed,
      bounds: {
        minX: 0,
        minY: 0,
        maxX: Math.max(1, boardWidth),
        maxY: Math.max(1, y - BOARD_LAYOUT.gapY)
      }
    };
  }

  function drawChain(layout, parent, blockId) {
    const links = createSvgElement('g');
    const nodes = createSvgElement('g');
    parent.appendChild(links);
    parent.appendChild(nodes);

    for (let index = 0; index < layout.nodes.length; index++) {
      const node = layout.nodes[index];
      if (index < layout.nodes.length - 1) {
        const next = layout.nodes[index + 1];
        const x = node.x;
        const y1 = node.y + node.boxHeight / 2 + 4;
        const y2 = next.y - next.boxHeight / 2 - 6;
        links.appendChild(
          createSvgElement('path', {
            class: 'map-link chain-link',
            d: 'M ' + number(x) + ' ' + number(y1) + ' L ' + number(x) + ' ' + number(y2),
            fill: 'none',
            stroke: '#999999',
            'stroke-width': 1.15,
            'stroke-linecap': 'round',
            'marker-end': 'url(#motu-arrow)'
          })
        );
      }
      nodes.appendChild(
        createNodeGroup({
          x: node.x,
          y: node.y,
          text: node.text,
          nodeKey: blockId + ':' + node.id,
          hasDetail: Boolean(node.detail),
          lines: node.lines,
          boxWidth: node.boxWidth,
          boxHeight: node.boxHeight,
          style: node.style
        })
      );
    }
  }

  function drawNetwork(layout, parent, blockId) {
    const edgeGroup = createSvgElement('g');
    const labelGroup = createSvgElement('g');
    const nodeGroup = createSvgElement('g');
    parent.appendChild(edgeGroup);
    parent.appendChild(labelGroup);
    parent.appendChild(nodeGroup);

    const nodeById = new Map();
    for (const node of layout.nodes) nodeById.set(node.id, node);

    for (const edge of layout.edges) {
      const from = nodeById.get(edge.from);
      const to = nodeById.get(edge.to);
      if (!from || !to) continue;
      const start = boxEdgePoint(from, to.x, to.y);
      const end = boxEdgePoint(to, from.x, from.y);
      edgeGroup.appendChild(
        createSvgElement('path', {
          class: 'map-link relation-link',
          d:
            'M ' +
            number(start.x) +
            ' ' +
            number(start.y) +
            ' L ' +
            number(end.x) +
            ' ' +
            number(end.y),
          fill: 'none',
          stroke: '#999999',
          'stroke-width': 1.15,
          'stroke-linecap': 'round',
          'stroke-opacity': 0.9,
          'marker-end': edge.directed ? 'url(#motu-arrow)' : null
        })
      );

      if (edge.label) {
        const labelStyle = NODE_STYLES.edgeLabel;
        const labelLines = wrapText(edge.label, labelStyle);
        const label = labelLines[0] || edge.label;
        const midpointX = (start.x + end.x) / 2;
        const midpointY = (start.y + end.y) / 2;
        const length = Math.hypot(end.x - start.x, end.y - start.y);
        const offsetX = length > 0.01 ? -(end.y - start.y) / length * 8 : 0;
        const offsetY = length > 0.01 ? (end.x - start.x) / length * 8 : -8;
        const text = createSvgElement('text', {
          x: number(midpointX + offsetX),
          y: number(midpointY + offsetY),
          fill: '#666666',
          stroke: '#ffffff',
          'stroke-width': 4,
          'stroke-linejoin': 'round',
          'paint-order': 'stroke',
          'font-family': FONT_STACK,
          'font-size': labelStyle.fontSize,
          'font-weight': labelStyle.fontWeight,
          'text-anchor': 'middle',
          'dominant-baseline': 'central'
        });
        text.textContent = label;
        labelGroup.appendChild(text);
      }
    }

    for (const node of layout.nodes) {
      nodeGroup.appendChild(
        createNodeGroup({
          x: node.x,
          y: node.y,
          text: node.text,
          nodeKey: blockId + ':' + node.id,
          hasDetail: Boolean(node.detail),
          lines: node.lines,
          boxWidth: node.boxWidth,
          boxHeight: node.boxHeight,
          style: node.style
        })
      );
    }
  }

  function drawCard(layout, parent, blockId) {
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
  }

  function drawBlock(layout) {
    const block = layout.block;
    const container = createSvgElement('g', {
      class: 'block',
      'data-block-type': block.type,
      'data-block-id': block.id,
      transform: 'translate(' + number(layout.x) + ' ' + number(layout.y) + ')'
    });

    if (layout.framed) {
      container.appendChild(
        createSvgElement('rect', {
          class: 'block-frame',
          x: 0,
          y: 0,
          width: number(layout.width),
          height: number(layout.height),
          rx: BOARD_LAYOUT.frameRadius,
          ry: BOARD_LAYOUT.frameRadius,
          fill: '#ffffff',
          stroke: block.type === 'card' ? '#111111' : '#dddddd',
          'stroke-width': block.type === 'card' ? 1.25 : 1
        })
      );

      container.appendChild(
        createSvgElement('text', {
          x: BOARD_LAYOUT.padX,
          y: 17,
          fill: '#8a8a8a',
          'font-family': FONT_STACK,
          'font-size': 9.5,
          'font-weight': 650,
          'letter-spacing': '0.16em',
          'dominant-baseline': 'central'
        })
      ).textContent = layout.kicker;

      container.appendChild(
        createSvgElement('text', {
          x: BOARD_LAYOUT.padX,
          y: 38,
          fill: '#101010',
          'font-family': FONT_STACK,
          'font-size': NODE_STYLES.blockTitle.fontSize,
          'font-weight': NODE_STYLES.blockTitle.fontWeight,
          'dominant-baseline': 'central'
        })
      ).textContent = layout.title;
    }

    const content = createSvgElement('g', {
      transform: 'translate(' + number(layout.contentX) + ' ' + number(layout.contentY) + ')'
    });
    container.appendChild(content);

    if (block.type === 'tree') {
      const links = createSvgElement('g');
      const nodes = createSvgElement('g');
      content.appendChild(links);
      content.appendChild(nodes);
      drawTree(layout.content.tree, links, nodes, { blockId: block.id });
    } else if (block.type === 'chain') {
      drawChain(layout.content, content, block.id);
    } else if (block.type === 'network') {
      drawNetwork(layout.content, content, block.id);
    } else {
      drawCard(layout.content, content, block.id);
    }

    return container;
  }

    /* ------------------------------------------------------------------ *
     *  DSH page, hooks, API access and interaction
     * ------------------------------------------------------------------ */

    /* ------------------------------------------------------------------ *
     *  Locale dictionaries
     * ------------------------------------------------------------------ */

    const NS = 'mindmap-studio';
    const TE = {
      title: '墨图',
      subtitle: '把文字和文档整理成可逐层展开、可点开看详情的知识树',
      modelLabel: 'DSH 模型',
      modelLoading: '正在读取模型…',
      modelUnavailable: '模型不可用',
      modelChip: '{0} / {1}',
      serviceUnavailable: '墨图服务不可用',
      serviceError: '无法连接墨图服务：{0}',
      editTab: '编辑',
      historyTab: '历史',
      newButton: '新建',
      refresh: '刷新',
      sourceTitle: '文字与文档',
      sourcePlaceholder: '在这里粘贴文字，例如：\n电脑：硬件，软件；\n\n也可以用 # 标题、- 列表和缩进写大纲。',
      docLabel: '文档路径或链接',
      docPlaceholder: '例如 E:\\资料\\报告.pdf 或 https://example.com/article',
      readDocument: '读取文档',
      chooseFile: '选择文件',
      selectedFile: '已选择：{0}',
      dropHint: '也可以把文件拖到这里',
      clear: '清空',
      charCount: '{0} 字',
      pageCount: '{0} 页',
      truncatedNotice: '内容较长，已截断到约 30 万字。',
      sourceText: '粘贴文字',
      sourceFile: '文件',
      sourceUrl: '链接',
      sourceUpload: '上传',
      modeTitle: '生成方式',
      modeLocal: '本地规则',
      modeLocalHint: '不调用模型，只生成标题层级，适合清晰大纲和短句',
      modeAI: 'DSH 智能',
      modeAIHint: '使用 DSH 当前模型生成层级和每个节点的详细内容',
      typeTitle: '优先结构',
      typeAuto: '自动判断',
      typeTree: '树状图',
      typeChain: '链式流程',
      typeNetwork: '关系网络',
      typeCard: '知识卡片',
      extraTitle: '额外要求（可选）',
      extraPlaceholder: '例如：用英文输出；突出风险；控制在三层以内',
      generateLocal: '本地生成',
      generateAI: '用 DSH 生成',
      generating: '正在生成…',
      reading: '正在读取文档…',
      cancel: '取消',
      readFirst: '请先粘贴文字或读取文档。',
      emptyTitle: '从一个主题开始',
      emptyDesc: '粘贴文字或读取文档，然后选择生成方式。生成后从中心主题开始，点击 + 逐层展开，点击节点查看详细内容。',
      emptyLocalNote: '本地规则不会调用模型。',
      examplesTitle: '试试这些例子',
      example1: '电脑：硬件，软件；',
      example2: '产品发布准备：需求确认，研发，测试，发布',
      historyTitle: '导图历史',
      historyEmpty: '还没有保存的导图。生成后会自动保存在这里。',
      historyOpen: '打开',
      historyDelete: '删除',
      historyDeleteConfirm: '删除「{0}」？',
      historyNodes: '{0} 个节点 · {1} 个模块',
      historyUpdated: '更新于 {0}',
      historyLoadFailed: '读取历史失败：{0}',
      historyDocumentMissing: '这份历史已不存在。',
      saved: '已保存到历史',
      localDone: '已用本地规则生成',
      aiDone: '已用 DSH 模型生成',
      cancelled: '已取消',
      saveFailed: '生成成功，但保存到历史失败：{0}',
      readDone: '已读取：{0} 字{1}',
      readPages: '，{0} 页',
      readWarnings: '有部分页面没有可提取文字。',
      scannedTitle: '这个 PDF 需要特别处理',
      scannedDetail: '没有提取到文字，可能是扫描版或图片版。可以：换用可复制文字的 PDF；直接粘贴文字；或在 DSH 对话里把页面渲染成图片再处理。',
      errorTitle: '出错了',
      dismiss: '知道了',
      export: '导出',
      exportSvg: '导出 SVG',
      exportPng: '导出 PNG',
      exportMarkdown: '导出 Markdown',
      copyMarkdown: '复制 Markdown',
      copied: '已复制 Markdown 大纲',
      exporting: '正在导出…',
      exportFailed: '导出失败：{0}',
      nothingToExport: '还没有可导出的导图。',
      fit: '适应',
      zoomIn: '放大',
      zoomOut: '缩小',
      collapseAll: '折叠全部',
      expandAll: '展开全部',
      stats: '{0} 个节点 · {1} 个模块',
      boardTitleFallback: '知识导图',
      toggleExpand: '展开分支',
      toggleCollapse: '折叠分支',
      collapsedSuffix: '（已折叠）',
      defaultChain: '流程',
      defaultNetwork: '关系网络',
      defaultCard: '知识卡片',
      mindmapAria: '{0} 的思维导图',
      markdownNodes: '节点',
      markdownRelations: '关系',
      untitled: '未命名导图',
      loading: '加载中…',
      fileTooLarge: '文件过大，最大约 30MB。',
      readMissingPages: '有 {0} 页没有可提取文字。',
      localTruncated: '导图节点较多，已按 400 个节点上限截断。',
      aiTruncated: '内容较长，只分析了前约 {0} 字（共 {1} 段，最多分析 {2} 段）。',
      modelUnavailableHint: 'DSH 当前没有可用模型，AI 生成不可用。请先在 DSH 中登录或选择模型；本地规则仍可使用。',
      exportedSvg: '已导出 SVG',
      exportedPng: '已导出 PNG',
      exportedMarkdown: '已导出 Markdown',
      pngFailed: '生成 PNG 失败。',
      svgFailed: '无法把这个 SVG 转成图片。',
      copyFailed: '复制失败，请手动选择文本。',
      newRecordAfterRead: '读取新文档后，下次生成会保存为新记录。',
      pendingDocumentHint: '生成时会先读取 {0}，并用提取出的文字替换当前文本。',
      editingHistory: '正在编辑：{0}',
      historySourceTruncated: '这份历史的源文在保存时已截断，重新生成可能与最初结果不同。',
      historyLimitHint: '最多保留 {0} 条历史；每条最多保存约 {1} 字源文。',
      canvasHint: '点击 + 逐层展开；点击节点查看详情',
      detailTitle: '知识点详情',
      close: '关闭',
      noDetail: '这个节点没有额外详细描述。用 DSH 智能生成时，可以让每个节点保留文档中的具体内容。',
      detailCount: '{0} 条详情',
      nodeHint: '按 Enter 查看详情',
      hasDetail: '有详情',
      canvasHintCollapsed: '已折叠 {0} 个节点 · 点 + 展开，点节点看详情；蓝点=有详情',
      exportCollapsedHint: 'SVG/PNG 只导出当前展开的节点；Markdown 会包含全部详情。',
      historySourceTruncatedOnSave: '历史只保存了前约 12 万字源文；本次生成使用了完整输入。',
      limitsHint: '长文优先整篇分析；模型上下文不足时才分段。最多约 30 万字、400 个节点、12 个模块，单个节点详情约 6000 字。',
      aiFallbackWarning: '模型没有完整保留输入中的并列关系，已回退到本地识别出的结构。',
      aiChunkedWarning: '当前模型的上下文不足以一次分析全文，已分段分析并压缩细节；要更完整地保留内容，请换用上下文更大的模型。',
      aiBoardLimitWarning: '导图已达到 400 个节点或 12 个模块的上限，可能有内容被截断；可以把文档拆成几份再生成。',
      aiDetailLimitWarning: '有节点的详情已达到约 6000 字上限，超出部分被截断；请把超长内容拆到更多子节点。',
      aiOutputTruncatedWarning: '模型输出达到了当前上限，内容可能不完整；可以把文档拆成几份再生成，或减少额外要求。',
      aiSectionedInfo: '文档较长，已按章节分成 {0} 个片段提取知识点，并合并到同一张导图。',
      aiChunkFallbackWarning: '有 {0} 个章节片段未能由模型完成加工，已用原文摘录保留；可以重试让模型加工。',
      aiPartialReplyWarning: '部分片段的模型输出不完整，已用已有内容生成；可以重试。',
      progressStart: '正在调用 DSH 模型…',
      progressUnderstand: 'DSH 正在理解内容并选择结构…',
      progressChunk: '正在分析第 {0} / {1} 段…',
      progressMerge: '正在把各段合并成完整知识板…',
      progressWriting: '正在生成详细内容…（已生成 {0} 字）',
      aiUnparseable: 'DSH 返回的内容无法生成导图，请重试；也可以改用本地规则。',
      aiEmptyReply: 'DSH 模型没有返回可用内容，请稍后重试。',
      aiFailed: 'DSH 模型调用失败，请稍后重试；如果持续失败，请检查 DSH 的模型设置。',
    };

    const EN = {
      title: 'MoTu',
      subtitle: 'Turn text and documents into a knowledge tree you can expand level by level and open for details',
      modelLabel: 'DSH model',
      modelLoading: 'Reading model…',
      modelUnavailable: 'Model unavailable',
      modelChip: '{0} / {1}',
      serviceUnavailable: 'Mind-map service unavailable',
      serviceError: 'Cannot reach the mind-map service: {0}',
      editTab: 'Edit',
      historyTab: 'History',
      newButton: 'New',
      refresh: 'Refresh',
      sourceTitle: 'Text and documents',
      sourcePlaceholder: 'Paste text here, for example:\nComputer: hardware, software;\n\nYou can also use # headings, - lists, and indentation.',
      docLabel: 'Document path or link',
      docPlaceholder: 'For example E:\\docs\\report.pdf or https://example.com/article',
      readDocument: 'Read document',
      chooseFile: 'Choose file',
      selectedFile: 'Selected: {0}',
      dropHint: 'You can also drop a file here',
      clear: 'Clear',
      charCount: '{0} characters',
      pageCount: '{0} pages',
      truncatedNotice: 'The content is long and was truncated to about 300,000 characters.',
      sourceText: 'Pasted text',
      sourceFile: 'File',
      sourceUrl: 'Link',
      sourceUpload: 'Upload',
      modeTitle: 'Generation',
      modeLocal: 'Local rules',
      modeLocalHint: 'No model call; builds title levels only; good for clear outlines and short lists',
      modeAI: 'DSH intelligence',
      modeAIHint: 'Use the current DSH model to build levels and detailed content for each node',
      typeTitle: 'Preferred structure',
      typeAuto: 'Decide automatically',
      typeTree: 'Tree',
      typeChain: 'Chain',
      typeNetwork: 'Network',
      typeCard: 'Knowledge cards',
      extraTitle: 'Extra instructions (optional)',
      extraPlaceholder: 'For example: answer in English; highlight risks; keep it to three levels',
      generateLocal: 'Generate locally',
      generateAI: 'Generate with DSH',
      generating: 'Generating…',
      reading: 'Reading document…',
      cancel: 'Cancel',
      readFirst: 'Paste text or read a document first.',
      emptyTitle: 'Start with a topic',
      emptyDesc: 'Paste text or read a document, then choose how to generate. The map starts at the central topic: click + to expand and click a node for details.',
      emptyLocalNote: 'Local rules do not call a model.',
      examplesTitle: 'Try an example',
      example1: 'Computer: hardware, software;',
      example2: 'Product launch: requirements, development, testing, release',
      historyTitle: 'Mind-map history',
      historyEmpty: 'No saved mind maps yet. Generated maps are saved here automatically.',
      historyOpen: 'Open',
      historyDelete: 'Delete',
      historyDeleteConfirm: 'Delete “{0}”?',
      historyNodes: '{0} nodes · {1} modules',
      historyUpdated: 'Updated {0}',
      historyLoadFailed: 'Could not load history: {0}',
      historyDocumentMissing: 'This saved mind map no longer exists.',
      saved: 'Saved to history',
      localDone: 'Generated with local rules',
      aiDone: 'Generated with the DSH model',
      cancelled: 'Cancelled',
      saveFailed: 'Generated, but saving to history failed: {0}',
      readDone: 'Read {0} characters{1}',
      readPages: ', {0} pages',
      readWarnings: 'Some pages had no extractable text.',
      scannedTitle: 'This PDF needs special handling',
      scannedDetail: 'No text was extracted; it may be a scanned or image PDF. Try a text-based PDF, paste the text directly, or render the pages as images in a DSH chat first.',
      errorTitle: 'Something went wrong',
      dismiss: 'Dismiss',
      export: 'Export',
      exportSvg: 'Export SVG',
      exportPng: 'Export PNG',
      exportMarkdown: 'Export Markdown',
      copyMarkdown: 'Copy Markdown',
      copied: 'Markdown outline copied',
      exporting: 'Exporting…',
      exportFailed: 'Export failed: {0}',
      nothingToExport: 'There is no mind map to export yet.',
      fit: 'Fit',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      collapseAll: 'Collapse all',
      expandAll: 'Expand all',
      stats: '{0} nodes · {1} modules',
      boardTitleFallback: 'Knowledge map',
      toggleExpand: 'Expand branch',
      toggleCollapse: 'Collapse branch',
      collapsedSuffix: ' (collapsed)',
      defaultChain: 'Flow',
      defaultNetwork: 'Relationship network',
      defaultCard: 'Knowledge cards',
      mindmapAria: 'Mind map of {0}',
      markdownNodes: 'Nodes',
      markdownRelations: 'Relations',
      untitled: 'Untitled map',
      loading: 'Loading…',
      fileTooLarge: 'The file is too large (about 30 MB maximum).',
      readMissingPages: '{0} pages had no extractable text.',
      localTruncated: 'The map was truncated at the 400-node limit.',
      aiTruncated: 'The content was long; only about {0} characters were analyzed ({1} chunks, up to {2}).',
      modelUnavailableHint: 'DSH has no available model, so AI generation is unavailable. Sign in or choose a model in DSH first; local rules still work.',
      exportedSvg: 'SVG exported',
      exportedPng: 'PNG exported',
      exportedMarkdown: 'Markdown exported',
      pngFailed: 'Could not create the PNG.',
      svgFailed: 'Could not convert the SVG into an image.',
      copyFailed: 'Copy failed; select the text manually.',
      newRecordAfterRead: 'Reading a new document starts a new history entry when you generate.',
      pendingDocumentHint: 'Generating will read {0} first and replace the current text with the extracted text.',
      editingHistory: 'Editing: {0}',
      historySourceTruncated: 'The saved source text for this map was truncated; regenerating may differ from the original result.',
      historyLimitHint: 'Up to {0} maps are kept; each saves up to {1} source characters.',
      canvasHint: 'Click + to expand levels; click a node for details',
      detailTitle: 'Node details',
      close: 'Close',
      noDetail: 'This node has no extra details. With DSH intelligence, each node can keep the specific content from the document.',
      detailCount: '{0} details',
      nodeHint: 'Press Enter for details',
      hasDetail: 'has details',
      canvasHintCollapsed: '{0} nodes collapsed · click + to expand, click a node for details; blue dot = has details',
      exportCollapsedHint: 'SVG/PNG export only the currently expanded nodes; Markdown includes all details.',
      historySourceTruncatedOnSave: 'History saves only the first ~120,000 source characters; this generation used the full input.',
      limitsHint: 'Long documents are analyzed in full when the model context allows; otherwise they are chunked. Up to about 300,000 characters, 400 nodes, 12 modules, and about 6,000 characters per node detail.',
      aiFallbackWarning: 'The model did not keep the parallel structure from the input, so the locally inferred structure was used.',
      aiChunkedWarning: 'The current model context is not large enough to analyze the whole document at once, so it was split into chunks and details may be compressed. Use a model with a larger context to preserve more.',
      aiBoardLimitWarning: 'The map reached the 400-node or 12-module limit, so some content may have been truncated. Split the document and generate it in parts.',
      aiDetailLimitWarning: 'Some node details reached the ~6,000-character limit and were truncated. Split the content into more child nodes.',
      aiOutputTruncatedWarning: 'The model output reached the current limit, so some content may be incomplete. Split the document or reduce the extra instructions.',
      aiSectionedInfo: 'The document is long; it was split into {0} chapter fragments, and the knowledge points were merged into one mind map.',
      aiChunkFallbackWarning: '{0} chapter fragments could not be processed by the model and were kept as raw excerpts. Retry to let the model process them.',
      aiPartialReplyWarning: 'Some fragments returned incomplete model output; the available content was used. Retry for a more complete result.',
      progressStart: 'Calling the DSH model…',
      progressUnderstand: 'DSH is reading the content and choosing a structure…',
      progressChunk: 'Analyzing chunk {0} of {1}…',
      progressMerge: 'Merging the chunks into one knowledge board…',
      progressWriting: 'Writing detailed content… ({0} characters)',
      aiUnparseable: 'DSH returned content that could not be turned into a map. Try again, or use local rules.',
      aiEmptyReply: 'The DSH model returned no usable content. Try again in a moment.',
      aiFailed: 'The DSH model call failed. Try again; if it keeps failing, check the model settings in DSH.',
    };

    function format(template, ...args) {
      return String(template == null ? '' : template).replace(/\{(\d+)\}/g, (_match, index) => {
        const value = args[Number(index)];
        return value == null ? '' : String(value);
      });
    }

    function apiUrl(pathname) {
      const relative = ('mindmap-studio' + pathname).replace(/^\/+/, '');
      if (typeof document === 'undefined') return '/' + relative;
      return new URL(relative, document.baseURI).pathname;
    }

    async function requestJson(pathname, options = {}) {
      const response = await fetch(apiUrl(pathname), {
        ...options,
        credentials: 'same-origin',
        headers: {
          'content-type': 'application/json',
          ...(options.headers || {}),
        },
      });
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (!response.ok || (payload && payload.ok === false)) {
        const error = new Error((payload && payload.error) || 'HTTP ' + response.status);
        error.code = payload && payload.code;
        error.hint = payload && payload.hint;
        error.status = response.status;
        throw error;
      }
      return payload || {};
    }

    /* ------------------------------------------------------------------ *
     *  Small presentational pieces
     * ------------------------------------------------------------------ */

    function Glyph({ name, size = 16 }) {
      const common = {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      };
      const strokeProps = {
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      };
      let children;
      if (name === 'logo') {
        children = [
          h('path', { key: 'a', d: 'M9 12h4l3-6', ...strokeProps }),
          h('path', { key: 'b', d: 'M13 12h5', ...strokeProps }),
          h('path', { key: 'c', d: 'M9 12h4l3 6', ...strokeProps }),
          h('rect', { key: 'd', x: 2.5, y: 9, width: 7, height: 6, rx: 2, fill: 'currentColor', stroke: 'none' }),
          h('circle', { key: 'e', cx: 18, cy: 6, r: 2.6, fill: 'none', ...strokeProps }),
          h('circle', { key: 'f', cx: 19.5, cy: 12, r: 2.6, fill: 'none', ...strokeProps }),
          h('circle', { key: 'g', cx: 18, cy: 18, r: 2.6, fill: 'none', ...strokeProps }),
        ];
      } else if (name === 'file') {
        children = [h('path', { key: 'a', d: 'M6 3h8l4 4v14H6z', ...strokeProps }), h('path', { key: 'b', d: 'M14 3v4h4', ...strokeProps })];
      } else if (name === 'spark') {
        children = [
          h('path', { key: 'a', d: 'M12 3l1.6 4.7L18 9.3l-4.4 1.6L12 15.6l-1.6-4.7L6 9.3l4.4-1.6z', ...strokeProps }),
          h('path', { key: 'b', d: 'M18.5 15.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z', ...strokeProps }),
        ];
      } else if (name === 'play') {
        children = [h('path', { key: 'a', d: 'M8 5l11 7-11 7z', ...strokeProps })];
      } else if (name === 'stop') {
        children = [h('rect', { key: 'a', x: 6, y: 6, width: 12, height: 12, rx: 2, ...strokeProps })];
      } else if (name === 'trash') {
        children = [
          h('path', { key: 'a', d: 'M4 7h16', ...strokeProps }),
          h('path', { key: 'b', d: 'M9 7V4h6v3', ...strokeProps }),
          h('path', { key: 'c', d: 'M7 7l1 13h8l1-13', ...strokeProps }),
        ];
      } else if (name === 'download') {
        children = [
          h('path', { key: 'a', d: 'M12 4v11', ...strokeProps }),
          h('path', { key: 'b', d: 'M7 11l5 5 5-5', ...strokeProps }),
          h('path', { key: 'c', d: 'M5 20h14', ...strokeProps }),
        ];
      } else if (name === 'fit') {
        children = [
          h('path', { key: 'a', d: 'M4 9V4h5', ...strokeProps }),
          h('path', { key: 'b', d: 'M20 9V4h-5', ...strokeProps }),
          h('path', { key: 'c', d: 'M4 15v5h5', ...strokeProps }),
          h('path', { key: 'd', d: 'M20 15v5h-5', ...strokeProps }),
        ];
      } else if (name === 'plus') {
        children = [h('path', { key: 'a', d: 'M12 5v14', ...strokeProps }), h('path', { key: 'b', d: 'M5 12h14', ...strokeProps })];
      } else if (name === 'minus') {
        children = [h('path', { key: 'a', d: 'M5 12h14', ...strokeProps })];
      } else if (name === 'history') {
        children = [
          h('path', { key: 'a', d: 'M4 12a8 8 0 1 0 2.3-5.7', ...strokeProps }),
          h('path', { key: 'b', d: 'M4 5v5h5', ...strokeProps }),
          h('path', { key: 'c', d: 'M12 8v4l3 2', ...strokeProps }),
        ];
      } else if (name === 'refresh') {
        children = [
          h('path', { key: 'a', d: 'M20 11a8 8 0 0 0-14.7-4', ...strokeProps }),
          h('path', { key: 'b', d: 'M4 4v5h5', ...strokeProps }),
          h('path', { key: 'c', d: 'M4 13a8 8 0 0 0 14.7 4', ...strokeProps }),
          h('path', { key: 'd', d: 'M20 20v-5h-5', ...strokeProps }),
        ];
      } else if (name === 'copy') {
        children = [
          h('rect', { key: 'a', x: 9, y: 9, width: 10, height: 11, rx: 2, ...strokeProps }),
          h('path', { key: 'b', d: 'M5 15V6a2 2 0 0 1 2-2h9', ...strokeProps }),
        ];
      } else if (name === 'check') {
        children = [h('path', { key: 'a', d: 'M5 12l4 4 10-10', ...strokeProps })];
      } else if (name === 'warning') {
        children = [
          h('path', { key: 'a', d: 'M12 4l9 16H3z', ...strokeProps }),
          h('path', { key: 'b', d: 'M12 9v5', ...strokeProps }),
          h('path', { key: 'c', d: 'M12 17h.01', ...strokeProps }),
        ];
      } else if (name === 'close') {
        children = [h('path', { key: 'a', d: 'M6 6l12 12', ...strokeProps }), h('path', { key: 'b', d: 'M18 6L6 18', ...strokeProps })];
      } else if (name === 'chevron') {
        children = [h('path', { key: 'a', d: 'M6 9l6 6 6-6', ...strokeProps })];
      } else if (name === 'chevronRight') {
        children = [h('path', { key: 'a', d: 'M9 6l6 6-6 6', ...strokeProps })];
      } else if (name === 'link') {
        children = [
          h('path', { key: 'a', d: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2', ...strokeProps }),
          h('path', { key: 'b', d: 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2', ...strokeProps }),
        ];
      } else if (name === 'folder') {
        children = [h('path', { key: 'a', d: 'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', ...strokeProps })];
      } else {
        children = [h('circle', { key: 'a', cx: 12, cy: 12, r: 8, ...strokeProps })];
      }
      return h('svg', { ...common, ...strokeProps, style: { display: 'block', flex: '0 0 auto' } }, children);
    }

    function Spinner() {
      return h('span', { className: 'mm-spinner', 'aria-hidden': true });
    }

    function Notice({ kind, title, children, onDismiss, dismissLabel }) {
      return h(
        'div',
        { className: 'mm-notice mm-notice-' + (kind || 'info'), role: kind === 'error' ? 'alert' : 'status' },
        h('div', { className: 'mm-notice-body' }, title ? h('strong', null, title) : null, children ? h('div', null, children) : null),
        onDismiss
          ? h(
              'button',
              { type: 'button', className: 'mm-btn mm-btn-ghost mm-btn-small', onClick: onDismiss, 'aria-label': dismissLabel || 'Dismiss' },
              h(Glyph, { name: 'close', size: 14 })
            )
          : null
      );
    }

    const MIN_ZOOM = 0.1;
    const MAX_ZOOM = 4;
    const AUTO_FIT_MAX_ZOOM = 1.22;
    const READABLE_MIN_ZOOM = 0.55;

    const state = { collapsed: new Set(), blockCount: 0, labels: {}, selectedKey: null };
    let measureContext = null;

    function ensureMeasureContext() {
      if (!measureContext) {
        const canvas = document.createElement('canvas');
        measureContext = canvas.getContext('2d');
      }
      return measureContext;
    }

    function defaultRenderLabels() {
      return {
        collapsedSuffix: '（已折叠）',
        expand: '展开分支',
        collapse: '折叠分支',
        defaultChain: '流程',
        defaultNetwork: '关系网络',
        defaultCard: '知识卡片',
        nodeHint: '按 Enter 查看详情',
        hasDetail: '有详情',
      };
    }

    function buildBoardSvg(svg, board, collapsed, labels, selectedKey) {
      ensureMeasureContext();
      state.collapsed = collapsed || new Set();
      state.blockCount = board.blocks.length;
      state.labels = Object.assign(defaultRenderLabels(), labels || {});
      state.selectedKey = selectedKey || null;

      svg.replaceChildren();
      const defs = createSvgElement('defs');
      const marker = createSvgElement('marker', {
        id: 'motu-arrow',
        viewBox: '0 0 10 10',
        refX: '8.2',
        refY: '5',
        markerWidth: '6',
        markerHeight: '6',
        orient: 'auto-start-reverse',
        markerUnits: 'strokeWidth',
      });
      marker.appendChild(createSvgElement('path', { d: 'M 0 1 L 9 5 L 0 9 z', fill: '#999999' }));
      defs.appendChild(marker);
      svg.appendChild(defs);

      const viewport = createSvgElement('g', { 'data-viewport': 'true' });
      const boardGroup = createSvgElement('g', { class: 'board' });
      viewport.appendChild(boardGroup);
      svg.appendChild(viewport);

      const layout = layoutBoard(board);
      for (const blockLayout of layout.layouts) boardGroup.appendChild(drawBlock(blockLayout));
      return {
        bounds: layout.bounds,
        viewport,
        nodeCount: countBoardNodes(board),
        blockCount: board.blocks.length,
      };
    }

    function collectCollapseKeys(board) {
      const keys = new Set();
      if (!board) return keys;
      for (const block of board.blocks) {
        if (block.type !== 'tree' || !block.root) continue;
        const visit = (node) => {
          if (!node) return;
          if (node.children && node.children.length) {
            keys.add(block.id + ':' + node.id);
            for (const child of node.children) visit(child);
          }
        };
        visit(block.root);
      }
      return keys;
    }

    function countBoardDetails(board) {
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

    function countHiddenNodes(board, collapsed) {
      if (!board || !Array.isArray(board.blocks)) return 0;
      let hidden = 0;
      for (const block of board.blocks) {
        if (block.type !== 'tree' || !block.root) continue;
        const visit = (node) => {
          if (!node) return;
          const children = node.children || [];
          if (children.length && collapsed.has(block.id + ':' + node.id)) {
            for (const child of children) hidden += countTreeNodes(child);
            return;
          }
          for (const child of children) visit(child);
        };
        visit(block.root);
      }
      return hidden;
    }

    function isNodeVisible(board, key, collapsed) {
      if (!board || !key) return false;
      const separator = String(key).indexOf(':');
      if (separator < 0) return false;
      const blockId = String(key).slice(0, separator);
      const nodeId = String(key).slice(separator + 1);
      const block = (board.blocks || []).find((item) => item.id === blockId);
      if (!block) return false;
      if (block.type !== 'tree') return true;
      const walk = (node, ancestorCollapsed) => {
        if (!node) return false;
        if (node.id === nodeId) return !ancestorCollapsed;
        const children = node.children || [];
        const nextCollapsed =
          ancestorCollapsed || (children.length > 0 && collapsed.has(blockId + ':' + node.id));
        for (const child of children) {
          if (walk(child, nextCollapsed)) return true;
        }
        return false;
      };
      return walk(block.root, false);
    }

    function findNodeInfo(board, key) {
      if (!board || !key) return null;
      const separator = String(key).indexOf(':');
      if (separator < 0) return null;
      const blockId = String(key).slice(0, separator);
      const nodeId = String(key).slice(separator + 1);
      const block = (board.blocks || []).find((item) => item.id === blockId);
      if (!block) return null;
      const blockTitle = block.title || '';
      const makePath = (trail) => {
        const path = [blockTitle, ...trail].filter(Boolean);
        if (path.length > 1 && path[0] === path[1]) path.shift();
        return path;
      };
      if (block.type === 'tree') {
        const walk = (node, trail) => {
          if (!node) return null;
          const nextTrail = trail.concat(node.text);
          if (node.id === nodeId) {
            return { block, node, title: node.text, detail: node.detail || '', path: makePath(nextTrail) };
          }
          for (const child of node.children || []) {
            const found = walk(child, nextTrail);
            if (found) return found;
          }
          return null;
        };
        return walk(block.root, []);
      }
      if (block.type === 'chain' || block.type === 'network') {
        const node = (block.nodes || []).find((item) => item.id === nodeId);
        if (!node) return null;
        return { block, node, title: node.text, detail: node.detail || '', path: makePath([node.text]) };
      }
      if (block.type === 'card') {
        const item = (block.items || []).find((entry) => entry.id === nodeId);
        if (!item) return null;
        return { block, node: item, title: item.text, detail: item.detail || '', path: makePath([item.text]) };
      }
      return null;
    }

    function detailQuote(detail, indent) {
      if (!detail) return [];
      return String(detail)
        .split(/\n/)
        .map((line) => indent + '> ' + line);
    }

    function treeToMarkdown(root) {
      if (!root) return '';
      const lines = ['# ' + root.text];
      if (root.detail) lines.push('', ...detailQuote(root.detail, ''));
      const emitBullets = (node, childDepth) => {
        for (const child of node.children || []) {
          const indent = '  '.repeat(Math.max(0, childDepth - 2));
          lines.push(indent + '- ' + child.text);
          if (child.detail) lines.push(...detailQuote(child.detail, indent + '  '));
          emitBullets(child, childDepth + 1);
        }
      };
      for (const branch of root.children || []) {
        lines.push('', '## ' + branch.text);
        if (branch.detail) lines.push('', ...detailQuote(branch.detail, ''));
        emitBullets(branch, 2);
      }
      return lines.join('\n') + '\n';
    }

    function boardToMarkdownClient(board, labels, tr) {
      if (!board || !Array.isArray(board.blocks) || !board.blocks.length) return '';
      state.labels = Object.assign(defaultRenderLabels(), labels || {});
      if (board.blocks.length === 1 && board.blocks[0].type === 'tree') {
        return treeToMarkdown(board.blocks[0].root);
      }
      const blockToMarkdown = (block) => {
        const title = defaultBlockTitle(block);
        if (block.type === 'tree') return treeToMarkdown(block.root).trimEnd();
        if (block.type === 'chain') {
          const lines = ['## ' + title, ''];
          block.nodes.forEach((node, index) => {
            lines.push(index + 1 + '. ' + node.text);
            if (node.detail) lines.push(...detailQuote(node.detail, '    '));
          });
          return lines.join('\n');
        }
        if (block.type === 'network') {
          const lines = ['## ' + title, '', '### ' + tr('markdownNodes'), ''];
          const textById = new Map();
          block.nodes.forEach((node) => {
            textById.set(node.id, node.text);
            lines.push('- ' + node.text);
            if (node.detail) lines.push(...detailQuote(node.detail, '  '));
          });
          if (block.edges && block.edges.length) {
            lines.push('', '### ' + tr('markdownRelations'), '');
            block.edges.forEach((edge) => {
              const from = textById.get(edge.from) || edge.from;
              const to = textById.get(edge.to) || edge.to;
              if (edge.label) {
                lines.push('- ' + from + (edge.directed ? ' --' + edge.label + '--> ' : ' —' + edge.label + '— ') + to);
              } else {
                lines.push('- ' + from + (edge.directed ? ' → ' : ' — ') + to);
              }
            });
          }
          return lines.join('\n');
        }
        const lines = ['## ' + title, ''];
        block.items.forEach((item) => {
          lines.push('- ' + item.text);
          if (item.detail) lines.push(...detailQuote(item.detail, '  '));
        });
        return lines.join('\n');
      };
      return board.blocks.map(blockToMarkdown).join('\n\n---\n\n') + '\n';
    }

    function boardDisplayTitleClient(board, tr) {
      if (!board) return '';
      if (board.title) return board.title;
      if (board.blocks.length === 1 && board.blocks[0].type === 'tree') return board.blocks[0].root.text;
      return tr('boardTitleFallback');
    }

    function safeFileName(text) {
      const cleaned = String(text || '')
        .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 36);
      return cleaned || 'mindmap';
    }

    function exportStamp() {
      const date = new Date();
      const pad = (value) => String(value).padStart(2, '0');
      return (
        date.getFullYear() +
        pad(date.getMonth() + 1) +
        pad(date.getDate()) +
        '-' +
        pad(date.getHours()) +
        pad(date.getMinutes())
      );
    }

    function downloadBlob(blob, filename) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2500);
    }

    function loadSvgImage(svgString) {
      return new Promise((resolve, reject) => {
        const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const image = new Image();
        image.onload = () => {
          URL.revokeObjectURL(url);
          resolve(image);
        };
        image.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('svg-image-failed'));
        };
        image.src = url;
      });
    }

    async function svgToPngBlob(svgString, width, height) {
      const image = await loadSvgImage(svgString);
      const maxDimension = 8192;
      const scale = Math.min(2, maxDimension / Math.max(1, width), maxDimension / Math.max(1, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('canvas-unavailable');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('png-failed'))), 'image/png');
      });
    }

    async function copyText(text) {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand && document.execCommand('copy');
      textarea.remove();
      if (!ok) throw new Error('copy-failed');
    }

    async function readSse(response, onEvent) {
      if (!response.ok) {
        let payload = null;
        try {
          payload = await response.json();
        } catch {
          payload = null;
        }
        const error = new Error((payload && payload.error) || 'HTTP ' + response.status);
        error.code = payload && payload.code;
        error.hint = payload && payload.hint;
        error.status = response.status;
        throw error;
      }
      if (!response.body) throw new Error('empty-stream');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let separatorIndex;
          while ((separatorIndex = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, separatorIndex);
            buffer = buffer.slice(separatorIndex + 2);
            for (const line of block.split('\n')) {
              if (!line.startsWith('data:')) continue;
              let payload;
              try {
                payload = JSON.parse(line.slice(5).trim());
              } catch {
                continue;
              }
              onEvent(payload);
            }
          }
        }
      } finally {
        try {
          await reader.cancel();
        } catch {
          // already closed
        }
      }
    }

    /* ------------------------------------------------------------------ *
     *  Interactive SVG view
     * ------------------------------------------------------------------ */

    function MindMapView({ board, collapsed, onToggleCollapse, labels, ariaLabel, apiRef, onZoomChange, selectedKey, onSelectNode }) {
      const svgRef = useRef(null);
      const containerRef = useRef(null);
      const viewportRef = useRef(null);
      const boundsRef = useRef(null);
      const viewRef = useRef({ x: 0, y: 0, k: 1 });
      const panRef = useRef(null);
      const draggedRef = useRef(false);
      const lastBoardRef = useRef(null);
      const lastCollapsedCountRef = useRef(null);
      const labelsRef = useRef(labels);
      labelsRef.current = labels;

      const applyViewTransform = useCallback((next) => {
        const group = viewportRef.current;
        if (group) {
          group.setAttribute(
            'transform',
            'translate(' + next.x + ' ' + next.y + ') scale(' + next.k + ')'
          );
        }
      }, []);

      const commitView = useCallback(
        (next) => {
          viewRef.current = next;
          applyViewTransform(next);
          if (onZoomChange) onZoomChange(next.k);
        },
        [applyViewTransform, onZoomChange]
      );

      const zoomTo = useCallback(
        (nextScale, clientX, clientY) => {
          const container = containerRef.current;
          const current = viewRef.current;
          const nextK = clamp(nextScale, MIN_ZOOM, MAX_ZOOM);
          if (!container || Math.abs(nextK - current.k) < 0.001) return;
          const rect = container.getBoundingClientRect();
          const anchorX = typeof clientX === 'number' ? clamp(clientX - rect.left, 0, rect.width) : rect.width / 2;
          const anchorY = typeof clientY === 'number' ? clamp(clientY - rect.top, 0, rect.height) : rect.height / 2;
          const worldX = (anchorX - current.x) / current.k;
          const worldY = (anchorY - current.y) / current.k;
          commitView({ x: anchorX - worldX * nextK, y: anchorY - worldY * nextK, k: nextK });
        },
        [commitView]
      );

      const fit = useCallback(() => {
        const container = containerRef.current;
        const bounds = boundsRef.current;
        if (!container || !bounds) return;
        const rect = container.getBoundingClientRect();
        if (rect.width < 20 || rect.height < 20) return;
        const paddingX = rect.width < 560 ? 26 : 52;
        const paddingTop = rect.height < 360 ? 22 : 38;
        const paddingBottom = rect.height < 360 ? 56 : 70;
        const availableWidth = Math.max(60, rect.width - paddingX * 2);
        const availableHeight = Math.max(60, rect.height - paddingTop - paddingBottom);
        const boundsWidth = Math.max(1, bounds.maxX - bounds.minX);
        const boundsHeight = Math.max(1, bounds.maxY - bounds.minY);
        const fitScale = Math.min(availableWidth / boundsWidth, availableHeight / boundsHeight);
        let scale;
        let x;
        let y;
        if (fitScale >= READABLE_MIN_ZOOM) {
          scale = clamp(fitScale, MIN_ZOOM, AUTO_FIT_MAX_ZOOM);
          x = paddingX + (availableWidth - boundsWidth * scale) / 2 - bounds.minX * scale;
          y = paddingTop + (availableHeight - boundsHeight * scale) / 2 - bounds.minY * scale;
        } else {
          scale = READABLE_MIN_ZOOM;
          const scaledWidth = boundsWidth * scale;
          x =
            scaledWidth > availableWidth
              ? paddingX - bounds.minX * scale
              : paddingX + (availableWidth - scaledWidth) / 2 - bounds.minX * scale;
          y = paddingTop - bounds.minY * scale;
        }
        commitView({ x, y, k: scale });
      }, [commitView]);

      const boundsFitCurrentView = useCallback((bounds) => {
        const container = containerRef.current;
        if (!container || !bounds) return true;
        const rect = container.getBoundingClientRect();
        if (rect.width < 20 || rect.height < 20) return true;
        const view = viewRef.current;
        const margin = 10;
        const left = bounds.minX * view.k + view.x;
        const right = bounds.maxX * view.k + view.x;
        const top = bounds.minY * view.k + view.y;
        const bottom = bounds.maxY * view.k + view.y;
        return (
          left >= margin &&
          top >= margin &&
          right <= rect.width - margin &&
          bottom <= rect.height - margin
        );
      }, []);

      const buildExport = useCallback(() => {
        const svg = svgRef.current;
        const bounds = boundsRef.current;
        if (!svg || !bounds) return null;
        const padding = 44;
        const width = Math.ceil(bounds.maxX - bounds.minX + padding * 2);
        const height = Math.ceil(bounds.maxY - bounds.minY + padding * 2);
        const minX = bounds.minX - padding;
        const minY = bounds.minY - padding;
        const clone = svg.cloneNode(true);
        clone.removeAttribute('id');
        clone.removeAttribute('class');
        clone.removeAttribute('role');
        clone.removeAttribute('aria-label');
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        clone.setAttribute('width', String(width));
        clone.setAttribute('height', String(height));
        clone.setAttribute('viewBox', minX + ' ' + minY + ' ' + width + ' ' + height);
        const viewport = clone.querySelector('[data-viewport]');
        if (viewport) viewport.removeAttribute('transform');
        for (const toggle of clone.querySelectorAll('.collapse-toggle')) toggle.remove();
        for (const selected of clone.querySelectorAll('.node-selected')) selected.classList.remove('node-selected');
        const background = createSvgElement('rect', {
          x: minX,
          y: minY,
          width: width,
          height: height,
          fill: '#ffffff',
        });
        clone.insertBefore(background, clone.firstChild);
        return {
          svgString: '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone),
          width: width,
          height: height,
        };
      }, []);

      useEffect(() => {
        const svg = svgRef.current;
        if (!svg || !board) return;
        const active = document.activeElement;
        let focusAttr = null;
        if (active && typeof active.getAttribute === 'function') {
          const collapseKey = active.getAttribute('data-collapse-key');
          const nodeKey = active.getAttribute('data-node-key');
          if (collapseKey) focusAttr = { attr: 'data-collapse-key', value: collapseKey };
          else if (nodeKey) focusAttr = { attr: 'data-node-key', value: nodeKey };
        }
        const result = buildBoardSvg(svg, board, collapsed, labelsRef.current, selectedKey);
        viewportRef.current = result.viewport;
        boundsRef.current = result.bounds;
        const isNewBoard = lastBoardRef.current !== board;
        lastBoardRef.current = board;
        const collapsedCount = collapsed ? collapsed.size : 0;
        const previousCount = lastCollapsedCountRef.current;
        const expanded = previousCount !== null && collapsedCount < previousCount;
        lastCollapsedCountRef.current = collapsedCount;
        if (isNewBoard) {
          window.requestAnimationFrame(() => fit());
        } else if (expanded && !boundsFitCurrentView(result.bounds)) {
          window.requestAnimationFrame(() => fit());
        } else {
          applyViewTransform(viewRef.current);
        }
        if (focusAttr) {
          const escaped =
            typeof CSS !== 'undefined' && CSS.escape
              ? CSS.escape(focusAttr.value)
              : String(focusAttr.value).replace(/["\\]/g, '\\$&');
          const target = svg.querySelector('[' + focusAttr.attr + '="' + escaped + '"]');
          if (target && typeof target.focus === 'function') target.focus();
        }
      }, [board, collapsed, labels, selectedKey, fit, applyViewTransform, boundsFitCurrentView]);

      useEffect(() => {
        const container = containerRef.current;
        if (!container || typeof ResizeObserver === 'undefined') return undefined;
        let frame = 0;
        const observer = new ResizeObserver(() => {
          if (frame) window.cancelAnimationFrame(frame);
          frame = window.requestAnimationFrame(() => fit());
        });
        observer.observe(container);
        return () => {
          if (frame) window.cancelAnimationFrame(frame);
          observer.disconnect();
        };
      }, [fit]);

      useEffect(() => {
        const container = containerRef.current;
        if (!container) return undefined;
        const onWheel = (event) => {
          event.preventDefault();
          const factor = Math.exp(-event.deltaY * 0.0015);
          zoomTo(viewRef.current.k * factor, event.clientX, event.clientY);
        };
        container.addEventListener('wheel', onWheel, { passive: false });
        return () => container.removeEventListener('wheel', onWheel);
      }, [zoomTo]);

      useEffect(() => {
        if (!apiRef) return undefined;
        apiRef.current = {
          fit,
          zoomIn: () => zoomTo(viewRef.current.k * 1.2),
          zoomOut: () => zoomTo(viewRef.current.k / 1.2),
          exportSvg: buildExport,
        };
        return () => {
          apiRef.current = null;
        };
      }, [apiRef, fit, zoomTo, buildExport]);

      const handleClick = (event) => {
        if (draggedRef.current) {
          draggedRef.current = false;
          return;
        }
        const toggle = event.target && event.target.closest ? event.target.closest('.collapse-toggle') : null;
        if (toggle) {
          const key = toggle.getAttribute('data-collapse-key');
          if (key) onToggleCollapse(key);
          return;
        }
        const node = event.target && event.target.closest ? event.target.closest('.node-group') : null;
        if (node) {
          const key = node.getAttribute('data-node-key');
          if (key) onSelectNode(key);
          return;
        }
        onSelectNode(null);
      };

      const handleKeyDown = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const toggle = event.target && event.target.closest ? event.target.closest('.collapse-toggle') : null;
        if (toggle) {
          event.preventDefault();
          const key = toggle.getAttribute('data-collapse-key');
          if (key) onToggleCollapse(key);
          return;
        }
        const node = event.target && event.target.closest ? event.target.closest('.node-group') : null;
        if (!node) return;
        event.preventDefault();
        const key = node.getAttribute('data-node-key');
        if (key) onSelectNode(key);
      };

      const handlePointerDown = (event) => {
        if (event.button !== 0) return;
        draggedRef.current = false;
        const toggle = event.target && event.target.closest ? event.target.closest('.collapse-toggle') : null;
        if (toggle) return;
        const container = containerRef.current;
        if (!container) return;
        panRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          originX: viewRef.current.x,
          originY: viewRef.current.y,
          captured: false,
        };
      };

      const handlePointerMove = (event) => {
        const pan = panRef.current;
        if (!pan || pan.pointerId !== event.pointerId) return;
        const distance = Math.hypot(event.clientX - pan.startX, event.clientY - pan.startY);
        if (!draggedRef.current) {
          if (distance <= 3) return;
          draggedRef.current = true;
          if (!pan.captured) {
            const container = containerRef.current;
            if (container) {
              try {
                container.setPointerCapture(event.pointerId);
                pan.captured = true;
              } catch {
                // Pointer capture is optional.
              }
            }
          }
        }
        commitView({
          x: pan.originX + (event.clientX - pan.startX),
          y: pan.originY + (event.clientY - pan.startY),
          k: viewRef.current.k,
        });
      };

      const handlePointerUp = (event) => {
        const pan = panRef.current;
        if (!pan || pan.pointerId !== event.pointerId) return;
        panRef.current = null;
        if (pan.captured) {
          const container = containerRef.current;
          if (container) {
            try {
              container.releasePointerCapture(event.pointerId);
            } catch {
              // Pointer capture was not held.
            }
          }
        }
      };

      return h(
        'div',
        {
          ref: containerRef,
          className: 'mm-canvas',
          onPointerDown: handlePointerDown,
          onPointerMove: handlePointerMove,
          onPointerUp: handlePointerUp,
          onPointerCancel: handlePointerUp,
        },
        h('svg', {
          ref: svgRef,
          className: 'mm-map-svg',
          xmlns: 'http://www.w3.org/2000/svg',
          role: 'group',
          'aria-label': ariaLabel,
          onClick: handleClick,
          onKeyDown: handleKeyDown,
        })
      );
    }

    function fileToBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('file-read-failed'));
        reader.readAsDataURL(file);
      });
    }

    function sourceKindLabel(source, tr) {
      if (!source) return '';
      if (source.kind === 'file') return tr('sourceFile');
      if (source.kind === 'url') return tr('sourceUrl');
      if (source.kind === 'upload') return tr('sourceUpload');
      if (source.kind === 'text') return tr('sourceText');
      return source.kind || tr('sourceText');
    }

    function formatDateTime(timestamp) {
      try {
        return new Date(timestamp).toLocaleString();
      } catch {
        return '';
      }
    }

    function SidebarIcon({ size }) {
      return h(Glyph, { name: 'logo', size: typeof size === 'number' ? size : 18 });
    }

    function MindMapPanel({ t, localeCtx }) {
      const [localeTick, setLocaleTick] = useState(0);
      useEffect(() => {
        if (!localeCtx || typeof localeCtx.subscribe !== 'function') return undefined;
        return localeCtx.subscribe(() => setLocaleTick((value) => value + 1));
      }, [localeCtx]);

      const tr = useCallback(
        (key) => {
          let value = '';
          try {
            value = t(key);
          } catch {
            value = '';
          }
          if (value && value !== key) return value;
          return TE[key] || key;
        },
        [t, localeTick]
      );

      const labels = useMemo(
        () => ({
          collapsedSuffix: tr('collapsedSuffix'),
          expand: tr('toggleExpand'),
          collapse: tr('toggleCollapse'),
          defaultChain: tr('defaultChain'),
          defaultNetwork: tr('defaultNetwork'),
          defaultCard: tr('defaultCard'),
          nodeHint: tr('nodeHint'),
          hasDetail: tr('hasDetail'),
        }),
        [tr]
      );

      const [tab, setTab] = useState('edit');
      const [sourceText, setSourceText] = useState('');
      const [docLink, setDocLink] = useState('');
      const [selectedFile, setSelectedFile] = useState(null);
      const [sourceInfo, setSourceInfo] = useState(null);
      const [sourceMode, setSourceMode] = useState('text');
      const [mode, setMode] = useState('ai');
      const [preferredType, setPreferredType] = useState('auto');
      const [instructions, setInstructions] = useState('');
      const [board, setBoard] = useState(null);
      const [collapsed, setCollapsed] = useState(() => new Set());
      const [selectedNodeKey, setSelectedNodeKey] = useState(null);
      const [history, setHistory] = useState([]);
      const [historyLoading, setHistoryLoading] = useState(false);
      const [currentDocId, setCurrentDocId] = useState(null);
      const [status, setStatus] = useState(null);
      const [serviceError, setServiceError] = useState('');
      const [busy, setBusy] = useState('');
      const [busyMessage, setBusyMessage] = useState('');
      const [notice, setNotice] = useState(null);
      const [zoom, setZoom] = useState(1);
      const [exportOpen, setExportOpen] = useState(false);
      const [dragActive, setDragActive] = useState(false);
      const abortRef = useRef(null);
      const mapApiRef = useRef(null);
      const fileInputRef = useRef(null);
      const menuRef = useRef(null);
      const exportTriggerRef = useRef(null);
      const detailRef = useRef(null);

      const aiUnavailable = Boolean(status && (!status.model || !status.llmAvailable));
      const pendingDocument = Boolean(docLink.trim() || selectedFile);
      const usingPendingDocument = sourceMode === 'document' && pendingDocument;
      const pendingDocumentLabel = selectedFile ? selectedFile.name : docLink.trim();
      const hasSource = Boolean(sourceText.trim()) || usingPendingDocument;
      const canGenerate = hasSource && !busy && !(mode === 'ai' && aiUnavailable);

      const showError = useCallback(
        (error) => {
          if (!error) return;
          if (error.name === 'AbortError' || error.code === 'aborted') {
            setNotice({ kind: 'info', message: tr('cancelled') });
            return;
          }
          if (error.code === 'scanned_pdf') {
            setNotice({ kind: 'warning', title: tr('scannedTitle'), message: tr('scannedDetail') });
            return;
          }
          if (error.code === 'no_model' || error.code === 'model_auth') {
            setNotice({ kind: 'warning', title: tr('errorTitle'), message: tr('modelUnavailableHint') });
            return;
          }
          const mapped = {
            unparseable_reply: 'aiUnparseable',
            empty_reply: 'aiEmptyReply',
            empty_chunk: 'aiEmptyReply',
            empty_input: 'readFirst',
          };
          if (mapped[error.code]) {
            setNotice({ kind: 'error', title: tr('errorTitle'), message: tr(mapped[error.code]) });
            return;
          }
          if (error.code === 'ai_failed' || error.code === 'no_llm') {
            setNotice({
              kind: 'error',
              title: tr('errorTitle'),
              message: tr('aiFailed'),
              detail: error.message || '',
            });
            return;
          }
          setNotice({
            kind: 'error',
            title: tr('errorTitle'),
            message: error.message || String(error),
            detail: error.hint || '',
          });
        },
        [tr]
      );

      const loadStatus = useCallback(async () => {
        try {
          const res = await requestJson('/api/status');
          setStatus(res);
          setServiceError('');
          if (!(res.model && res.llmAvailable)) {
            setMode((previous) => (previous === 'ai' ? 'local' : previous));
          }
        } catch (error) {
          setServiceError(error && error.message ? error.message : String(error));
        }
      }, []);

      const loadHistory = useCallback(async () => {
        setHistoryLoading(true);
        try {
          const res = await requestJson('/api/documents');
          setHistory(Array.isArray(res.documents) ? res.documents : []);
        } catch (error) {
          setNotice({
            kind: 'error',
            title: tr('errorTitle'),
            message: format(tr('historyLoadFailed'), error && error.message ? error.message : String(error)),
          });
        } finally {
          setHistoryLoading(false);
        }
      }, [tr]);

      useEffect(() => {
        loadStatus();
        loadHistory();
      }, [loadStatus, loadHistory]);

      useEffect(
        () => () => {
          if (abortRef.current) abortRef.current.abort();
        },
        []
      );

      useEffect(() => {
        if (!exportOpen) return undefined;
        const handleDown = (event) => {
          if (menuRef.current && !menuRef.current.contains(event.target)) setExportOpen(false);
        };
        document.addEventListener('mousedown', handleDown);
        return () => document.removeEventListener('mousedown', handleDown);
      }, [exportOpen]);

      const applyBoard = useCallback((nextBoard) => {
        setBoard(nextBoard);
        setCollapsed(collectCollapseKeys(nextBoard));
        setSelectedNodeKey(null);
        setExportOpen(false);
      }, []);

      const saveGenerated = useCallback(
        async (nextBoard, text, info) => {
          const res = await requestJson('/api/documents', {
            method: 'POST',
            body: JSON.stringify({
              id: currentDocId || undefined,
              title: nextBoard.title,
              sourceText: text,
              source: info,
              board: nextBoard,
            }),
          });
          setCurrentDocId(res.id);
          const meta = {
            id: res.id,
            title: res.title,
            createdAt: res.createdAt,
            updatedAt: res.updatedAt,
            source: res.source,
            blockCount: res.blockCount,
            nodeCount: res.nodeCount,
            detailCount: res.detailCount,
          };
          setHistory((previous) => [meta, ...previous.filter((item) => item.id !== res.id)]);
          return res;
        },
        [currentDocId]
      );

      const performRead = useCallback(async () => {
        const hadCurrentDoc = Boolean(currentDocId);
        let source = null;
        if (docLink.trim()) {
          const value = docLink.trim();
          source = /^https?:\/\//i.test(value) ? { kind: 'url', value } : { kind: 'file', value };
        } else if (selectedFile) {
          if (selectedFile.size > 30 * 1024 * 1024) throw new Error(tr('fileTooLarge'));
          const base64 = await fileToBase64(selectedFile);
          source = { kind: 'upload', fileName: selectedFile.name, base64 };
        } else {
          throw new Error(tr('readFirst'));
        }

        const controller = new AbortController();
        abortRef.current = controller;
        setBusy('reading');
        setBusyMessage(tr('reading'));
        setNotice(null);
        try {
          const res = await requestJson('/api/extract', {
            method: 'POST',
            body: JSON.stringify({ source }),
            signal: controller.signal,
          });
          setSourceText(res.text || '');
          setSourceInfo(res.source || null);
          setSelectedFile(null);
          setDocLink('');
          setSourceMode('text');
          setCurrentDocId(null);
          const warnings = [];
          if (hadCurrentDoc) warnings.push(tr('newRecordAfterRead'));
          if (res.truncated) warnings.push(tr('truncatedNotice'));
          if (res.pages && res.pagesWithText != null && res.pagesWithText < res.pages) {
            warnings.push(format(tr('readMissingPages'), res.pages - res.pagesWithText));
          }
          const pagesText = res.pages ? format(tr('readPages'), res.pages) : '';
          setNotice({
            kind: warnings.length ? 'warning' : 'success',
            message: format(tr('readDone'), Number(res.chars || 0).toLocaleString(), pagesText),
            detail: warnings.join(' '),
          });
          return res;
        } finally {
          abortRef.current = null;
          setBusy('');
          setBusyMessage('');
        }
      }, [docLink, selectedFile, tr, currentDocId]);

      const handleReadClick = async () => {
        try {
          await performRead();
        } catch (error) {
          showError(error);
        }
      };

      const handleGenerate = async () => {
        if (busy) return;
        try {
          let text = sourceText.trim();
          let info = sourceInfo;
          if (usingPendingDocument) {
            const read = await performRead();
            text = String(read.text || '').trim();
            info = read.source || info;
          }
          if (!text) {
            setNotice({ kind: 'warning', message: tr('readFirst') });
            return;
          }
          if (mode === 'ai' && aiUnavailable) {
            setNotice({ kind: 'warning', title: tr('errorTitle'), message: tr('modelUnavailableHint') });
            return;
          }

          const controller = new AbortController();
          abortRef.current = controller;
          setBusy('generating');
          setBusyMessage(tr('generating'));
          setNotice(null);
          setExportOpen(false);

          let nextBoard = null;
          const warnings = [];
          let doneMessage = '';

          if (mode === 'local') {
            const res = await requestJson('/api/generate', {
              method: 'POST',
              body: JSON.stringify({ mode: 'local', text, type: preferredType, instructions }),
              signal: controller.signal,
            });
            nextBoard = res.board;
            if (res.stats && res.stats.truncated) warnings.push(tr('localTruncated'));
            doneMessage = tr('localDone');
          } else {
            const response = await fetch(apiUrl('/api/generate'), {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ mode: 'ai', text, type: preferredType, instructions }),
              signal: controller.signal,
            });
            let done = null;
            await readSse(response, (event) => {
              if (event.type === 'status' || event.type === 'progress') {
                if (event.stage === 'chunk') {
                  setBusyMessage(
                    format(tr('progressChunk'), Number(event.current || 0), Number(event.total || 0))
                  );
                } else if (event.stage === 'merge') {
                  setBusyMessage(tr('progressMerge'));
                } else if (event.stage === 'understand') {
                  setBusyMessage(tr('progressUnderstand'));
                } else if (event.stage === 'writing') {
                  setBusyMessage(format(tr('progressWriting'), Number(event.chars || 0).toLocaleString()));
                } else {
                  setBusyMessage(tr('progressStart'));
                }
              } else if (event.type === 'done') {
                done = event;
              } else if (event.type === 'error') {
                const error = new Error(event.error || 'ai-failed');
                error.code = event.code;
                error.hint = event.hint;
                throw error;
              }
            });
            if (!done) throw new Error(tr('generating'));
            nextBoard = done.board;
            const codes = Array.isArray(done.warningCodes) ? done.warningCodes : [];
            if (codes.includes('truncated') || (!codes.length && done.stats && done.stats.truncated)) {
              warnings.push(
                format(
                  tr('aiTruncated'),
                  Number(done.stats && done.stats.usedChars ? done.stats.usedChars : 0).toLocaleString(),
                  done.stats ? done.stats.totalChunks || 0 : 0,
                  done.stats ? done.stats.chunkLimit || 0 : 0
                )
              );
            }
            if (codes.includes('fallback_inferred')) warnings.push(tr('aiFallbackWarning'));
            if (codes.includes('chunked_compressed')) warnings.push(tr('aiChunkedWarning'));
            if (codes.includes('board_limit')) warnings.push(tr('aiBoardLimitWarning'));
            if (codes.includes('detail_limit')) warnings.push(tr('aiDetailLimitWarning'));
            if (codes.includes('output_truncated')) warnings.push(tr('aiOutputTruncatedWarning'));
            if (codes.includes('sectioned')) {
              warnings.push(format(tr('aiSectionedInfo'), done.stats && done.stats.usedChunks ? done.stats.usedChunks : 0));
            }
            if (codes.includes('chunk_fallback')) {
              warnings.push(format(tr('aiChunkFallbackWarning'), done.stats && done.stats.fallbackChunks ? done.stats.fallbackChunks : 0));
            }
            if (codes.includes('partial_reply')) warnings.push(tr('aiPartialReplyWarning'));
            if (!codes.length && Array.isArray(done.warnings)) {
              for (const warning of done.warnings) {
                if (/内容较长/.test(String(warning))) continue;
                warnings.push(String(warning));
              }
            }
            doneMessage = tr('aiDone');
          }

          if (!nextBoard) throw new Error('empty-board');
          applyBoard(nextBoard);
          let saveNote = '';
          let saved = true;
          try {
            const saveResult = await saveGenerated(nextBoard, text, info || { kind: 'text', name: tr('sourceText') });
            saveNote = tr('saved');
            if (saveResult && saveResult.source && saveResult.source.truncated) {
              warnings.push(tr('historySourceTruncatedOnSave'));
            }
          } catch (saveError) {
            saved = false;
            saveNote = format(
              tr('saveFailed'),
              saveError && saveError.message ? saveError.message : String(saveError)
            );
          }
          setNotice({
            kind: saved ? 'success' : 'warning',
            message: doneMessage,
            detail: [warnings.join(' '), saveNote].filter(Boolean).join(' '),
          });
        } catch (error) {
          showError(error);
        } finally {
          abortRef.current = null;
          setBusy('');
          setBusyMessage('');
        }
      };

      const handleLoadDocument = async (id) => {
        if (busy) return;
        setBusy('loading');
        setBusyMessage(tr('loading'));
        setNotice(null);
        try {
          const res = await requestJson('/api/documents/' + encodeURIComponent(id));
          const doc = res.document;
          applyBoard(doc.board);
          setSourceText(doc.sourceText || '');
          setSourceInfo(doc.source || null);
          setCurrentDocId(doc.id);
          setDocLink(
            doc.source && (doc.source.kind === 'file' || doc.source.kind === 'url')
              ? doc.source.value || ''
              : ''
          );
          setSelectedFile(null);
          setSourceMode('text');
          setTab('edit');
          if (doc.source && doc.source.truncated) {
            setNotice({ kind: 'warning', message: tr('historySourceTruncated') });
          }
        } catch (error) {
          showError(error);
        } finally {
          setBusy('');
          setBusyMessage('');
        }
      };

      const handleDeleteDocument = async (item) => {
        if (busy) return;
        if (!window.confirm(format(tr('historyDeleteConfirm'), item.title))) return;
        try {
          await requestJson('/api/documents/' + encodeURIComponent(item.id), { method: 'DELETE' });
          setHistory((previous) => previous.filter((entry) => entry.id !== item.id));
          if (currentDocId === item.id) setCurrentDocId(null);
        } catch (error) {
          showError(error);
        }
      };

      const handleNew = () => {
        if (busy) return;
        applyBoard(null);
        setSourceText('');
        setSourceInfo(null);
        setDocLink('');
        setSelectedFile(null);
        setSourceMode('text');
        setCurrentDocId(null);
        setTab('edit');
        setNotice(null);
        setInstructions('');
        setPreferredType('auto');
      };

      const handleClear = () => {
        if (busy) return;
        setSourceText('');
        setSourceInfo(null);
        setDocLink('');
        setSelectedFile(null);
        setSourceMode('text');
        setNotice(null);
      };

      const handleExample = (text) => {
        if (busy) return;
        setSourceText(text);
        setSourceInfo({ kind: 'text', name: tr('sourceText') });
        setSourceMode('text');
        setSelectedFile(null);
        setDocLink('');
        setCurrentDocId(null);
        setNotice(null);
        setTab('edit');
      };

      const handleChooseFile = () => {
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
          fileInputRef.current.click();
        }
      };

      const handleFileChange = (event) => {
        const file = event.target.files && event.target.files[0];
        if (file) {
          setSelectedFile(file);
          setSourceInfo(null);
          setDocLink('');
          setSourceMode('document');
          setCurrentDocId(null);
          setNotice(null);
        }
      };

      const handleDragOver = (event) => {
        event.preventDefault();
        setDragActive(true);
      };

      const handleDragLeave = (event) => {
        event.preventDefault();
        setDragActive(false);
      };

      const handleDrop = (event) => {
        event.preventDefault();
        setDragActive(false);
        const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
        if (file) {
          setSelectedFile(file);
          setSourceInfo(null);
          setDocLink('');
          setSourceMode('document');
          setCurrentDocId(null);
          setNotice(null);
        }
      };

      const handleSourceKeyDown = (event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          handleGenerate();
        }
      };

      const handleDocKeyDown = (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          handleReadClick();
        }
      };

      const handleCancel = () => {
        if (abortRef.current) abortRef.current.abort();
      };

      const handleToggleCollapse = useCallback((key) => {
        setCollapsed((previous) => {
          const next = new Set(previous);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      }, []);

      const handleSelectNode = useCallback((key) => {
        if (!key) {
          setSelectedNodeKey(null);
          return;
        }
        setSelectedNodeKey((previous) => (previous === key ? null : key));
      }, []);

      const handleFit = () => {
        if (mapApiRef.current && mapApiRef.current.fit) mapApiRef.current.fit();
      };

      const handleZoomIn = () => {
        if (mapApiRef.current && mapApiRef.current.zoomIn) mapApiRef.current.zoomIn();
      };

      const handleZoomOut = () => {
        if (mapApiRef.current && mapApiRef.current.zoomOut) mapApiRef.current.zoomOut();
      };

      const handleCollapseAll = () => {
        setCollapsed(collectCollapseKeys(board));
      };

      const handleExpandAll = () => {
        setCollapsed(new Set());
      };

      const boardTitle = board ? boardDisplayTitleClient(board, tr) : '';
      const currentDoc = currentDocId ? history.find((item) => item.id === currentDocId) : null;
      const selectedNode = useMemo(() => findNodeInfo(board, selectedNodeKey), [board, selectedNodeKey]);
      useEffect(() => {
        if (!selectedNodeKey) return;
        if (!isNodeVisible(board, selectedNodeKey, collapsed)) setSelectedNodeKey(null);
      }, [board, collapsed, selectedNodeKey]);
      useEffect(() => {
        if (!selectedNodeKey) return;
        if (detailRef.current) detailRef.current.focus();
      }, [selectedNodeKey]);
      useEffect(() => {
        if (!selectedNodeKey) return undefined;
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            setSelectedNodeKey(null);
          }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
      }, [selectedNodeKey]);
      const detailCount = board ? countBoardDetails(board) : 0;
      const hiddenNodeCount = board && collapsed.size > 0 ? countHiddenNodes(board, collapsed) : 0;
      const exportPrefix = safeFileName(tr('title'));

      const handleExportSvg = () => {
        const exported = mapApiRef.current && mapApiRef.current.exportSvg ? mapApiRef.current.exportSvg() : null;
        if (!exported) {
          setNotice({ kind: 'warning', message: tr('nothingToExport') });
          return;
        }
        downloadBlob(
          new Blob([exported.svgString], { type: 'image/svg+xml;charset=utf-8' }),
          exportPrefix + '-' + safeFileName(boardTitle) + '-' + exportStamp() + '.svg'
        );
        setExportOpen(false);
        setNotice({ kind: 'success', message: tr('exportedSvg') });
      };

      const handleExportPng = async () => {
        try {
          const exported = mapApiRef.current && mapApiRef.current.exportSvg ? mapApiRef.current.exportSvg() : null;
          if (!exported) {
            setNotice({ kind: 'warning', message: tr('nothingToExport') });
            return;
          }
          const blob = await svgToPngBlob(exported.svgString, exported.width, exported.height);
          downloadBlob(blob, exportPrefix + '-' + safeFileName(boardTitle) + '-' + exportStamp() + '.png');
          setExportOpen(false);
          setNotice({ kind: 'success', message: tr('exportedPng') });
        } catch (error) {
          const message =
            error && error.message === 'svg-image-failed'
              ? tr('svgFailed')
              : error && error.message === 'png-failed'
                ? tr('pngFailed')
                : error && error.message
                  ? error.message
                  : String(error);
          setNotice({ kind: 'error', title: tr('errorTitle'), message: format(tr('exportFailed'), message) });
        }
      };

      const buildMarkdown = () => boardToMarkdownClient(board, labels, tr);

      const handleExportMarkdown = () => {
        const markdown = buildMarkdown();
        if (!markdown) {
          setNotice({ kind: 'warning', message: tr('nothingToExport') });
          return;
        }
        downloadBlob(
          new Blob([markdown], { type: 'text/markdown;charset=utf-8' }),
          exportPrefix + '-' + safeFileName(boardTitle) + '-' + exportStamp() + '.md'
        );
        setExportOpen(false);
        setNotice({ kind: 'success', message: tr('exportedMarkdown') });
      };

      const handleCopyMarkdown = async () => {
        try {
          const markdown = buildMarkdown();
          if (!markdown) {
            setNotice({ kind: 'warning', message: tr('nothingToExport') });
            return;
          }
          await copyText(markdown);
          setExportOpen(false);
          setNotice({ kind: 'success', message: tr('copied') });
        } catch {
          setNotice({ kind: 'error', title: tr('errorTitle'), message: tr('copyFailed') });
        }
      };

      let modelText = tr('modelLoading');
      let modelTitle = '';
      if (status) {
        if (status.model) {
          modelText = format(tr('modelChip'), status.model.provider, status.model.model);
        } else {
          modelText = tr('modelUnavailable');
          modelTitle = status.modelError || '';
        }
      } else if (serviceError) {
        modelText = tr('serviceUnavailable');
        modelTitle = serviceError;
      }
      if (status && status.modelError) modelTitle = status.modelError;
      const limits = status && status.limits ? status.limits : { documents: 60, sourceChars: 120000 };

      let sourceChip = '';
      if (sourceInfo) sourceChip = sourceInfo.name || sourceKindLabel(sourceInfo, tr);
      else if (selectedFile) sourceChip = selectedFile.name;

      const noticeView = notice
        ? h(
            Notice,
            {
              kind: notice.kind,
              title: notice.title,
              onDismiss: () => setNotice(null),
              dismissLabel: tr('dismiss'),
            },
            notice.message ? h('div', null, notice.message) : null,
            notice.detail ? h('div', { className: 'mm-notice-detail' }, notice.detail) : null
          )
        : null;

      const sourceSection = h(
        'div',
        { className: 'mm-section' },
        h(
          'div',
          { className: 'mm-section-head' },
          h('span', { className: 'mm-section-title' }, tr('sourceTitle')),
          h(
            'button',
            {
              type: 'button',
              className: 'mm-btn mm-btn-ghost mm-btn-small',
              onClick: handleClear,
              disabled: Boolean(busy) || !(sourceText || docLink || selectedFile),
            },
            tr('clear')
          )
        ),
        h(
          'div',
          {
            className: 'mm-drop' + (dragActive ? ' mm-drop-active' : ''),
            onDragOver: handleDragOver,
            onDragLeave: handleDragLeave,
            onDrop: handleDrop,
          },
          h('textarea', {
            className: 'mm-textarea mm-source-textarea',
            value: sourceText,
            onChange: (event) => {
              setSourceText(event.target.value);
              setSourceMode('text');
              setSelectedFile(null);
              setDocLink('');
            },
            placeholder: tr('sourcePlaceholder'),
            spellCheck: false,
            onKeyDown: handleSourceKeyDown,
            'aria-label': tr('sourceTitle'),
          }),
          h(
            'div',
            { className: 'mm-source-meta' },
            sourceChip
              ? h(
                  'span',
                  { className: 'mm-chip' },
                  h(Glyph, { name: 'file', size: 12 }),
                  h('span', { className: 'mm-chip-text' }, sourceChip)
                )
              : null,
            h('span', { className: 'mm-muted' }, format(tr('charCount'), sourceText.length.toLocaleString()))
          )
        ),
        h('div', { className: 'mm-field' },
          h('span', { className: 'mm-label' }, tr('docLabel')),
          h(
            'div',
            { className: 'mm-doc-row' },
            h('input', {
              className: 'mm-input',
              type: 'text',
              value: docLink,
              onChange: (event) => {
                setDocLink(event.target.value);
                setSourceInfo(null);
                setSelectedFile(null);
                setSourceMode('document');
                setCurrentDocId(null);
              },
              placeholder: tr('docPlaceholder'),
              onKeyDown: handleDocKeyDown,
              'aria-label': tr('docLabel'),
              disabled: Boolean(busy),
            }),
            h(
              'button',
              {
                type: 'button',
                className: 'mm-btn',
                onClick: handleReadClick,
                disabled: Boolean(busy) || !(docLink.trim() || selectedFile),
              },
              h(Glyph, { name: 'link', size: 15 }),
              tr('readDocument')
            ),
            h(
              'button',
              { type: 'button', className: 'mm-btn', onClick: handleChooseFile, disabled: Boolean(busy) },
              h(Glyph, { name: 'folder', size: 15 }),
              tr('chooseFile')
            )
          )
        ),
        selectedFile
          ? h(
              'div',
              { className: 'mm-source-meta' },
              h(
                'span',
                { className: 'mm-chip' },
                h(Glyph, { name: 'file', size: 12 }),
                h('span', { className: 'mm-chip-text' }, format(tr('selectedFile'), selectedFile.name))
              )
            )
          : null,
        usingPendingDocument
          ? h('div', { className: 'mm-hint mm-hint-strong' }, format(tr('pendingDocumentHint'), pendingDocumentLabel))
          : null,
        h('div', { className: 'mm-hint' }, tr('dropHint')),
        h('input', {
          ref: fileInputRef,
          type: 'file',
          accept: '.pdf,.docx,.txt,.md,.markdown,.html,.htm',
          style: { display: 'none' },
          onChange: handleFileChange,
        })
      );

      const modeSection = h(
        'div',
        { className: 'mm-section' },
        h('span', { className: 'mm-label' }, tr('modeTitle')),
        h(
          'div',
          { className: 'mm-segmented', role: 'group', 'aria-label': tr('modeTitle') },
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': mode === 'local',
              className: 'mm-segment' + (mode === 'local' ? ' mm-segment-active' : ''),
              onClick: () => setMode('local'),
              disabled: Boolean(busy),
            },
            h(Glyph, { name: 'play', size: 14 }),
            tr('modeLocal')
          ),
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': mode === 'ai',
              className: 'mm-segment' + (mode === 'ai' ? ' mm-segment-active' : ''),
              onClick: () => setMode('ai'),
              disabled: Boolean(busy) || aiUnavailable,
              title: aiUnavailable ? tr('modelUnavailableHint') : '',
            },
            h(Glyph, { name: 'spark', size: 14 }),
            tr('modeAI')
          )
        ),
        h('div', { className: 'mm-hint' }, mode === 'ai' ? tr('modeAIHint') : tr('modeLocalHint')),
        aiUnavailable
          ? h(Notice, { kind: 'warning', title: tr('modelUnavailable') }, h('div', null, tr('modelUnavailableHint')))
          : null,
        mode === 'ai'
          ? h(
              'label',
              { className: 'mm-field' },
              h('span', { className: 'mm-label' }, tr('typeTitle')),
              h(
                'select',
                {
                  className: 'mm-select',
                  value: preferredType,
                  onChange: (event) => setPreferredType(event.target.value),
                  disabled: Boolean(busy),
                },
                h('option', { value: 'auto' }, tr('typeAuto')),
                h('option', { value: 'tree' }, tr('typeTree')),
                h('option', { value: 'chain' }, tr('typeChain')),
                h('option', { value: 'network' }, tr('typeNetwork')),
                h('option', { value: 'card' }, tr('typeCard'))
              )
            )
          : null,
        mode === 'ai'
          ? h(
              'label',
              { className: 'mm-field' },
              h('span', { className: 'mm-label' }, tr('extraTitle')),
              h('textarea', {
                className: 'mm-textarea mm-textarea-small',
                value: instructions,
                onChange: (event) => setInstructions(event.target.value),
                placeholder: tr('extraPlaceholder'),
                rows: 2,
                spellCheck: false,
                disabled: Boolean(busy),
              })
            )
          : null
      );

      const generateSection = h(
        'div',
        { className: 'mm-section mm-generate-section' },
        h(
          'div',
          { className: 'mm-generate-row' },
          h(
            'button',
            {
              type: 'button',
              className: 'mm-btn mm-btn-primary mm-generate',
              onClick: handleGenerate,
              disabled: !canGenerate,
            },
            busy === 'generating' ? h(Spinner) : h(Glyph, { name: mode === 'ai' ? 'spark' : 'play', size: 16 }),
            mode === 'ai' ? tr('generateAI') : tr('generateLocal')
          ),
          busy === 'reading' || busy === 'generating'
            ? h(
                'button',
                { type: 'button', className: 'mm-btn', onClick: handleCancel },
                h(Glyph, { name: 'stop', size: 14 }),
                tr('cancel')
              )
            : null
        ),
        h('div', { className: 'mm-hint' }, mode === 'ai' ? tr('modeAIHint') : tr('modeLocalHint')),
        mode === 'ai' ? h('div', { className: 'mm-hint' }, tr('limitsHint')) : null
      );

      const editContent = h(
        'div',
        { className: 'mm-side-body' },
        sourceSection,
        modeSection,
        generateSection
      );

      const historyContent = h(
        'div',
        { className: 'mm-side-body' },
        h(
          'div',
          { className: 'mm-section-head' },
          h('span', { className: 'mm-section-title' }, tr('historyTitle')),
          h(
            'button',
            {
              type: 'button',
              className: 'mm-btn mm-btn-ghost mm-btn-small',
              onClick: loadHistory,
              disabled: historyLoading || Boolean(busy),
            },
            h(Glyph, { name: 'refresh', size: 14 }),
            tr('refresh')
          )
        ),
        historyLoading
          ? h('div', { className: 'mm-inline-loading' }, h(Spinner), h('span', null, tr('loading')))
          : null,
        !historyLoading && !history.length
          ? h('div', { className: 'mm-history-empty' }, tr('historyEmpty'))
          : null,
        h(
          'div',
          { className: 'mm-history-list' },
          history.map((item) =>
            h(
              'div',
              { key: item.id, className: 'mm-history-item' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'mm-history-main',
                  onClick: () => handleLoadDocument(item.id),
                  disabled: Boolean(busy),
                  title: tr('historyOpen'),
                },
                h('span', { className: 'mm-history-title' }, item.title || tr('untitled')),
                h(
                  'span',
                  { className: 'mm-history-meta' },
                  [sourceKindLabel(item.source, tr), item.source && item.source.name ? item.source.name : '']
                    .filter(Boolean)
                    .join(' · ')
                ),
                h(
                  'span',
                  { className: 'mm-history-meta' },
                  format(tr('historyNodes'), Number(item.nodeCount || 0), Number(item.blockCount || 0)) +
                    (Number(item.detailCount || 0) > 0
                      ? ' · ' + format(tr('detailCount'), Number(item.detailCount))
                      : '') +
                    ' · ' +
                    format(tr('historyUpdated'), formatDateTime(item.updatedAt))
                ),
                h(
                  'span',
                  { className: 'mm-history-open-icon', 'aria-hidden': true },
                  h(Glyph, { name: 'chevronRight', size: 14 })
                )
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mm-btn mm-btn-ghost mm-btn-icon mm-history-delete',
                  onClick: () => handleDeleteDocument(item),
                  disabled: Boolean(busy),
                  'aria-label': tr('historyDelete') + ' ' + (item.title || ''),
                  title: tr('historyDelete'),
                },
                h(Glyph, { name: 'trash', size: 15 })
              )
            )
          )
        ),
        h(
          'div',
          { className: 'mm-hint' },
          format(tr('historyLimitHint'), limits.documents, limits.sourceChars)
        )
      );

      const toolbar = board
        ? h(
            'div',
            { className: 'mm-toolbar' },
            h(
              'div',
              { className: 'mm-toolbar-group' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'mm-btn mm-btn-ghost mm-btn-icon',
                  onClick: handleZoomOut,
                  title: tr('zoomOut'),
                  'aria-label': tr('zoomOut'),
                },
                h(Glyph, { name: 'minus', size: 15 })
              ),
              h('span', { className: 'mm-zoom', 'aria-live': 'polite' }, Math.round(zoom * 100) + '%'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mm-btn mm-btn-ghost mm-btn-icon',
                  onClick: handleZoomIn,
                  title: tr('zoomIn'),
                  'aria-label': tr('zoomIn'),
                },
                h(Glyph, { name: 'plus', size: 15 })
              ),
              h(
                'button',
                { type: 'button', className: 'mm-btn', onClick: handleFit, title: tr('fit') },
                h(Glyph, { name: 'fit', size: 15 }),
                tr('fit')
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mm-btn',
                  onClick: handleCollapseAll,
                  disabled: !board || collapsed.size === collectCollapseKeys(board).size,
                },
                tr('collapseAll')
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mm-btn',
                  onClick: handleExpandAll,
                  disabled: collapsed.size === 0,
                },
                tr('expandAll')
              )
            ),
            h(
              'div',
              {
                className: 'mm-toolbar-group mm-menu-anchor',
                ref: menuRef,
                onBlur: (event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setExportOpen(false);
                },
              },
              h(
                'button',
                {
                  type: 'button',
                  ref: exportTriggerRef,
                  className: 'mm-btn',
                  onClick: () => setExportOpen((value) => !value),
                  'aria-expanded': exportOpen,
                },
                h(Glyph, { name: 'download', size: 15 }),
                tr('export'),
                h(Glyph, { name: 'chevron', size: 14 })
              ),
              exportOpen
                ? h(
                    'div',
                    {
                      className: 'mm-menu',
                      onKeyDown: (event) => {
                        if (event.key === 'Escape') {
                          setExportOpen(false);
                          if (exportTriggerRef.current) exportTriggerRef.current.focus();
                        }
                      },
                    },
                    collapsed.size > 0
                      ? h('div', { className: 'mm-menu-hint' }, tr('exportCollapsedHint'))
                      : null,
                    h(
                      'button',
                      { type: 'button', className: 'mm-menu-item', onClick: handleExportSvg },
                      h(Glyph, { name: 'download', size: 15 }),
                      tr('exportSvg')
                    ),
                    h(
                      'button',
                      { type: 'button', className: 'mm-menu-item', onClick: handleExportPng },
                      h(Glyph, { name: 'download', size: 15 }),
                      tr('exportPng')
                    ),
                    h(
                      'button',
                      { type: 'button', className: 'mm-menu-item', onClick: handleExportMarkdown },
                      h(Glyph, { name: 'download', size: 15 }),
                      tr('exportMarkdown')
                    ),
                    h(
                      'button',
                      { type: 'button', className: 'mm-menu-item', onClick: handleCopyMarkdown },
                      h(Glyph, { name: 'copy', size: 15 }),
                      tr('copyMarkdown')
                    )
                  )
                : null
            )
          )
        : null;

      const busyBar = busy
        ? h(
            'div',
            { className: 'mm-busy-bar', role: 'status' },
            h(Spinner),
            h('span', { className: 'mm-busy-text' }, busyMessage || tr('loading')),
            busy === 'reading' || busy === 'generating'
              ? h(
                  'button',
                  { type: 'button', className: 'mm-btn mm-btn-ghost mm-btn-small', onClick: handleCancel },
                  h(Glyph, { name: 'stop', size: 14 }),
                  tr('cancel')
                )
              : null
          )
        : null;

      const emptyState = h(
        'div',
        { className: 'mm-empty' },
        h('div', { className: 'mm-empty-icon' }, h(Glyph, { name: 'logo', size: 40 })),
        h('div', { className: 'mm-empty-title' }, tr('emptyTitle')),
        h('div', { className: 'mm-empty-desc' }, tr('emptyDesc')),
        h(
          'div',
          { className: 'mm-examples' },
          h('div', { className: 'mm-examples-title' }, tr('examplesTitle')),
          h(
            'div',
            { className: 'mm-example-row' },
            h(
              'button',
              { type: 'button', className: 'mm-example', onClick: () => handleExample(tr('example1')) },
              tr('example1')
            ),
            h(
              'button',
              { type: 'button', className: 'mm-example', onClick: () => handleExample(tr('example2')) },
              tr('example2')
            )
          )
        ),
        h('div', { className: 'mm-hint' }, tr('emptyLocalNote'))
      );

      const detailPanel = selectedNode
        ? h(
            'aside',
            { className: 'mm-detail', 'aria-label': tr('detailTitle'), tabIndex: -1, ref: detailRef },
            h(
              'div',
              { className: 'mm-detail-head' },
              h(
                'div',
                { className: 'mm-detail-heading' },
                h(
                  'div',
                  { className: 'mm-detail-kicker', title: selectedNode.path.join(' / ') },
                  selectedNode.path.slice(0, -1).join(' / ') || tr('detailTitle')
                ),
                h('div', { className: 'mm-detail-title' }, selectedNode.title)
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'mm-btn mm-btn-ghost mm-btn-icon',
                  onClick: () => setSelectedNodeKey(null),
                  'aria-label': tr('close'),
                  title: tr('close'),
                },
                h(Glyph, { name: 'close', size: 16 })
              )
            ),
            h(
              'div',
              { className: 'mm-detail-body' },
              selectedNode.detail
                ? h('div', { className: 'mm-detail-text' }, selectedNode.detail)
                : h('div', { className: 'mm-detail-empty' }, tr('noDetail'))
            )
          )
        : null;

      const canvasColumn = h(
        'div',
        { className: 'mm-canvas-col' },
        toolbar,
        busyBar,
        h(
          'div',
          { className: 'mm-stage' },
          board
            ? h(
                'div',
                { className: 'mm-canvas-shell' },
                h(MindMapView, {
                  board,
                  collapsed,
                  onToggleCollapse: handleToggleCollapse,
                  labels,
                  ariaLabel: format(tr('mindmapAria'), boardTitle),
                  apiRef: mapApiRef,
                  onZoomChange: setZoom,
                  selectedKey: selectedNodeKey,
                  onSelectNode: handleSelectNode,
                })
              )
            : emptyState,
          board && collapsed.size > 0
            ? h('div', { className: 'mm-canvas-tip' }, format(tr('canvasHintCollapsed'), hiddenNodeCount))
            : null,
          detailPanel
        ),
        board
          ? h(
              'div',
              { className: 'mm-footer' },
              h(
                'span',
                { className: 'mm-footer-stats' },
                format(tr('stats'), Number(countBoardNodes(board)), board.blocks.length) +
                  (detailCount ? ' · ' + format(tr('detailCount'), detailCount) : '')
              ),
              sourceChip || currentDocId
                ? h(
                    'span',
                    { className: 'mm-footer-source' },
                    currentDocId
                      ? format(tr('editingHistory'), currentDoc ? currentDoc.title : tr('saved'))
                      : sourceChip
                  )
                : null
            )
          : null
      );

      return h(
        'div',
        { className: 'mm-root' },
        h('style', null, MM_CSS),
        h(
          'header',
          { className: 'mm-header' },
          h(
            'div',
            { className: 'mm-brand' },
            h('span', { className: 'mm-brand-icon' }, h(Glyph, { name: 'logo', size: 22 })),
            h(
              'div',
              null,
              h('div', { className: 'mm-title' }, tr('title')),
              h('div', { className: 'mm-subtitle' }, tr('subtitle'))
            )
          ),
          h(
            'div',
            {
              className:
                'mm-model' + (status && status.model && status.llmAvailable ? ' mm-model-ok' : ' mm-model-warn'),
              title: modelTitle,
            },
            h('span', { className: 'mm-model-dot', 'aria-hidden': true }),
            h('span', { className: 'mm-model-text' }, modelText)
          )
        ),
        serviceError
          ? h(
              Notice,
              { kind: 'error', title: tr('serviceUnavailable') },
              h('div', null, format(tr('serviceError'), serviceError))
            )
          : null,
        h(
          'div',
          { className: 'mm-body' },
          h(
            'aside',
            { className: 'mm-side' },
            h(
              'div',
              { className: 'mm-side-head' },
              h(
                'div',
                { className: 'mm-tabs', role: 'group' },
                h(
                  'button',
                  {
                    type: 'button',
                    'aria-pressed': tab === 'edit',
                    className: 'mm-tab' + (tab === 'edit' ? ' mm-tab-active' : ''),
                    onClick: () => setTab('edit'),
                  },
                  tr('editTab')
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    'aria-pressed': tab === 'history',
                    className: 'mm-tab' + (tab === 'history' ? ' mm-tab-active' : ''),
                    onClick: () => setTab('history'),
                  },
                  tr('historyTab'),
                  history.length ? h('span', { className: 'mm-tab-count' }, history.length) : null
                )
              ),
              h(
                'button',
                { type: 'button', className: 'mm-btn mm-btn-ghost mm-btn-small', onClick: handleNew, disabled: Boolean(busy) },
                h(Glyph, { name: 'plus', size: 14 }),
                tr('newButton')
              )
            ),
            noticeView,
            tab === 'edit' ? editContent : historyContent
          ),
          canvasColumn
        )
      );
    }

    const MM_CSS = `
      .mm-root {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 560px;
        min-width: 0;
        background: var(--dsw-alias-bg-base);
        color: var(--dsw-alias-label-primary);
        font-family: inherit;
        overflow: hidden;
      }
      .mm-root *, .mm-root *::before, .mm-root *::after {
        box-sizing: border-box;
      }
      .mm-root button, .mm-root input, .mm-root textarea, .mm-root select {
        font: inherit;
        color: inherit;
      }
      .mm-root button:focus-visible, .mm-root input:focus-visible, .mm-root textarea:focus-visible, .mm-root select:focus-visible {
        outline: 2px solid var(--dsw-alias-brand-primary);
        outline-offset: 2px;
      }
      .mm-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 18px 24px 14px;
        flex: 0 0 auto;
      }
      .mm-brand {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }
      .mm-brand-icon {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 38px;
        height: 38px;
        border-radius: 11px;
        background: var(--dsw-alias-bg-layer-2);
        color: var(--dsw-alias-brand-primary);
        flex: 0 0 auto;
      }
      .mm-title {
        font-size: 17px;
        font-weight: 650;
        line-height: 1.3;
      }
      .mm-subtitle {
        margin-top: 2px;
        font-size: 12px;
        color: var(--dsw-alias-label-secondary);
        line-height: 1.4;
      }
      .mm-model {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        min-width: 0;
        max-width: 46%;
        padding: 5px 10px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-1);
        font-size: 11.5px;
        color: var(--dsw-alias-label-secondary);
        white-space: nowrap;
      }
      .mm-model-text {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .mm-model-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        flex: 0 0 auto;
        background: var(--dsw-alias-state-idle-primary);
      }
      .mm-model-ok .mm-model-dot { background: var(--dsw-alias-state-success-primary); }
      .mm-model-warn .mm-model-dot { background: var(--dsw-alias-state-warn-primary); }
      .mm-body {
        display: grid;
        grid-template-columns: minmax(300px, 372px) minmax(0, 1fr);
        gap: 16px;
        padding: 0 24px 24px;
        flex: 1 1 auto;
        min-height: 0;
      }
      .mm-side {
        display: flex;
        flex-direction: column;
        min-height: 0;
        min-width: 0;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 14px;
        background: var(--dsw-alias-bg-layer-1);
        overflow: hidden;
      }
      .mm-side-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 12px;
        border-bottom: 1px solid var(--dsw-alias-border-l1);
        flex: 0 0 auto;
      }
      .mm-tabs {
        display: flex;
        align-items: center;
        gap: 4px;
        min-width: 0;
      }
      .mm-tab {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 10px;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--dsw-alias-label-secondary);
        cursor: pointer;
        font-size: 13px;
      }
      .mm-tab:hover { background: var(--dsw-alias-bg-layer-2); }
      .mm-tab-active {
        background: var(--dsw-alias-bg-layer-2);
        color: var(--dsw-alias-label-primary);
        font-weight: 600;
      }
      .mm-tab-count {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 17px;
        height: 17px;
        padding: 0 5px;
        border-radius: 999px;
        background: var(--dsw-alias-border-l1);
        color: var(--dsw-alias-label-secondary);
        font-size: 10.5px;
        font-weight: 600;
      }
      .mm-side-body {
        display: flex;
        flex-direction: column;
        gap: 16px;
        min-height: 0;
        padding: 14px;
        overflow: auto;
      }
      .mm-section {
        display: flex;
        flex-direction: column;
        gap: 10px;
        min-width: 0;
      }
      .mm-section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .mm-section-title {
        font-size: 13px;
        font-weight: 650;
      }
      .mm-label {
        display: block;
        font-size: 12px;
        font-weight: 600;
        color: var(--dsw-alias-label-secondary);
      }
      .mm-hint {
        font-size: 11.5px;
        line-height: 1.5;
        color: var(--dsw-alias-label-secondary);
      }
      .mm-hint-strong {
        color: var(--dsw-alias-label-primary);
        font-weight: 600;
      }
      .mm-muted {
        font-size: 11.5px;
        color: var(--dsw-alias-label-secondary);
      }
      .mm-field {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
      }
      .mm-textarea, .mm-input, .mm-select {
        width: 100%;
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 9px;
        background: var(--dsw-alias-bg-base);
        color: var(--dsw-alias-label-primary);
        font-size: 13px;
        line-height: 1.5;
        padding: 9px 10px;
        min-width: 0;
      }
      .mm-textarea {
        resize: vertical;
        font-family: inherit;
      }
      .mm-source-textarea {
        min-height: 170px;
        border-color: transparent;
        border-radius: 10px;
        background: transparent;
        padding: 10px 12px;
      }
      .mm-source-textarea:focus { border-color: transparent; outline: none; }
      .mm-textarea-small { min-height: 58px; resize: vertical; }
      .mm-drop {
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 10px;
        background: var(--dsw-alias-bg-base);
        overflow: hidden;
        transition: border-color 120ms ease, background 120ms ease;
      }
      .mm-drop:focus-within { border-color: var(--dsw-alias-brand-primary); }
      .mm-drop-active {
        border-color: var(--dsw-alias-brand-primary);
        background: var(--dsw-alias-bg-layer-2);
      }
      .mm-source-meta {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        min-width: 0;
      }
      .mm-chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        max-width: 100%;
        padding: 3px 8px;
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-2);
        border: 1px solid var(--dsw-alias-border-l1);
        font-size: 11px;
        color: var(--dsw-alias-label-secondary);
      }
      .mm-chip-text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .mm-doc-row {
        display: flex;
        align-items: stretch;
        gap: 6px;
        flex-wrap: wrap;
      }
      .mm-doc-row .mm-input {
        flex: 1 1 190px;
        min-width: 0;
      }
      .mm-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 7px 11px;
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 9px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-primary);
        font-size: 12.5px;
        cursor: pointer;
        white-space: nowrap;
        transition: background 120ms ease, border-color 120ms ease, opacity 120ms ease;
      }
      .mm-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
      .mm-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .mm-btn-primary {
        border-color: transparent;
        background: var(--dsw-alias-brand-primary);
        color: #ffffff;
        font-weight: 600;
      }
      .mm-btn-primary:hover:not(:disabled) { filter: brightness(1.06); background: var(--dsw-alias-brand-primary); }
      .mm-btn-ghost {
        border-color: transparent;
        background: transparent;
      }
      .mm-btn-ghost:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
      .mm-btn-icon { padding: 7px; }
      .mm-btn-small { padding: 5px 8px; font-size: 11.5px; }
      .mm-segmented {
        display: flex;
        gap: 4px;
        padding: 3px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 10px;
        background: var(--dsw-alias-bg-base);
      }
      .mm-segment {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        flex: 1 1 0;
        padding: 7px 8px;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--dsw-alias-label-secondary);
        font-size: 12.5px;
        cursor: pointer;
      }
      .mm-segment:disabled { opacity: 0.55; cursor: not-allowed; }
      .mm-segment-active {
        background: var(--dsw-alias-bg-layer-2);
        color: var(--dsw-alias-label-primary);
        font-weight: 600;
      }
      .mm-generate-section {
        padding-top: 2px;
      }
      .mm-generate-row {
        display: flex;
        align-items: stretch;
        gap: 6px;
      }
      .mm-generate { flex: 1 1 auto; padding: 10px 12px; font-size: 13px; }
      .mm-canvas-col {
        display: flex;
        flex-direction: column;
        gap: 10px;
        min-height: 0;
        min-width: 0;
      }
      .mm-toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        flex: 0 0 auto;
      }
      .mm-toolbar-group {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        min-width: 0;
      }
      .mm-menu-anchor { position: relative; }
      .mm-zoom {
        min-width: 42px;
        text-align: center;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
        color: var(--dsw-alias-label-secondary);
      }
      .mm-menu {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        z-index: 20;
        display: flex;
        flex-direction: column;
        min-width: 178px;
        padding: 5px;
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 10px;
        background: var(--dsw-alias-bg-overlay);
      }
      .mm-menu-hint {
        padding: 5px 9px 7px;
        font-size: 11px;
        line-height: 1.5;
        color: var(--dsw-alias-label-secondary);
      }
      .mm-menu-item {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 9px;
        border: 0;
        border-radius: 7px;
        background: transparent;
        color: var(--dsw-alias-label-primary);
        font-size: 12.5px;
        text-align: left;
        cursor: pointer;
      }
      .mm-menu-item:hover { background: var(--dsw-alias-bg-layer-2); }
      .mm-busy-bar {
        display: flex;
        align-items: center;
        gap: 9px;
        padding: 7px 11px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 10px;
        background: var(--dsw-alias-bg-layer-1);
        font-size: 12px;
        color: var(--dsw-alias-label-secondary);
        flex: 0 0 auto;
      }
      .mm-busy-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .mm-stage {
        position: relative;
        display: flex;
        flex: 1 1 auto;
        min-height: 0;
        min-width: 0;
      }
      .mm-canvas-tip {
        position: absolute;
        top: 10px;
        left: 10px;
        z-index: 4;
        max-width: min(520px, calc(100% - 20px));
        padding: 5px 9px;
        line-height: 1.5;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 999px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-secondary);
        font-size: 11.5px;
        pointer-events: none;
      }
      .mm-canvas-shell {
        flex: 1 1 auto;
        min-height: 300px;
        min-width: 0;
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 14px;
        overflow: hidden;
        background: #ffffff;
      }
      .mm-canvas {
        position: relative;
        width: 100%;
        height: 100%;
        min-height: 300px;
        overflow: hidden;
        background: #ffffff;
        cursor: grab;
        touch-action: none;
        user-select: none;
      }
      .mm-canvas:active { cursor: grabbing; }
      .mm-map-svg {
        display: block;
        width: 100%;
        height: 100%;
        font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Segoe UI", sans-serif;
      }
      .mm-map-svg text { user-select: none; }
      .mm-map-svg .collapse-toggle { cursor: pointer; }
      .mm-map-svg .collapse-toggle:focus-visible { outline: none; }
      .mm-map-svg .collapse-toggle:focus-visible circle {
        stroke: var(--dsw-alias-brand-primary);
        stroke-width: 2.6;
      }
      .mm-map-svg .node-clickable { cursor: pointer; }
      .mm-map-svg .node-selected .node-box {
        stroke: var(--dsw-alias-brand-primary);
        stroke-width: 2.6;
      }
      .mm-map-svg .node-group:focus { outline: none; }
      .mm-map-svg .node-group:focus-visible .node-box {
        stroke: var(--dsw-alias-brand-primary);
        stroke-width: 2.6;
      }
      .mm-map-svg .card-node:focus-visible .card-hit {
        fill: var(--dsw-alias-bg-layer-2);
        fill-opacity: 0.75;
      }
      .mm-map-svg .card-hit { pointer-events: all; }
      .mm-map-svg .card-node.node-selected .card-hit {
        fill: var(--dsw-alias-bg-layer-2);
        fill-opacity: 0.75;
      }
      .mm-map-svg .detail-dot { pointer-events: none; }
      .mm-detail {
        flex: 0 0 340px;
        min-width: 0;
        max-width: 340px;
        z-index: 6;
        display: flex;
        flex-direction: column;
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 14px;
        background: var(--dsw-alias-bg-layer-1);
        overflow: hidden;
      }
      .mm-detail:focus { outline: none; }
      .mm-detail-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        padding: 12px 14px;
        border-bottom: 1px solid var(--dsw-alias-border-l1);
        flex: 0 0 auto;
      }
      .mm-detail-heading { min-width: 0; }
      .mm-detail-kicker {
        font-size: 11px;
        line-height: 1.4;
        color: var(--dsw-alias-label-secondary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .mm-detail-title {
        margin-top: 2px;
        font-size: 15px;
        font-weight: 650;
        line-height: 1.4;
        overflow-wrap: anywhere;
      }
      .mm-detail-body {
        flex: 1 1 auto;
        min-height: 0;
        overflow: auto;
        padding: 14px;
      }
      .mm-detail-text {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        font-size: 12.5px;
        line-height: 1.7;
        color: var(--dsw-alias-label-primary);
      }
      .mm-detail-empty {
        font-size: 12px;
        line-height: 1.7;
        color: var(--dsw-alias-label-secondary);
      }
      .mm-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex: 0 0 auto;
        font-size: 11.5px;
        color: var(--dsw-alias-label-secondary);
      }
      .mm-footer-source {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 50%;
      }
      .mm-empty {
        flex: 1 1 auto;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
        padding: 32px;
        min-height: 300px;
        border: 1px dashed var(--dsw-alias-border-l2);
        border-radius: 14px;
        background: var(--dsw-alias-bg-layer-1);
        text-align: center;
      }
      .mm-empty-icon { color: var(--dsw-alias-brand-primary); }
      .mm-empty-title { font-size: 16px; font-weight: 650; }
      .mm-empty-desc { max-width: 430px; font-size: 12.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
      .mm-examples { margin-top: 6px; }
      .mm-examples-title { margin-bottom: 7px; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
      .mm-example-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 7px; }
      .mm-example {
        padding: 6px 10px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 999px;
        background: var(--dsw-alias-bg-base);
        color: var(--dsw-alias-label-primary);
        font-size: 12px;
        cursor: pointer;
      }
      .mm-example:hover { border-color: var(--dsw-alias-brand-primary); }
      .mm-notice {
        display: flex;
        align-items: flex-start;
        gap: 9px;
        padding: 9px 11px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-left-width: 3px;
        border-radius: 9px;
        background: var(--dsw-alias-bg-base);
        font-size: 12px;
        line-height: 1.5;
        color: var(--dsw-alias-label-primary);
      }
      .mm-notice-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
      .mm-notice-detail { color: var(--dsw-alias-label-secondary); }
      .mm-notice-error { border-left-color: var(--dsw-alias-state-error-primary); }
      .mm-notice-warning { border-left-color: var(--dsw-alias-state-warn-primary); }
      .mm-notice-success { border-left-color: var(--dsw-alias-state-success-primary); }
      .mm-notice-info { border-left-color: var(--dsw-alias-state-idle-primary); }
      .mm-side > .mm-notice { margin: 10px 12px 0; }
      .mm-root > .mm-notice { margin: 0 24px 10px; }
      .mm-history-list { display: flex; flex-direction: column; gap: 7px; }
      .mm-history-item {
        display: flex;
        align-items: stretch;
        gap: 4px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 10px;
        background: var(--dsw-alias-bg-base);
        overflow: hidden;
      }
      .mm-history-item:hover { border-color: var(--dsw-alias-border-l2); }
      .mm-history-main {
        position: relative;
        flex: 1 1 auto;
        min-width: 0;
        padding-right: 30px;
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 3px;
        padding: 9px 10px;
        border: 0;
        background: transparent;
        text-align: left;
        cursor: pointer;
      }
      .mm-history-main:disabled { opacity: 0.6; cursor: default; }
      .mm-history-open-icon {
        position: absolute;
        right: 8px;
        top: 50%;
        transform: translateY(-50%);
        display: flex;
        color: var(--dsw-alias-label-secondary);
      }
      .mm-history-title {
        font-size: 12.5px;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .mm-history-meta {
        font-size: 11px;
        color: var(--dsw-alias-label-secondary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .mm-history-delete { margin: 5px 5px 5px 0; align-self: center; }
      .mm-history-empty { padding: 22px 8px; text-align: center; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
      .mm-inline-loading { display: flex; align-items: center; gap: 8px; padding: 8px 2px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .mm-spinner {
        display: inline-block;
        width: 14px;
        height: 14px;
        border: 2px solid var(--dsw-alias-border-l2);
        border-top-color: var(--dsw-alias-brand-primary);
        border-radius: 50%;
        animation: mm-spin 0.8s linear infinite;
        flex: 0 0 auto;
      }
      @keyframes mm-spin { to { transform: rotate(360deg); } }
      @media (max-width: 1200px) {
        .mm-detail {
          position: absolute;
          left: 0;
          right: 0;
          top: auto;
          bottom: 0;
          width: auto;
          max-width: none;
          height: min(52%, 420px);
          border-radius: 14px 14px 0 0;
        }
      }
      @media (max-width: 900px) {
        .mm-header { padding: 14px 16px 10px; }
        .mm-body {
          grid-template-columns: minmax(0, 1fr);
          grid-template-rows: auto minmax(380px, 1fr);
          padding: 0 16px 16px;
          overflow: auto;
        }
        .mm-side { max-height: 46vh; }
        .mm-canvas-shell { min-height: 380px; }
        .mm-model { max-width: 48%; }
      }
    `;

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NS, { zh: TE, en: EN }),
          'mindmap-studio: locale dictionaries'
        );
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'mindmap-studio',
              order: 30,
              label: () => t('title'),
            },
            (owner) => h(SidebarIcon, { size: owner && owner.size })
          )
        );
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: 'mindmap-studio' }, () =>
            h(MindMapPanel, { t, localeCtx: ctx.locale })
          )
        );
      },
    };


  },
});
