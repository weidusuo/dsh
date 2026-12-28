# 发布与上架清单

这份清单写给维护者，步骤是：先推 GitHub，再发布 npm（推荐），最后向社区列表 awesome-dsh-plugin 提 PR。该文件不随 npm 包发布。

## 0. 仓库结构

`weidusuo/dsh` 的默认分支是 `main`，一个仓库包含两个插件：

- 根目录：墨图（`dsh-mindmap-studio`）
- `packages/dsh-plugin-persona/`：人设插件（`dsh-plugin-persona`）
- 旧分支 `dsh-mindmap`、`dsh-person` 仍保留，供已有安装方式使用。

若以后迁移仓库，同步替换以下位置：

- `package.json`：`homepage`、`repository.url`、`bugs.url`
- `packages/dsh-plugin-persona/package.json`：`homepage`、`repository`、`bugs`
- 两个 `README.md` 的安装示例
- 本文件：第 1、3 节的命令与 YAML 示例

## 1. 推上 GitHub

```sh
cd _upload-dsh
git push origin main
```

- 仓库默认分支必须是 `main`（Settings → Branches），否则商店按默认分支校验子目录会失败。
- 给仓库加 topic：`dsh-plugin`（Settings → Topics）。
- 仓库需创建满 **1 天**才能通过上架校验。
- 两个插件的 `package.json` 都已声明 `dsh.bundle`（上架必需）与 `LICENSE`（MIT）。
- 发布前自查墨图打包内容：

  ```sh
  npm pack --dry-run
  ```

## 2. 发布到 npm（推荐，非必需）

墨图：

```sh
npm login
npm publish
```

- 包名 `dsh-mindmap-studio` 目前未被占用。
- 发布后 24 小时内 `dsh plugin add dsh-mindmap-studio` 可能解析不到最新版本；验证时写明确版本：`dsh plugin add dsh-mindmap-studio@0.1.0`。
- 发布后的 `package.json` 的 `repository` 必须指回上架列表里的仓库（已配置）。
- 若 `npm config get registry` 指向国内镜像，镜像可能滞后，`latest` 可能还是旧版本；可等同步，或手动触发同步 `PUT https://registry.npmmirror.com/dsh-mindmap-studio/sync`。

人设插件当前 `private: true`，暂不发布 npm，直接从 GitHub 安装。

## 3. 向 awesome-dsh-plugin 提 PR

一个 PR 添加两个文件，提交到 awesome-dsh-plugin 仓库（不是本仓库）。

`data/plugins/weidusuo__dsh.yml`（墨图，根目录）：

```yaml
url: https://github.com/weidusuo/dsh
name: weidusuo/dsh
category: ui
description:
  en: 'Adds a mind map page to the DSH sidebar that turns text, PDF, Word, Markdown, and web links into expandable knowledge trees, using local rules or the current DSH model.'
  zh: '在 DSH 侧栏新增「墨图」页面，把文字、PDF、Word、Markdown 和网页链接整理成可逐层展开的知识树，支持本地规则与 DSH 当前模型。'
icon: https://raw.githubusercontent.com/weidusuo/dsh/main/assets/icon-180.png
```

`data/plugins/weidusuo__dsh--packages-dsh-plugin-persona.yml`（人设，子目录）：

```yaml
url: https://github.com/weidusuo/dsh/tree/main/packages/dsh-plugin-persona
name: weidusuo/dsh#dsh-plugin-persona
category: identity
description:
  en: 'Adds a user-authored persona from a Markdown file to the DSH system prompt and lets you edit it on a settings page, with changes taking effect on the next message.'
  zh: '从 Markdown 文件读取用户编写的人设并注入 DSH 系统提示词，可在设置页直接编辑，保存后下一条消息即生效。'
```

- 文件名必须与 `url` 推导出的 slug 一致：根仓库 `owner__repo.yml`，子目录 `url` 去掉 `/tree/<branch>/` 后把 `/` 换成 `-`，即 `owner__repo--<subdir>.yml`。
- `description.en` 必填、单行、以句号结尾；含英文冒号时要加引号。不要写 YAML 注释。
- `icon` 必须是 GitHub 托管的栅格图；墨图用 180×180 的 `assets/icon-180.png`（仓库里的 `icon.svg` 不被列表接受）。人设暂未提供位图图标，省略该字段，列表显示默认头像。
- PR 只加这两个 YAML，不要改 README 或其它文件；README 由合并后的 CI 重新生成。
- 合并前一个 PR 最多 3 条；可先在 awesome-dsh-plugin 仓库本地验证：`npm ci && node scripts/generate-readme.mjs`（验证后还原生成的 README 改动）。

## 4. 上架后

- 站点与插件市场通常一天内自动收录。
- 官方 Discover 索引由 dsh-market 定时从社区列表同步。
- 截图可选；目前还没拍插件在 DSH 里的页面截图（`../docs/preview.png` 是独立桌面版界面，与插件页不完全一致，不要直接当插件截图用）。拍好后放进 `docs/`，在仓库根目录加 `screenshots.json`：

  ```json
  ["docs/screenshot-1.png", "docs/screenshot-2.png"]
  ```

  路径相对 `screenshots.json`，1–8 张，不要指向本目录之外或第三方图床。
