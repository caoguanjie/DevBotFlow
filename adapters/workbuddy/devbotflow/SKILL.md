---
name: devbotflow
display_name: DevBotFlow 本地研发工作流
display_name_en: DevBotFlow Local Development Workflow
description: 在 WorkBuddy 桌面端定位用户选定的本地工程，核对工程清单，再加载 DevBotFlow 共享入口。
description_en: Locate the selected local project in WorkBuddy Desktop, validate its manifest, and load its shared DevBotFlow entry point.
version: 1.0.0
author: DevBotFlow
---

# DevBotFlow 本地入口

本入口适用于 WorkBuddy 桌面端的本地工作空间。先核实能读取工程文件，再开始任务。入口包版本为 `1.0.0`，支持入口协议 `1`。

1. 重新定位本次用户选定且允许访问的真实工程根。多个候选、没有可访问的本地工作区或路径落点越界时停止，请用户选定可访问的工程。
2. 以只读方式核对工程根 `AGENTS.md`、`.devbotflow/devbotflow.lock.json` 和 `.agents/skills/devbotflow/SKILL.md`，再读取本任务适用的子目录规则。未升级工程仅有旧清单时，沿用 `.agents/devbotflow.lock.json`。两处清单并存时停止并报告冲突。若缺少文件或隐藏目录无法读取，报告受影响的路径，请用户核对安装或本地读取权限，停止任务。
3. 将清单作为 JSON 读取。`schemaVersion` 和 `entryProtocol` 分别支持整数 `1`。`version` 是工程锁定的版本字符串，`clients` 是已选客户端字符串数组。`files` 是以工程相对路径为键的对象，每项包含 `sha256`（小写十六进制 SHA-256）、`executable`（布尔值）和 `purpose`（字符串）。检查共享入口有对应记录。清单损坏或结构未知时报告路径，要求核对工程安装。协议不兼容时报告工程与本入口的协议，提示重新导入兼容包。清单未登记 `workbuddy` 时报告本工程还未选用 WorkBuddy，交由用户决定是否接入。
4. 核对通过后，按文件路径加载 `.agents/skills/devbotflow/SKILL.md`，并按公共入口选择本工程安装的 WorkBuddy 运行时指南。以工程清单版本为准，汇报当前工程根、版本、实际入口和规则来源。随后沿共享正文执行。进入下一工程时从第 1 步重新检查。

普通任务由当前主智能体推进。仅在当前会话有可用且获准的独立能力时派发。需要独立审查而无法隔离输入或限制写入时，保留待审或交接给合格审查者。按运行时指南交回实际结果和证据。
