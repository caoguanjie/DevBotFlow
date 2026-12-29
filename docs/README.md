# DevBotFlow 文档地图

第一次用 DevBotFlow，从[订单页的三个需求](../README.md)开始。已经知道要做什么，可以直接选下面的入口。

```text
devbotflow/
├── README.md                         从一个订单页认识工作流
├── INSTALL.md                        安装、验证和迁移
├── CHANGELOG.md                      各版本的变化
└── docs/
    ├── guides/                       按使用顺序排列的五篇指南
    ├── maintenance/                  项目升级和上游维护
    ├── research/                     实验发现和适用范围
    ├── history/                      历史原文和逐次样本
    ├── superpowers/
    │   ├── specs/                    DevBotFlow 自身的设计和原图
    │   └── plans/                    实施计划
    └── 验收/                         各版验证记录
```

## 使用项目

| 你现在要做什么 | 读这里 |
|---|---|
| 首次安装、增选客户端、从 Astra 迁移 | [安装指南](../INSTALL.md) |
| 了解项目规则、DevBotFlow、Superpowers 和 Ponytail 谁负责什么 | [01 · 设计思想](guides/01-设计思想.md) |
| 亲手复现弹窗问题，练习提出需求和验收 | [02 · 开发流程与案例](guides/02-开发流程与案例.md) |
| 分配任务，确认谁能做独立审查 | [03 · 角色与分工](guides/03-角色与分工.md) |
| 把已批准的设计交给另一个客户端 | [04 · 跨客户端协作](guides/04-跨客户端协作.md) |
| 换模型或同步 Codex 模板 | [05 · 模型选择与配置](guides/05-模型选择与配置.md) |
| 升级工程、修复链接、回退或恢复中断 | [升级诊断与恢复](maintenance/升级诊断与恢复.md) |

## 维护工作流

- [共享入口](../skills/devbotflow/SKILL.md)记录主智能体的判断顺序。进一步查[工作阶段和方法](../skills/devbotflow/references/workflow.md)、[角色调度](../skills/devbotflow/references/orchestration.md)、[分工交接](../skills/devbotflow/references/delegation.md)、[代码审查](../skills/devbotflow/references/review.md)和[验收要求](../skills/devbotflow/references/verification.md)。
- 客户端差异分别记录在 [Codex](../adapters/codex/README.md)、[Claude Code](../adapters/claude/README.md) 和 [WorkBuddy 桌面端](../adapters/workbuddy/README.md)。
- 更新依赖看[上游更新与补丁](maintenance/上游更新与补丁.md)、[来源清单](../sources.lock)和[许可](../NOTICE.md)。各版变化见[变更记录](../CHANGELOG.md)。

## 在源码仓复现与查证

这些材料用于复现实验、了解决策背景和核对过去的验收范围。离线发行包提供当前的使用指南、维护手册和实验导读，原始样例、业务背景、历史原件及验收记录只在源码仓查阅。

| 想核实的问题 | 原始材料 |
|---|---|
| 首页的状态变化能复现吗 | [三端验收样例与副本准备](../tests/fixtures/README.md) · [订单组件](../tests/fixtures/orders-example/orders-view.mjs) · [内存接口](../tests/fixtures/orders-example/api.mjs) · [基线测试](../tests/example.test.mjs) |
| 为什么把流程和客户端分开 | [DevBotFlow 设计](superpowers/specs/2026-12-24-DevBotFlow%20跨客户端通用研发工作流设计.md) · [当时讨论的架构原图](superpowers/specs/assets/devbotflow/astra-architecture-original.png) |
| 独立发行和旧项目迁移做了哪些事 | [实施计划](superpowers/plans/2026-12-25-DevBotFlow%20独立发行与运营工作站迁移.md) · [1.0.1 本地迁移验收](验收/2026-12-25-DevBotFlow%201.0.1%20本地迁移验收.md) |
| 新版指南和离线包验证到了哪一步 | [1.0.2 文档与离线包验收](验收/2026-12-25-DevBotFlow%201.0.2%20文档与离线包验收.md) |
| 为什么同一角色会有不同模型和档位 | [实验导读](research/README.md) · [Astra 完整档案](history/README.md) |

### 按问题找实验

| 要比较的内容 | 原始报告 |
|---|---|
| 探索者复用与外部研究 | [06 Explorer](history/06-Explorer%20使用指南%20v1.md) · [07 Researcher](history/07-Researcher%20使用指南%20v1.md) |
| 开发成本、速度与质量 | [08 Worker](history/08-Worker%20使用指南%20v1.md) · [09 八场景对照](history/09-Worker%20八场景交付成本与代码质量对照实验%20v1.md) · [10 推理档位](history/10-Astra%20Worker%20推理档位与开发速度对照实验%20v1.md) |
| 独立审查能发现哪些缺陷 | [11 Reviewer 对照](history/11-Astra%20Reviewer%20推理档位与缺陷检出能力对照实验%20v1.md) · [逐次样本 CSV](history/11-reviewer-samples.csv) |
| 计划和双向核对有多少帮助 | [12 直接开发与先写计划](history/12-Astra%20Worker%20直接按%20Design%20开发与先写%20Plan%20对照实验%20v1.md) · [13 三组对照](history/13-Astra%20Workflow%20升级前后%20Worker%20三组对照实验%20v1.md) |

历史档案保留当时的模型名、工具路径和实验条件。安装、升级和使用以对应版本的现行指南为准。
