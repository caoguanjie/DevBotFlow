import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const skill = fileURLToPath(new URL('../skills/devbotflow/', import.meta.url))
const entry = 'SKILL.md'
const references = ['delegation', 'orchestration', 'verification', 'workflow']
const roles = ['builder-checker', 'explorer', 'researcher', 'reviewer', 'tester', 'worker']
const referencePath = name => `references/${name}.md`
const rolePath = name => `roles/${name}.md`
const read = file => readFileSync(join(skill, file), 'utf8')

test('唯一通用入口只加载清单所选的当前客户端适配说明', () => {
  const body = read(entry)
  assert.match(body, /^---\nname: devbotflow\n/m)
  assert.match(body, /\.agents\/devbotflow\.lock\.json/)
  assert.match(body, /`schemaVersion`.*`entryProtocol`.*整数 `1`/)
  assert.match(body, /`clients`.*当前客户端.*\.agents\/skills\/devbotflow\/adapters\/<客户端名>\.md/)
  for (const client of ['codex', 'claude', 'workbuddy']) assert.ok(body.includes(`\`${client}\``))
  assert.match(body, /未选中.*不读取/)
  assert.match(body, /协议不兼容.*停止/)
})

test('通用运行文档保持跨端，不带旧路径、私有模型或调用工具名', () => {
  const forbidden = /\.codex\/|\.claude\/|astra-workflow|astra-local|\/Users\/|codex-auto-review|gpt-[\w.-]+|agent_type|fork_context|spawn_agent|followup_task|close_agent|send_input|delegate_start|codebase-memory-mcp/i
  for (const file of [entry, ...references.map(referencePath), ...roles.map(rolePath)]) {
    assert.doesNotMatch(read(file), forbidden, file)
  }
})

test('四份参考和六份角色说明可从入口到达，所有文档内相对链接有效', () => {
  for (const [directory, names] of [['references', references], ['roles', roles]]) {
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
  assert.deepEqual([...visited].sort(), [entry, ...references.map(referencePath), ...roles.map(rolePath)].sort())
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
  for (const name of ['worker', 'reviewer']) {
    assert.match(read(rolePath(name)), /\.agents\/skills\/ponytail\/SKILL\.md.*Full/)
  }
  const verification = read(referencePath('verification'))
  assert.match(verification, /真实环境/)
  assert.match(verification, /通过、失败、跳过.*未验证/)
  assert.match(verification, /只清理本次.*临时资源/)
})
