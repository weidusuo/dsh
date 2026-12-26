window.__ModuleLoader__.load({
  id: 'dsh-plugin-persona',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect } = React

    const API_PATH = '/dsh-persona/persona'
    const SECTION_ID = 'persona'

    const CSS = `
      .dsh-persona-textarea {
        width: 100%;
        min-height: 360px;
        box-sizing: border-box;
        resize: vertical;
        padding: 12px 14px;
        border: 1px solid var(--dsw-alias-border-l2);
        border-radius: 12px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-primary);
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
        font-size: 13px;
        line-height: 22px;
        outline: none;
      }
      .dsh-persona-textarea:focus {
        border-color: var(--dsw-alias-brand-primary);
      }
      .dsh-persona-textarea::placeholder {
        color: var(--dsw-alias-label-tertiary);
      }
      .dsh-persona-btn {
        appearance: none;
        border: 1px solid var(--dsw-alias-border-l2);
        background: var(--dsw-alias-bg-layer-2);
        color: var(--dsw-alias-label-primary);
        border-radius: 10px;
        padding: 7px 14px;
        font-size: 13px;
        line-height: 20px;
        cursor: pointer;
      }
      .dsh-persona-btn:hover:not(:disabled) {
        background: var(--dsw-alias-interactive-bg-hover);
      }
      .dsh-persona-btn:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .dsh-persona-btn-primary {
        background: var(--dsw-alias-brand-primary);
        border-color: transparent;
        color: var(--dsw-alias-label-primary-foreground);
      }
      .dsh-persona-btn-primary:hover:not(:disabled) {
        background: var(--dsw-alias-brand-primary);
        opacity: 0.88;
      }
    `

    function stripHtmlComments(text) {
      return String(text ?? '').replace(/<!--[\s\S]*?-->/g, '')
    }

    function PersonaPanel() {
      const [text, setText] = useState('')
      const [savedText, setSavedText] = useState('')
      const [starter, setStarter] = useState('')
      const [path, setPath] = useState('')
      const [maxChars, setMaxChars] = useState(8000)
      const [enabled, setEnabled] = useState(true)
      const [loading, setLoading] = useState(true)
      const [saving, setSaving] = useState(false)
      const [loadError, setLoadError] = useState('')
      const [status, setStatus] = useState(null)

      const load = async () => {
        setLoading(true)
        setLoadError('')
        try {
          const res = await fetch(API_PATH, {
            headers: { accept: 'application/json' },
            cache: 'no-store',
          })
          const data = await res.json().catch(() => null)
          if (!res.ok || !data || data.ok !== true) {
            throw new Error((data && data.error) || `读取失败（HTTP ${res.status}）`)
          }
          const value = typeof data.text === 'string' ? data.text : ''
          setText(value)
          setSavedText(value)
          setStarter(typeof data.starter === 'string' ? data.starter : '')
          setPath(typeof data.path === 'string' ? data.path : '')
          setMaxChars(Number.isFinite(data.maxChars) ? data.maxChars : 8000)
          setEnabled(data.enabled !== false)
          setStatus(null)
        } catch (error) {
          setLoadError(String((error && error.message) || error))
        } finally {
          setLoading(false)
        }
      }

      useEffect(() => {
        let cancelled = false
        ;(async () => {
          setLoading(true)
          setLoadError('')
          try {
            const res = await fetch(API_PATH, {
              headers: { accept: 'application/json' },
              cache: 'no-store',
            })
            const data = await res.json().catch(() => null)
            if (cancelled) return
            if (!res.ok || !data || data.ok !== true) {
              throw new Error((data && data.error) || `读取失败（HTTP ${res.status}）`)
            }
            const value = typeof data.text === 'string' ? data.text : ''
            setText(value)
            setSavedText(value)
            setStarter(typeof data.starter === 'string' ? data.starter : '')
            setPath(typeof data.path === 'string' ? data.path : '')
            setMaxChars(Number.isFinite(data.maxChars) ? data.maxChars : 8000)
            setEnabled(data.enabled !== false)
            setStatus(null)
          } catch (error) {
            if (!cancelled) setLoadError(String((error && error.message) || error))
          } finally {
            if (!cancelled) setLoading(false)
          }
        })()
        return () => {
          cancelled = true
        }
      }, [])

      const save = async () => {
        const snapshot = text
        setSaving(true)
        setStatus(null)
        try {
          const res = await fetch(API_PATH, {
            method: 'PUT',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ text: snapshot }),
          })
          const data = await res.json().catch(() => null)
          if (!res.ok || !data || data.ok !== true) {
            throw new Error((data && data.error) || `保存失败（HTTP ${res.status}）`)
          }
          setSavedText(snapshot)
          setStatus({ kind: 'success', text: '已保存，下一条消息起生效。' })
        } catch (error) {
          setStatus({ kind: 'error', text: String((error && error.message) || error) })
        } finally {
          setSaving(false)
        }
      }

      const dirty = text !== savedText
      const effective = stripHtmlComments(text).trim()
      const starterBody = stripHtmlComments(starter).trim()
      const isStarter = starterBody !== '' && effective === starterBody
      const tooLong = effective.length > maxChars

      return h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            width: '100%',
            maxWidth: '860px',
            color: 'var(--dsw-alias-label-primary)',
          },
        },
        h('style', { key: 'dsh-persona-style' }, CSS),
        h(
          'div',
          { key: 'heading', style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
          h('h2', { style: { margin: 0, fontSize: '20px', lineHeight: '28px', fontWeight: 600 } }, '人设'),
          h(
            'p',
            {
              style: {
                margin: 0,
                color: 'var(--dsw-alias-label-secondary)',
                fontSize: '13px',
                lineHeight: '20px',
              },
            },
            '这里写的内容会作为系统提示词中的人设部分发送给模型。保存后下一条消息立即生效，无需重启。',
          ),
          path
            ? h(
                'p',
                {
                  style: {
                    margin: 0,
                    color: 'var(--dsw-alias-label-tertiary)',
                    fontSize: '12px',
                    lineHeight: '18px',
                    wordBreak: 'break-all',
                  },
                },
                `文件：${path}`,
              )
            : null,
          enabled === false
            ? h(
                'p',
                {
                  style: {
                    margin: 0,
                    color: 'var(--dsw-alias-state-warn-primary)',
                    fontSize: '12px',
                    lineHeight: '18px',
                  },
                },
                '插件配置中已关闭人设注入（enabled: false）。这里的修改会保存，但暂时不会发送给模型。',
              )
            : null,
        ),
        loading
          ? h(
              'div',
              { key: 'loading', style: { color: 'var(--dsw-alias-label-secondary)', fontSize: '13px' } },
              '正在读取人设…',
            )
          : loadError
            ? h(
                'div',
                {
                  key: 'load-error',
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    color: 'var(--dsw-alias-state-error-primary)',
                    fontSize: '13px',
                  },
                },
                h('span', null, `读取失败：${loadError}`),
                h(
                  'button',
                  { type: 'button', className: 'dsh-persona-btn', onClick: load },
                  '重新加载',
                ),
              )
            : h(
                React.Fragment,
                { key: 'editor' },
                h('textarea', {
                  className: 'dsh-persona-textarea',
                  value: text,
                  spellCheck: false,
                  placeholder: '在这里写 AI 的人设……',
                  onChange: (event) => {
                    setText(event.target.value)
                    if (status && status.kind !== 'error') setStatus(null)
                  },
                }),
                h(
                  'div',
                  {
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '10px',
                    },
                  },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-persona-btn dsh-persona-btn-primary',
                      disabled: saving || !dirty,
                      onClick: save,
                    },
                    saving ? '保存中…' : '保存',
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-persona-btn',
                      disabled: saving || !dirty,
                      onClick: () => {
                        setText(savedText)
                        setStatus(null)
                      },
                    },
                    '还原',
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-persona-btn',
                      disabled: saving || starter === '' || text === starter,
                      onClick: () => {
                        setText(starter)
                        setStatus(null)
                      },
                    },
                    '恢复默认模板',
                  ),
                  h(
                    'span',
                    {
                      style: {
                        marginLeft: 'auto',
                        color: tooLong
                          ? 'var(--dsw-alias-state-warn-primary)'
                          : 'var(--dsw-alias-label-tertiary)',
                        fontSize: '12px',
                        lineHeight: '18px',
                      },
                    },
                    tooLong
                      ? `有效内容 ${effective.length} / ${maxChars} 字符，超出部分不会发送`
                      : `有效内容 ${effective.length} / ${maxChars} 字符`,
                  ),
                ),
                isStarter
                  ? h(
                      'div',
                      {
                        style: {
                          color: 'var(--dsw-alias-label-tertiary)',
                          fontSize: '12px',
                          lineHeight: '18px',
                        },
                      },
                      '当前仍是默认模板（只有注释和空标题），不会注入人设。',
                    )
                  : null,
                status
                  ? h(
                      'div',
                      {
                        style: {
                          color:
                            status.kind === 'error'
                              ? 'var(--dsw-alias-state-error-primary)'
                              : 'var(--dsw-alias-state-success-primary)',
                          fontSize: '13px',
                          lineHeight: '20px',
                        },
                      },
                      status.text,
                    )
                  : null,
              ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const slots = ctx.slots ?? (typeof ctx.get === 'function' ? ctx.get('slots') : undefined)
        if (!slots || typeof slots.register !== 'function') return
        slots.inject('settings.section', () =>
          slots.register(
            {
              name: 'settings.section',
              id: SECTION_ID,
              order: 14,
              label: () => '人设',
            },
            PersonaPanel,
          ),
        )
      },
    }
  },
})
