# Astra Workflow 历史档案

本档案取自运营工作站提交 `3bf4fbe4f4cc7578977a34e5701d1e55ba78cb25` 下的 `.codex/skills/astra-workflow/docs/`，共 13 篇指南与实验记录，以及 1 份原始样本。档案保留当时的模型标识、版本、实验条件、计费口径和适用边界。

Astra Workflow 是 DevBotFlow 的迁移前身。文中的安装命令、`.codex/astra-local` 工作副本和 Codex 角色默认值均属旧版。DevBotFlow 的接入和维护以当前发行版随附指南为准，历史结果只适用于各篇记录所列版本与样本条件。本目录供源码仓查阅。

## 指南与实验

- [01 整合背景与职责](01-整合背景与职责.md)
- [02 开发流程与案例](02-开发流程与案例.md)
- [03 安装与入口诊断](03-安装与入口诊断.md)
- [04 上游更新与补丁维护](04-上游更新与补丁维护.md)
- [05 模型配置与同步](05-模型配置与同步.md)
- [06 Explorer 使用指南 v1](06-Explorer%20使用指南%20v1.md)
- [07 Researcher 使用指南 v1](07-Researcher%20使用指南%20v1.md)
- [08 Worker 使用指南 v1](08-Worker%20使用指南%20v1.md)
- [09 Worker 八场景交付成本与代码质量对照实验 v1](09-Worker%20八场景交付成本与代码质量对照实验%20v1.md)
- [10 Astra Worker 推理档位与开发速度对照实验 v1](10-Astra%20Worker%20推理档位与开发速度对照实验%20v1.md)
- [11 Astra Reviewer 推理档位与缺陷检出能力对照实验 v1](11-Astra%20Reviewer%20推理档位与缺陷检出能力对照实验%20v1.md)，[逐次样本 CSV](11-reviewer-samples.csv)
- [12 Astra Worker 直接按 Design 开发与先写 Plan 对照实验 v1](12-Astra%20Worker%20直接按%20Design%20开发与先写%20Plan%20对照实验%20v1.md)
- [13 Astra Workflow 升级前后 Worker 三组对照实验 v1](13-Astra%20Workflow%20升级前后%20Worker%20三组对照实验%20v1.md)

## 旧包引用的来源

下表的位置均相对于上述提交中的 `.codex/skills/astra-workflow/`。具备源仓权限时，可按提交、文件及节名复核。

| 历史引用 | 旧包中的位置 |
| --- | --- |
| <a id="astra-readme"></a>旧版入门指南 | `README.md` |
| <a id="astra-readme-try"></a>只读任务与代码定位请求 | `README.md` 第一节「先试一次只读任务」，原锚点 `try` |
| <a id="astra-readme-checks"></a>回归检查 | `README.md` 第 7.3 节「改过工具或补丁后，怎样验证」 |
| <a id="astra-skill"></a>工作流入口 | `SKILL.md`。第二节确定交付范围，第三节判断与调度，第四节说明交付过程，第六节说明编排，第八节说明验收与独立审查 |
| <a id="astra-workflow"></a>方法索引 | `references/workflow.md` |
| <a id="astra-workflow-verification"></a>交付前核对 | `references/workflow.md` 的「从设计到验收」 |
| <a id="astra-orchestration"></a>智能体编排 | `references/orchestration.md` |
| <a id="astra-explorer-lifecycle"></a>默认 Explorer 的生命周期 | `references/orchestration.md` 的「默认 Explorer 的生命周期」 |
| <a id="astra-research-flow"></a>研究流程 | `references/orchestration.md` 的「研究流程」 |
| <a id="astra-delegation"></a>委派与交接 | `references/delegation.md` |
| <a id="astra-explorer-handoff"></a>代码探索的交接 | `references/delegation.md` 的「代码探索的交接」 |
| <a id="astra-verification"></a>验收与清理 | `references/verification.md` |
| <a id="astra-001-routing"></a>调度补丁 | `patches/superpowers/001-routing.patch` |
| <a id="astra-002-delegation"></a>委派补丁 | `patches/superpowers/002-delegation.patch` |
| <a id="astra-003-evidence"></a>证据补丁 | `patches/superpowers/003-evidence.patch` |
| <a id="astra-004-git"></a>Git 补丁 | `patches/superpowers/004-git.patch` |
| <a id="astra-005-plan-naming"></a>计划命名补丁 | `patches/superpowers/005-plan-naming.patch` |
| <a id="astra-lock"></a>上游版本锁 | `sources.lock` |
| <a id="astra-vendor"></a>随包依赖 | `vendor/README.md` |
| <a id="astra-codex-config"></a>主配置片段 | `assets/codex/config.fragment.toml` |
| <a id="astra-codex-roles"></a>Codex 角色模板目录 | `assets/codex/agents/` |
| <a id="astra-codex-builder-checker"></a>Builder Check 模板 | `assets/codex/agents/builder_checker.toml` |
| <a id="astra-codex-explorer"></a>Explorer 模板 | `assets/codex/agents/explorer.toml` |
| <a id="astra-codex-researcher"></a>Researcher 模板 | `assets/codex/agents/researcher.toml` |

## 两处实验引用的来源

两份业务文档留在运营工作站。以下位置指向历史出处，复核使用原工程权限。

<a id="experiment-12-source"></a>
### 12 砸我攒红包用户管理设计

出处是 2026-12-16 运营工作站「砸我攒红包用户管理」设计，原引文见源包第 12 篇「六、复核边界」（第 126 行）。实验按冻结稿验收，冻结稿的 SHA-256 为 `278af02465b08461f1c1435cddb9ba03a574a1a9b570dd7cf9a02f84a42243de`，区别见该篇的复核边界。

<a id="experiment-13-source"></a>
### 13 橱窗商品统一售价实施计划

出处是 2026-12-16 运营工作站「橱窗商品统一售价实施计划」，原引文见源包第 13 篇「用商品价格说明两项检查」（第 52 行）。原记录以该计划说明正向和反向核对，未登记被引用计划的修订版本。
