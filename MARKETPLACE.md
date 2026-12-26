# 发布与上架清单

这份清单写给维护者，步骤是：先推 GitHub，再发布 npm（推荐），最后向社区列表 awesome-dsh-plugin 提 PR。该文件不随 npm 包发布。

## 0. 一次性替换

本目录已统一指向 `weidusuo/dsh`。若以后迁移仓库，同步替换以下位置：

- `package.json`：`homepage`、`repository.url`、`bugs.url`
- `README.md`：GitHub 安装示例
- 本文件：第 1、3 节的命令与 YAML 示例

## 1. 推上 GitHub

在 GitHub 新建公开仓库 `weidusuo/dsh`，然后：

```sh
cd dsh-plugin
git remote add origin https://github.com/weidusuo/dsh.git
git push -u origin main
```

- 给仓库加 topic：`dsh-plugin`（Settings → Topics）。
- 仓库需创建满 **1 天**才能通过上架校验。
- `package.json` 已声明 `dsh.bundle`（上架必需），并已包含 `LICENSE`（MIT）。
- 发布前自查打包内容：

  ```sh
  npm pack --dry-run
  ```

## 2. 发布到 npm（推荐，非必需）

```sh
npm login
npm publish
```

- 包名 `dsh-mindmap-studio` 目前未被占用。
- 发布后 24 小时内 `dsh plugin add dsh-mindmap-studio` 可能解析不到最新版本；验证时写明确版本：`dsh plugin add dsh-mindmap-studio@0.1.0`。
- 发布后的 `package.json` 的 `repository` 必须指回上架列表里的仓库（已配置）。
- 若 `npm config get registry` 指向国内镜像，镜像可能滞后，`latest` 可能还是旧版本；可等同步，或手动触发同步 `PUT https://registry.npmmirror.com/dsh-mindmap-studio/sync`。

## 3. 向 awesome-dsh-plugin 提 PR

只加一个文件，提交到 awesome-dsh-plugin 仓库（不是本仓库）：`data/plugins/weidusuo__dsh.yml`。内容：

```yaml
url: https://github.com/weidusuo/dsh
name: weidusuo/dsh
category: ui
description:
  en: 'Adds a mind map page to the DSH sidebar that turns text, PDF, Word, Markdown, and web links into expandable knowledge trees, using local rules or the current DSH model.'
  zh: '在 DSH 侧栏新增「墨图」页面，把文字、PDF、Word、Markdown 和网页链接整理成可逐层展开的知识树，支持本地规则与 DSH 当前模型。'
icon: https://raw.githubusercontent.com/weidusuo/dsh/main/assets/icon-180.png
```

- 文件名必须与 `url` 推导出的 slug 一致：`owner__repo.yml`。
- `description.en` 必填、单行、以句号结尾；含英文冒号时要加引号。不要写 YAML 注释。
- `icon` 必须是 GitHub 托管的栅格图；这里用 180×180 的 `assets/icon-180.png`（仓库里的 `icon.svg` 不被列表接受）。
- 一个 PR 只加这一个文件，不要改 README 或其它文件。
- 可先在 awesome-dsh-plugin 仓库本地验证：`npm ci && node scripts/generate-readme.mjs`。

## 4. 上架后

- 站点与插件市场通常一天内自动收录。
- 截图可选；目前还没拍插件在 DSH 里的页面截图（`../docs/preview.png` 是独立桌面版界面，与插件页不完全一致，不要直接当插件截图用）。拍好后放进 `docs/`，在仓库根目录加 `screenshots.json`：

  ```json
  ["docs/screenshot-1.png", "docs/screenshot-2.png"]
  ```

  路径相对 `screenshots.json`，1–8 张，不要指向本目录之外或第三方图床。
