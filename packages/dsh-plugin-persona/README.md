# DSH 人设插件（dsh-plugin-persona）

把一段你自己写的 Markdown 人设注入 DSH 的系统提示词，让所有会话和子 agent 都按你设定的身份、性格和沟通风格工作。可以在 DSH 设置页直接编辑人设，保存后下一条消息即生效，无需重启。

## 功能特性

- **人设注入**：读取 `persona.md`（默认 `<DSH_HOME>/persona.md`），作为 system prompt 的一个 section 注入，所有会话和子 agent 都会带上。
- **设置页直接编辑**：DSH 设置页新增「人设」栏，提供多行文本框、保存、还原、恢复默认模板，并实时显示有效字符数和人设文件路径。
- **即时生效**：在设置页保存或直接编辑 `persona.md` 后，下一条消息起生效，不需要重启 DSH。
- **注释剥离**：`<!-- ... -->` 包裹的说明性内容会被忽略，不会发送给模型。
- **空内容保护**：空文件、只有注释，或仍是默认模板内容时，不注入人设。
- **长度控制**：默认最多注入 8000 字符（可通过 `maxChars` 调整），超出会截断并附上提示。
- **原子写入**：设置页保存使用临时文件 + 重命名，避免把正在使用的人设文件写坏。
- **自动创建模板**：首次启用且文件不存在时，自动在配置的路径创建带说明的模板文件。
- **可配置路径与标题**：人设文件路径、注入标题、排序位置、是否自动创建等均可配置。

## 安装

- 在 DSH 的 **插件** 页面点 **添加插件**，使用 `weidusuo/dsh` 仓库 `main` 分支中的 `packages/dsh-plugin-persona` 目录。
- 或者用命令行（把 `<profile>` 换成你的 profile，桌面端通常为 `desktop`）：

  ```sh
  dsh plugin --profile <profile> add github:weidusuo/dsh#path:/packages/dsh-plugin-persona
  ```

- 旧的 `dsh-person` 分支仍保留，也可以用 `dsh plugin --profile <profile> add github:weidusuo/dsh#dsh-person` 安装。
- 本地开发目录：在 **插件** 页面点 **添加插件** 选择本目录，或使用 `dsh plugin --profile <profile> add link:E:/path/to/dsh-person`。

安装并启用后，DSH **设置 → 人设** 会出现人设编辑栏（Web / 桌面 GUI）。

## 使用方法

1. 安装并启用插件。首次启用时，插件会在 `<DSH_HOME>/persona.md` 创建一份带注释的模板（Windows 上常见为 `D:\.dsh\persona.md` 或 `C:\Users\<用户名>\.dsh\persona.md`）。
2. 打开 DSH **设置 → 人设**。
3. 在文本框里用 Markdown 写你的人设，例如：

   ```markdown
   ## 身份

   - 你是一名严谨的后端工程师。

   ## 性格

   - 务实、直接，不堆套话。

   ## 沟通风格

   - 中文优先；先给结论，再给依据。

   ## 边界

   - 不确定时明确说明，不编造。
   ```

4. 点击 **保存**。下一条消息起，人设就会作为系统提示词的一部分发送给模型。
5. 也可以不使用设置页，直接编辑 `persona.md` 文件并保存，效果等价。
6. 想放弃当前修改，点 **还原**；想回到初始模板，点 **恢复默认模板**。

> 提示：默认模板里只有注释和空标题，此时不会向模型注入人设，需要填入实际内容才会生效。

## 人设文件与注入规则

- 注入位置：system prompt 的 `plugin:persona` section，默认排序 `order: 10`，标题默认 `## 人设`。
- 内容在每次组装 system prompt 时动态读取，修改文件后无需重启。
- HTML 注释（`<!-- ... -->`）会被剥离后发送。
- 剥离注释后为空、或与默认模板正文一致时，不注入。
- 超过 `maxChars` 的部分会被截断，并在末尾附上截断提示。
- 当配置 `enabled: false` 时，设置页仍可编辑和保存，但不会注入人设。

## 配置

在插件配置（`cordis.patch.yml` 的 `persona` 行）里可以调整：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `true` | 设为 `false` 关闭注入 |
| `personaFile` | `persona.md` | 人设文件路径；相对路径基于 `DSH_HOME`，支持 `~` 开头和绝对路径 |
| `maxChars` | `8000` | 注入内容的字符上限，超出会截断并附提示 |
| `order` | `10` | system prompt 中的排序位置（0 是部署人设前缀，500 起是第一方规则） |
| `title` | `人设` | 注入时使用的二级标题 |
| `createIfMissing` | `true` | 文件不存在时是否自动创建模板 |

## 数据与隐私

- 人设内容保存在本机的人设文件（默认 `<DSH_HOME>/persona.md`）中，插件不会额外上传。
- 启用注入后，人设内容会作为系统提示词的一部分发送给 DSH 当前使用的模型服务商，与普通对话内容一样受该服务商的隐私政策约束。
- 插件不发起其他网络请求；设置页读写走 DSH 本机服务并经过鉴权。

## 常见问题

- **设置页找不到「人设」栏**：确认插件已安装并启用；若刚安装，刷新页面或重启 DSH。
- **修改后没生效**：确认 `enabled` 没有设为 `false`，内容不是空文件/仅注释/默认模板；保存后发送一条新消息。
- **人设太长被截断**：调大 `maxChars`，或精简人设内容。
- **想临时关闭人设**：在插件配置里设 `enabled: false`，或在插件页禁用本插件。
- **想用不同人设**：目前只支持单个全局人设文件；可以修改文件内容，或通过 `personaFile` 指向另一个文件。

## 已知限制

- 只读取单个文件，全局生效；暂不支持按会话或按工作区切换人设。
- 不校验人设内容的质量，只负责注入。
- 设置页保存的文本上限为 200000 字符，请求体上限为 4MB。
- 修改人设文件本身不需要重启；修改其他插件配置可能触发插件重载。

## 开发与测试

```sh
node --check index.js
node --check client.js
node tests/smoke.test.mjs
node tests/settings.test.mjs
```

- `index.js`：Host 端，读取 `persona.md` 并注入 system prompt，注册设置页读写路由。
- `client.js`：设置页「人设」栏 UI。
- `tests/`：模板与注入逻辑测试、设置页路由测试。
- `docs/DETAIL.md`：更详细的实现与配置说明。

---

**English summary.** DSH Persona lets you inject a Markdown persona file into the DSH system prompt for all sessions and sub-agents. Edit it directly in DSH Settings → Persona: changes apply from the next message without restarting. HTML comments are stripped, empty/template content is not injected, and content beyond `maxChars` (default 8000) is truncated with a notice. The persona file defaults to `<DSH_HOME>/persona.md`, can be customized via `personaFile`, and is written atomically.
