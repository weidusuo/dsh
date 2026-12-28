# 人设（Persona）

给 DSH 加一段你亲手写的人设。插件读取一个 markdown 文件，把它作为 system prompt 的一个 section 注入，所有会话和子 agent 都会带上。

## 用法

1. 首次启用后，插件会在 `<DSH_HOME>/persona.md` 创建一份带注释的模板（默认 `D:\.dsh\persona.md`）。
2. **推荐：在 DSH 设置页打开「人设」栏，直接编辑并保存**（Web / 桌面 GUI）。保存写入同一个 `persona.md`，下一条消息生效，不需要重启 DSH。
3. 也可以直接编辑该文件；两种方式等价。
4. `<!-- ... -->` 包裹的内容是注释，不会被发送给模型。

## 配置

在插件配置（`cordis.patch.yml` 的 `persona` 行）里可调：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `true` | 设为 `false` 关闭注入 |
| `personaFile` | `persona.md` | 人设文件路径；相对路径基于 `DSH_HOME`，支持 `~` 开头 |
| `maxChars` | `8000` | 注入内容的字符上限，超出会截断并附提示 |
| `order` | `10` | system prompt 中的排序位置（0 是部署人设前缀，500 起是第一方规则） |
| `title` | `人设` | 注入时使用的二级标题 |
| `createIfMissing` | `true` | 文件不存在时是否自动创建模板 |

## 设置页人设栏

- 设置 → 人设：一个多行文本框 + 保存 / 还原 / 恢复默认模板，显示有效字符数与人设文件路径。
- 前端通过 `GET/PUT /dsh-persona/persona` 读写；路由只在有 `webServer` 的宿主（Web / 桌面）注册，并经过 `connection.requestRejection` 鉴权，其他来源返回 401/403。
- 写入为原子写（临时文件 + rename），不会把人设文件写坏。
- 人设栏只负责编辑；`enabled`、`maxChars` 等仍通过插件配置调整。

## 限制

- 只读取单个文件；不支持按会话或按工作区切换人设（后续步骤可扩展）。
- 不主动校验人设内容的质量；空文件或只有注释时不注入。
- 修改配置中非 `volatile` 字段会重启插件，但修改人设文件本身不需要重启。
