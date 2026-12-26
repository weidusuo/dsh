import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'

const API_PATH = '/dsh-persona/persona'

function request(method, body) {
  const req = new EventEmitter()
  req.method = method
  req.url = API_PATH
  req.headers = { 'content-type': 'application/json' }
  req.destroy = () => {}
  queueMicrotask(() => {
    if (body !== undefined) req.emit('data', Buffer.from(body, 'utf8'))
    req.emit('end')
  })
  return req
}

function makeResponse() {
  let resolveDone
  const done = new Promise((resolve) => {
    resolveDone = resolve
  })
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value
    },
    end(body) {
      let json
      try {
        json = JSON.parse(body)
      } catch {
        json = undefined
      }
      resolveDone({ status: this.statusCode, headers: this.headers, body, json })
    },
  }
  return { res, done }
}

async function call(route, method, body) {
  const { res, done } = makeResponse()
  await route.handler(request(method, body), res)
  return done
}

function setup({ home, connection } = {}) {
  const previous = process.env.DSH_HOME
  if (home) process.env.DSH_HOME = home
  const routes = []
  const webServer = {
    register(route) {
      routes.push(route)
      return () => {}
    },
  }
  const ctx = {
    logger: { info() {}, warn() {} },
    systemPrompt: { section: () => () => {} },
    inject(names, callback) {
      assert.deepEqual(names, ['webServer'])
      callback({
        logger: ctx.logger,
        webServer,
        effect(fn) {
          return fn()
        },
        get(name) {
          if (name === 'webServer') return webServer
          if (name === 'connection') return connection
          return undefined
        },
      })
    },
  }
  apply(ctx, { createIfMissing: true })
  return {
    routes,
    restore() {
      if (previous === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previous
    },
  }
}

// 1. GET 返回模板和元信息；PUT 原子写入并回显。
{
  const home = mkdtempSync(join(tmpdir(), 'dsh-persona-settings-'))
  try {
    const { routes, restore } = setup({ home })
    try {
      assert.equal(routes.length, 1)
      const route = routes[0]
      assert.equal(route.kind, 'exact')
      assert.equal(route.path, API_PATH)

      const got = await call(route, 'GET')
      assert.equal(got.status, 200)
      assert.equal(got.json.ok, true)
      assert.equal(got.json.path, join(home, 'persona.md'))
      assert.equal(got.json.maxChars, 8000)
      assert.equal(got.json.enabled, true)
      assert.match(got.json.starter, /DSH 人设文件/)

      const put = await call(route, 'PUT', JSON.stringify({ text: '你是设置页助手。\n' }))
      assert.equal(put.status, 200)
      assert.equal(put.json.ok, true)
      assert.equal(put.json.effectiveChars, '你是设置页助手。'.length)
      assert.equal(readFileSync(join(home, 'persona.md'), 'utf8'), '你是设置页助手。\n')

      const after = await call(route, 'GET')
      assert.equal(after.json.text, '你是设置页助手。\n')
    } finally {
      restore()
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

// 2. 非法请求处理。
{
  const home = mkdtempSync(join(tmpdir(), 'dsh-persona-settings-'))
  try {
    const { routes, restore } = setup({ home })
    try {
      const route = routes[0]
      assert.equal((await call(route, 'POST')).status, 405)
      assert.equal((await call(route, 'PUT', 'not-json')).status, 400)
      assert.equal((await call(route, 'PUT', JSON.stringify({ nope: 1 }))).status, 400)
    } finally {
      restore()
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

// 3. 不可信/未认证请求被拒绝。
{
  const home = mkdtempSync(join(tmpdir(), 'dsh-persona-settings-'))
  try {
    const { routes, restore } = setup({
      home,
      connection: { requestRejection: () => 401 },
    })
    try {
      const route = routes[0]
      const got = await call(route, 'GET')
      assert.equal(got.status, 401)
      assert.equal(got.json.error, 'unauthorized')
      const put = await call(route, 'PUT', JSON.stringify({ text: 'x' }))
      assert.equal(put.status, 401)
    } finally {
      restore()
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

// 4. 没有 webServer 的宿主（机器/CLI）不报错。
{
  const home = mkdtempSync(join(tmpdir(), 'dsh-persona-settings-'))
  try {
    const previous = process.env.DSH_HOME
    process.env.DSH_HOME = join(home, 'nested')
    try {
      apply(
        {
          logger: { info() {}, warn() {} },
          systemPrompt: { section: () => () => {} },
        },
        { createIfMissing: true },
      )
    } finally {
      if (previous === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previous
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

console.log('persona settings route tests passed')
