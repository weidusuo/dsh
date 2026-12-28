# 墨图 · 思维导图（DSH 插件）

在 DSH 侧栏打开「墨图」，把文字、文档或网页链接整理成可逐层展开、可点开看详情的知识树。支持本地规则和 DSH 当前模型两种生成方式，不需要另外填写 DeepSeek API Key。

## 功能特性

- **多来源输入**：粘贴文字；填写本地绝对路径、`file://` 或 `http(s)` 链接；点击「选择文件」或把文件拖入输入区；也支持 `@` 开头的 DSH 文件引用和 `[标题](路径或链接)` 形式的 Markdown 链接。
- **多格式文档提取**：支持 PDF、DOCX、TXT、Markdown 和网页链接（HTML / PDF / DOCX），在本机完成提取。
- **PDF 精细解析**：本地按页面版式重建行与词，清理重复页眉页脚，显示页数、提取字符数和截断提示；扫描版 PDF 会明确提示不做 OCR。
- **两种生成方式**：
  - **本地规则**：不调用模型，适合 `#`/`-`/缩进列表、`主题：A，B，C` 这类清晰结构，即时出图。
  - **DSH 智能**：使用 DSH 当前默认模型，自动判断树状图、流程、关系网络和知识卡片，也可指定优先结构和补充要求。
- **长文档处理**：按章节分段提取，每个章节生成带详情的知识树后合并为一张导图；模型需覆盖章节标题和知识点；某一章失败会用原文摘录保留并提示，不会让整次生成失败；生成过程可取消。
- **可交互导图**：默认只显示中心主题，点击 `+` 逐层展开、`−` 收起；点击节点可在右侧查看详细内容；支持滚轮缩放、拖动平移、适应窗口。
- **导出与历史**：导出 SVG、PNG、Markdown（Markdown 含节点详情，作为引用块）；生成的导图自动保存到本地历史，最多保留 60 条。
- **无需单独 DeepSeek API Key**：「DSH 智能」直接复用 DSH 当前的默认模型账号与设置；模型不可用时会提示具体原因。
- **隐私友好**：文档提取在本机完成；仅在使用「DSH 智能」或读取网页链接时才会向对应服务发起请求。

## 安装

- 在 DSH 的 **插件** 页面点 **添加插件**，使用本仓库的 `main` 分支（插件在根目录）。
- 或者用命令行（把 `<profile>` 换成你的 profile，桌面端通常为 `desktop`）：

  ```sh
  dsh plugin --profile <profile> add github:weidusuo/dsh
  ```

- 同一仓库的 `packages/dsh-plugin-persona` 目录是人设插件，安装命令为 `dsh plugin --profile <profile> add github:weidusuo/dsh#path:/packages/dsh-plugin-persona`。
- 旧的 `dsh-mindmap` 分支仍保留，也可以用 `github:weidusuo/dsh#dsh-mindmap` 安装。
- 本地开发目录：在 **插件** 页面点 **添加插件** 选择本目录，或使用 `dsh plugin --profile <profile> add link:E:/path/to/dsh-plugin`。
- PDF 解析使用 `pdfjs-dist`。在项目工作区内会复用上级目录已安装的依赖；如果把插件目录单独移动或打包发布，请在插件目录执行 `npm install` 安装它自己的依赖，否则读取 PDF 时会提示解析组件不可用。

安装并启用后，DSH 侧栏会出现一个蓝色的导图图标（「墨图」）。点击它进入思维导图页面。如果侧栏没有看到，请在 **插件** 页面确认本插件已启用。

## 使用方法

1. 在左侧粘贴文字，或填写文档的本地绝对路径 / `file://` / `http(s)` 链接，也可以点击「选择文件」或把文件拖到输入区。文档输入框既接受 `@` 开头的 DSH 风格文件引用，也接受 `[标题](路径或链接)` 形式的 Markdown 链接。
2. 点击「读取文档」抽取文字；也可以直接把文字粘进输入框。

   文字和文档共用同一个输入区：最近一次粘贴/输入文字后，生成会使用当前文字；最近一次选择文件或填写路径后，生成会先读取该文档并用提取结果替换当前文字。读取新文档会开始一条新的历史记录，不会覆盖之前的记录。

3. 选择生成方式：

   - **本地规则**：不调用模型，适合清晰的大纲、缩进列表，即时出图。
   - **DSH 智能**：使用 DSH 当前默认模型整理内容，可自动判断树状图、流程、关系网络和知识卡片，也可指定优先结构、补充要求。
4. 在右侧查看导图：默认只显示中心主题，点击 `+` 逐层展开子节点；点击节点本身，右侧会打开这个节点的详细内容；滚轮缩放、拖动平移；顶部可以适应窗口、缩放和导出。
5. 生成的导图会自动保存到本地历史（左侧「历史」），也可以导出 SVG、PNG 和 Markdown。

## 逐层展开与节点详情

- 导图生成后默认只显示中心主题，避免一上来铺满整屏；点击节点旁的 `+` 逐层展开，`−` 收起。
- 点击节点本身（不是 `+ / −`），右侧会打开详情面板，显示模型从文档中整理出的详细说明。
- 节点文字只是简短标题；完整内容放在节点的 `detail` 里，所以导图保持清爽，但内容仍然可以点开查看。
- DSH 智能生成的 `detail` 是对原文的加工说明，不是逐字照抄；每个章节、标题、公式、步骤、对比、例子和易错点都会尽量在导图中找到对应节点。
- 带蓝色小圆点的节点表示有详情；没有详情的节点会提示“暂无详细描述”。
- 本地规则只生成标题层级，不生成 `detail`；需要节点详情时请选择「DSH 智能」。
- 导出的 Markdown 会包含每个节点的详情（作为引用块）；SVG / PNG 导出的是当前展开的标题导图。

## 文档支持与限制

- **PDF**：本地解析，按页面版式重建行与词，清理重复页眉页脚；显示页数、提取字符数和截断提示。扫描版或图片版 PDF 不做 OCR，会明确提示，可改用可复制文字的 PDF、直接粘贴文字，或先在 DSH 对话里把页面渲染成图片再处理。
- **DOCX**：提取标题、列表和正文。
- **TXT / Markdown**：自动识别 UTF-8、UTF-16、GB18030 等常见编码。
- **网页链接**：读取 `http(s)` 链接的 HTML、PDF 或 DOCX；只处理公开可访问的链接。
- 单文件上限约 30MB，提取上限约 30 万字符；超长内容会明确标注截断。
- 暂不支持旧版 `.doc`，请另存为 `.docx` 或先在 DSH 里转换。
- 加密或损坏的 PDF 会给出错误提示。
- 网页链接只做正文提取，不执行页面脚本，也不保证还原复杂网页的全部版式。

## 生成限制

- 本地规则把清晰的大纲、缩进和短并列句转成树状导图。
- DSH 智能会优先按原文的章节/标题结构分段提取：每个章节单独生成带 detail 的知识树，再把所有章节合并成一张导图。每个章节的标题都会被列成清单，模型需要覆盖清单中的标题和知识点，而不是把一整章压成一个节点。
- 没有章节标题的长文，在模型上下文足够时整篇分析；上下文不足时才分段摘要，并提示可能压缩细节。
- 按章节分段时最多处理 30 个章节片段；超过会提示只处理了前面的章节。单文档提取上限约 30 万字符。
- 每张知识树最多 12 个模块、约 400 个节点；每个节点包含简短标题和详细内容，单个节点的 detail 最多保留约 6000 字。
- DSH 智能会用自己的话加工原文：保留知识点、公式、步骤、对比、例子和易错点，但不要求逐字照抄，避免把整段原文堆进导图。
- 长文档会使用更多 token，耗时和用量相应增加；生成过程中会显示当前处理到第几章，可以取消。如果某一章模型调用失败，会用原文摘录保留该章并给出提示，不会让整次生成失败。

## 数据与隐私

- 文档提取在本机完成。
- 选择「DSH 智能」时，输入文字会发送给 DSH 当前选择的模型服务商；选择「本地规则」时不调用模型。
- 填写 `http(s)` 链接时，本机会请求该链接；插件不额外上传你的文档或历史。
- 历史和文档保存在本机 DSH profile 目录下的 `mindmap-studio/documents.json` 中，不会上传。
- 关闭本插件后，页面和入口消失，已保存的本地文档仍保留在该文件中。

## 历史与保存上限

- 最多保留 **60 条**历史；超过后最旧的记录会被移除。
- 每条历史最多保存约 **12 万字**的源文，用于之后重新生成；更长的源文会被截断并提示。已经生成的导图结构和节点详情会完整保留。
- 历史列表底部和重新打开被截断的历史时会给出提示。

## 常见问题

- **侧栏没有「墨图」图标**：在插件页确认本插件已启用；如果刚安装，刷新页面或重启 DSH。
- **一直提示模型不可用**：确认 DSH 里已经登录并配置了可用模型；「DSH 智能」复用 DSH 当前模型，不需要单独填 DeepSeek API Key。
- **扫描版 PDF 没有内容**：插件不做 OCR；请改用可复制文字的 PDF、直接粘贴文字，或先把页面转成图片处理。
- **修改后需要重启吗**：插件更新或重新安装后，刷新一次 DSH 页面即可加载新的客户端模块；正常使用中的导图历史不受影响。
- **历史保存在哪里**：DSH profile 目录下的 `mindmap-studio/documents.json`。
- **本地规则没有节点详情**：本地规则只生成标题层级；需要节点详情请使用「DSH 智能」。

## 开发与测试

```sh
cd dsh-plugin
npm install
npm test                # 45 个测试
npm run build:client    # 重新生成 client.js；需要上级工作区的 public/app.js
```

- `index.js`：Host 端，注册文档提取、生成、历史与浏览器路由。
- `client.js` / `client-ui.js`：DSH 侧栏页面与交互。
- `lib/`：文档提取、AI 生成、知识树、路由与存储。
- `tests/`：单元与路由测试。

---

**English summary.** MoTu mind maps adds a full knowledge-tree page to DSH. Paste text, enter a document path or URL, choose or drop a file, then generate with local rules or DSH's current default model — no separate DeepSeek API key. PDF extraction reconstructs lines, removes repeated headers/footers, and reports scanned PDFs; DOCX, TXT, Markdown, and web links are supported. The tree starts at the central topic; click + to expand levels and click a node to read its detailed content. Mind maps can be zoomed, collapsed, exported as SVG/PNG/Markdown, and are saved to local history. AI generation sends the text to the model provider selected in DSH, extracts each chapter/section into a detailed tree, and merges the chapters into one map.
