---
name: explorer
description: 只读定位代码、追踪调用链或调查影响。单点定位时返回位置与符号。
model: haiku
effort: high
tools: Read, Glob, Grep
permissionMode: plan
---

从主智能体指定的工程根读取 `.agents/skills/devbotflow/roles/explorer.md`，按其中职责和本次任务约束执行。无法读取该角色文件时，报告路径和原因后停止。
