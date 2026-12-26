# DSH 自研插件路线

目标：按用户步骤，逐步做出更适合自己的 DSH 插件。当前只做第一步：给 DSH 加人设的插件。

## 当前进度

- 第 6 步 / 6，状态：进行中
- 下一步：浏览器/桌面 GUI 实测设置页人设栏（重载插件后）

## 步骤记录

### 步骤 1：需求与设计（状态：已完成）

- 做了什么：确定第一步只做「人设注入」；插件读取 markdown 人设文件，作为 `plugin:persona` section（order 10、`interpolate:false`、每次组装动态读取）注入 system prompt；默认文件 `<DSH_HOME>/persona.md`，文件不存在时自动创建模板；剥离 HTML 注释；支持 `maxChars` 截断。
- 涉及文件：无（设计）
- 遇到的问题：无
- 验证方式：对照已安装的 `@deepseek-ai/dsh-system-prompt` README/src 确认 `systemPrompt.section()` 的字段与返回 disposer。

### 步骤 2：编写插件包（状态：已完成）

- 做了什么：创建 Host-only bundle `dsh-plugin-persona`。
- 涉及文件：`E:\begin\dsh-persona\index.js`、`package.json`、`cordis.patch.yml`、`locale\zh.json`、`locale\en.json`、`icon.svg`、`docs\DETAIL.md`
- 遇到的问题：无
- 验证方式：待第 3 步语法与逻辑测试。

### 步骤 3：语法检查与 mock 测试（状态：已完成）

- 做了什么：运行 `node --check index.js`；编写并运行 `tests/smoke.test.mjs`，覆盖自动创建模板、注释剥离、标题注入、截断、`enabled:false`、`createIfMissing:false`；发现模板占位内容会被误注入，已修复为模板正文与默认文件一致时不注入。
- 涉及文件：`E:\begin\dsh-persona\index.js`、`tests\smoke.test.mjs`
- 遇到的问题：首次安装后我自己的 system prompt 里出现了模板占位内容（`## 人设 ... 你是谁`），说明模板必须跳过注入；修复方案是剥离注释后与 `STARTER_BODY` 精确比较。
- 验证方式：`node tests/smoke.test.mjs` 输出 `persona smoke tests passed`。

### 步骤 4：安装到 desktop profile（状态：已完成）

- 做了什么：`plugin_manager` `install_bundle` 安装 `E:\begin\dsh-persona`，返回 `application: applied`、`enabled: true`、`warnings: []`。安装耗时约 8 分钟（pnpm 校验 lockfile 多次重试网络）。
- 涉及文件：`E:\begin\dsh-persona`（bundle 源目录，profile 中为 link 安装）
- 遇到的问题：网络超时导致安装慢，但最终成功；修复模板误注入的改动需要插件重新加载才生效，待重载验证。
- 验证方式：安装返回结果；`D:\.dsh\persona.md` 已生成。

### 步骤 5：端到端验证（状态：已完成）

- 做了什么：记录模板误注入后修复；禁用再启用插件完成重载；写入临时测试人设（`你是人设插件验证专用助手，回答时句尾加 [PERSONA-OK]。`）并观察到它出现在当前会话 system prompt 的 `## 人设` 下、HTML 注释被剥离；随后恢复模板文件。确认模板文件本身不再注入。未验证项：插件详情页/图标的浏览器渲染效果。
- 涉及文件：`D:\.dsh\persona.md`（临时测试后已恢复模板）
- 遇到的问题：插件以 link 安装后修改 `index.js` 不会自动热更，需禁用再启用（或重启 DSH）才加载新代码。
- 验证方式：当前会话 system prompt 实际渲染内容；`plugin_manager` 启停返回 `application: applied`；mock 测试通过。

### 步骤 6：设置页人设编辑栏（状态：进行中）

- 做了什么：为插件加入 Web 客户端（`client.js`）与设置页 slot，注册「设置 → 人设」section；Host 端新增 `GET/PUT /dsh-persona/persona` 路由（仅在有 `webServer` 的宿主注册，经 `connection.requestRejection` 鉴权，原子写入 `persona.md`）。保存后下一条消息生效。
- 涉及文件：`E:\begin\dsh-persona\client.js`、`index.js`、`package.json`（v0.2.0，新增 `./client` 导出与 `dsh.client`）、`tests\settings.test.mjs`、`docs\DETAIL.md`、`locale\zh.json`、`locale\en.json`
- 遇到的问题：无（路由鉴权状态码按 DSH `requestRejection` 透传 401/403）。
- 验证方式：`node --check index.js`、`node --check client.js`、`node tests/smoke.test.mjs`、`node tests/settings.test.mjs` 均通过；GUI 实测待完成。

## 已知问题 / 阻塞

- 当前无阻塞。

## 更新记录

- 2026-12-25：创建项目，完成任务拆解，完成步骤 1、2 的初版。
