import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const skill = fileURLToPath(new URL('../skills/devbotflow/', import.meta.url))
const entry = 'SKILL.md'
const references = ['delegation', 'orchestration', 'review', 'verification', 'workflow']
const roles = ['builder-checker', 'explorer', 'researcher', 'reviewer', 'tester', 'worker']
const stages = ['01-intake', '02-investigation', '03-design', '04-builder-check', '05-plan',
  '06-task', '07-verification', '08-review', '09-repair', '10-delivery']
const templates = ['templates/progress/progress.md', ...stages.map(name => `templates/progress/stages/${name}.md`)]
const referencePath = name => `references/${name}.md`
const rolePath = name => `roles/${name}.md`
const documents = [entry, ...references.map(referencePath), ...roles.map(rolePath), ...templates]
const read = file => readFileSync(join(skill, file), 'utf8')

test('唯一通用入口只加载清单所选的当前客户端适配说明', () => {
  const body = read(entry)
  assert.match(body, /^---\nname: devbotflow\n/m)
  assert.match(body, /\.devbotflow\/devbotflow\.lock\.json/)
  assert.match(body, /`schemaVersion`.*`entryProtocol`.*整数 `1`/)
  assert.match(body, /`clients`.*当前客户端.*\.agents\/skills\/devbotflow\/adapters\/<客户端名>\.md/)
  for (const client of ['codex', 'claude', 'workbuddy']) assert.ok(body.includes(`\`${client}\``))
  assert.match(body, /未选中.*不读取/)
  assert.match(body, /协议不兼容.*停止/)
})

test('通用运行文档保持跨端，不带旧路径、私有模型或调用工具名', () => {
  const forbidden = /\.codex\/|\.claude\/|astra-workflow|astra-local|\/Users\/|codex-auto-review|gpt-[\w.-]+|agent_type|fork_context|spawn_agent|followup_task|close_agent|send_input|delegate_start|codebase-memory-mcp/i
  for (const file of documents) {
    assert.doesNotMatch(read(file), forbidden, file)
  }
})

test('参考、角色和进度模板从入口可达，所有相对链接均在 Skill 内有效', () => {
  for (const [directory, names] of [['references', references], ['roles', roles],
    ['templates/progress', ['progress']], ['templates/progress/stages', stages]]) {
    const files = readdirSync(join(skill, directory)).filter(name => name.endsWith('.md')).sort()
    assert.deepEqual(files, names.map(name => `${name}.md`))
  }

  const pending = [entry]
  const visited = new Set()
  while (pending.length > 0) {
    const file = pending.pop()
    if (visited.has(file)) continue
    visited.add(file)
    for (const [, link] of read(file).matchAll(/\]\(([^)]+)\)/g)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(link)) continue
      const [target, fragment] = decodeURI(link).split('#')
      const next = target ? relative(skill, resolve(skill, dirname(file), target)).split(sep).join('/') : file
      assert.ok(!next.startsWith('../') && next.endsWith('.md'), `${file} → ${link}`)
      const body = read(next)
      if (fragment) {
        const headings = Array.from(body.matchAll(/^#{1,6} (.+)$/gm), ([, title]) =>
          title.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replaceAll(' ', '-'))
        assert.ok(headings.includes(fragment), `${file} → ${link}`)
      }
      pending.push(next)
    }
  }
  assert.deepEqual([...visited].sort(), [...documents].sort())
})

test('复杂任务先独立检查设计，再分别批准设计、计划并核对开发授权', () => {
  const body = read(entry)
  for (const size of ['简单', '中等', '复杂']) assert.match(body, new RegExp(`\\*\\*${size}\\*\\*`))
  assert.match(body, /主会话[\s\S]*Builder Check[\s\S]*批准该版设计[\s\S]*writing-plans[\s\S]*批准这一版计划/)
  assert.match(body, /计划获批且已获开发授权后，才.*派发实施.*编写依赖.*测试或实现/)
  assert.match(body, /发现.*(?:范围扩大|新增风险)[\s\S]*暂停相关实施[\s\S]*重新分流/)
  const workflow = read(referencePath('workflow'))
  assert.match(workflow, /设计要求 → 实施任务 → 可验证的验收条件/)
  assert.match(workflow, /反向.*断言.*获批条款/)
  assert.match(workflow, /同一对象的原状态 → 触发或新输入 → 此后各入口可观察到的结果/)
  assert.match(workflow, /缺失和零值/)
})

test('独立角色区分设计检查和实现审查，缺少独立能力保持待审', () => {
  const checker = read(rolePath('builder-checker'))
  assert.match(checker, /全新.*只读/)
  assert.match(checker, /仅.*设计.*引用/)
  assert.match(checker, /不.*讨论历史.*作者.*解释/)
  assert.match(checker, /不.*编写实施计划/)
  const reviewer = read(rolePath('reviewer'))
  assert.match(reviewer, /未参与.*实施.*只读/)
  assert.match(reviewer, /实际差异/)
  assert.match(reviewer, /不.*工作树.*Git/)
  assert.match(read(referencePath('orchestration')), /独立会话[\s\S]*待审/)
})

test('工作流与 Reviewer 共用代码审查规则，通用代理也收到同一入口', () => {
  const workflow = read(referencePath('workflow'))
  const role = read(rolePath('reviewer'))
  const review = read(referencePath('review'))
  assert.ok(read(entry).includes('(references/workflow.md#代码审查)'))
  assert.ok(workflow.includes('(review.md)'))
  assert.match(workflow, /完整执行器.*最终审查/)
  assert.ok(role.includes('(../references/review.md)'))
  assert.ok(read(referencePath('delegation')).includes('.agents/skills/devbotflow/references/review.md'))
  assert.ok(read(referencePath('verification')).includes('(review.md#完成条件)'))
  assert.match(role, /不递归派发/)
  assert.doesNotMatch(role, /requesting-code-review|## 问题判定/)
  for (const term of ['反向核实', '已确认缺陷', '潜在风险', '未知事项', '产品建议']) {
    assert.ok(review.includes(term), term)
  }
  assert.match(review, /自查.*不能代替独立审查/)
})

test('角色说明包括输入、权限、输出和完成条件，探索按实际能力复用与回退', () => {
  for (const name of roles) {
    const body = read(rolePath(name))
    for (const section of ['输入', '权限', '输出', '完成条件']) {
      assert.match(body, new RegExp(`^## .*${section}`, 'm'), `${name} ${section}`)
    }
  }
  const body = read(referencePath('orchestration'))
  assert.match(body, /同一对话、同一工作区/)
  assert.match(body, /空闲保留[\s\S]*容量与恢复[\s\S]*停止或换新/)
  assert.match(body, /会话编号.*不.*(?:文件|项目)/)
  assert.match(body, /能力不可用.*失败[\s\S]*说明.*回退/)
  assert.match(read(rolePath('explorer')), /单点定位[\s\S]*调用链探索[\s\S]*深度调查/)
  assert.match(read(rolePath('tester')), /明确要求.*(?:添加|补充|修复)测试/)
})

test('跨端交接按文档版本、批准来源和逐项授权接续', () => {
  const body = read(referencePath('workflow'))
  assert.match(body, /提交号.*路径.*SHA-256/)
  assert.match(body, /确认人.*时间.*来源/)
  assert.match(body, /开发、提交、推送、合入、部署/)
  assert.match(body, /缺少.*(?:来源|依据)|无法核实批准/)
  assert.match(body, /不强制.*交接文件/)
  assert.match(body, /docs\/superpowers\/handoffs\/<任务标识>\.md/)
})

test('上游用项目内同一套方法，完整执行器与验收证据均有边界', () => {
  const body = read(referencePath('workflow'))
  assert.match(body, /\.agents\/skills\/<原名>\/SKILL\.md/)
  assert.match(body, /\.agents\/skills\/brainstorming\/builder-check-prompt\.md/)
  assert.match(body, /\.agents\/skills\/ponytail\/SKILL\.md.*Full/)
  for (const method of [
    'brainstorming', 'writing-plans', 'dispatching-parallel-agents', 'systematic-debugging',
    'test-driven-development', 'requesting-code-review', 'receiving-code-review',
    'verification-before-completion', 'using-git-worktrees', 'finishing-a-development-branch',
    'using-superpowers', 'executing-plans', 'subagent-driven-development', 'writing-skills',
    'diagnosing-superpowers', 'ponytail-review', 'ponytail-audit', 'ponytail-debt',
    'ponytail-gain', 'ponytail-help',
  ]) assert.ok(body.includes(`\`${method}\``), method)
  assert.match(body, /批准计划.*不会自动启动 SDD/)
  for (const file of [rolePath('worker'), referencePath('review')]) {
    assert.match(read(file), /\.agents\/skills\/ponytail\/SKILL\.md.*Full/)
  }
  const verification = read(referencePath('verification'))
  assert.match(verification, /真实环境/)
  assert.match(verification, /通过、失败、跳过.*未验证/)
  assert.match(verification, /只清理本次.*临时资源/)
})

test('复杂任务在检查设计前保存设计，实施前核对两份文档，简写与免审批不省略文件', () => {
  const body = read(entry)
  assert.match(body, /形成完整设计文档.*保存[\s\S]*Builder Check[\s\S]*编写完整实施计划.*保存[\s\S]*核对.*设计和计划文件.*派发实施/)
  for (const dir of ['specs', 'plans']) {
    assert.ok(body.includes(`docs/superpowers/${dir}/YYYY-MM-DD-<中文功能名>.md`))
  }
  assert.match(body, /仅讨论时.*不写文件/)
  assert.match(body, /简写.*跳过审批.*仍须保存/)
  assert.match(body, /明确.*不生成文档.*跳过.*阶段.*对应/)
})

test('主入口保留探索、设计追溯、交接与独审的具体执行要求', () => {
  const body = read(entry)
  assert.match(body, /首次搜索.*主线程不先/)
  assert.match(body, /讨论记录.*提出、确认、纠正和否决/)
  assert.match(body, /缺少设计时先补设计/)
  assert.match(body, /未参与实施.*实际差异/)
  assert.match(body, /仅派发任务不能算审查完成/)
})

test('委派逐项列明六个输入、正反例和收口条件', () => {
  const body = read(referencePath('delegation')).replaceAll('**', '')
  for (const field of ['目标', '范围', '上下文', '约束', '交付物', '验收标准']) {
    assert.match(body, new RegExp(`^- ${field}[：\\s].+`, 'm'))
  }
  assert.match(body, /> 修复后端。[\s\S]*POST \/invoices.*币种.*测试.*不要编辑文件/)
  assert.match(body, /每个文件或模块同一时刻只安排一个写入者/)
  assert.match(body, /仍承担必要工作.*运行时，不得结束任务/)
  assert.match(body, /未确认关闭或释放.*不声称已清理/)
})

test('编码、调试、研究各自保留有序步骤和禁止性要求', () => {
  const body = read(referencePath('orchestration'))
  for (const [name, count] of [['默认编码流程', 11], ['调试流程', 7], ['研究流程', 4]]) {
    const section = body.split('## ' + name + '\n')[1]?.split('\n## ')[0]
    assert.ok(section, name)
    const steps = [...section.matchAll(/^(\d+)\. /gm)].map(match => Number(match[1]))
    assert.deepEqual(steps, Array.from({ length: count }, (_, i) => i + 1), name)
  }
  assert.match(body, /不能只给通用子任务起同名/)
  assert.match(body, /不得让多个执行智能体各自尝试相互竞争的修复方案/)
  assert.match(body, /不得将未经核实的推测性外部说法用于实施决策/)
  assert.match(body, /不得静默忽略失败的委派/)
})

test('最终验证逐条检查差异、行为、审查、测试、集成和未验项', () => {
  const body = read(referencePath('verification'))
  for (const [i, item] of ['最终差异', '行为', '实质性问题', '测试', '集成', '无法执行的验证'].entries()) {
    assert.match(body, new RegExp(`^${i + 1}\\. .*${item}`, 'm'))
  }
  assert.match(body, /最终差异中是否存在非预期修改/)
  assert.match(body, /不因进入最终阶段无条件重跑/)
  assert.match(body, /不要逐项叙述子智能体的每个动作/)
})

test('点名方法仍保留分流、审批和脚本授权边界', () => {
  const body = read(referencePath('workflow'))
  assert.match(body, /从设计到验收[\s\S]*保存.*完整性核对.*builder_checker[\s\S]*完整实施计划保存/)
  assert.match(body, /brainstorming.*不启动完整.*using-superpowers/)
  assert.match(body, /TDD.*前后端.*设计和计划.*开发授权/)
  assert.match(body, /不得通过脚本间接扩大权限/)
})
