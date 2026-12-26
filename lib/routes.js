import { generateBoardLocal, preferredType } from './board.js';
import { generateBoardAI } from './ai.js';
import { ExtractError, extractFromSource } from './extract.js';
import { MAX_DOCUMENTS, MAX_SOURCE_CHARS } from './store.js';

const ROUTE_PREFIX = '/mindmap-studio';
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_SAVE_BYTES = 8 * 1024 * 1024;
const MAX_EXTRACT_BODY_BYTES = 48 * 1024 * 1024;

export class RouteError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = 'RouteError';
    this.code = options.code || 'bad_request';
    this.status = options.status || 400;
    this.hint = options.hint || '';
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded) return;
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendError(res, error) {
  const status = Number(error && error.status) || 500;
  const code = error && error.code ? error.code : 'error';
  const message = error && error.message ? error.message : '请求失败。';
  sendJson(res, status, { ok: false, error: message, code, hint: error && error.hint ? error.hint : '' });
}

async function readJson(req, maxBytes) {
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > maxBytes) {
    throw new RouteError('请求内容过大。', { code: 'too_large', status: 413 });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new RouteError('请求内容过大。', { code: 'too_large', status: 413 });
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new RouteError('请求格式不是合法 JSON。', { code: 'bad_json', status: 400 });
  }
}

function sourceFromBody(body) {
  const source = body && body.source && typeof body.source === 'object' ? body.source : null;
  if (source) return source;
  if (body && typeof body.filePath === 'string') return { kind: 'file', value: body.filePath };
  if (body && typeof body.url === 'string') return { kind: 'url', value: body.url };
  if (body && typeof body.base64 === 'string') {
    return { kind: 'upload', base64: body.base64, fileName: body.fileName || body.name || 'upload.bin' };
  }
  return null;
}

function createAbortController(req, res) {
  const controller = new AbortController();
  const abort = () => {
    if (!controller.signal.aborted) controller.abort(new Error('request_closed'));
  };
  req.on('aborted', abort);
  res.on('close', abort);
  if (req.destroyed) abort();
  return controller;
}

function safeSelection(ctx) {
  try {
    const service = ctx.get('agentDefaultModel');
    if (!service || typeof service.currentSelection !== 'function') return { selection: null, error: 'DSH 的默认模型服务不可用。' };
    const selection = service.currentSelection();
    if (!selection || !selection.provider || !selection.model) {
      return { selection: null, error: 'DSH 还没有可用的默认模型。' };
    }
    return {
      selection: {
        provider: selection.provider,
        model: selection.model,
        ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
      },
      error: '',
    };
  } catch (error) {
    return {
      selection: null,
      error: '读取 DSH 默认模型失败：' + (error && error.message ? error.message : String(error)),
    };
  }
}

function routeOf(req) {
  let pathname = '/';
  try {
    pathname = new URL(req.url || '/', 'http://localhost').pathname;
  } catch {
    pathname = '/';
  }
  if (pathname === ROUTE_PREFIX) return '/';
  if (!pathname.startsWith(ROUTE_PREFIX + '/')) return null;
  return pathname.slice(ROUTE_PREFIX.length) || '/';
}

export function createMindmapRouteHandler(options) {
  const ctx = options.ctx;
  const connection = options.connection;
  const store = options.store;

  async function handleApi(req, res) {
    const route = routeOf(req);
    if (route === null) {
      sendJson(res, 404, { ok: false, error: 'Not found', code: 'not_found' });
      return;
    }
    const method = String(req.method || 'GET').toUpperCase();

    if (route === '/api/status' && method === 'GET') {
      const model = safeSelection(ctx);
      const llm = ctx.get('llm');
      let documentCount = null;
      try {
        documentCount = (await store.list()).length;
      } catch {
        documentCount = null;
      }
      sendJson(res, 200, {
        ok: true,
        version: options.version || '0.1.0',
        model: model.selection,
        modelError: model.error,
        llmAvailable: Boolean(llm && typeof llm.stream === 'function'),
        documentCount,
        limits: { documents: MAX_DOCUMENTS, sourceChars: MAX_SOURCE_CHARS },
      });
      return;
    }

    if (route === '/api/extract' && method === 'POST') {
      const controller = createAbortController(req, res);
      try {
        const body = await readJson(req, MAX_EXTRACT_BODY_BYTES);
        const source = sourceFromBody(body);
        if (!source) throw new RouteError('请提供文档路径、链接或文件。', { code: 'bad_source', status: 400 });
        const result = await extractFromSource(source, {
          signal: controller.signal,
          maxChars: body.maxChars,
        });
        sendJson(res, 200, {
          ok: true,
          text: result.text,
          title: result.title || (result.source && result.source.name) || '',
          pages: result.pages == null ? null : result.pages,
          pagesWithText: result.pagesWithText == null ? null : result.pagesWithText,
          chars: result.text.length,
          truncated: Boolean(result.truncated),
          scanned: Boolean(result.scanned),
          warnings: result.warnings || [],
          source: result.source || { kind: 'unknown', name: '', value: '' },
        });
      } catch (error) {
        sendError(res, error);
      }
      return;
    }

    if (route === '/api/generate' && method === 'POST') {
      const controller = createAbortController(req, res);
      let body;
      try {
        body = await readJson(req, MAX_JSON_BYTES);
      } catch (error) {
        sendError(res, error);
        return;
      }
      const mode = body.mode === 'local' ? 'local' : 'ai';
      const text = String(body.text || '').replace(/\r\n?/g, '\n').trim();
      const type = preferredType(body.type);
      const instructions = typeof body.instructions === 'string' ? body.instructions : '';

      if (mode === 'local') {
        try {
          const result = generateBoardLocal(text);
          if (!result.board) {
            throw new RouteError(result.error || '没有识别出可用的结构。', { code: 'local_failed', status: 422 });
          }
          sendJson(res, 200, {
            ok: true,
            mode: 'local',
            board: result.board,
            stats: {
              nodeCount: result.nodeCount,
              detailCount: 0,
              blockCount: result.board.blocks.length,
              truncated: Boolean(result.truncated),
            },
            warnings: result.truncated ? ['导图节点较多，已按 400 个节点上限截断。'] : [],
          });
        } catch (error) {
          sendError(res, error);
        }
        return;
      }

      if (res.writableEnded) return;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      if (typeof res.flushHeaders === 'function') res.flushHeaders();
      let finished = false;
      const send = (payload) => {
        if (finished || res.writableEnded) return;
        try {
          res.write('data: ' + JSON.stringify(payload) + '\n\n');
        } catch {
          finished = true;
        }
      };
      const finish = () => {
        if (finished || res.writableEnded) return;
        finished = true;
        try {
          res.end();
        } catch {
          // The browser went away.
        }
      };

      try {
        if (!text) throw new RouteError('请先输入文字或读取一份文档。', { code: 'empty_input', status: 400 });
        const model = safeSelection(ctx);
        if (!model.selection) {
          throw new RouteError(model.error || 'DSH 还没有可用的默认模型。', {
            code: 'no_model',
            status: 400,
            hint: 'no_model',
          });
        }
        const llm = ctx.get('llm');
        if (!llm || typeof llm.stream !== 'function') {
          throw new RouteError('DSH 的模型服务当前不可用。', {
            code: 'no_llm',
            status: 503,
            hint: 'no_model',
          });
        }
        send({ type: 'status', stage: 'start', message: '正在调用 DSH 模型…' });
        const result = await generateBoardAI({
          text,
          type,
          instructions,
          title: body.title,
          llm,
          selection: model.selection,
          signal: controller.signal,
          sessionId: 'mindmap-studio',
          onProgress: (payload) => send({ type: 'progress', ...payload }),
        });
        send({
          type: 'done',
          board: result.board,
          stats: result.stats,
          warnings: result.warnings || [],
          warningCodes: result.warningCodes || [],
        });
      } catch (error) {
        if (!controller.signal.aborted) {
          send({
            type: 'error',
            error: error && error.message ? error.message : '生成失败。',
            code: error && error.code ? error.code : 'ai_failed',
            hint: error && error.hint ? error.hint : '',
          });
        }
      } finally {
        finish();
      }
      return;
    }

    if (route === '/api/documents' && method === 'GET') {
      try {
        sendJson(res, 200, { ok: true, documents: await store.list() });
      } catch (error) {
        sendError(res, error);
      }
      return;
    }

    if (route === '/api/documents' && method === 'POST') {
      try {
        const body = await readJson(req, MAX_SAVE_BYTES);
        const saved = await store.save({
          id: typeof body.id === 'string' ? body.id : undefined,
          title: body.title,
          sourceText: body.sourceText,
          source: body.source,
          board: body.board,
        });
        const { document: _savedDocument, ...metadata } = saved;
        sendJson(res, 200, { ok: true, ...metadata });
      } catch (error) {
        sendError(res, error);
      }
      return;
    }

    if (route.startsWith('/api/documents/')) {
      const id = decodeURIComponent(route.slice('/api/documents/'.length));
      if (!id || id.includes('/')) {
        sendJson(res, 404, { ok: false, error: 'Not found', code: 'not_found' });
        return;
      }
      if (method === 'GET') {
        try {
          const document = await store.get(id);
          sendJson(res, 200, { ok: true, document });
        } catch (error) {
          sendError(res, error);
        }
        return;
      }
      if (method === 'DELETE') {
        try {
          sendJson(res, 200, { ok: true, ...(await store.remove(id)) });
        } catch (error) {
          sendError(res, error);
        }
        return;
      }
      sendJson(res, 405, { ok: false, error: 'Method not allowed', code: 'method_not_allowed' }, { Allow: 'GET, DELETE' });
      return;
    }

    if (route === '/api/status') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed', code: 'method_not_allowed' }, { Allow: 'GET' });
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Not found', code: 'not_found' });
  }

  return async function mindmapRoute(req, res) {
    try {
      if (connection && typeof connection.requestRejection === 'function') {
        let rejection;
        try {
          rejection = connection.requestRejection({ headers: req.headers });
        } catch {
          rejection = 403;
        }
        if (rejection) {
          sendJson(res, rejection, {
            ok: false,
            error:
              rejection === 401
                ? '需要先登录 DSH。'
                : '这个请求来自不受信任的地址，已拒绝。',
            code: 'unauthenticated',
          });
          return;
        }
      } else {
        sendJson(res, 503, { ok: false, error: 'DSH 连接服务不可用。', code: 'no_connection' });
        return;
      }
      await handleApi(req, res);
    } catch (error) {
      if (!res.writableEnded) {
        if (error instanceof ExtractError) sendError(res, error);
        else sendJson(res, 500, {
          ok: false,
          error: error && error.message ? error.message : '服务器内部错误。',
          code: 'internal',
        });
      }
    }
  };
}

export { ROUTE_PREFIX, routeOf };
