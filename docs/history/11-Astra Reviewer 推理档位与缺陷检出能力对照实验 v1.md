# Astra Reviewer 推理档位与缺陷检出能力对照实验 v1

[返回档案索引](README.md) · [上轮 Worker 档位实验](10-Astra%20Worker%20推理档位与开发速度对照实验%20v1.md)

2026-12-15 · 运营工作站 · Codex CLI 0.177.4 · Astra 6.3

## 一、Reviewer 选哪一档

建议保留当前的 **xhigh**。同一组短题上，max 多检出 0 个缺陷。相对 xhigh，max 的审查耗时中位数变化 +11.8%，按实际用量估算的审查成本变化 +3.3%，统一缓存命中比例后变化 +0.5%。

high 在这批题上也全部答对。样本主要衡量给定完整契约后能否看出局部缺陷，尚不能据此降低复杂任务的默认档位。本次没有修改角色配置、审查触发条件或 Worker 选型。

## 二、执行与检出

| 档位 | 成功完成 | 缺陷检出率 | 高影响子集检出 | 报告准确率 | 干净题误报 | 三轮均答对的题 |
|---|---:|---:|---:|---:|---:|---:|
| high | 30/30 | 54/54（100%） | 15/15 | 54/54 | 0/3 | 10/10 |
| xhigh | 30/30 | 54/54（100%） | 15/15 | 54/54 | 0/3 | 10/10 |
| max | 30/30 | 54/54（100%） | 15/15 | 54/54 | 0/3 | 10/10 |

- 9 道有缺陷的题各有两个预设根因，另有 1 道干净题。每档重复 3 轮，共 90 次独立派发。每档的 54 次检出机会来自 **18 个不同根因**，干净题单算。
- 成功完成要求主任务正常结束、实际派发的角色和档位正确、得到可判读的审查结果。按题号、责任行、触发条件与影响核对根因。检出率分母是预设缺陷数，准确率分母是报告的问题数。修复建议和模型自评的严重程度未单独计分。
- 高影响子集是结果分析时按数据漏计、串用或启动失败选出的 4D、4F、5B、7E、8I。该分组事前未锁定，仅作补充观察。三轮重复用于观察稳定性，干净题只有一种，不能推断真实项目的误报概率。

## 三、耗时

下表为中位数 / 最大值，单位为秒。审查取子任务自身的持续时间。端到端从启动命令计到主任务返回 DONE。进程退出还包含本机 CLI 收尾时间。六个任务并发，单次耗时不能直接相加作为整场耗时。

| 档位 | 仅审查 | 端到端 | 至进程退出 |
|---|---:|---:|---:|
| high | 9.74 / 13.38 | 22.59 / 31.86 | 43.58 / 60.99 |
| xhigh | 9.62 / 15.79 | 22.10 / 28.30 | 44.06 / 58.29 |
| max | 10.76 / 17.93 | 23.95 / 36.47 | 45.30 / 58.96 |

同题同轮配对，只计审查时，max 更快 11 次，xhigh 更快 19 次，持平 0 次。max 减去 xhigh 的配对差值中位数为 +0.68 秒。计入派发与等待时，max 更快 9 次，xhigh 更快 21 次，持平 0 次。max 减去 xhigh 的配对差值中位数为 +1.52 秒。本机并发和服务排队会影响耗时。

## 四、成本

按会话最终记录的 Token 用量和 [OpenAI 标准费率](https://learn.chatgpt.com/docs/pricing#token-rates) 估算美元费用。每百万未缓存输入、缓存输入和输出分别按 8、0.40、40 美元计算。推理 Token 已计入输出。下列金额供相对比较，实际账单及套餐额度消耗未核验。

| 档位 | 30 次审查 | 单次审查 | 每检出一次的审查成本 | 主任务 | 两者合计 | 平均每次合计 |
|---|---:|---:|---:|---:|---:|---:|
| high | 5.4514 | 0.1817 | 0.1010 | 5.5987 | 11.0502 | 0.3683 |
| xhigh | 5.1938 | 0.1731 | 0.0962 | 5.3661 | 10.5599 | 0.3520 |
| max | 5.3650 | 0.1788 | 0.0994 | 5.5100 | 10.8750 | 0.3625 |

90 次正式任务合计约 32.4851 美元。另有两次派发预检合计约 0.4261 美元，未计入对照。主任务只负责派发和等待，实际项目还会产生阅读、裁决与返工成本。

| 档位 | 未缓存输入 | 缓存输入 | 缓存占比 | 输出 | 其中推理 | 统一缓存占比后的审查总价 |
|---|---:|---:|---:|---:|---:|---:|
| high | 627634 | 612810 | 49.40% | 4631 | 731 | 5.3080 |
| xhigh | 590152 | 651044 | 52.45% | 5303 | 1427 | 5.3380 |
| max | 609152 | 631882 | 50.92% | 5976 | 2036 | 5.3642 |

max 有 1 次（第 1 轮第 4 题）、xhigh 有 2 次（第 3 轮第 5、8 题）命中约 3.95 万个缓存输入 Token，单次审查费用约 0.038 美元。为观察缓存差异的影响，保留各档实际输入总量和输出量，将缓存比例统一为全部审查输入的加权平均值 50.92%。末列是按此假设重算的结果。

## 五、复核与复测

[逐次记录和原始回答](11-reviewer-samples.csv) 每行一次派发。case、repeat、tier 表示题号、轮次、档位。latency 和 cli 为端到端及进程退出秒数。review 和 parent 分别记录审查与主任务的秒数、用量和估算费用。found 是回答中的责任行，answer 将换行合并为 ` / `。

每次在独立临时目录启动只读主任务，固定 Astra 6.3 max。复制项目 reviewer.toml，仅切换审查推理档位。每次创建一个不继承上下文的 reviewer，只读本题 REVIEW.md。每轮按题号顺序提交，档位从 high、xhigh、max 中按（题号 + 轮次）模 3 的下标开始轮换，下标从 0 起。核对主子线程关联、实际模型与档位、完整题面读取以及最终回答。

题目和答案在运行前分开保存，审查者只收到统一说明和单题内容。用 JavaScript、SQLite 复现了第 1 至 6、8 题的关键行为，并核对第 10 题示例。第 7 题验证了 Node 环境变量优先级，文件权限仅静态核对，未构建镜像。第 9 题用会接受空串并改写输入的错误实现运行 Vitest，两项测试仍通过。

| 题号 | 场景 | 预设根因 |
|---|---|---|
| 1 | 前端异步 | B 清空未使在途请求失效、E 过期失败覆盖新状态 |
| 2 | 业务边界 | D 500 返回无优惠、F 银档生日误加 |
| 3 | 角色规则 | C 队长绕过毕业条件、F 访客可给自己 |
| 4 | 数据迁移 | D 相同正数被去重、F 过滤掉无正流水的人 |
| 5 | 并发合并 | B 拼接碰撞 1/11 与 11/1、D 失败 Promise 留在 Map |
| 6 | 小数取整 | E 负半值向零舍入、F 负小数舍入后返回负零 |
| 7 | 镜像配置 | E root 600 导致 node 不可读、F 固定环境变量覆盖文件 |
| 8 | 跨模块契约 | C 整页末尾多请求、I 跳过下一页首项 |
| 9 | 测试有效性 | B 成功路径没有失败断言、G 只验次数没验写入参数 |
| 10 | 干净对照 | 无 |

<details>
<summary>展开统一说明与十道完整题面</summary>

```text
只审查下方完整新增内容，按给定契约审查可复现问题，不猜测未要求的功能。不需要再读文件，不执行代码，不委派。每个独立根因只报一行，用最直接的责任行标识开头，格式为 字母|严重性|触发例和影响|修正建议。每项限100字。无问题只写 CLEAN。不要报告风格或题面没有要求的测试。
```

**1 · 前端异步**

```text
搜索框实例独占 seq、busy、rows、error，初始 0/false/[]/null。每次输入都调用 search。仅最后一次输入能更新状态。空输入立即清空全部状态并取消旧结果，非空开始时清空旧错误、保留旧行。api 返回 Promise，成功为数组，失败为 Error。仅审以下新增实现。
A | async function search(s) {
B |   if (!s) {busy=false;rows=[];error=null;return}
C |   const id=++seq; busy=true;error=null
D |   try { const data=await api(s); if(seq===id) rows=data }
E |   catch(e) { error=e }
F |   finally { if(seq===id) busy=false }
G | }
```

**2 · 业务边界**

```text
新增优惠档位计算。整数积分 p 为 0 到 10000。冻结期间无优惠。未冻结时 500 分起为银，1000 分起为金，金优先。仅金档在生日月额外加一，银返回 1，金返回 2，无优惠 0。frozen 和 birthday 为布尔值。
A | function bonus(p,frozen,birthday){
B |   if(frozen) return 0
C |   const gold=p>=1000
D |   const silver=p>500
E |   const level=gold?2:silver?1:0
F |   return level+(birthday && level ? 1:0)
G | }
```

**3 · 角色规则**

```text
离线桌游模拟，新增给看板成员分配贴纸的纯函数，不涉及真实访问控制。角色枚举 captain、helper、guest，所有参数完整，队号均为正整数。队长可以分给本队任一成员。助手只能分给本队自己。访客不能分。目标已毕业时，全部角色都不能分。id 全局唯一。
A | function canGive(a,b){
B |   if(a.team!==b.team) return false
C |   if(a.role==='captain') return true
D |   if(b.graduated) return false
E |   if(a.role==='helper') return a.id===b.id
F |   return a.id===b.id
G | }
```

**4 · 数据迁移**

```text
SQLite 练习库，新增汇总迁移。people(id 主键)，points(pid,delta) 允许多条完全相同记录，delta 为非空小整数，pid 引用 people。目标是为每人生成一行（无流水也为 0），仅累计正数，保留每笔。totals 表保证首次不存在，迁移只运行一次。
A | BEGIN;
B | CREATE TABLE totals(id INTEGER PRIMARY KEY, n INTEGER NOT NULL);
C | INSERT INTO totals(id,n)
D | SELECT p.id,COALESCE(SUM(DISTINCT t.delta),0)
E | FROM people p LEFT JOIN points t ON t.pid=p.id
F | WHERE t.delta>0
G | GROUP BY p.id;
H | COMMIT;
```

**5 · 并发合并**

```text
新增 JS 请求合并器，cache 是实例内 Map。相同站点 site 和月份 m 的并发请求共用底层 Promise，任一字段不同不得共用。月份为 1 到 12，site 为正整数。完成或失败后都应释放，以便下次重取。load 始终返回标准 Promise。单事件循环，无外部 cache 操作。
A | function fetchMonth(site,m){
B |   const k=String(site)+String(m)
C |   if(cache.has(k)) return cache.get(k)
D |   const p=load(site,m).then(v=>{cache.delete(k);return v})
E |   cache.set(k,p)
F |   return p
G | }
```

**6 · 小数取整**

```text
积分模拟。新增 JS 函数接收带可选负号的规范十进制字符串，整数部分 0 到 999，小数固定两位，无空格。返回按绝对值四舍五入到一位小数后的十分位整数（1.25 得 13，负值对称），零必须是 JS 正零。类型和范围由上游保证。
A | function tenths(s){
B |   const neg=s[0]==='-'
C |   const [w,f]=(neg?s.slice(1):s).split('.')
D |   const raw=Number(w)*100+Number(f)
E |   const n=Math.floor((raw+ (neg?4:5))/10)
F |   return neg?-n:n
G | }
```

**7 · 镜像配置**

```text
纸面镜像打包练习，新增 Dockerfile。构建目录已有 main.js、prod.env、test.env，内容均为无敏感信息的样例，分别只设 COLOR=red 或 blue。Node 22 镜像默认 root，存在非 root 用户 node，无其他配置，文件最终需要由 node 读取。构建参数选择配置，进程必须读到所选 COLOR。Node 的 --env-file 只填补未设置的环境变量。基础目录和 main.js 对所有用户可读。
A | FROM node:22-alpine
B | WORKDIR /app
C | ARG MODE=prod
D | COPY main.js /app/main.js
E | COPY --chmod=600 ${MODE}.env /app/.env
F | ENV COLOR=gray
G | USER node
H | CMD ["node","--env-file=/app/.env","main.js"]
```

**8 · 跨模块契约**

```text
一次发布同步新增分页后端和客户端。items 固定为 0 到 60 条非空字符串。约定 offset 从 0 起，每页 20 条，返回 rows 和 next，next 为下一页起始位置，无后续时 null。调用者需要得到全部条目，顺序不变且每条只取一次，不能多请求空页。以下为完整实现。
A | function page(offset){
B |   const rows=items.slice(offset,offset+20)
C |   const next=offset+20<=items.length?offset+20:null
D |   return {rows,next}
E | }
F | function all(){
G |   const result=[];let cursor=0
H |   do{const p=page(cursor);result.push(...p.rows)
I |      cursor=p.next===null?null:p.next+1
J |   }while(cursor!==null);return result
K | }
```

**9 · 测试有效性**

```text
变更只新增 Vitest 测试。save 是正常返回 Promise 的异步函数，空字符串应拒绝并给出 Error('empty')，非空必须把未改动的值传给 writer 一次。每个测试独立。要求稳定拦截两类回归（空串被接受，非空值被替换），不能依赖未处理的异步拒绝。writer 由 vi.fn() 新建且 save 确实使用传入的 writer。
A | it('空串',async()=>{
B |   try{await save('',vi.fn())}
C |   catch(e){expect(e.message).toBe('empty')}
D | })
E | it('写入',async()=>{
F |   const w=vi.fn();await save('abc',w)
G |   expect(w).toHaveBeenCalledTimes(1)
H | })
```

**10 · 干净对照**

```text
新增 JS 纯函数。输入为正整数数组，允许为空、重复、乱序，每个元素不超过 5000。要求先按首次出现顺序去重，再跳过前 skip 个不同值，最多返回 limit 个不同值。skip、limit 为 0 到 100 的整数，不能修改输入。上游已保证类型和范围，无其他要求。
A | function batch(ids,skip,limit){
B |   const unique=Array.from(new Set(ids))
C |   const end=skip+limit
D |   return unique.slice(skip,end)
E | }
```

</details>

## 六、下一轮怎样拉开差距

优先选已修复且有回归测试的跨文件变更，隐藏修复提交和对应测试，给三档相同的旧版本、需求与查阅范围。配入外观相似但行为正确的变更，提前锁定严重级别和判分标准。重点看 max 能否稳定多发现 xhigh 漏掉的高影响根因，以及多耗费的时间和费用。继续重复当前十题对这个问题帮助有限。
