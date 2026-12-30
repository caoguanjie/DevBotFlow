import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {pkg} from '../scripts/bundle.mjs'

function setup(t){
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'devbotflow 进度 ')))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const file=key=>path.join(root,key)
  const put=(key,body)=>{
    fs.mkdirSync(path.dirname(file(key)),{recursive:true})
    fs.writeFileSync(file(key),body)
  }
  const run=(cmd,...args)=>{
    const fail=args.at(-1) instanceof RegExp?args.pop():null
    const r=spawnSync(process.execPath,['scripts/'+cmd+'.mjs','--target',root,...args],{cwd:pkg,encoding:'utf8'})
    if(fail){assert.notEqual(r.status,0);assert.match(r.stderr,fail)}
    else assert.equal(r.status,0,r.stderr)
    return r.stdout
  }
  return {root,file,put,run}
}
test('压缩提示按工程选择，保留其他配置，重复启用不叠加，回退恢复原文',t=>{
  const {file,put,run}=setup(t)
  const original='{"theme":"dark","hooks":{"SessionStart":[{"matcher":"startup","hooks":[]}]}}'
  const claude='.claude/settings.json',codex='.codex/hooks.json'
  put(claude,original)
  run('install','--client','codex','--client','claude','--apply')
  assert.ok(!fs.existsSync(file(codex)))
  run('upgrade','--progress-hooks','--dry-run')
  assert.equal(fs.readFileSync(file(claude),'utf8'),original)
  run('upgrade','--progress-hooks','--apply')
  const settings=JSON.parse(fs.readFileSync(file(claude)))
  assert.equal(settings.theme,'dark')
  assert.deepEqual(settings.hooks.SessionStart.map(h=>h.matcher),['startup','compact'])
  assert.match(run('upgrade','--progress-hooks','--dry-run'),/0 项变更/)
  run('verify')
  run('rollback','--apply')
  assert.equal(fs.readFileSync(file(claude),'utf8'),original)
  assert.ok(!fs.existsSync(file(codex)))
})
test('两个端实际执行配置中的命令，只向本工程主会话提供对应文件位置',t=>{
  const {file,put,run}=setup(t)
  run('install','--client','codex','--client','claude','--progress-hooks','--apply')
  const cwd=file('子目录')
  fs.mkdirSync(cwd)
  const key='.devbotflow/abc-123/progress.md'
  put(key,'private canary')
  for(const config of ['.codex/hooks.json','.claude/settings.json']){
    const {hooks}=JSON.parse(fs.readFileSync(file(config)))
    assert.deepEqual(Object.keys(hooks),['SessionStart'])
    const [group]=hooks.SessionStart
    assert.equal(group.matcher,'compact')
    const fire=(extra={},input)=>{
      const event={hook_event_name:'SessionStart',source:'compact',cwd,session_id:'abc-123',...extra}
      const r=spawnSync(group.hooks[0].command,{cwd,input:input??JSON.stringify(event),shell:true,encoding:'utf8'})
      assert.equal(r.status,0,r.stderr)
      assert.equal(r.stderr,'')
      return r.stdout
    }
    const output=JSON.parse(fire()).hookSpecificOutput
    assert.equal(output.hookEventName,'SessionStart')
    assert.ok(output.additionalContext.includes(key))
    assert.ok(!output.additionalContext.includes('canary'))
    for(const source of ['resume','fork','clear','startup'])assert.equal(fire({source}),'')
    for(const session_id of ['../abc-123','missing','abc/123','..','current','running.json',''])assert.equal(fire({session_id}),'')
    assert.equal(fire({agent_id:'worker'}),'')
    assert.equal(fire({hook_event_name:'Stop'}),'')
    assert.equal(fire({},'bad json'),'')
    fs.mkdirSync(file('子目录/.git'))
    assert.equal(fire(),'')
    fs.rmdirSync(file('子目录/.git'))
    fs.renameSync(file(key),file(key+'.orig'))
    fs.symlinkSync(file(key+'.orig'),file(key))
    assert.equal(fire(),'')
    fs.unlinkSync(file(key))
    fs.renameSync(file(key+'.orig'),file(key))
    assert.equal(fs.readFileSync(file(key),'utf8'),'private canary')
    assert.ok(!fs.existsSync(file('.devbotflow/missing')))
  }
})
test('不覆盖用户修改的恢复提示，错误配置和不支持的客户端不写工程',t=>{
  const {file,put,run}=setup(t)
  run('install','--client','workbuddy','--progress-hooks','--apply',/需要选择/)
  assert.ok(!fs.existsSync(file('.devbotflow')))
  put('.codex/hooks.json','{"hooks":{"SessionStart":null}}')
  run('install','--client','codex','--progress-hooks','--apply',/未知 SessionStart/)
  assert.ok(!fs.existsSync(file('.devbotflow')))
  put('.codex/hooks.json','{"hooks":{"SessionStart":[{"matcher":"compact","hooks":[{"type":"command","command":"devbotflowCompact custom"}]}]}}')
  run('install','--client','codex','--progress-hooks','--apply',/重复或已修改/)
  assert.match(fs.readFileSync(file('.codex/hooks.json'),'utf8'),/custom/)
})
test('公共恢复覆盖所有阶段，进度入口和客户端各自承担定位职责',()=>{
  const read=key=>fs.readFileSync(path.join(pkg,key),'utf8')
  const core=read('skills/devbotflow/SKILL.md'),workflow=read('skills/devbotflow/references/workflow.md')
  assert.match(core,/\.devbotflow\/<session_id>\/progress\.md/)
  assert.match(core,/压缩.*整读.*无自动提示.*漏记/)
  for(const key of ['主智能体独占维护','在途命令','按修改时间','全部工作结束','不双写'])assert.ok(workflow.includes(key),key)
  for(const [name,id] of [['codex','CODEX_THREAD_ID'],['claude','CLAUDE_CODE_SESSION_ID']]){
    assert.ok(read('adapters/'+name+'/README.md').includes(id))
    assert.ok(!core.includes(id))
  }
})
