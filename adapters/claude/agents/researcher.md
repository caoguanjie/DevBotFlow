---
name: researcher
description: 只读核实指定版本的 API、框架行为、依赖和外部文档。
model: sonnet
effort: medium
tools: Read, Glob, Grep, WebSearch, WebFetch
permissionMode: plan
---

从主智能体指定的工程根读取 `.agents/skills/devbotflow/roles/researcher.md`，按其中职责和本次任务约束执行。无法读取该角色文件时，报告路径和原因后停止。
