import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { countBoardDetails, countBoardNodes, sanitizeBoard } from './board.js';

const MAX_DOCUMENTS = 60;
const MAX_SOURCE_CHARS = 120000;

export class StoreError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = 'StoreError';
    this.code = options.code || 'store_failed';
    this.status = options.status || 400;
  }
}

function dataDirectory() {
  const profile = process.env.DSH_PROFILE_DIR;
  if (profile) return path.join(profile, 'mindmap-studio');
  return path.join(os.homedir(), '.dsh', 'mindmap-studio');
}

function documentTitle(doc, board) {
  const explicit = String(doc.title || board.title || '').trim();
  if (explicit) return explicit.slice(0, 120);
  const first = board.blocks && board.blocks[0];
  if (!first) return '未命名导图';
  if (first.type === 'tree' && first.root && first.root.text) return first.root.text.slice(0, 120);
  if (first.type === 'card' && first.items && first.items[0]) return first.items[0].text.slice(0, 120);
  if (first.nodes && first.nodes[0]) return first.nodes[0].text.slice(0, 120);
  return '未命名导图';
}

function normaliseSource(source, sourceText) {
  const value = source && typeof source === 'object' ? source : {};
  return {
    kind: typeof value.kind === 'string' ? value.kind.slice(0, 20) : 'text',
    name: typeof value.name === 'string' ? value.name.slice(0, 240) : '',
    value: typeof value.value === 'string' ? value.value.slice(0, 600) : '',
    chars: sourceText.length,
  };
}

function metadata(doc) {
  return {
    id: doc.id,
    title: doc.title,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    source: doc.source,
    blockCount: doc.blockCount,
    nodeCount: doc.nodeCount,
    detailCount: doc.detailCount || 0,
  };
}

export function createDocumentStore(options = {}) {
  const directory = options.directory || dataDirectory();
  const file = path.join(directory, 'documents.json');
  let chain = Promise.resolve();
  let cache = null;
  let cacheStamp = 0;

  function withLock(operation) {
    const next = chain.then(operation, operation);
    chain = next.catch(() => {});
    return next;
  }

  async function readFromDisk() {
    try {
      const raw = await fs.readFile(file, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        version: 1,
        documents: Array.isArray(parsed.documents) ? parsed.documents : [],
      };
    } catch (error) {
      if (error && error.code === 'ENOENT') return { version: 1, documents: [] };
      if (error instanceof SyntaxError) {
        try {
          const backup = file + '.invalid-' + Date.now();
          await fs.rename(file, backup);
        } catch {
          // Keep going with an empty store; the invalid file is left for inspection.
        }
        return { version: 1, documents: [] };
      }
      throw new StoreError('读取本地导图历史失败：' + (error && error.message ? error.message : String(error)), {
        code: 'store_read_failed',
        status: 500,
      });
    }
  }

  async function ensureCache() {
    if (cache) return cache;
    cache = await readFromDisk();
    cacheStamp = Date.now();
    return cache;
  }

  async function persist(store) {
    await fs.mkdir(directory, { recursive: true });
    const body = JSON.stringify(store, null, 2);
    const temporary = file + '.' + process.pid + '.' + randomUUID() + '.tmp';
    await fs.writeFile(temporary, body, 'utf8');
    try {
      await fs.rename(temporary, file);
    } catch (error) {
      await fs.writeFile(file, body, 'utf8');
      await fs.rm(temporary, { force: true }).catch(() => {});
      if (error && error.code !== 'EPERM' && error.code !== 'EXDEV') throw error;
    }
    cache = store;
    cacheStamp = Date.now();
  }

  async function list() {
    return withLock(async () => {
      const store = await ensureCache();
      return store.documents.map(metadata);
    });
  }

  async function get(id) {
    return withLock(async () => {
      const store = await ensureCache();
      const doc = store.documents.find((item) => item.id === id);
      if (!doc) throw new StoreError('找不到这份导图历史。', { code: 'not_found', status: 404 });
      return doc;
    });
  }

  async function save(input) {
    return withLock(async () => {
      const store = await ensureCache();
      const rawBoard = input && input.board;
      const board = sanitizeBoard(rawBoard);
      if (!board) {
        throw new StoreError('导图数据无效，无法保存。', { code: 'invalid_board', status: 400 });
      }
      const sourceText = String((input && input.sourceText) || '');
      const clippedSource = sourceText.length > MAX_SOURCE_CHARS ? sourceText.slice(0, MAX_SOURCE_CHARS) : sourceText;
      const now = Date.now();
      const requestedId = input && typeof input.id === 'string' ? input.id.trim() : '';
      let doc = requestedId ? store.documents.find((item) => item.id === requestedId) : undefined;
      const nodeCount = countBoardNodes(board);
      if (!doc) {
        doc = {
          id: requestedId || randomUUID(),
          createdAt: now,
          createdAtIso: new Date(now).toISOString(),
        };
        store.documents.unshift(doc);
      } else {
        const position = store.documents.indexOf(doc);
        if (position > 0) {
          store.documents.splice(position, 1);
          store.documents.unshift(doc);
        }
      }
      doc.title = documentTitle(input || {}, board);
      doc.updatedAt = now;
      doc.updatedAtIso = new Date(now).toISOString();
      doc.board = board;
      doc.sourceText = clippedSource;
      doc.source = normaliseSource(input && input.source, clippedSource);
      doc.source.truncated = sourceText.length > MAX_SOURCE_CHARS;
      doc.blockCount = board.blocks.length;
      doc.nodeCount = nodeCount;
      doc.detailCount = countBoardDetails(board);
      if (store.documents.length > MAX_DOCUMENTS) {
        store.documents.length = MAX_DOCUMENTS;
      }
      await persist(store);
      return {
        ...metadata(doc),
        document: doc,
      };
    });
  }

  async function remove(id) {
    return withLock(async () => {
      const store = await ensureCache();
      const index = store.documents.findIndex((item) => item.id === id);
      if (index < 0) throw new StoreError('找不到这份导图历史。', { code: 'not_found', status: 404 });
      store.documents.splice(index, 1);
      await persist(store);
      return { id };
    });
  }

  return {
    file,
    directory,
    list,
    get,
    save,
    remove,
  };
}

export { MAX_DOCUMENTS, MAX_SOURCE_CHARS, documentTitle, metadata };
