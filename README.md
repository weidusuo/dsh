# 墨图 · 思维导图（DSH 插件）

把文字、PDF、Word、Markdown 和网页链接整理成可逐层展开、可点开看详情的知识树，直接在 DSH 的完整页面里使用。

## 安装

- 在 DSH 的 **插件** 页面点 **添加插件**，输入 `dsh-mindmap-studio` 安装并启用。
- 或者用命令行（桌面端把 `<profile>` 换成 `desktop`）：

  ```sh
  dsh plugin --profile <profile> add dsh-mindmap-studio
  # 直接从 GitHub 源码安装（未发布 npm 时）
  dsh plugin --profile <profile> add github:weidusuo/dsh
  ```

- 本地开发目录：在 **插件** 页面点 **添加插件** 选择本目录，或使用 `dsh plugin --profile <profile> add link:E:/path/to/dsh-plugin`。

## 在哪里

安装并启用后，DSH 侧栏会出现一个蓝色的导图图标（「墨图」）。点击它进入思维导图页面。如果侧栏没有看到，请在 **插件** 页面确认本插件已启用。

## 怎么用

1. 在左侧粘贴文字，或填写文档的本地绝对路径 / `file://` / `http(s)` 链接，也可以点击「选择文件」或把文件拖到输入区。文档输入框也接受以 `@` 开头的 DSH 风格文件引用，以及 `[标题](路径或链接)` 形式的 Markdown 链接。
2. 点击「读取文档」抽取文字；也可以直接把文字粘进输入框。

   文字和文档共用同一个输入区：最近一次粘贴/输入文字后，生成会使用当前文字；最近一次选择文件或填写路径后，生成会先读取该文档并用提取结果替换当前文字。读取新文档会开始一条新的历史记录，不会覆盖之前的记录。

3. 选择生成方式：
   - **本地规则**：不调用模型，适合 `#`/`-`/缩进列表、`主题：A，B，C` 这类清晰结构，即时出图。
   - **DSH 智能**：使用 DSH 当前默认模型整理内容，可自动判断树状图、流程、关系网络和知识卡片，也可指定优先结构、补充要求。
4. 在右侧查看导图：默认只显示中心主题，点击 `+` 逐层展开子节点；点击节点本身，右侧会打开这个节点的详细内容；滚轮缩放、拖动平移；顶部可以适应窗口、缩放和导出。

生成的导图会自动保存到本地历史（左侧「历史」），也可以导出 SVG、PNG 和 Markdown。

## 逐层展开与节点详情

- 导图生成后默认只显示中心主题，避免一上来铺满整屏；点击节点旁的 `+` 逐层展开，`−` 收起。
- 点击节点本身（不是 `+ / −`），右侧会打开详情面板，显示模型从文档中整理出的详细说明。
- 节点文字只是简短标题；完整内容放在节点的 `detail` 里，所以导图保持清爽，但内容仍然可以点开查看。
- DSH 智能的 `detail` 是对原文的加工说明，不是逐字照抄；每个章节、标题、公式、步骤、对比、例子和易错点都会尽量在导图中找到对应节点。
- 带蓝色小圆点的节点表示有详情；没有详情的节点会提示“暂无详细描述”。
- 本地规则只生成标题层级，不生成 `detail`；需要节点详情时请选择「DSH 智能」。
- 导出的 Markdown 会包含每个节点的详情（作为引用块）；SVG / PNG 导出的是当前展开的标题导图。

## 不再需要单独的 DeepSeek API Key

「DSH 智能」直接调用 DSH 当前的默认模型账号与设置。请确认 DSH 里已经登录/配置了可用模型；如果模型不可用，页面会提示具体原因。本插件不保存、也不要求填写 DeepSeek API Key。

## 文档支持

- **PDF**：本地解析，按页面版式重建行与词，清理重复页眉页脚；显示页数、提取字符数和截断提示。扫描版或图片版 PDF 不做 OCR，会明确提示，可改用可复制文字的 PDF、直接粘贴文字，或先在 DSH 对话里把页面渲染成图片再处理。
- **DOCX**：提取标题、列表和正文。
- **TXT / Markdown**：自动识别 UTF-8、UTF-16、GB18030 等常见编码。
- **网页链接**：读取 `http(s)` 链接的 HTML、PDF 或 DOCX；只处理公开可访问的链接。
- 单文件上限约 30MB，提取上限约 30 万字符；超长内容会明确标注截断。

## 生成限制

- 本地规则把清晰的大纲/缩进/短并列句转成树状导图。
- DSH 智能会优先按原文的章节/标题结构分段提取：每个章节单独生成带 detail 的知识树，再把所有章节合并成一张导图。每个章节的标题都会被列成清单，模型需要覆盖清单中的标题和知识点，而不是把一整章压成一个节点。
- 没有章节标题的长文，默认模型上下文足够时整篇分析；上下文不足时才分段摘要，并提示可能压缩细节。
- 按章节分段时最多处理 30 个章节片段；超过会提示只处理了前面的章节。单文档提取上限约 30 万字符。
- 每张知识树最多 12 个模块、约 400 个节点；每个节点包含简短标题和详细内容，单个节点的 detail 最多保留约 6000 字。
- DSH 智能会用自己的话加工原文：保留知识点、公式、步骤、对比、例子和易错点，但不要求逐字照抄。这样既保留原意，又避免把整段原文堆进导图。
- 长文档会使用更多 token，耗时和用量相应增加；生成过程中会显示当前处理到第几章，可以取消。如果某一章模型调用失败，会用原文摘录保留该章并给出提示，不会让整次生成失败。

## 数据与隐私

- 文档提取在本机完成。
- 选择「DSH 智能」时，输入文字会发送给 DSH 当前选择的模型服务商；选择「本地规则」时不调用模型。
- 填写 `http(s)` 链接时，本机会请求该链接。
- 历史和文档保存在本机 DSH profile 目录下的 `mindmap-studio/documents.json`，不会上传。
- 关闭本插件后，页面和入口消失，已保存的本地文档仍保留在该文件中。

## 历史与保存上限

- 最多保留 **60 条**历史；超过后最旧的记录会被移除。
- 每条历史最多保存约 **12 万字**的源文，用于之后重新生成；更长的源文会被截断并提示。已经生成的导图结构和节点详情会完整保留。
- 历史列表底部和重新打开被截断的历史时会给出提示。

## 依赖与移动插件

PDF 解析使用 `pdfjs-dist`。当前插件位于项目的 `dsh-plugin/` 目录，会复用项目根目录已经安装的 `pdfjs-dist`。如果你把插件目录单独移动或打包发布，请在插件目录执行 `npm install` 安装它自己的依赖；否则读取 PDF 时会提示解析组件不可用。

## 已知限制

- 暂不处理扫描件 OCR。
- 单个节点 detail 超过约 6000 字的部分会被截断；请把超长内容拆到多个节点。
- 暂不支持旧版 `.doc`；请另存为 `.docx`，或先在 DSH 里转换。
- 加密/损坏的 PDF 会给出错误提示。
- 网页链接只做正文提取，不执行页面脚本，也不保证还原复杂网页的全部版式。

## 开发

```sh
cd dsh-plugin
npm install
npm test                # 45 个测试
npm run build:client    # 重新生成 client.js；需要上级工作区的 public/app.js
```

发布到 npm 和向 awesome-dsh-plugin 提交上架的步骤见 [MARKETPLACE.md](MARKETPLACE.md)。

---

**English summary.** MoTu mind maps adds a full knowledge-tree page to DSH. Paste text, enter a document path or URL, choose or drop a file, then generate with local rules or DSH's current default model — no separate DeepSeek API key. PDF extraction reconstructs lines, removes repeated headers/footers, and reports scanned PDFs; DOCX, TXT, Markdown, and web links are supported. The tree starts at the central topic; click + to expand levels and click a node to read its detailed content. Mind maps can be zoomed, collapsed, exported as SVG/PNG/Markdown, and are saved to local history. AI generation sends the text to the model provider selected in DSH, extracts each chapter/section into a detailed tree, and merges the chapters into one map; details are processed in the model's own words rather than copied verbatim, while chapter headings, formulas, steps, comparisons, examples, and pitfalls are kept. Local mode builds title levels only and makes no model calls.
