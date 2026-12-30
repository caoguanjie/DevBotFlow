import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import toml from '../vendor/smol-toml/index.cjs'
import AdmZip from '../vendor/adm-zip/adm-zip.js'
import {pkg,digest} from '../scripts/bundle.mjs'
import {makeRelease,unpack} from '../scripts/release.mjs'
import {Batch} from '../scripts/transaction.mjs'
import {inspectLegacy,transfer} from '../scripts/legacy.mjs'

const installedVersion=JSON.parse(fs.readFileSync(path.join(pkg,'package.json'))).version
const newerVersion=installedVersion.replace(/\d+$/,n=>String(Number(n)+1))
const lock='.devbotflow/devbotflow.lock.json'
const read=(r,k)=>fs.readFileSync(path.join(r,k),'utf8')
const json=(r,k)=>JSON.parse(read(r,k))
const write=(r,k,content)=>{
  const file=path.join(r,k)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,content)
}
const scratch=t=>{
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'devbotflow-life-')))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  return root
}
const run=(src,target,cmd,...args)=>{
  const error=typeof args.at(-1)==='object'?args.pop():undefined
  const r=spawnSync(process.execPath,[cmd==='links'?'.agents/skills/devbotflow/scripts/links.mjs':'scripts/'+cmd+'.mjs','--target',target,...args],{cwd:src,encoding:'utf8'})
  if(error){assert.notEqual(r.status,0); assert.match(r.stderr,error)}
  else assert.equal(r.status,0,cmd+' '+r.stderr)
  return r.stdout
}
test('两个独立工程只升级一个，模型、项目扩展和旧版可恢复',t=>{
  const root=scratch(t)
  const a=path.join(root,'a'),b=path.join(root,'b')
  fs.mkdirSync(a)
  const old=unpack(makeRelease().archive,root)
  run(old,a,'install','--client','codex','--client','claude','--apply')
  const config='.codex/agents/worker.toml'
  write(a,config,read(a,config).replace(/^model = .+$/m,'model = "custom-worker"'))
  write(a,'.agents/skills/my-tool/SKILL.md','项目内容')
  fs.cpSync(a,b,{recursive:true,verbatimSymlinks:true})
  const previous=read(b,lock)
  // 只在临时副本中模拟一项已审阅的上游更新，不接触真实远端。
  const next=path.join(root,'candidate')
  fs.cpSync(old,next,{recursive:true})
  fs.unlinkSync(path.join(next,'manifest.json'))
  write(next,'tests/release.test.mjs','')
  write(next,'package.json',JSON.stringify({...json(next,'package.json'),version:newerVersion}))
  const zip=new AdmZip(path.join(next,'upstream/superpowers.zip'))
  zip.addFile('skills/brainstorming/change.md',Buffer.from('controlled fixture'))
  zip.addZipComment('d'.repeat(40))
  const data=zip.toBuffer(),sources=json(next,'sources.lock')
  write(next,'upstream/superpowers.zip',data)
  Object.assign(sources.superpowers,{sha256:digest(data),commit:'d'.repeat(40)})
  write(next,'sources.lock',JSON.stringify(sources))
  run(next,a,'install','--client','workbuddy','--apply',/版本不同/)
  assert.equal(read(a,lock),previous)
  run(next,a,'upgrade','--apply')
  assert.equal(json(a,lock).version,newerVersion)
  assert.equal(read(a,'.claude/skills/brainstorming/change.md'),'controlled fixture')
  assert.equal(read(b,lock),previous)
  assert.equal(read(a,'.agents/skills/ponytail/SKILL.md'),read(b,'.agents/skills/ponytail/SKILL.md'))
  assert.match(read(a,config),/custom-worker/)
  assert.equal(read(a,'.agents/skills/my-tool/SKILL.md'),'项目内容')
  run(next,a,'verify')
  run(next,a,'rollback','--apply')
  assert.equal(read(a,lock),previous)
  assert.match(read(a,config),/custom-worker/)
  run(old,a,'verify')
})
test('工程自带的链接工具离线修复，拒绝双重登记、实体和越界链接',t=>{
  const dir=scratch(t)
  run(pkg,dir,'install','--client','claude','--apply')
  const key='.claude/skills/devbotflow',file=path.join(dir,key)
  const state=read(dir,lock)
  fs.unlinkSync(file)
  write(dir,'.agents/project.json',JSON.stringify({devbotflow:'.agents/skills/devbotflow'}))
  run(dir,dir,'links','--project','.agents/project.json','--apply',/重复/)
  assert.equal(fs.existsSync(file),false)
  write(dir,'.agents/skills/local/SKILL.md','local')
  write(dir,'.agents/project.json',JSON.stringify({local:'.agents/skills/local'}))
  run(dir,dir,'links','--project','.agents/project.json','--apply')
  assert.equal(read(dir,'.claude/skills/local/SKILL.md'),'local')
  assert.equal(read(dir,lock),state)
  assert.equal(fs.readlinkSync(file),'../../.agents/skills/devbotflow')
  fs.unlinkSync(file)
  fs.symlinkSync('../../../elsewhere',file,'dir')
  run(dir,dir,'links','--apply',/未知链接|越界/)
  assert.equal(fs.readlinkSync(file),'../../../elsewhere')
  fs.unlinkSync(file)
  fs.symlinkSync('../../.agents/skills/unrelated-old',file,'dir')
  run(dir,dir,'links','--apply',/未知链接/)
  assert.equal(fs.readlinkSync(file),'../../.agents/skills/unrelated-old')
  fs.unlinkSync(file)
  fs.mkdirSync(file)
  run(dir,dir,'links','--apply',/实体/)
})
test('另行同步新版模型后，旧版增选客户端保持同步值',t=>{
  const root=scratch(t),dir=path.join(root,'app')
  fs.mkdirSync(dir)
  const old=unpack(makeRelease().archive,root)
  run(old,dir,'install','--client','codex','--apply')
  const next=path.join(root,'candidate')
  fs.cpSync(old,next,{recursive:true})
  fs.unlinkSync(path.join(next,'manifest.json'))
  write(next,'tests/release.test.mjs','')
  write(next,'package.json',JSON.stringify({...json(next,'package.json'),version:newerVersion}))
  const template='adapters/codex/models.toml'
  const roles=['explorer','researcher','builder_checker','worker','tester','reviewer']
  const models=toml.parse(read(next,template))
  for(const name of ['root',...roles]) models[name].model='updated-'+name
  write(next,template,toml.stringify(models))
  const worker='.codex/agents/worker.toml'
  write(dir,worker,read(dir,worker).replace(/^model_reasoning_effort = .+$/m,'model_reasoning_effort = "low"'))
  run(next,dir,'install','--client','codex','--models-only','--apply')
  const state=json(dir,lock)
  assert.equal(state.version,installedVersion)
  for(const name of roles){
    assert.ok(read(dir,'.codex/agents/'+name+'.toml').includes('model = "updated-'+name+'"'))
  }
  assert.match(read(dir,worker),/model_reasoning_effort = "low"/)
  assert.match(run(next,dir,'install','--client','codex','--models-only','--dry-run'),/0 项变更/)
  assert.match(read(dir,'.codex/config.toml'),/updated-root/)
  write(dir,'.codex/config.toml',read(dir,'.codex/config.toml').replace('"updated-root"','"""updated-root"""'))
  run(old,dir,'install','--client','claude','--apply')
  assert.match(read(dir,'.codex/config.toml'),/updated-root/)
  assert.equal(json(dir,lock).configFields.modelTemplate.version,newerVersion)
  run(old,dir,'verify')
})
test('旧角色、被手改的受管块和未知链接不被误接管',t=>{
  const dir=scratch(t)
  write(dir,'.codex/agents/tester.toml','name = "tester"\n')
  run(pkg,dir,'install','--client','codex','--migrate-astra','--apply',/保留未登记/)
  assert.equal(read(dir,'.codex/agents/tester.toml'),'name = "tester"\n')
  const folder=path.join(dir,'.codex/skills')
  fs.mkdirSync(folder)
  fs.symlinkSync('../agents',path.join(folder,'astra-workflow'),'dir')
  assert.throws(()=>inspectLegacy(new Batch(dir),true),/链接/)
  write(dir,'skills-lock.json',JSON.stringify({skills:{brainstorming:{source:'other'}}}))
  assert.throws(()=>transfer(new Batch(dir),json(pkg,'sources.lock'),true),/来源不明/)
})
test('手改同名技能下的额外文件不进入发行清单，非技能入口不能借清单消失',t=>{
  const dir=scratch(t)
  run(pkg,dir,'install','--apply')
  const state=json(dir,lock)
  const user='.agents/skills/devbotflow/local-note.md'
  write(dir,user,'保留')
  state.files[user]={sha256:digest('保留'),executable:false,purpose:'devbotflow'}
  write(dir,lock,JSON.stringify(state))
  run(pkg,dir,'install','--apply',/清单|受管/)
  assert.equal(read(dir,user),'保留')
})
