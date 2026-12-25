# DevBotFlow · AI 开发助手工作流

![DevBotFlow 多智能体编排工作流，主智能体按需调度代码探索、外部研究、设计检查、实施、测试和独立审查六个角色，汇总结果并验收交付](assets/devbotflow.png)

**多智能体编排的 AI 研发工作流，让 AI 助手像有经验的全栈工程师一样工作。**

AI 写代码容易，但不会自己判断该查到哪里停、该不该先写设计、改完后要验哪些边界。DevBotFlow 把这套工程判断力装进工作流——给 AI 配一套完整的研发节奏，从接需求到交付，每一步都有规则可循。

```text
没有 DevBotFlow                        有 DevBotFlow
──────────────────────────            ──────────────────────────
AI 直接改代码，不知道影响范围          先派只读智能体查清现状，再动手
改完告诉你"已完成"，没有验证证据      逐项说明通过、失败、未验
需求模糊时猜着做                       复杂任务先出设计，确认后再写计划
换一个 AI 工具，重新讲一遍背景        同一套规则在 Codex / Claude Code / WorkBuddy 通用
```

[快速开始](#start) · [先看效果](#try) · [工作原理](#how) · [Design 检查](#design-check) · [Plan 核对](#plan-check) · [三组实测](#delivery-data) · [多客户端](#clients) · [安装目录](#installed-files) · [深入阅读](#read)

---

<a id="start"></a>

## 快速开始

**让 AI 帮你装**（推荐）

> 帮我把 DevBotFlow 安装到当前项目，启用 Codex 和 Claude Code。按照安装包里的 INSTALL.md 先预演，告诉我工程路径、已有配置和将要改动的文件，保留项目自定义技能。等我确认后再应用、校验，并用相同参数预演一次。

**自己动手装**

准备 Node.js 22.14+ 和 Git，按[安装指南](INSTALL.md#manual)校验并解压发行包。进入解压后的 `devbotflow/` 目录，把 `../sample-app` 换成已存在的工程路径。以下示例同时启用 Codex 和 Claude Code。只用一端时保留对应的 `--client`，只用 WorkBuddy 时改为 `--client workbuddy`。已有旧版的工程先看下表。

```sh
node scripts/install.mjs --target ../sample-app --client codex --client claude --dry-run
```

核对工程路径和变更清单。**只有 `--apply` 会写入**，省略 `--dry-run` 仍然只会预演。确认后依次执行，遇到报错就停下检查。

```sh
node scripts/install.mjs --target ../sample-app --client codex --client claude --apply
node scripts/verify.mjs --target ../sample-app
node scripts/install.mjs --target ../sample-app --client codex --client claude --dry-run
```

静态校验通过、再次预演显示 `0 项变更` 后，在目标工程里开新会话。

| 你的情况 | 下一步 |
|---|---|
| 有 `.agents/devbotflow.lock.json` 和 `.agents/skills/devbotflow/SKILL.md` | 看清单里的 `clients`，用[对应入口](#clients)开新会话，试下面的只读任务 |
| 有旧版 `.agents/devflow.lock.json` | 保留旧清单，按[升级指南](docs/maintenance/升级诊断与恢复.md)迁移 |
| 项目还在用 `astra-workflow` | 先读[旧项目迁移](INSTALL.md#astra)，在副本验证后再动原工程 |
| 只看到部分文件，或提示同名技能冲突 | 先[诊断现有安装](docs/maintenance/升级诊断与恢复.md)，保留原文件 |

<a id="try"></a>

## 先看一次效果

下面是一次只读调查——DevBotFlow 在不改任何文件的情况下，查清一个 bug 的根因并给出验收建议。

**你可以这样说**

> 用 DevBotFlow 只读检查订单列表。我在「已支付」第 2 页选中 O-104，关闭详情后位置丢了。请找出是哪一步改了列表状态，告诉我哪些代码能复用、怎么验收。先不改文件。

**DevBotFlow 如何处理**

```text
  你最终想要的功能                       这一次允许做的工作
        │                                        │
打开详情，关闭后留在第 2 页             只读调查，给出依据和验收办法
        │                                        │
        └──────────────────┬─────────────────────┘
                           ▼
           创建或复用只读 explorer，查页面和状态
                           │
                           ▼
              说明哪些能复用、缺什么、怎么验收
                           │
                           ▼
                    交付调查结果，到此为止
```

`explorer` 是负责查找代码、返回定位证据的只读子智能体。即使只是查一个组件在哪，主智能体也要在首次探索未知代码前先创建或复用它——禁止主线程自己用搜索命令翻文件树。同一会话和工作区默认保留一个只读 `explorer`，跨消息和模块优先复用。

### 问题不同，查到哪里可以停

同一个 `explorer` 可以回答三类问题。每次只查本次需要的部分，不用一次查到底。

```text
                      这次想知道什么？
                              │
        ┌─────────────────────┼────────────────────┐
        ▼                     ▼                    ▼
     在哪里？              怎么走？             有什么影响？
     单点定位             调用链探索              深度调查
        │                     │                    │
  订单详情接口在哪    点击详情后怎样发请求    重复关闭会重置几次状态
        │                     │                    │
  路由、函数、行号      关键调用和参数        约束、异常、测试与缺口
```

以下简报来自源码仓的订单样例 `tests/fixtures/orders-example/`。离线包里有[复现步骤](docs/guides/02-开发流程与案例.md#orders)，样例代码留在源码仓。

```text
位置    orders-view.mjs:40–45，closeDetails() 关闭弹窗后重置了三项列表状态
依据    orders-view.mjs:8–13，openDetails() 只更新弹窗内容，不动列表
验证    在第 2 页选中 O-104，分别在打开前、关闭后调用 snapshot() 比较状态
```

在仓库的订单样例里，可以复现下面的变化。

| 操作 | 筛选 | 页码 | 选中订单 |
|---|---|---:|---|
| 打开前 | 已支付 | 2 | O-104 |
| 关闭后，实际 | 全部 | 1 | 无 |
| 关闭后，期望 | 已支付 | 2 | O-104 |

**调查到这里就结束了。** 你可以看完证据再决定是否修改。[亲手复现这次调查，接着看怎么修](docs/guides/02-开发流程与案例.md#orders)

主智能体可以这样回复你。

```text
调查完成

位置
  orders-view.mjs:40–45
  closeDetails() 清空 dialog 之后，又重置了 status、page、selectedId。

原因
  openDetails() 只更新弹窗内容，打开时列表位置还在。
  关闭时的三次赋值让筛选回到“全部”、页码回到 1、选中项被清空。

可复用
  api.mjs 已有 GET /api/orders/:id，详情接口无需修改。
  列表本来就保存着这三个值。关闭时只清空 dialog 即可。

验收建议
  1. 筛选「已支付」→ 翻到第 2 页 → 选中 O-104 → 打开详情 → 关闭。
     筛选仍为「已支付」、页码仍为 2、选中项仍为 O-104。
  2. 再次打开并关闭，确认列表状态始终不变。
  3. 调用 openDetails('O-999') 模拟 404，不应残留上一笔详情。
     关闭错误弹窗后仍留在原位，再打开 O-104 应恢复正常。

本次只做只读调查，未修改任何文件。
```

项目里没有订单页，也可以直接试下面这句。

> 用 DevBotFlow 只读定位这个项目处理请求的代码入口。给出文件路径、行号和判断依据。找不到就说明还缺什么线索。不启动服务，不改文件。

<a id="how"></a>

## 为什么有三套方法，只需一个调度者

**Skill** 是写给智能体的一份工作说明。整合前，三套方案可以独立使用。

| 方案 | 原来主要解决的问题 | 在订单弹窗里怎么用 |
|---|---|---|
| Astra / DevBotFlow | 任务怎么拆，谁负责，最后谁把结果合起来 | 先安排探索已有接口，再判断要不要分前后端 |
| Superpowers | 需求不清、故障难复现、代码难审查时，具体怎么做 | 复现关闭弹窗后跳回第一页，追查哪次请求重置了页码 |
| Ponytail Full | 怎样少改代码，又把要求完整做完 | 先找现成的弹窗和查询方法，复用时保留权限判断和失败提示 |

三套规则有时会安排同一件事——设计确认重复、任务派发重叠、测试重跑。整合后的约定很简单：**同一项工作只由主智能体安排一次。**

```text
┌────────────────────────────────────────────────────┐
│              AGENTS.md  ·  项目要求                │
│        用户偏好、业务规则、权限边界                │
│        保护原件、交付范围、验收标准                │
└─────────────────────────┬──────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────┐
│          DevBotFlow 主智能体  ·  统一调度              │
│    理解目标、先分流探索、再判断开发规模            │
│      安排分工、合并结果、核对证据、交付            │
└──────────────┬──────────────────────┬──────────────┘
               │                      │
               ▼                      ▼
┌──────────────────────┐  ┌──────────────────────────┐
│      Superpowers     │  │       Ponytail Full       │
│    按需选用专业方法  │  │      持续约束工程质量     │
│                      │  │                           │
│  讨论需求、编写计划  │  │  优先复用、完整实现       │
│  测试驱动、故障排查  │  │  保护数据、保留权限校验   │
│  组织独立代码审查    │  │  只改必要部分并验证       │
└──────────────────────┘  └──────────────────────────┘

    客户端适配器把分工交给当前工具执行，说明实际权限和限制
              Codex  /  Claude Code  /  WorkBuddy
```

读这张图时，可以顺着四个问题往下看。

1. **项目要求什么？** 用户和 `AGENTS.md` 决定业务规则、操作权限和验收标准。
2. **工作怎么组织？** 主智能体按 DevBotFlow 的规则决定步骤、分工和交付范围。
3. **遇到具体问题怎么做？** 按需选 Superpowers 的某个方法，做完把结果交回主智能体。
4. **怎样保证实现质量？** Ponytail Full 贯穿开发和评审，即使只改一处，也要检查受影响的调用方。

## 从需求到交付，七个阶段怎么走

现在假设你已经批准实现弹窗。下面左边是七个阶段，右边是这个阶段在订单页上要解决的问题。**已有结论直接用，相邻步骤可以合并，验收通过就跳过修复。**

```text
① 理解目标与验收条件            要看哪一笔订单？关闭后留在哪一页？
       │
       ▼
② 调查现状与关键约束            先让 explorer 查未知的筛选和页码逻辑
       │
       ▼
③ 判断规模、确定方案和计划      能复用现有详情接口吗？实施要分工吗？
       │
       ▼
④ 决定分工并完成实施            接上真实数据，处理加载和失败状态
       │
       ▼
⑤ 验证与按要求独立审查          在第 2 页打开、关闭，再换一笔订单
       │
       ├──────┐ 发现问题
       │      ▼
       │   ⑥ 修复并复验 ──► 回到第 ⑤ 步核对受影响的行为
       │
       ▼ 已满足验收条件
⑦ 保护成果、清理环境、交付      保留验收记录，只清理本次临时资源
```

| 阶段 | 谁负责 | 什么时候结束 |
|---|---|---|
| ① 理解需求 | 主智能体 | 已明确要交什么、如何验收、允许做什么 |
| ② 调查现状 | 只读 `explorer` 查未知代码，`researcher` 按需查外部资料 | 收到定位证据，知道哪些现成能力可复用。纯查询在此交付 |
| ③ 确定方案 | 主智能体、`builder_checker` 独立检查设计 | 关键接口、依赖和负责范围清楚，用户批准后再制定计划 |
| ④ 开发实施 | 主智能体、执行者 `worker` | 约定的功能、调用方和异常路径都已处理 |
| ⑤ 验证与审查 | `tester` 实际操作、`reviewer` 独立审查 | 能逐项说明通过、失败或未验。失败项交给第 ⑥ 步 |
| ⑥ 修复与复验 | 优先由原实施者修复，`tester` 和 `reviewer` 按需复核 | 原问题已解决，修复带来的影响也已核实 |
| ⑦ 交付收尾 | 主智能体 | 达到用户授权的交付状态，说明已完成和未验证的部分 |

**验证和审查回答不同的问题。** 验证者实际操作，确认关掉弹窗后还在第 2 页。审查者检查实现，可能发现快速连续切换两笔订单时，前一次请求晚返回会覆盖后一笔的详情。发现这种问题，就补一条连续打开两笔订单的测试。

## 六个角色各回答一个问题

| 角色 | 拿订单页举例 |
|---|---|
| Explorer · 代码探索 | 哪一行重置了页码？ |
| Researcher · 外部研究 | 当前版本的表格组件在什么条件下会重置分页？ |
| Builder Checker · 设计检查 | 只看设计和引用，能确定跨日扣回算在哪一天吗？ |
| Worker · 实施 | 怎样保留列表状态，同时不影响主动切换筛选？ |
| Tester · 验证 | 找不到订单、关闭后重开，页面还对吗？ |
| Reviewer · 独立审查 | 汇总改用结算日后，明细和导出有没有漏改？ |

按任务选角色。小改动无需同时启动六个智能体。缺少独立、只读的审查条件时，保留待审并交接。[查看各角色的输入和交付](docs/guides/03-角色与分工.md)

## 同一张订单页，三种开发方式

决定工作量的是**要改变的行为和改错的后果**。查了十个文件，最后可能只改两个字。只加一个金额字段，也可能要改前后端共同遵守的接口。

### 第一级 · 简单明确的修改

> 把订单列表中的「查看」改成「查看详情」。其他页面和点击行为保持不变。

适用于改表头、调按钮间距、修改页面文案、调整已有组件的显示状态。

```text
理解需求，确认只改订单列表
       │
       ▼
位置或共用范围未知时，先让 explorer 查清
       │
       ▼
直接修改目标位置
       │
       ▼
打开页面，检查文字、排版和原点击行为
       │
       ▼
说明改了哪里、验证了什么
```

| 项目 | 默认安排 |
|---|---|
| 正式计划 | 不需要 |
| 探索与实施 | 未知位置先派 `explorer`，实施通常由主智能体完成 |
| 设计确认 | 需求明确时不再询问 |
| 代码审查 | 主智能体自查，有独立审查要求时依要求执行 |
| 测试 | 验证改动处和受影响的行为 |

Ponytail Full 全程适用。发现按钮来自公共组件时，若还缺其他页面的调用证据，让原探索者补查影响范围。

### 第二级 · 中等任务

> 在订单列表新增详情弹窗。按现有设计展示订单信息，关掉后保留筛选条件和页码。

假设只需在一个页面组件中处理多个状态，现有接口和公共组件都不用改。主智能体简述修改思路，有影响结果的未决选择才向用户确认。

```text
沿用已有需求和设计，让 explorer 查未知的组件和接口
       │
       ▼
列出正常打开、无权限、请求失败等验收场景
       │
       ▼
判断现有接口够不够用
       │
       ├── 够用 ────► 复用接口，完成弹窗
       │
       ├── 需要前后端联动 ──► 暂停相关实施，转第三级
       │
       ▼
完成针对性测试，联调实际接口和页面
       │
       ▼
检查最终差异，按验收场景交付
```

**一次可重复的验收**可以这样做。

```text
筛选「已支付」 → 翻到第 2 页 → 打开订单 A → 关闭
                                               │
                  ┌────────────────────────────┘
                  ▼
       筛选仍为「已支付」、页码仍为 2
                  │
                  ▼
       再打开订单 B，检查没有残留 A 的内容
```

再用无权限的测试账号和失败的请求检查异常状态。如果只用模拟数据看过弹窗，就说明真实接口联调还没完成。

### 第三级 · 复杂任务

> 从商品表现进入佣金汇总，再查到对应订单。发生退款扣回时，各处金额都要对得上。

适用于整套活动配置后台、商品与佣金系统，以及数据库、后端、前端同时改动的功能。

```text
先让 explorer 查未知的代码链路和数据来源，核实系统边界
       │
       ▼
主会话用 brainstorming 讨论需求、写 Design，回查讨论并做独立审查
       │
       ▼
Design 获批后用 writing-plans 写 Plan，双向核对后交用户审阅
       │
       ▼
用户批准这版 Plan，授权实施
       │
       ▼
约定公共接口、金额单位、日期口径和去重规则，按收益分工
       │
       ├── 数据库与后端 worker ──► 处理流水、查询和权限
       ├── 前端 worker ──────────► 实现汇总、明细和页面跳转
       ├── 对账模块 worker ──────► 核对来源明细与汇总金额
       ├── tester ───────────────► 准备验收数据和预期结果
       │
       ▼
主智能体整合各部分，核对接口和数据含义
       │
       ▼
从汇总进入明细，沿真实链路核对每笔金额
       │
       ▼
由未参与本次实施的 reviewer 做整体审查
       │
       ▼
修复问题，复验受影响的部分，再交付
```

**为什么要先定计算规则？** 假设一笔订单 4 日支付，10 日结算佣金 12 元，12 日有凭据扣回 3 元。按实际结算和扣回日期，10 日至 12 日的佣金净额是 **9 元**。从这 9 元点进明细，应能看到 12 元入账和 3 元扣回。若明细仍用支付日筛选，4 日支付的这笔订单就消失了。先用这个例子确认口径，远比做完两个页面再追差额容易。

复杂任务把两次决定分开。**Design（设计）** 说清要做什么、哪些做法已被否决、怎样算做对。**Plan（实施计划）** 把获批设计落实到任务、文件、依赖和验证步骤。你可以只要一份设计，审阅实际计划后也可以一次批准并授权开发。**随时调整任务规模。** 原本只改一行，发现涉及公共接口时，转为第三级。

<a id="design-check"></a>

### Design 阶段的两项增强

**讨论时已经画出来了，为什么开发时还得猜？**

在一次后台「入口设置」的设计里，大家已经确认了 4 个分组、11 行入口，连开关的默认值都画好了。第一稿 Design 写了什么情况下展示、一天展示几次，却把讨论里那张界面草图漏掉了。假如你接手开发，上班和下班打卡成功后，哪个入口默认开启？

```text
打卡成功
────────────────────────────────────────
上班打卡成功            [关闭]  [每天一次 ▾]
下班打卡成功            [开启]  [每天一次 ▾]
```

这两行原型就能回答。一旦对话被压缩，或者换个客户端接手，读者即使看出设计里缺少默认值，也无从还原你当时的决定。

DevBotFlow 先让主智能体对照原始讨论，检查**已经确认的内容有没有写漏或改错**。接着沿用 Superpowers 的 Builder Check，交给没参与讨论的审查者，判断**只凭这份设计和引用能否写出可靠的计划**。

```text
头脑风暴（Brainstorming） → 写 Design
        │
        ▼
① 主智能体做完整性核对，对照原始讨论逐项补漏
   · 已确认的业务规则、状态、具体文案
   · ASCII 原型、UI 稿、流程图、表格，保留原文或引用可访问的原件
   · 用户纠正、否决或明确暂缓的内容
        │
        ▼
② 独立审查者做 Builder Check
   · 全新只读会话，只看 Design 和明确引用，不继承聊天记录
   · 标出必须猜测的位置，说明歧义会改变哪些任务、接口或验收条件
        │
        ▼
主智能体查证反馈 → 已经定过的补回设计，未定且影响结果的再问用户
        │
        ▼
用户批准这版 Design → 写 Plan
```

**重新检查同一份设计，两步各自找到了什么？**

| 谁来查 | 发现 | 处理结果 |
|---|---|---|
| 主智能体回查讨论 | 后台原型已补回，但「我的」页面提到了截图，却没有附上可访问的原图，还漏了一句“当天回来还能接着砸” | 补回设计稿引用和文案，逐行核对 11 行入口 |
| 独立审查者只读设计与引用 | 「我的订单」需要确定买家。正式接口能按活动查订单，却无法确认订单是否属于当前用户 | 用户决定暂缓「我的订单」。原型保留 11 行，本轮评审 9 个活动入口和 1 个红包记录入口 |

这次复查中，独立审查提出的 **5 个问题全部得到处理，38 处文档引用检查通过**。暂缓的订单仍留在原图里，实施者能看到它为什么不在本期范围内。

**写明先后顺序有用吗？** 复核当时 5 组情景题的回答，明确提出“先补漏，再送审”的从 **3/5 变为 5/5**。旧版有一组先送审，另一组认为顺序未定。这组数字反映智能体对审查顺序的理解。[核对记录与统计口径](docs/research/README.md#design-check)

<a id="plan-check"></a>

### Plan 阶段的两项核对

**设计写全了，计划还会把需求改掉吗？**

在商品同步测试题里，一件原价 29.90 元的商品，再次同步时没有返回价格。设计只规定缺价时不能继续投放。旧计划只测了“一开始就没价格”，漏掉了“原来有价格，后来没了”。它还要求清空数据库里的旧售价，连测试都写成了“回读必须为空”。谁决定要删掉旧价格？

这两个问题要从相反的方向查。**正向找漏掉的行为，反向找多出来的决定。**

```text
获批的 Design → 写 Plan
        │
        ▼
① 正向核对    设计条款 → 实施任务 → 验收用例
   同一对象原来怎样？什么操作改变了它？每个入口随后应该看到什么？
        │
        ▼
② 反向核对    任务、示例代码、测试断言 → 获批条款或已核实的约定
   这个动作是谁决定的？会不会改变用户权益、权限或历史数据？
   找不到依据时，保留已确认的行为用例，把未定的处理方式单列待确认。
        │
        ▼
交付 Plan → 用户批准该版计划并授权实施 → 开发
```

同一道题连续试了三版。第一轮去掉了没依据的要求，第二轮才补上真正会发生的操作。

| 版本 | 同一商品再次同步后缺价 | 旧售价怎么处理 |
|---|---|---|
| 原版 | 只验证静态缺价 | 要求清空，并断言回读值为空 |
| 第一版，补反向核对 | 仍缺少从有价到缺价的连续操作 | 查不到清空依据，列为待确认 |
| 第二版，再补正向核对 | 固定同一商品，从 29.90 元变为缺价，逐一验证选品、发布、开蛋、进店四个入口都不能放行 | 保留禁止放行的断言，历史售价如何存储继续待确认 |

**商品题从 7/9 提高到 8/9。** 原版和第二版都没区分“没返回库存”和“库存明确为零”，这一项仍然失分。

三位评委在不知道版本的情况下逐题比较。用于改进流程的四题合计从 **26/30 提高到 29/30**，另外四道未参与调优的验收题从 **18/20 提高到 20/20**。这八题还考了设计、审批和计算。前四题的 12 张偏好票中有 9 张只认为新版略好。[查看逐题得分和评分方法](docs/research/README.md#plan-check)

<a id="delivery-data"></a>

### 同一份 Design，三组开发结果有什么差别

计划写得更细，最终能少改几轮代码吗？在 DevBotFlow 的前身 Astra Workflow 上，我们用同一份定稿的用户管理设计和 53 名模拟用户，分别跑了三次开发。每组都由同一款模型（`gpt-6.3-astra`，中等推理）担任 Worker，用同样的 106 项检查验收。

- **A 组**直接按 Design 开发。
- **B 组**使用旧版工作流，先写 Plan 再开发。
- **C 组**使用增强了 Plan 双向核对的新版工作流，先写 Plan 再开发。

| 对比指标 | A 组 · 直接开发 | B 组 · 旧版计划 | C 组 · 新版计划 |
|---|---:|---:|---:|
| 首版验收通过 | 94/106（88.7%） | 92/106（86.8%） | 94/106（88.7%） |
| 首版缺陷（按根因合并） | 10 个 | 12 个 | 11 个 |
| 其中严重缺陷 | 7 个 | 8 个 | 6 个 |
| 外部验收返工 | 1 轮 | 2 轮 | 2 轮 |
| 编写 Plan 及准备 | — | 1 分 55 秒 | 2 分 31 秒 |
| 首版耗时（含计划和自测） | 16 分 01 秒 | 16 分 00 秒 | 21 分 20 秒 |
| 累计开发与修复 | 20 分 08 秒 | 21 分 15 秒 | 31 分 18 秒 |
| 最终本地验收 | 106/106 | 106/106 | 106/106 |
| 累计 Token | 13,355,918 | 14,241,967 | 18,007,241 |
| 按用量估算费用 | ¥65.71 | ¥61.35 | ¥77.77 |

**同样先写计划，C 比 B 首版多通过 2 项，严重缺陷少 2 个，返工仍是 2 轮。** C 的验收进度是 94 → 104 → 106，第一轮修完还差两项。

逐项对照 B 和 C，4 项从失败变为通过，另有 2 项从通过变为失败。例如有一笔 50 分的退回记录，余额实际增加 0 分，C 没再误报“已退回”。但把年龄下限填成 57、上限填成 20，收起筛选再查询，C 的错误提示却看不见了。

**代价在哪里？** C 累计比 B 多用 10 分 03 秒。其中写计划多用 36 秒，首版实施与自测多用 4 分 44 秒，返工与自测多用 4 分 43 秒。累计用量多 3,765,274 Token（26.4%），估算费用多 ¥16.42（26.8%）。A 累计最快，B 估算费用最低。

三组用的是同一份已写好的设计，无法单独衡量 Design 两项检查的效果。C 在次日运行，每组只跑了一次。可以看出这次哪些用例得到了改善，尚不能断定双向核对能减少返工或节省费用。[实验条件、复核方法与限制](docs/research/README.md#delivery-data)

[看完整案例和可复制的需求写法](docs/guides/02-开发流程与案例.md) · [了解为什么先调查再分流](docs/guides/01-设计思想.md)

<a id="clients"></a>

## 换一个客户端，如何接着做

| 客户端 | 在已接入的项目里怎样开始 |
|---|---|
| [Codex](adapters/codex/README.md) | 用 `$devbotflow`，核对工程里的共享入口和角色配置 |
| [Claude Code](adapters/claude/README.md) | 用 `/devbotflow`，项目内的相对软链接指向同一份技能 |
| [WorkBuddy 桌面端](adapters/workbuddy/README.md) | 本地导入发行包内的 `adapters/workbuddy/devbotflow.zip`，选中工程并调用 DevBotFlow |

比如在一个客户端里确认了佣金设计，换到另一端写计划，可以这样交接。

> 只继续写 Plan。先核对工程、Design 的路径和版本，以及我批准这一版的记录。缺什么就指出来，已有结论沿用。计划写完交我审阅，先不写业务代码。

新会话需要能看到对应材料。文件存在只能证明有人写过它，批准记录还要能对应到这一版。聊天记录、账号权限和模型设置不会随工程自动转移。[复制完整交接单](docs/guides/04-跨客户端协作.md)

<a id="installed-files"></a>

## 安装后，项目里多了什么

按[快速开始](#start)在空目录 `sample-app/` 同时安装 Codex 和 Claude Code，项目根目录会多出两个入口文件和三个隐藏目录。**技能只存一份，放在 `.agents/skills/`。**

- **Codex** 直接读取共享技能，安装器不会另建 `.codex/skills/`。
- **Claude Code** 使用 `.claude/skills/`。这个目录本身是普通目录，里面的 22 条相对软链接各自指向一个共享技能。

### Codex 和 Claude Code 的完整目录

下面列出两个客户端的全部文件和链接。`->` 右边是相对于链接所在目录的实际路径。`<snapshot-id>` 代表安装时生成的快照编号。

```text
sample-app/
├── AGENTS.md                               项目要求和 DevBotFlow 入口
├── CLAUDE.md                               通过 @AGENTS.md 引入项目要求
├── .agents/                                两端共享的技能、清单和本机记录
│   ├── devbotflow.lock.json                版本、已选客户端、受管文件和链接
│   ├── .devbotflow/                        本机安装与回退记录
│   │   ├── .gitignore                      忽略本目录中的本机记录
│   │   ├── current                         当前快照的编号
│   │   └── <snapshot-id>.json              本次安装的快照
│   └── skills/                             22 个技能的实际文件，完整目录见下方
├── .codex/                                 Codex
│   ├── config.toml                         主会话、默认子智能体和审查模型配置
│   └── agents/                             6 个角色的模型、权限和职责入口
│       ├── explorer.toml                   代码探索
│       ├── researcher.toml                 外部研究
│       ├── builder_checker.toml            独立设计检查
│       ├── worker.toml                     开发实施
│       ├── tester.toml                     测试与验证
│       └── reviewer.toml                   独立代码审查
└── .claude/                                Claude Code
    ├── agents/                             6 个角色的工具、权限和职责入口
    │   ├── explorer.md                     代码探索
    │   ├── researcher.md                   外部研究
    │   ├── builder-checker.md              独立设计检查
    │   ├── worker.md                       开发实施
    │   ├── tester.md                       测试与验证
    │   └── reviewer.md                     独立代码审查
    └── skills/                             目录内每个技能各有一条相对软链接
        ├── devbotflow                      -> ../../.agents/skills/devbotflow
        ├── brainstorming                   -> ../../.agents/skills/brainstorming
        ├── diagnosing-superpowers          -> ../../.agents/skills/diagnosing-superpowers
        ├── dispatching-parallel-agents     -> ../../.agents/skills/dispatching-parallel-agents
        ├── executing-plans                 -> ../../.agents/skills/executing-plans
        ├── finishing-a-development-branch  -> ../../.agents/skills/finishing-a-development-branch
        ├── receiving-code-review           -> ../../.agents/skills/receiving-code-review
        ├── requesting-code-review          -> ../../.agents/skills/requesting-code-review
        ├── subagent-driven-development     -> ../../.agents/skills/subagent-driven-development
        ├── systematic-debugging            -> ../../.agents/skills/systematic-debugging
        ├── test-driven-development         -> ../../.agents/skills/test-driven-development
        ├── using-git-worktrees             -> ../../.agents/skills/using-git-worktrees
        ├── using-superpowers               -> ../../.agents/skills/using-superpowers
        ├── verification-before-completion  -> ../../.agents/skills/verification-before-completion
        ├── writing-plans                   -> ../../.agents/skills/writing-plans
        ├── writing-skills                  -> ../../.agents/skills/writing-skills
        ├── ponytail                        -> ../../.agents/skills/ponytail
        ├── ponytail-audit                  -> ../../.agents/skills/ponytail-audit
        ├── ponytail-debt                   -> ../../.agents/skills/ponytail-debt
        ├── ponytail-gain                   -> ../../.agents/skills/ponytail-gain
        ├── ponytail-help                   -> ../../.agents/skills/ponytail-help
        └── ponytail-review                 -> ../../.agents/skills/ponytail-review
```

**两端如何共用角色职责？** 以设计检查为例，Codex 读取 `.codex/agents/builder_checker.toml`，Claude Code 读取 `.claude/agents/builder-checker.md`。这两个配置文件各自定义客户端权限，都引用 `.agents/skills/devbotflow/roles/builder-checker.md` 中的职责说明。

### 两端共用的技能目录

安装器根据随包原件和补丁生成 22 个技能目录，包括 DevBotFlow、15 个 Superpowers 方法和 6 个 Ponytail 技能。工作流从 `.agents/skills/devbotflow/SKILL.md` 开始读取。项目自己的技能也可以放在 `.agents/skills/` 下，使用独立目录名。

<details>
<summary>展开 .agents/skills/ 完整目录（22 个技能，129 个文件）</summary>

```text
.agents/skills/
├── devbotflow/                         DevBotFlow 主入口与编排规则
│   ├── SKILL.md                        工作流入口
│   ├── adapters/                       已启用客户端的适配说明
│   │   ├── claude.md
│   │   └── codex.md
│   ├── references/                     调度、分工、验证和方法索引
│   │   ├── delegation.md
│   │   ├── orchestration.md
│   │   ├── verification.md
│   │   └── workflow.md
│   ├── roles/                          6 份由两端共用的角色说明
│   │   ├── explorer.md
│   │   ├── researcher.md
│   │   ├── builder-checker.md
│   │   ├── worker.md
│   │   ├── tester.md
│   │   └── reviewer.md
│   ├── scripts/                        随技能安装的辅助脚本
│   │   ├── links.mjs
│   │   ├── transaction.mjs
│   │   └── windows.mjs
│   └── third-party/                    上游许可及插件元数据
│       ├── ponytail/
│       │   ├── LICENSE
│       │   └── skills/
│       │       └── plugin.json
│       └── superpowers/
│           └── LICENSE
├── brainstorming/                      需求讨论和设计
│   ├── SKILL.md
│   ├── agents/
│   │   └── openai.yaml
│   ├── builder-check-prompt.md
│   ├── scripts/
│   │   ├── frame-template.html
│   │   ├── helper.js
│   │   ├── server.cjs
│   │   ├── start-server.sh
│   │   └── stop-server.sh
│   ├── upstream.json
│   └── visual-companion.md
├── diagnosing-superpowers/             诊断工作流问题
│   ├── SKILL.md
│   ├── agents/
│   │   └── openai.yaml
│   ├── prompts/
│   │   ├── analyst-common.md
│   │   ├── cost-and-time.md
│   │   ├── plan-adherence.md
│   │   ├── quality-evidence.md
│   │   ├── repeated-work.md
│   │   ├── request-conflicts.md
│   │   ├── scrub-audit.md
│   │   ├── scrub.md
│   │   ├── similar-session.md
│   │   ├── skill-timeline.md
│   │   └── stumbles.md
│   ├── references/
│   │   ├── context-safety.md
│   │   ├── github-issues.md
│   │   ├── redaction-policy.md
│   │   └── session-discovery.md
│   └── templates/
│       ├── bundle-README.md
│       ├── case.md
│       ├── issue.md
│       └── report.md
├── dispatching-parallel-agents/        并行分派任务
│   ├── SKILL.md
│   └── agents/
│       └── openai.yaml
├── executing-plans/                    按计划执行
│   ├── SKILL.md
│   ├── agents/
│   │   └── openai.yaml
│   └── scripts/
│       ├── task-done
│       └── task-start
├── finishing-a-development-branch/     完成开发分支的收尾工作
│   ├── SKILL.md
│   └── agents/
│       └── openai.yaml
├── receiving-code-review/              处理审查意见
│   ├── SKILL.md
│   └── agents/
│       └── openai.yaml
├── requesting-code-review/             发起代码审查
│   ├── SKILL.md
│   ├── agents/
│   │   └── openai.yaml
│   └── code-reviewer.md
├── subagent-driven-development/        分派子智能体实施和审查
│   ├── SKILL.md
│   ├── agents/
│   │   └── openai.yaml
│   ├── implementer-prompt.md
│   ├── re-review-prompt.md
│   ├── references/
│   │   ├── batching.md
│   │   ├── branch-guard.md
│   │   ├── cannot-verify.md
│   │   ├── final-review.md
│   │   ├── fix-loop.md
│   │   ├── handling-reports.md
│   │   ├── preflight.md
│   │   └── resuming.md
│   ├── scripts/
│   │   ├── review-package
│   │   ├── sdd-repo
│   │   ├── sdd-workspace
│   │   └── task-brief
│   └── task-reviewer-prompt.md
├── systematic-debugging/               系统排查故障
│   ├── SKILL.md
│   ├── agents/
│   │   └── openai.yaml
│   ├── condition-based-waiting-example.ts
│   ├── condition-based-waiting.md
│   ├── defense-in-depth.md
│   ├── find-polluter.sh
│   └── root-cause-tracing.md
├── test-driven-development/            测试驱动开发
│   ├── SKILL.md
│   ├── agents/
│   │   └── openai.yaml
│   └── writing-good-tests.md
├── using-git-worktrees/                管理 Git 工作树
│   ├── SKILL.md
│   └── agents/
│       └── openai.yaml
├── using-superpowers/                  Superpowers 使用说明
│   ├── SKILL.md
│   ├── agents/
│   │   └── openai.yaml
│   └── references/
│       ├── antigravity-tools.md
│       ├── claude-code-tools.md
│       ├── codex-tools.md
│       ├── gemini-tools.md
│       ├── hermes-tools.md
│       ├── muse-tools.md
│       └── pi-tools.md
├── verification-before-completion/     交付前验证
│   ├── SKILL.md
│   └── agents/
│       └── openai.yaml
├── writing-plans/                      编写实施计划
│   ├── SKILL.md
│   └── agents/
│       └── openai.yaml
├── writing-skills/                     编写和验证技能
│   ├── SKILL.md
│   ├── agents/
│   │   └── openai.yaml
│   ├── package.json
│   ├── references/
│   │   ├── CLAUDE_MD_TESTING.md
│   │   ├── anthropic-best-practices.md
│   │   ├── bulletproofing.md
│   │   ├── discovery.md
│   │   ├── flowcharts.md
│   │   ├── graphviz-conventions.dot
│   │   ├── persuasion-principles.md
│   │   └── testing-skills-with-subagents.md
│   └── render-graphs.js
├── ponytail/                           Ponytail 工程质量要求
│   ├── SKILL.md
│   └── agents/
│       └── openai.yaml
├── ponytail-audit/                     项目质量审计
│   ├── SKILL.md
│   └── agents/
│       └── openai.yaml
├── ponytail-debt/                      列出已记录的技术债
│   ├── SKILL.md
│   └── agents/
│       └── openai.yaml
├── ponytail-gain/                      查看基准测试结果
│   ├── SKILL.md
│   └── agents/
│       └── openai.yaml
├── ponytail-help/                      查询用法
│   ├── SKILL.md
│   └── agents/
│       └── openai.yaml
└── ponytail-review/                    审查本次改动
    ├── SKILL.md
    └── agents/
        └── openai.yaml
```

</details>

### 选择不同客户端，目录有什么变化

| 安装选择 | 与上面双端联装的差异 |
|---|---|
| 只装 Codex | 保留 `AGENTS.md`、`.agents/` 和 `.codex/`。不生成 `CLAUDE.md`、`.claude/` 和 `.agents/skills/devbotflow/adapters/claude.md`。 |
| 只装 Claude Code | 保留 `AGENTS.md`、`CLAUDE.md`、`.agents/` 和 `.claude/`。不生成 `.codex/`、`.agents/skills/devbotflow/adapters/codex.md`，另外 21 个技能也不生成 `agents/openai.yaml`。 |
| 两端再加 WorkBuddy | 共享目录里多一份 `.agents/skills/devbotflow/adapters/workbuddy.md`，清单加入 `workbuddy`。桌面端另行导入发行包中的 `adapters/workbuddy/devbotflow.zip`。 |

以上均为空目录首次安装的结果。已有工程请以[安装预演](INSTALL.md#manual)列出的差异为准。

**团队交接**时带上项目入口、共享技能、版本清单、客户端配置和相对软链接。`.agents/.devbotflow/` 中的本机快照可能包含安装前的配置。快照、密钥和个人设置都留在本机。

## 升级和模型选择

### 升级工作流

从已校验的新版发行包目录运行，`../sample-app` 指向原工程的副本。先预演，核对旧版本、目标版本、客户端和变更路径。

```sh
node scripts/upgrade.mjs --target ../sample-app --dry-run
```

核对无误后逐条应用、校验、再次预演。最后应显示 `0 项变更`。

```sh
node scripts/upgrade.mjs --target ../sample-app --apply
node scripts/verify.mjs --target ../sample-app
node scripts/upgrade.mjs --target ../sample-app --dry-run
```

升级沿用工程已选的客户端。旧版 DevFlow 工程保留 `.agents/devflow.lock.json`，让升级命令迁移。使用 WorkBuddy 时重新导入新版入口。[查看升级与恢复步骤](docs/maintenance/升级诊断与恢复.md)

### 模型选择

调整模型前，先确定哪项工作需要改善。找入口看定位是否准确，写代码看验收是否通过，审查要同时看漏报与误报。

```text
这次在哪里换模型？
    │
    ├── 当前工程的 Codex Worker
    │   └── 在 .codex/agents/worker.toml 调整 model 和 model_reasoning_effort
    ├── 已安装 Codex 的工程需要同步包内模型模板
    │   └── 先用 --models-only 预演，核对后再应用
    └── Claude Code 或 WorkBuddy
        └── 在客户端选择可用模型，开新会话确认实际派发结果
```

只同步 Codex 模型时，在已校验的包内运行下列预演。确认模板和本地设置的差异后，按[模型同步指南](docs/guides/05-模型选择与配置.md)处理。若要改变以后新装工程的默认模型，由维护者在源码仓修改模板并生成新版发行包。

```sh
node scripts/install.mjs --target ../sample-app --client codex --models-only --dry-run
```

举个例子。在一轮 11 对追问实验里，复用 Explorer 后平均耗时从 17.12 秒缩短到 11.10 秒，答对的题目从 11 道变成了 10 道。决定是否复用前，先核对上次查到的证据是否仍适用。[查看实验条件和另外四组对照](docs/research/README.md)

[查看模型配置细节](docs/guides/05-模型选择与配置.md)

## 能力边界

DevBotFlow 管理**工作流程**，不替代工具本身的能力。

| 能做 | 做不到 |
|---|---|
| 查清问题在哪、原因是什么 | 在无法读文件的会话里探索代码 |
| 按授权范围修改代码，保护未授权的文件 | 在缺少写入权限的客户端里修改文件 |
| 分发只读调查、独立代码审查 | 保证子智能体的委派在所有客户端都可用 |
| 在同一工程里跨客户端交接 | 自动同步聊天记录、账号或模型设置 |
| 保留验收证据和设计文档 | 验证部署到生产环境后的行为 |

各客户端的委派能力、只读权限和独立审查条件不完全相同。安装后先开新会话试一次只读任务，确认当前端的实际行为。[查看各端差异](docs/guides/04-跨客户端协作.md)

## 常见问题

**要再装一遍 Superpowers 和 Ponytail 插件吗？** 安装包已带锁定版本和配套资源。同名入口重复时先确认来源，避免两个流程同时接管任务。

**会自动提交或部署吗？** 由项目规则和本次授权分别决定。普通目录也能做调查、设计和开发。测试通过本身不会触发提交、推送或部署。

**「静态校验通过」能证明什么？** 它能核对工程文件和链接是否完整。还需要在所选端开新会话试一次只读任务。实际委派、只读权限和独立审查要在客户端中分别验证。

**纯查询结束后能直接开始修改吗？** 可以。等你明确要求实施，主智能体可以沿用仍然有效的调查结果，不用重新查一遍。

<a id="read"></a>

## 深入阅读

| 想解决的问题 | 文档 |
|---|---|
| 如何开始、如何从 Astra 迁移 | [安装指南](INSTALL.md) |
| 为什么只需要一套调度 | [01 设计思想](docs/guides/01-设计思想.md) |
| 怎样写需求、判断范围、验收结果 | [02 开发流程与案例](docs/guides/02-开发流程与案例.md) |
| 如何分工、如何独立审查 | [03 角色与分工](docs/guides/03-角色与分工.md) |
| 另一台电脑或另一个客户端怎么接手 | [04 跨客户端协作](docs/guides/04-跨客户端协作.md) |
| 哪些配置能改，实验能说明什么 | [05 模型选择与配置](docs/guides/05-模型选择与配置.md) · [实验导读](docs/research/README.md) |
| 遇到冲突、安装中断或需要回退 | [升级诊断与恢复](docs/maintenance/升级诊断与恢复.md) |
| 维护 DevBotFlow，跟进上游方法 | [上游更新与补丁](docs/maintenance/上游更新与补丁.md) |

[工作流正文](skills/devbotflow/SKILL.md) · [方法索引](skills/devbotflow/references/workflow.md) · [变更记录](CHANGELOG.md) · [来源与许可](NOTICE.md)

在 DevBotFlow 源码仓，打开 `docs/README.md` 还可以找到可运行的订单样例、设计原图、历史实验原件和各版验收记录。
