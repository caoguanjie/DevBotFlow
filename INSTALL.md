# 把 DevBotFlow 装进一个项目

安装完成后，在项目里开一个新会话，让智能体说出工程根、工作流版本和实际入口。能读对这三项，就可以从[第一次只读调查](README.md#try)开始。

[全局命令](#cli) · [交给智能体安装](#agent) · [自己用命令安装](#manual) · [验证客户端入口](#verify) · [增选客户端](#add) · [从 Astra 迁移](#astra)

两种安装方式都需要 Node.js 22.14+ 和 Git。经常维护多个项目时可选全局命令，只使用离线 ZIP 时可以直接跳到[手动安装](#manual)。

已安装旧版且项目内存在 `.agents/devbotflow.lock.json` 或 `.agents/devflow.lock.json` 时，请按[升级指南](docs/maintenance/升级诊断与恢复.md)迁移。

<a id="cli"></a>

## 安装一次全局命令

首次安装或升级命令行工具时，可直接从 [GitHub 正式版](https://github.com/caoguanjie/DevBotFlow/releases/tag/v1.1.3) 获取 1.1.3。npm 将它装到本机全局工具目录。业务项目无需新增 npm 依赖，也无需调整客户端全局设置。

```sh
npm install -g https://github.com/caoguanjie/DevBotFlow/releases/download/v1.1.3/devbotflow-1.1.3.tgz
devbotflow --version
```

已有可信的本地安装包时，可在文件所在目录执行 `npm install -g ./devbotflow-1.1.3.tgz`。首次接入的工程运行下方的 `install` 命令，已接入的工程用 `devbotflow update` 升级。迁移到 1.1.2 后，旧版工具无法识别新清单，请改用新版工具或新版解压包内的脚本，详见[快照目录迁移](docs/maintenance/升级诊断与恢复.md#快照目录迁移)。

进入要操作的工程根目录，或加 `--target "工程路径"`。命令不会向上查找工程，也不会批量更新相邻工程。新项目可以是没有 Git 仓库的空目录。目标磁盘需要支持硬链接，Claude Code 还需要目录符号链接权限。

```sh
devbotflow install --client codex --client claude --dry-run
devbotflow install --client codex --client claude
devbotflow version
devbotflow verify
```

可重复指定 `--client` 选择 `codex`、`claude`、`workbuddy`，省略时新装公共内容。WorkBuddy 还要从发行 ZIP 解压并手动导入 `devbotflow/adapters/workbuddy/devbotflow.zip`。已安装工程直接用 `devbotflow update`，无需重装。安装、升级、卸载默认会写入，预览时加 `--dry-run`。

默认使用维护仓的 GitHub 最新正式发行版。也可用 `--from` 选择可信 ZIP 或包含多个版本的目录。目录按三段版本号选最高版本，必须同时提供同名 `.zip.sha256`。工具会执行校验过的发行包内的安装或升级脚本，请先确认来源可靠。

```sh
devbotflow install --client codex --from "../devbotflow/dist"
devbotflow update --from "../devbotflow/dist" --dry-run
devbotflow update --from "../devbotflow/dist"
```

使用 `devbotflow --help` 查看参数。要从工程移除工作流，先看[卸载和回退条件](docs/maintenance/升级诊断与恢复.md#cli)。要移除这台电脑的全局命令，运行 `npm uninstall -g devbotflow`，各工程的工作流仍保留。

## 压缩后恢复

从 1.1.2 起，共享 Skill 要求主智能体在持续多步任务获准写入后维护 `.devbotflow/<session_id>/progress.md`。同一会话按任务原名分段。普通问答和只读讨论不建档。没有 Hook 时，恢复和阶段交接检查仍由主智能体执行。

Codex、Claude Code 可选用项目级压缩提示。请使用支持该选项的 1.1.2 或更新版本的 CLI 和发行包。首次安装时在 `install` 后加 `--progress-hooks`，已安装工程可以这样启用。下例假设当前目录已有可信的 1.1.3 ZIP 和配套的 `.zip.sha256` 文件。

```sh
devbotflow update --from ./devbotflow-1.1.3.zip --progress-hooks --dry-run
devbotflow update --from ./devbotflow-1.1.3.zip --progress-hooks
devbotflow verify
```

在解压目录运行离线脚本时，`scripts/install.mjs` 和 `scripts/upgrade.mjs` 同样接受该选项。工具为工程已选的受支持客户端分别合并 `.codex/hooks.json`、`.claude/settings.json`，保留其他配置。以后升级沿用原选择。WorkBuddy 使用公共恢复规则。需要撤销最近一次操作时，按[回退说明](docs/maintenance/升级诊断与恢复.md#撤销最近一次变更)先预演。

1.1.2 的提示只匹配 `compact`。从 1.1.3 起，已启用的 Codex 和 Claude Code 工程升级时会替换未经修改的 1.1.2 提示。用户改过的配置会停止合并并提示核对。请使用配套版本的 CLI 或解压包脚本验证新配置，按客户端要求重新检查并信任更新后的命令。Codex 可用 `/hooks` 查看待审定义。参见 [Codex Hook 信任](https://learn.chatgpt.com/docs/hooks#review-and-trust-hooks) 和 [Claude Code SessionStart](https://code.claude.com/docs/en/hooks#sessionstart)。

`SessionStart` 在压缩或恢复原会话时提示本会话记录。新会话接手可[明确给出旧进度路径和任务](docs/guides/04-跨客户端协作.md#换会话继续同一项工作)。启动或恢复时，仅当本会话没有记录，才会提示本次启动指定的旧文件。清空、分叉和子智能体不触发。命令只提示经校验的工程相对路径，不读进度正文、不写文件、不调用模型。

验收时查看客户端实际回执、主会话读过的文件和继续执行的结果。确认收尾只改已完成的任务段，旧会话和其他待办仍在。命令测试通过不能单独证明客户端已经启用提示。

## 直接使用离线 ZIP

准备好可信的 `devbotflow-<版本>.zip` 和同版 `.zip.sha256`。以下安装过程可离线完成，无需 `npm install`。

<a id="agent"></a>

## 让智能体帮你装

把下面的两个路径和客户端名称换成自己的。给智能体访问安装包和目标工程的权限。它可以用普通文件和终端工具完成安装，无需预先具备 DevBotFlow 技能。

```text
请把 DevBotFlow 安装到一个本地项目，这次先预演。

安装包和同版摘要在「安装包所在目录」。
目标工程是「工程根目录」，只启用 Claude Code。

核对来源、SHA-256、Node.js 和 Git。把安装包解压到工程外的空目录，
按照包里的 INSTALL.md 预演。告诉我工程绝对路径、选中的客户端、
会改动的文件和已有入口冲突。遇到旧版 Astra 先说明情况。
先不要写入目标工程，不改全局设置，不提交。
```

核对预演结果后，可以继续发这句。

> 按刚才核实的包、工程和客户端应用安装。若清单变化或出现新冲突就先停下。运行静态校验，再用相同参数预演，把变更数和打开新会话的方法发给我。

如果客户端只能访问项目目录，可以在终端完成下一节，再回到客户端[验证入口](#verify)。

<a id="manual"></a>

## 自己用命令安装

### 1. 校验并解压

以下示例用 1.1.3。先在压缩包所在目录核对摘要。SHA-256 是文件内容的指纹，应与可信发布者提供的值一致。拿到其他版本时替换文件名。

| 终端 | 命令 | 正常结果 |
|---|---|---|
| macOS | `shasum -a 256 -c devbotflow-1.1.3.zip.sha256` | 文件名后显示 `OK` |
| Linux | `sha256sum -c devbotflow-1.1.3.zip.sha256` | 提示校验成功 |
| Windows PowerShell | `Get-FileHash .\devbotflow-1.1.3.zip -Algorithm SHA256` | 比较 `Hash` 和摘要文件开头的 64 位值，忽略大小写 |

摘要不符就停止，重新取得配套文件。将 ZIP 解压到一个新的空目录，保留内部文件名和目录结构。进入能直接看到 `INSTALL.md`、`manifest.json` 和 `scripts/` 的 `devbotflow/` 目录。

```text
工作目录/
├── devbotflow/                       在这里执行命令
│   ├── INSTALL.md
│   ├── manifest.json              发行文件的版本与摘要
│   └── scripts/
└── sample-app/                    命令中的目标工程 ../sample-app
```

```sh
node --version
git --version
```

要先体验，在 `devbotflow/` 里执行 `mkdir ../sample-app` 创建一个新的同级目录。若已有项目，跳过创建，把下文所有 `../sample-app` 换成实际目录，路径含空格时加双引号。目标必须是已有的真实目录，不能用符号链接，也不能与安装包目录互相包含。

**目标磁盘需要支持硬链接。** 安装器用它保存正在进行的变更记录。预演不会写入磁盘，因此即使预演成功，也要确认目标文件系统允许创建硬链接。Claude Code 还需要创建目录符号链接的权限。

### 2. 选客户端，先看变更

以下示例选 Claude Code。只用其他端时，把后续命令中的 `--client claude` 换成表中对应参数。

| 要启用的客户端 | 参数 | 安装前留意 |
|---|---|---|
| Codex | `--client codex` | 保留并核对已有的 `.codex/config.toml` 和角色 |
| Claude Code | `--client claude` | 需要创建目录符号链接的权限，尤其留意 Windows 上的权限 |
| WorkBuddy 桌面端 | `--client workbuddy` | 安装后还要在桌面端导入轻量入口 |
| 三端共用 | `--client codex --client claude --client workbuddy` | 共享内容只安装一份 |

可以任意组合。省略所有 `--client` 会安装公共内容，已有工程保留之前选过的端。

```sh
node scripts/install.mjs --target ../sample-app --client claude --dry-run
```

预演会列出工程绝对路径、版本、客户端和变更数量。`+` 表示新增，`~` 表示修改，`-` 表示移除。最后应看到 `仅预演，未写入工程`。核对项目规则、配置、同名技能和链接，遇到不认识的文件先查归属。安装器默认也只预演。

### 3. 应用，校验，再预演

确认范围后逐条执行，有一步报错就先[定位原因](docs/maintenance/升级诊断与恢复.md)。

```sh
node scripts/install.mjs --target ../sample-app --client claude --apply
node scripts/verify.mjs --target ../sample-app --client claude
node scripts/install.mjs --target ../sample-app --client claude --dry-run
```

应看到 `静态校验通过` 和 `0 项变更`。项目根现在有 `.devbotflow/devbotflow.lock.json` 和 `.agents/skills/devbotflow/SKILL.md`，前者记录本工程采用的版本和客户端，后者是主流程。安装包里的首页和指南留在安装包里，不写到项目文档中。

<a id="verify"></a>

## 在客户端里试一次

回到目标项目，打开**新会话**。

| 客户端 | 入口和核对方法 |
|---|---|
| [Codex](adapters/codex/README.md) | 输入 `$devbotflow`，确认读到本工程的共享技能。可选用 `node scripts/verify.mjs --target ../sample-app --client codex --entries` 检查本机 CLI 能否发现唯一入口 |
| [Claude Code](adapters/claude/README.md) | 输入 `/devbotflow`。`CLAUDE.md` 应引用 `@AGENTS.md`，`.claude/skills/devbotflow` 应指向 `../../.agents/skills/devbotflow` |
| [WorkBuddy 桌面端](adapters/workbuddy/README.md) | 从解压后的发行目录本地导入 `adapters/workbuddy/devbotflow.zip`，选择目标工程，调用 DevBotFlow。换工程后重新核对根目录和版本 |

> 用 DevBotFlow 只读报告当前工程的绝对路径、工作流版本、规则来源、实际读取的技能路径和已启用的客户端。不修改文件，不启动服务。

将结果与项目里的清单和 `AGENTS.md` 对照。若只读到了安装包，先换回目标工程。遇到同名入口、读不到隐藏目录、入口协议不兼容，按[入口诊断](docs/maintenance/升级诊断与恢复.md)处理。工具能校验文件，账号导入、会话权限和独立审查能力需要分别实测。

团队成员应能随工程拿到共享文件、版本清单、项目规则、所选端的配置和相对链接。工程根 `.devbotflow/` 中只提交 `devbotflow.lock.json`。迁移旧版时，连同旧清单的删除一起交付。快照可能包含旧配置，和会话进度、密钥、个人设置一起留在本机。若工程忽略了整个 `.devbotflow/`，请核对项目忽略规则，确保共享清单能随工程交付。

<a id="add"></a>

## 已有 DevBotFlow，想再加一个客户端

例如工程已启用 Claude Code，现在要加 Codex。用与工程清单版本一致的发行包，重复安装时原有客户端会保留。

```sh
node scripts/install.mjs --target ../sample-app --client codex --dry-run
```

确认预演同时列出 `claude` 和 `codex`，变更范围无误后，继续执行。

```sh
node scripts/install.mjs --target ../sample-app --client codex --apply
node scripts/verify.mjs --target ../sample-app --client claude --client codex
node scripts/install.mjs --target ../sample-app --client codex --dry-run
```

校验会确认两个客户端都已启用，最后一次预演应显示 `0 项变更`。若手头的包版本不同，先取回当前版，或单独完成[工作流升级](docs/maintenance/升级诊断与恢复.md)。只调 Codex 模型请看[模型配置与同步](docs/guides/05-模型选择与配置.md)。

<a id="astra"></a>

## 从 Astra Workflow 迁移

先备份工程内原有入口、方法、角色、模型和插件配置。在独立的工程副本上做完整演练，以下 `../sample-app` 代表该副本。旧版迁移必须显式选 Codex，另外两端按需选择。

```sh
node scripts/install.mjs --target ../sample-app --client codex --client claude --client workbuddy --migrate-astra --dry-run
```

预演重点核对三件事。

1. **哪些旧文件将退出。** 工具识别完整的六角色来源包、已知角色模板及对应旧入口。未知目录、链接、手改过的旧包或说明段落须先查清归属。旧五角色分享包不能直接替代完整来源包。
2. **哪些内容要保留。** 项目自有 Skill、业务文档、模型名和未纳入迁移的配置都应保留。旧技能锁中的重叠条目按来源和原件核实后移交。只有同源上游原版需要移交时，可在首次安装时单独使用 `--adopt-upstream`。
3. **是否有重复插件。** 仅当项目已经决定用共享 Ponytail 替代同名 Claude 项目插件时，在上面的命令中加 `--disable-project-ponytail` 重新预演。该选项只关闭已识别的项目开关，不会卸载插件或更改全局配置。

确认后保留选项，把 `--dry-run` 换为 `--apply`。接着运行 `node scripts/verify.mjs --target ../sample-app` 和普通安装预演，保留相同的客户端选择，去掉迁移与插件开关。预期为 0 项变更。核对旧入口已退出，新入口指向 `.agents/skills/`，原有模型和项目规则符合预期。

在副本上完成一次[回退和复核](docs/maintenance/升级诊断与恢复.md)，确认能恢复原件，再针对真实工程重新预演并核对清单。迁移成功后，后续升级不再需要 `.codex/astra-local`。

[回到首页](README.md) · [开发流程与案例](docs/guides/02-开发流程与案例.md) · [跨客户端协作](docs/guides/04-跨客户端协作.md)
