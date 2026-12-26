import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createMindmapRouteHandler, ROUTE_PREFIX, routeOf } from '../lib/routes.js';
import { createDocumentStore } from '../lib/store.js';

function fakeRequest(method, pathname, body) {
  const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const request = Readable.from(payload);
  request.method = method;
  request.url = ROUTE_PREFIX + pathname;
  request.headers = {
    'content-length': String(payload.reduce((sum, item) => sum + item.length, 0)),
    'content-type': 'application/json',
  };
  return request;
}

function fakeResponse() {
  return {
    status: 0,
    headers: {},
    chunks: [],
    writableEnded: false,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers || {};
    },
    write(chunk) {
      if (typeof chunk === 'string') this.chunks.push(chunk);
      else this.chunks.push(Buffer.from(chunk).toString('utf8'));
      return true;
    },
    end(chunk) {
      if (chunk) this.write(chunk);
      this.writableEnded = true;
    },
    on() {
      return this;
    },
    flushHeaders() {},
    get body() {
      return this.chunks.join('');
    },
    get json() {
      return JSON.parse(this.body);
    },
  };
}

async function invoke(handler, method, pathname, body) {
  const request = fakeRequest(method, pathname, body);
  const response = fakeResponse();
  await handler(request, response);
  return response;
}

function fakeLlm() {
  return {
    stream() {
      return (async function* () {
        yield {
          type: 'text-delta',
          text: JSON.stringify({
            title: '测试',
            blocks: [{ type: 'tree', root: { text: '中心', detail: '中心的详细说明', children: [] } }],
          }),
        };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
  };
}

async function createFixture() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mindmap-routes-'));
  const store = createDocumentStore({ directory });
  const ctx = {
    get(name) {
      if (name === 'llm') return fakeLlm();
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'test-provider', model: 'test-model' }) };
      }
      return undefined;
    },
  };
  const connection = { requestRejection: () => undefined };
  const handler = createMindmapRouteHandler({ ctx, connection, store, version: 'test' });
  return { handler, directory, store };
}

test('routeOf 只接受插件前缀', () => {
  assert.equal(routeOf({ url: '/mindmap-studio/api/status' }), '/api/status');
  assert.equal(routeOf({ url: '/other/api/status' }), null);
  assert.equal(routeOf({ url: '/mindmap-studio' }), '/');
});

test('未授权的请求被拒绝', async () => {
  const { handler, directory } = await createFixture();
  try {
    const response = await invoke(handler, 'GET', '/api/status');
    assert.equal(response.status, 200);
    const { handler: denied } = await (async () => {
      const deniedHandler = createMindmapRouteHandler({
        ctx: { get: () => undefined },
        connection: { requestRejection: () => 401 },
        store: createDocumentStore({ directory }),
        version: 'test',
      });
      return { handler: deniedHandler };
    })();
    const deniedResponse = await invoke(denied, 'GET', '/api/status');
    assert.equal(deniedResponse.status, 401);
    assert.equal(deniedResponse.json.ok, false);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('状态接口返回模型和 LLM 可用性', async () => {
  const { handler, directory } = await createFixture();
  try {
    const response = await invoke(handler, 'GET', '/api/status');
    assert.equal(response.status, 200);
    assert.equal(response.json.model.provider, 'test-provider');
    assert.equal(response.json.llmAvailable, true);
    assert.equal(response.json.limits.documents > 0, true);
    assert.equal(response.json.limits.sourceChars > 0, true);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('本地生成接口返回导图', async () => {
  const { handler, directory } = await createFixture();
  try {
    const response = await invoke(handler, 'POST', '/api/generate', {
      mode: 'local',
      text: '电脑：硬件，软件；',
    });
    assert.equal(response.status, 200);
    assert.equal(response.json.board.blocks[0].root.text, '电脑');
    assert.deepEqual(
      response.json.board.blocks[0].root.children.map((child) => child.text),
      ['硬件', '软件']
    );
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('文档上传提取接口', async () => {
  const { handler, directory } = await createFixture();
  try {
    const response = await invoke(handler, 'POST', '/api/extract', {
      source: {
        kind: 'upload',
        fileName: 'note.txt',
        base64: Buffer.from('中心：A，B', 'utf8').toString('base64'),
      },
    });
    assert.equal(response.status, 200);
    assert.equal(response.json.text, '中心：A，B');
    assert.equal(response.json.chars, 6);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('AI 生成接口以 SSE 返回完成事件', async () => {
  const { handler, directory } = await createFixture();
  try {
    const response = await invoke(handler, 'POST', '/api/generate', {
      mode: 'ai',
      text: '中心：A，B',
    });
    assert.equal(response.status, 200);
    assert.match(response.headers['Content-Type'], /text\/event-stream/);
    const events = response.body
      .split('\n\n')
      .filter(Boolean)
      .map((block) => JSON.parse(block.replace(/^data:\s*/, '')));
    const done = events.find((event) => event.type === 'done');
    assert.ok(done);
    assert.equal(done.board.blocks[0].root.text, '中心');
    assert.equal(done.board.blocks[0].root.detail, '中心的详细说明');
    assert.equal(done.stats.detailCount, 1);
    assert.ok(Array.isArray(done.warningCodes));
    assert.ok(events.some((event) => event.type === 'status'));
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('文档历史保存和读取接口', async () => {
  const { handler, directory } = await createFixture();
  try {
    const saved = await invoke(handler, 'POST', '/api/documents', {
      title: '历史图',
      sourceText: '中心：A，B',
      source: { kind: 'text', name: '粘贴文字' },
      board: {
        title: '历史图',
        blocks: [{ type: 'tree', title: '历史图', root: { text: '中心', children: [{ text: 'A', children: [] }] } }],
      },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.ok, true);
    const id = saved.json.id;

    const list = await invoke(handler, 'GET', '/api/documents');
    assert.equal(list.json.documents.length, 1);

    const loaded = await invoke(handler, 'GET', '/api/documents/' + encodeURIComponent(id));
    assert.equal(loaded.json.document.board.blocks[0].root.text, '中心');

    const removed = await invoke(handler, 'DELETE', '/api/documents/' + encodeURIComponent(id));
    assert.equal(removed.status, 200);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
