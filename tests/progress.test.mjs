import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {pkg} from '../scripts/bundle.mjs'
import {planProgress,verifyProgress} from '../scripts/progress.mjs'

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
  assert.deepEqual(settings.hooks.SessionStart.map(h=>h.matcher),['startup','^(compact|resume|startup)$'])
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
    assert.equal(group.matcher,'^(compact|resume|startup)$')
    const fire=(extra={},input,handoff='')=>{
      const event={hook_event_name:'SessionStart',source:'compact',cwd,session_id:'abc-123',...extra}
      const r=spawnSync(group.hooks[0].command,{cwd,input:input??JSON.stringify(event),shell:true,encoding:'utf8',
        env:{...process.env,DEVBOTFLOW_HANDOFF:handoff}})
      assert.equal(r.status,0,r.stderr)
      assert.equal(r.stderr,'')
      return r.stdout
    }
    const output=JSON.parse(fire()).hookSpecificOutput
    assert.equal(output.hookEventName,'SessionStart')
    assert.ok(output.additionalContext.includes(key))
    assert.ok(!output.additionalContext.includes('canary'))
    assert.ok(JSON.parse(fire({source:'resume'})).hookSpecificOutput.additionalContext.includes(key))
    for(const source of ['fork','clear','startup'])assert.equal(fire({source}),'')
    const fresh={source:'startup',session_id:'next'}
    const prior=file(key)
    for(const source of ['startup','resume']){
      const event={...fresh,source}
      assert.equal(fire(event),'')
      const notice=JSON.parse(fire(event,undefined,prior)).hookSpecificOutput.additionalContext
      assert.ok(notice.includes(key))
      assert.match(notice,/交接.*只读/)
      assert.ok(!notice.includes('canary'))
      assert.ok(!notice.includes(cwd))
    }
    for(const source of ['fork','clear','compact'])assert.equal(fire({...fresh,source},undefined,prior),'')
    for(const handoff of [key,file('.devbotflow/current/progress.md'),file('.devbotflow/other/progress.md'),
      file('子目录/'+key),file('.devbotflow/devbotflow.lock.json'),prior+'/../progress.md']){
      assert.equal(fire(fresh,undefined,handoff),'')
    }
    for(const extra of [{agent_id:'worker'},{session_id:'..'},{session_id:''},{cwd:file('.devbotflow')}]){
      assert.equal(fire({...fresh,...extra},undefined,prior),'')
    }
    const mine='.devbotflow/own/progress.md'
    put(mine,'private other')
    const current=fire({source:'resume',session_id:'own'},undefined,prior)
    assert.ok(current.includes(mine)&&!current.includes(key))
    assert.equal(fire({source:'resume',session_id:'next'}),'')
    assert.ok(!fs.existsSync(file('.devbotflow/next')))
    for(const session_id of ['../abc-123','missing','abc/123','..','current','running.json',''])assert.equal(fire({session_id}),'')
    assert.equal(fire({agent_id:'worker'}),'')
    assert.equal(fire({hook_event_name:'Stop'}),'')
    assert.equal(fire({},'bad json'),'')
    fs.mkdirSync(file('子目录/.git'))
    assert.equal(fire(),'')
    assert.equal(fire(fresh,undefined,prior),'')
    fs.rmdirSync(file('子目录/.git'))
    fs.renameSync(file(key),file(key+'.orig'))
    fs.symlinkSync(file(key+'.orig'),file(key))
    assert.equal(fire(),'')
    assert.equal(fire(fresh,undefined,prior),'')
    fs.unlinkSync(file(key))
    fs.renameSync(file(key+'.orig'),file(key))
    put('.devbotflow/running.json','{}')
    assert.equal(fire(fresh,undefined,prior),'')
    fs.unlinkSync(file('.devbotflow/running.json'))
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
test('只迁移已登记的 1.1.2 原版提示，保留位置并支持回退后的校验',t=>{
  const {root,put}=setup(t)
  // 由 1.1.2 正式 ZIP 在空工程生成。两个客户端的命令只有末尾参数不同。
  const fixture=fs.readFileSync(path.join(pkg,'tests/fixtures/progress-112.json'),'utf8')
  for(const [c,file] of [['codex','.codex/hooks.json'],['claude','.claude/settings.json']]){
    const old=JSON.parse(fixture.replace("('codex')","('"+c+"')"))
    const other={matcher:'startup',hooks:[{type:'command',command:'user-hook'}]}
    old.hooks.SessionStart.unshift(other)
    const state={version:'1.1.2',clients:[c],configFields:{progressHooks:[c]}}
    let raw=JSON.stringify(old),updated
    const batch={next:new Map(),read:key=>key===file?raw:undefined,put:(key,b)=>{assert.equal(key,file);updated=JSON.parse(b)}}
    put(file,raw)
    verifyProgress(root,state)
    assert.throws(()=>planProgress(batch,state,false,'1.1.3'),/已修改/)
    assert.throws(()=>planProgress(batch,{...state,configFields:{}},true,'1.1.2'),/已修改/)
    planProgress(batch,state,false,'1.1.2')
    assert.equal(updated.hooks.SessionStart.length,2)
    assert.deepEqual(updated.hooks.SessionStart[0],other)
    assert.equal(updated.hooks.SessionStart[1].matcher,'^(compact|resume|startup)$')
    put(file,JSON.stringify(updated))
    verifyProgress(root,{...state,version:'1.1.3'})
    old.hooks.SessionStart[1].hooks[0].command+=' '
    raw=JSON.stringify(old)
    assert.throws(()=>planProgress(batch,state,true,'1.1.2'),/已修改/)
  }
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

test('完成只替换原任务段，丢弃失效断点，保留其他任务、旧会话、快照和换行',t=>{
  const {root,file,put,run}=setup(t)
  run('install','--client','workbuddy','--apply')
  const target='.devbotflow/self/progress.md',old='.devbotflow/old/progress.md'
  const tool=file('.agents/skills/devbotflow/scripts/progress.mjs')
  const finish=(title='核对（第一批）',result='结果见 RESULT.md，八行通过',id='self')=>
    spawnSync(process.execPath,[tool,'finish',id,title,result],{cwd:root,encoding:'utf8',
      env:{...process.env,DEVBOTFLOW_HANDOFF:file(old)}})
  const head='# 当前会话进度\r\n\r\n## 业务任务（并行中）\r\n- 继续　查询原单\r\n\r\n'
  const tail='## 后续联调（待处理）\r\n- 本轮　待授权\r\n'
  const section='## 核对（第一批）（暂停）\r\n- 继续　尚未生成 RESULT.md\r\n### 第一步断点\r\n等待用户说继续\r\n\r\n'
  const original=head+section+tail
  const read=key=>fs.readFileSync(file(key),'utf8')
  const index=read('.devbotflow/current')
  put(target,original)
  put(old,original)
  const ok=finish()
  assert.equal(ok.status,0,ok.stderr)
  const done=head+'## 核对（第一批）（已完成）\r\n- 已核　结果见 RESULT.md，八行通过\r\n\r\n'+tail
  assert.equal(read(target),done)
  assert.equal(finish().status,0)
  assert.equal(read(target),done)
  assert.notEqual(finish('核对（第一批）','另一份结论').status,0)
  assert.equal(read(target),done)
  assert.notEqual(finish(undefined,undefined,'old').status,0)
  assert.equal(read(old),original)
  assert.equal(read('.devbotflow/current'),index)
  run('verify')
  for(const content of [head+tail,original+section,original.replace('（暂停）','（待确认）'),
    head+'~~~\n'+section+'~~~\n'+tail]){
    put(target,content)
    assert.notEqual(finish().status,0)
    assert.equal(read(target),content)
  }
  put(target,original)
  for(const id of ['current','../self','NUL','a/b','missing']){
    assert.notEqual(finish(undefined,undefined,id).status,0)
  }
  for(const bad of ['','  ','已核\n## 另一项（当前）'])assert.notEqual(finish(undefined,bad).status,0)
  assert.equal(read(target),original)
  put('.devbotflow/running.json','{}')
  assert.notEqual(finish().status,0)
  fs.unlinkSync(file('.devbotflow/running.json'))
  fs.unlinkSync(file(target))
  fs.symlinkSync(file(old),file(target))
  assert.notEqual(finish().status,0)
  assert.equal(read(old),original)
})
