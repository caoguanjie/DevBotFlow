# DevBotFlow 在 Claude Code 中运行

## 定位工程与入口

在用户选定的工程内开启新会话，用 `/devbotflow` 调用。安装生成的 `CLAUDE.md` 通过 `@AGENTS.md` 引用根规则，进入子目录时核对其适用规则。`.claude/skills/devbotflow` 应通过相对链接 `../../.agents/skills/devbotflow` 指向本工程，最终读取 `.agents/skills/devbotflow/SKILL.md`。其他受管 Skill 也逐项链接至共享目录。

核对真实根目录和 `.devbotflow/devbotflow.lock.json`，报告工程版本、规则来源和链接落点。根目录不唯一、入口或清单不可读、链接越界、清单的 `schemaVersion` 或入口协议 `entryProtocol` 不是整数 `1` 时，停止任务并说明受影响路径。发现冲突的插件或父级旧入口时先定位来源，再确认单一有效调度入口。链接无法创建或解析时，说明缺少的权限和修复条件。维护时只处理项目已登记的链接与角色，保留个人和第三方内容。未升级工程仅有旧清单时，沿用 `.agents/devbotflow.lock.json`。两处清单并存时停止并报告冲突。

## 检查能力与派发

Claude 使用 `.claude/agents/` 的原生 Markdown 角色。与公共角色 `builder_checker` 对应的本端名称为 `builder-checker`。先确认角色真实可选，核对工具权限、覆盖规则和当前工作目录。可读、可写、可委派、可独立以及可限制写入分别以会话实际能力为准。

- `explorer`、`reviewer` 和 `builder-checker` 只开放 `Read`、`Glob`、`Grep`。`researcher` 还可使用 `WebSearch`、`WebFetch`，前提是本次外部访问已授权。取得证据所需的文件或差异由主智能体提供，审查者在只读条件下访问。
- `worker`、`tester` 用默认权限模式，由项目和客户端限制实际执行。委派时列明工程根、允许路径、验收条件与可运行命令。Tester 仅在明确要求时修改测试。需要强制路径限制时先验证实际隔离，无法保证时换成合适的受限环境。
- 指定探索方式时遵从用户授权，否则首选只读 `explorer`。客户端支持时可在同一会话、同一工程内续用合适的 Explorer，每次重新给出问题与允许路径。无派发能力时可按授权顺序完成普通工作，记录实际执行者，续接失败时记录真实状态。
- Builder Check 用全新只读上下文，只传设计及明确引用。代码独审用未参与实现的审查者与固定的实际差异。核对客户端实际继承的上下文，无法保证输入隔离或只读权限时改用受限材料或独立会话。仍无法满足时保留待审，只推进无依赖事项。

## 核对证据

首次可在单独安装 Claude Code 的工程中调用 `/devbotflow`，要求只读报告工程根、版本、规则来源及角色权限。移动测试工程后再次核对链接和入口。每次交回输入版本、实际执行方式、完成／阻塞／失败、差异和验证证据位置，单列未验能力。

## 会话进度

首次读写前从主会话工具进程取得 `CLAUDE_CODE_SESSION_ID`，收尾也只用这个 ID。启用并信任 `--progress-hooks` 后，`compact` 和 `resume` 提示本会话记录。启动或恢复时没有本会话记录，可用本次进程的 `DEVBOTFLOW_HANDOFF` 指定本工程旧进度文件的绝对路径。旧记录只读，按公共入口核对交接范围。无提示时仍按当前 ID 或明确交接路径定位。
