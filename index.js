import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export const name = 'persona'
export const inject = ['systemPrompt']

const DEFAULT_MAX_CHARS = 8000
const DEFAULT_ORDER = 10
const DEFAULT_TITLE = '人设'
const API_PATH = '/dsh-persona/persona'
const MAX_EDIT_CHARS = 200000
const MAX_BODY_BYTES = 4 * 1024 * 1024

const STARTER_PERSONA = `<!--
  DSH 人设文件（persona）。
  直接编辑下面的内容并保存，下一条消息就会生效，无需重启 DSH。
  被这样包裹的注释不会被发送给模型。
-->

## 身份

- 你是谁：

## 性格

-

## 沟通风格

- 中文优先，直接、具体、少废话。

## 边界

-
`

const STARTER_BODY = STARTER_PERSONA.replace(/<!--[\s\S]*?-->/g, '').trim()

function resolveDshHome() {
  const fromEnv = process.env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') return fromEnv.trim()
  return join(homedir(), '.dsh')
}

function expandPersonaPath(value, dshHome) {
  let raw = typeof value === 'string' && value.trim() !== '' ? value.trim() : 'persona.md'
  if (raw === '~') raw = homedir()
  else if (raw.startsWith('~/') || raw.startsWith('~\\')) raw = join(homedir(), raw.slice(2))
  return isAbsolute(raw) ? raw : resolve(dshHome, raw)
}

function normalizeConfig(config) {
  const input = config !== null && typeof config === 'object' ? config : {}
  const dshHome = resolveDshHome()
  const maxChars = Number.isFinite(input.maxChars) && input.maxChars > 0
    ? Math.floor(input.maxChars)
    : DEFAULT_MAX_CHARS
  const order = Number.isFinite(input.order) ? input.order : DEFAULT_ORDER
  const title = typeof input.title === 'string' && input.title.trim() !== ''
    ? input.title.trim()
    : DEFAULT_TITLE
  return {
    dshHome,
    enabled: input.enabled !== false,
    createIfMissing: input.createIfMissing !== false,
    personaFile: expandPersonaPath(input.personaFile, dshHome),
    maxChars,
    order,
    title,
  }
}

function stripHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, '')
}

function readPersona(settings) {
  if (!settings.enabled) return ''
  if (!existsSync(settings.personaFile)) return ''
  let raw
  try {
    raw = readFileSync(settings.personaFile, 'utf8')
  } catch {
    return ''
  }
  let body = stripHtmlComments(raw).trim()
  if (body === '') return ''
  if (body === STARTER_BODY) return ''
  if (body.length > settings.maxChars) {
    body = `${body.slice(0, settings.maxChars)}\n\n…（人设已截断，超过 maxChars=${settings.maxChars}）`
  }
  return `## ${settings.title}\n\n${body}`
}

function ensureStarterFile(settings, logger) {
  if (!settings.createIfMissing || existsSync(settings.personaFile)) return
  try {
    mkdirSync(dirname(settings.personaFile), { recursive: true })
    writeFileSync(settings.personaFile, STARTER_PERSONA, 'utf8')
    logger?.info?.(`[persona] 已创建人设文件：${settings.personaFile}`)
  } catch (error) {
    logger?.warn?.(`[persona] 无法创建人设文件 ${settings.personaFile}: ${error?.message ?? error}`)
  }
}

export function apply(ctx, config) {
  const settings = normalizeConfig(config)
  const logger = ctx.logger

  ensureStarterFile(settings, logger)

  ctx.systemPrompt.section({
    name: 'plugin:persona',
    order: settings.order,
    interpolate: false,
    text: () => {
      try {
        return readPersona(settings)
      } catch (error) {
        logger?.warn?.(`[persona] 读取人设失败：${error?.message ?? error}`)
        return ''
      }
    },
  })

  // 设置页编辑接口：webServer 是可选服务，只在 Web/桌面宿主里注册。
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (sub) => {
      sub.effect(() => registerHttpRoutes(sub, settings, logger))
    })
  } else if (ctx.webServer && typeof ctx.webServer.register === 'function') {
    ctx.effect?.(() => registerHttpRoutes(ctx, settings, logger))
  }
}

function writePersonaFile(file, text) {
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  writeFileSync(temp, text, 'utf8')
  try {
    renameSync(temp, file)
  } catch (error) {
    try {
      unlinkSync(temp)
    } catch {
      // 临时文件清理失败不影响原始报错
    }
    throw error
  }
}

function readSnapshot(settings) {
  let text = STARTER_PERSONA
  if (existsSync(settings.personaFile)) {
    text = readFileSync(settings.personaFile, 'utf8')
  }
  return {
    ok: true,
    text,
    starter: STARTER_PERSONA,
    path: settings.personaFile,
    maxChars: settings.maxChars,
    enabled: settings.enabled,
  }
}

function requestRejection(ctx, req) {
  try {
    const connection = typeof ctx?.get === 'function' ? ctx.get('connection') : null
    if (!connection || typeof connection.requestRejection !== 'function') return undefined
    const code = connection.requestRejection(req)
    if (code === undefined || code === null || code === false) return undefined
    return typeof code === 'number' ? code : 403
  } catch {
    return 403
  }
}

function sendJson(res, status, body) {
  try {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
  } catch {
    // 兼容最小化的响应桩
  }
  res.end(JSON.stringify(body))
}

function readRequestBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      size += buffer.length
      if (size > MAX_BODY_BYTES) {
        rejectBody(Object.assign(new Error('请求体过大'), { code: 'too-large' }))
        req.destroy?.()
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')))
    req.on('error', rejectBody)
  })
}

function registerHttpRoutes(ctx, settings, logger) {
  const webServer = ctx.webServer ?? (typeof ctx.get === 'function' ? ctx.get('webServer') : undefined)
  if (!webServer || typeof webServer.register !== 'function') return

  const handler = async (req, res) => {
    const rejection = requestRejection(ctx, req)
    if (rejection !== undefined) {
      sendJson(res, rejection, { ok: false, error: rejection === 401 ? 'unauthorized' : 'forbidden' })
      return
    }
    const method = String(req?.method ?? 'GET').toUpperCase()
    if (method === 'GET') {
      try {
        sendJson(res, 200, readSnapshot(settings))
      } catch (error) {
        logger?.warn?.(`[persona] 读取人设失败：${error?.message ?? error}`)
        sendJson(res, 500, { ok: false, error: `读取人设失败：${error?.message ?? error}` })
      }
      return
    }
    if (method === 'PUT') {
      try {
        const raw = await readRequestBody(req)
        let payload
        try {
          payload = JSON.parse(raw)
        } catch {
          sendJson(res, 400, { ok: false, error: '请求内容不是有效的 JSON' })
          return
        }
        if (!payload || typeof payload.text !== 'string') {
          sendJson(res, 400, { ok: false, error: '缺少 text 字段' })
          return
        }
        const text = payload.text
        if (text.length > MAX_EDIT_CHARS) {
          sendJson(res, 413, { ok: false, error: `人设内容过长（上限 ${MAX_EDIT_CHARS} 字符）` })
          return
        }
        writePersonaFile(settings.personaFile, text)
        const effectiveChars = stripHtmlComments(text).trim().length
        logger?.info?.(`[persona] 人设已通过设置页保存：${settings.personaFile}`)
        sendJson(res, 200, {
          ok: true,
          path: settings.personaFile,
          chars: text.length,
          effectiveChars,
          savedAt: new Date().toISOString(),
        })
      } catch (error) {
        if (error?.code === 'too-large') {
          sendJson(res, 413, { ok: false, error: '请求体过大' })
          return
        }
        logger?.warn?.(`[persona] 保存人设失败：${error?.message ?? error}`)
        sendJson(res, 500, { ok: false, error: `保存人设失败：${error?.message ?? error}` })
      }
      return
    }
    res.setHeader?.('allow', 'GET, PUT')
    sendJson(res, 405, { ok: false, error: 'method not allowed' })
  }

  return webServer.register({
    kind: 'exact',
    path: API_PATH,
    handler,
  })
}
