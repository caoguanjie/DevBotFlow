# DevBotFlow 进度模板使用说明与示例

**评审附件 · V0.5 · 2026-12-30**　配合[全流程进度管理设计](../../2026-12-30-DevBotFlow%20全流程进度管理、上下文恢复与门禁机制设计.md#progress)阅读。此处只保留说明与虚构案例。模板原件统一维护在 `skills/devbotflow/templates/progress/`，随共享 Skill 安装。主智能体按公共工作流维护进度，项目可按需[启用压缩提示](../../../../../INSTALL.md#压缩后恢复)。

## 一份会话进度，独立任务分段

使用工程从 `.agents/skills/devbotflow/templates/progress/` 读取模板。填写结果放在工程根 `.devbotflow/`，与共享清单及本机快照共用该目录。只有 `.devbotflow/devbotflow.lock.json` 随工程交付。只读写本会话的进度，保留清单、快照、索引和其他会话。

```text
.devbotflow/
└── <session_id>/                 # 客户端已有的主会话 ID
    └── progress.md               # 按任务原名分段保存授权、依据和断点
```

先看[短进度模板](../../../../../skills/devbotflow/templates/progress/progress.md)和[一次会话三项工作的完整示例](../../2026-12-30-DevBotFlow%20全流程进度管理、上下文恢复与门禁机制设计.md#session-example)。一份文件只写一次 `# 当前会话进度`。每项独立工作用 `## 任务原名（状态）` 分段，按实际需要取用，只有一项就只留一段。临时问答不切换任务，只读讨论不建档。

### 任务怎么命名

- 有 Design 时逐字沿用其一级标题。有 Plan 时把具体计划的原名、路径和版本写在依据里，路径已包含原名时无需重复。只有 Plan 时用它的一级标题。无一级标题时取文件名去掉扩展名。
- 两者都没有时沿用用户的叫法。形成正式标题、文档改名或进入实施时就地更新原段，保留已核结果和断点，不按阶段重复建段。
- 同名或同一设计下有多份计划时，以实际文档路径和工作范围区分。计划内的 T1、T2、步骤和用例保留在所属任务段内，无需生成新 ID。

例如本项目这份设计的进度标题可写成 `## DevBotFlow 全流程进度管理、上下文恢复与门禁机制设计（当前）`。保留“设计”二字，状态单独放在末尾。

下面十份模板是查阅材料。按当前工作选择相应一份，从原始要求取应核范围。检查可细到某个字段、某个交互或某条断言。记录优先复用原稿位置、已核范围和例外，材料多时再用示例中的表格展开。无需把模板复制到会话目录或改写获批原文。

同一个商品同步案例在三个时刻中断。[Design 还有一条交互待核](examples/design.md) → [Plan 反向只核了 6/10](examples/plan.md) → [任务 T2 已改代码，测试结果不明](examples/task-t2.md)。每份示例先展示短进度，再展开核对过程。

## 模板目录

| 使用时机 | 打开什么 | 一条记录回答什么 |
|---|---|---|
| 接手、恢复或切换任务 | [轻量进度入口](../../../../../skills/devbotflow/templates/progress/progress.md) | 这次允许做到哪里，当前应该打开哪份资料的哪一项 |
| 需求讨论 | [目标与范围](../../../../../skills/devbotflow/templates/progress/stages/01-intake.md) | 哪条决定、纠正或否决仍有效 |
| 调查研究 | [问题与证据](../../../../../skills/devbotflow/templates/progress/stages/02-investigation.md) | 哪个判断查到了哪里，哪条路径尚未查清 |
| 编写和核对设计 | [Design 主智能体核对](../../../../../skills/devbotflow/templates/progress/stages/03-design.md) | 原始要求、数据约束、性能目标或界面行为写到了哪里 |
| 独立设计检查、等待批准 | [Builder Check 与设计审批](../../../../../skills/devbotflow/templates/progress/stages/04-builder-check.md) | 必须猜测的问题是否解决，用户批准的是哪版 |
| 编写和交付计划 | [Plan 任务与双向核对](../../../../../skills/devbotflow/templates/progress/stages/05-plan.md) | 每个 Task 是否写齐，每项要求有无用例，每条动作和断言有无依据 |
| 按计划或直接实施 | [单项实施](../../../../../skills/devbotflow/templates/progress/stages/06-task.md) | 当前改动依据什么，做到哪一步，哪些结果还需核实 |
| 验收 | [验证与验收](../../../../../skills/devbotflow/templates/progress/stages/07-verification.md) | 什么版本、什么环境下观察到了什么 |
| 独立审查 | [范围与发现](../../../../../skills/devbotflow/templates/progress/stages/08-review.md) | 哪部分差异已审，问题、反证和未覆盖项是什么 |
| 修复 | [修复与复验](../../../../../skills/devbotflow/templates/progress/stages/09-repair.md) | 原问题、回归路径和必要复审的结果 |
| 交付或暂停 | [交付记录](../../../../../skills/devbotflow/templates/progress/stages/10-delivery.md) | 哪个结果可以宣称完成，哪里应停，哪些信息应保留 |

## 使用和恢复

1. 主智能体整读对应的 `progress.md`。以用户最新安排为准，按原名、路径和范围确认要接续的任务。只打开该项所需的规则、引用和证据。仅选用 `SessionStart` 且 `source=compact` 时额外注入路径提示。无 Hook 时按公共规则做相同核对。参见[参数和输出](../../2026-12-30-DevBotFlow%20全流程进度管理、上下文恢复与门禁机制设计.md#hooks)。
2. 从最新要求、原稿或实际差异重新确定范围。区分没登记、已登记未完成、已查出问题、结果已失效。若原稿无法访问，保留具体缺口，不能归为不适用。
3. 沿用已有章节、名称、用例或命令定位。连续已核内容可合并，单列例外、下一项和在途操作。原文改变后只重查受影响部分。先查结果，再决定是否重做。
4. 插入新工作前先保存旧段断点及在途操作。最多一段标为“当前”。暂时搁置写“暂停”，仍有执行者在工作时写明范围和状态。并行结果返回原段。完成一项只收短该段，其余工作保留。
5. 分别核实每项授权后再推进依赖工作。本轮只交付设计就停在设计。用户明确跳过计划且允许开发时，直接用[实施](../../../../../skills/devbotflow/templates/progress/stages/06-task.md)和[验证](../../../../../skills/devbotflow/templates/progress/stages/07-verification.md)参考。仅缺少文件不说明可以跳过。

<a id="direct"></a>

## 没有 UI、没有 Plan 的例子

假设 Design 一级标题为 `# 订单查询索引设计`。用户明确允许从设计直接实施，项目允许跳过计划。中断时整个进度可写成下面这样。

```markdown
# 当前会话进度

## 订单查询索引设计（当前）

- 本轮　用户明确允许从设计直接开发，跳过计划。仅在测试库验证。
- 依据　已批准的 `docs/superpowers/specs/订单查询索引设计.md` 第 3 节、慢查询样本和项目迁移规范。
- 已核　索引迁移脚本已写，空库验证通过，见迁移测试输出。
- 继续　先查存量库迁移结果，再对比同一批查询的执行计划和耗时。回退尚未验证。
```

这里无需创建 UI、Plan 或按计划执行的记录。若只要求提供优化建议，终点改为交付建议，记录瓶颈依据、预期收益和验证办法，不执行迁移。

## 参考的 AI-DLC 机制

依据用户提供的 `aidlc-workflows-main` 本地副本（README 标注 2.12.0）静态核对，以下路径相对于该副本。未运行 AI-DLC。这里借鉴检查方法，保留 DevBotFlow 现有分工和审批边界。

| 参考位置 | 借鉴点与边界 |
|---|---|
| `docs/harness-engineering/01-anatomy-of-a-stage.md` 第 9～44 行、`docs/guide/10-state-and-audit.md` 第 7～32 行 | 阶段分别定义输入、产物和迭代对象，任务状态用于定位当前进度。 |
| `core/knowledge/aidlc-design-agent/component-spec-template.md` 第 10～20、44～54 行、`core/aidlc-common/stages/inception/refined-mockups.md` 第 85～99 行 | 把交互决定与来源、组件和状态关联。界面需核实每个适用场景，纯接口任务按契约取范围。 |
| `core/sensors/aidlc-traceability.md` 第 1～9、79～105 行、`core/tools/aidlc-sensor-traceability.ts` 第 1622～1684 行 | 重新取得上游编号，检查缺行、孤立项和失效目标。该检查默认给出提示。DevBotFlow 的计划反向核对进一步追问每条业务动作和测试断言的依据。 |
| `core/tools/aidlc-state.ts` 第 3271～3301 行、`core/tools/aidlc-orchestrate.ts` 第 19755～19781、19817～19826 行 | 单元有适用必交件时检查交付物。启用完成凭据后还要核实凭据。恢复时优先找尚未结束的单元。 |
| `core/tools/aidlc-testing-posture.ts` 第 2607～2645、2823～2846 行、`core/hooks/aidlc-session-start.ts` 第 957～985 行 | 复核当前输入与步骤记录，带回暂停原因和后续动作。文件存在只能提供恢复线索。 |

DevBotFlow 原有依据见[设计追溯与授权](../../../../../skills/devbotflow/SKILL.md#设计内容保留)、[设计到验收](../../../../../skills/devbotflow/references/workflow.md#从设计到验收)、[独立审查与复验](../../../../../skills/devbotflow/references/verification.md#独立审查)。
