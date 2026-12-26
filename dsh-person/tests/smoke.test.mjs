import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'

function setup(config, home) {
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const captured = []
  const ctx = {
    logger: { info() {}, warn() {} },
    systemPrompt: {
      section(value) {
        captured.push(value)
        return () => {}
      },
    },
  }
  apply(ctx, config)
  return {
    captured,
    restore() {
      if (previous === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previous
    },
  }
}

// 1. 自动创建模板 + 注释剥离 + 标题注入
{
  const home = mkdtempSync(join(tmpdir(), 'dsh-persona-'))
  try {
    const { captured, restore } = setup({}, home)
    try {
      assert.equal(captured.length, 1)
      const section = captured[0]
      assert.equal(section.name, 'plugin:persona')
      assert.equal(section.order, 10)
      assert.equal(section.interpolate, false)
      const file = join(home, 'persona.md')
      assert.match(readFileSync(file, 'utf8'), /DSH 人设文件/)
      assert.equal(section.text({}), '')
      writeFileSync(file, '<!-- 注释 -->\n\n你是测试助手。\n', 'utf8')
      const text = section.text({})
      assert.equal(text, '## 人设\n\n你是测试助手。')
    } finally {
      restore()
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

// 2. 截断 + enabled:false + 不自动创建
{
  const home = mkdtempSync(join(tmpdir(), 'dsh-persona-'))
  try {
    const { captured, restore } = setup({ maxChars: 5, enabled: true, createIfMissing: false }, home)
    try {
      const section = captured[0]
      assert.equal(section.text({}), '')
      writeFileSync(join(home, 'persona.md'), '0123456789', 'utf8')
      assert.equal(section.text({}), '## 人设\n\n01234\n\n…（人设已截断，超过 maxChars=5）')
    } finally {
      restore()
    }

    const second = setup({ enabled: false, personaFile: 'other.md', createIfMissing: false }, home)
    try {
      assert.equal(second.captured[0].text({}), '')
      assert.equal(second.captured[0].order, 10)
    } finally {
      second.restore()
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

console.log('persona smoke tests passed')
