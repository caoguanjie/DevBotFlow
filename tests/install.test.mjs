import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
const source=path.resolve(import.meta.dirname,'..')
const tmp=t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devbotflow-中文 '))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
const lock='.devbotflow/devbotflow.lock.json'
const read=(r,p)=>fs.readFileSync(path.join(r,p),'utf8')
const has=(r,p)=>fs.existsSync(path.join(r,p))
function run(dir, cmd, ...args) {
  const fail=args.at(-1)==='fail'
  if(fail) args.pop()
  const r=spawnSync(process.execPath,['scripts/'+cmd+'.mjs','--target',dir,...args],{cwd:source,encoding:'utf8'})
  assert.equal(r.status===0,!fail,[cmd,...args,r.stderr,r.stdout].join(' '))
  return r.stdout+r.stderr
}
for(const client of ['','codex','claude','workbuddy']) test('独立安装和移动 '+(client||'公共'),t=>{
  const outer=tmp(t),dir=path.join(outer,'原件'),moved=path.join(outer,'换目录')
  fs.mkdirSync(dir)
  const args=client?['--client',client]:[]
  run(dir,'install',...args)
  assert.deepEqual(fs.readdirSync(dir),[])
  run(dir,'install',...args,'--apply')
  fs.renameSync(dir,moved)
  const state=JSON.parse(read(moved,lock))
  assert.equal(has(moved,'.agents/devbotflow.lock.json'),false)
  assert.deepEqual(state.clients,client?[client]:[])
  assert.equal(state.entryProtocol,1)
  assert.equal(Object.keys(state.files).filter(f=>f.endsWith('/SKILL.md')).length,22)
  const review=read(moved,'.agents/skills/devbotflow/references/review.md')
  for(const file of ['requesting-code-review/SKILL.md','requesting-code-review/code-reviewer.md','ponytail/SKILL.md']){
    const key='.agents/skills/'+file
    assert.ok(review.includes(key),key)
    assert.ok(state.files[key]&&has(moved,key),key)
  }
  const plans=read(moved,'.agents/skills/executing-plans/SKILL.md')
  assert.doesNotMatch(plans,/Do not dispatch a\s+re-review|not by a\s+second reviewer/i)
  assert.match(plans,/watch it\s+fail, make it pass, then run the whole suite/)
  const criteria='.agents/skills/devbotflow/references/verification.md'
  assert.ok(plans.includes(criteria))
  const verification=read(moved,criteria).split('## 独立审查\n')[1].split('\n## ')[0]
  assert.match(verification,/高风险.*明确要求复审.*复用.*未覆盖.*独立补审/)
  assert.match(verification,/其余修复.*验证充分.*无需复审/)
  assert.match(read(moved,'.agents/skills/subagent-driven-development/references/final-review.md'),/exactly one scoped re-review/)
  assert.equal(has(moved,'.git'),false)
  assert.equal(has(moved,'.codex'),client==='codex')
  assert.equal(has(moved,'.claude'),client==='claude')
  assert.equal(has(moved,'.workbuddy'),false)
  assert.equal(has(moved,'.codex/astra-local'),false)
  assert.equal(has(moved,'.agents/skills/brainstorming/agents/openai.yaml'),client==='codex')
  assert.equal(read(moved,'.agents/skills/brainstorming/SKILL.md').includes('disable-model-invocation: true'),client==='claude')
  if(client==='claude') assert.equal(fs.readlinkSync(path.join(moved,'.claude/skills/devbotflow')),'../../.agents/skills/devbotflow')
  assert.match(run(moved,'install',...args,'--dry-run'),/0 项变更/)
  run(moved,'verify',...args)
  assert.match(run(moved,'upgrade'),/0 项变更/)
  run(moved,'rollback','--apply')
  assert.equal(has(moved,lock),false)
  assert.equal(has(moved,'AGENTS.md'),false)
})
test('共享清单可提交，本机记录被忽略，新旧清单并存不覆盖',t=>{
  const dir=tmp(t)
  const git=(...args)=>spawnSync('git',args,{cwd:dir,encoding:'utf8'})
  assert.equal(git('init','--quiet').status,0)
  run(dir,'install','--apply')
  const status=git('check-ignore','--no-index',lock,'.devbotflow/current','.devbotflow/running.json',
    '.devbotflow/demo.json','.devbotflow/商品同步_abc/progress.md')
  assert.equal(status.status,0,status.stderr)
  assert.ok(!status.stdout.includes(lock))
  for(const name of ['current','running.json','demo.json','progress.md'])assert.ok(status.stdout.includes(name))
  assert.equal(git('add','--dry-run',lock).status,0)
  const old='.agents/devbotflow.lock.json'
  fs.copyFileSync(path.join(dir,lock),path.join(dir,old))
  const content=read(dir,lock)
  for(const cmd of ['verify','install','upgrade'])assert.match(run(dir,cmd,...(cmd==='verify'?[]:['--apply']),'fail'),/同时存在|冲突/)
  assert.equal(read(dir,lock),content)
  assert.equal(read(dir,old),content)
})
test('增选端、手工入口、私有字段和回退',t=>{
  const dir=tmp(t),custom='项目规则\n参见 .agents/skills/devbotflow/SKILL.md\n'
  fs.writeFileSync(path.join(dir,'AGENTS.md'),custom)
  fs.mkdirSync(path.join(dir,'.codex'))
  fs.writeFileSync(path.join(dir,'.codex/config.toml'),'model = "my-model"\n# project\n[custom]\nignore = 42\n')
  run(dir,'install','--client','codex','--apply')
  const before=read(dir,lock)
  run(dir,'install','--client','claude','--apply')
  assert.match(read(dir,'.codex/config.toml'),/my-model/)
  assert.match(read(dir,'.codex/config.toml'),/ignore = 42/)
  assert.doesNotMatch(read(dir,lock),/my-model|ignore = 42/)
  assert.equal(read(dir,'AGENTS.md'),custom)
  run(dir,'rollback','--apply')
  assert.equal(read(dir,lock),before)
  run(dir,'verify','--client','codex')
  run(dir,'rollback','--apply')
  assert.equal(read(dir,'.codex/config.toml'),'model = "my-model"\n# project\n[custom]\nignore = 42\n')
})
test('拒绝越界、未知实体、手改受管块和协议错配',t=>{
  const dir=tmp(t),other=tmp(t)
  fs.symlinkSync(other,path.join(dir,'.agents'),'dir')
  run(dir,'install','--apply','fail')
  assert.deepEqual(fs.readdirSync(other),[])
  fs.unlinkSync(path.join(dir,'.agents'))
  fs.mkdirSync(path.join(dir,'.claude/skills/devbotflow'),{recursive:true})
  run(dir,'install','--client','claude','--apply','fail')
  assert.equal(has(dir,lock),false)
  run(dir,'install','--apply')
  const orig=read(dir,'AGENTS.md')
  fs.writeFileSync(path.join(dir,'AGENTS.md'),orig.replace('SKILL.md','MANUAL.md'))
  for(const c of ['install','verify','rollback']) run(dir,c,'fail')
  fs.writeFileSync(path.join(dir,'AGENTS.md'),orig)
  const state=JSON.parse(read(dir,lock))
  fs.writeFileSync(path.join(dir,lock),JSON.stringify({...state,entryProtocol:9}))
  run(dir,'upgrade','--apply','fail')
  assert.equal(JSON.parse(read(dir,lock)).entryProtocol,9)
})
test('修改版方法或未知旧调度器不接管',t=>{
  const dir=tmp(t)
  fs.writeFileSync(path.join(dir,'AGENTS.md'),'<!-- astra-workflow:start -->\n本地改写\n<!-- astra-workflow:end -->')
  run(dir,'install','--apply','fail')
  fs.unlinkSync(path.join(dir,'AGENTS.md'))
  fs.mkdirSync(path.join(dir,'.agents/skills/brainstorming'),{recursive:true})
  fs.writeFileSync(path.join(dir,'.agents/skills/brainstorming/SKILL.md'),'local')
  run(dir,'install','--apply','fail')
  assert.equal(read(dir,'.agents/skills/brainstorming/SKILL.md'),'local')
  assert.equal(has(dir,lock),false)
})
