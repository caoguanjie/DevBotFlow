import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {pkg} from '../scripts/bundle.mjs'
import {makeRelease,unpack} from '../scripts/release.mjs'
import {lockFile,snapshot,uninstall} from '../scripts/transaction.mjs'
import {previousLayout} from './fixtures/previous-lock.mjs'

const home='.devbotflow/'
function setup(t){
  t.mock.method(console,'log',()=>{})
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'devbotflow-remove-')))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const root=path.join(dir,'项目')
  fs.mkdirSync(root)
  const file=key=>path.join(root,key)
  const read=key=>fs.readFileSync(file(key),'utf8')
  const run=(from,command,...args)=>{
    const r=spawnSync(process.execPath,['scripts/'+command+'.mjs','--target',root,...args],{cwd:from,encoding:'utf8'})
    assert.equal(r.status,0,r.stderr)
  }
  return {dir,root,file,read,run}
}

test('卸载恢复首次安装前的原件，保留新增内容，单次回退可恢复升级后版本和客户端',t=>{
  const {dir,root,file,read,run}=setup(t)
  const old=unpack(makeRelease().archive,dir)
  fs.unlinkSync(path.join(old,'manifest.json'))
  fs.mkdirSync(path.join(old,'tests'))
  fs.writeFileSync(path.join(old,'tests/release.test.mjs'),'')
  const pkgFile=path.join(old,'package.json')
  fs.writeFileSync(pkgFile,JSON.stringify({...JSON.parse(fs.readFileSync(pkgFile)),version:'0.1.0'}))
  const rules='项目自己的规则\r\n'
  fs.writeFileSync(file('AGENTS.md'),rules)
  const config='model = "custom"\n[private]\nkeep = true\n'
  fs.mkdirSync(file('.codex'))
  fs.writeFileSync(file('.codex/config.toml'),config)
  run(old,'install','--client','codex','--apply')
  run(old,'install','--client','claude','--apply')
  previousLayout(root)
  const progress=file(home+'session-one/progress.md')
  fs.mkdirSync(path.dirname(progress),{recursive:true})
  fs.writeFileSync(progress,'待验')
  run(pkg,'upgrade','--progress-hooks','--apply')
  assert.equal(fs.existsSync(file('.agents/.devbotflow')),false)
  const lock=read(lockFile),index=read(home+'current')
  assert.notEqual(JSON.parse(lock).version,'0.1.0')
  const note='.agents/skills/devbotflow/工程说明.md'
  fs.writeFileSync(file(note),'保留')
  fs.writeFileSync(file('.claude/agents/custom.md'),'项目角色')
  uninstall(root,{apply:false})
  assert.equal(read(lockFile),lock)
  assert.equal(read(home+'current'),index)
  uninstall(root,{apply:true})
  assert.equal(fs.readFileSync(progress,'utf8'),'待验')
  assert.equal(fs.existsSync(file('.codex/hooks.json')),false)
  assert.equal(fs.existsSync(file('.claude/settings.json')),false)
  assert.equal(fs.existsSync(file(lockFile)),false)
  assert.equal(fs.existsSync(file('.agents/devbotflow.lock.json')),false)
  assert.equal(fs.existsSync(file('.agents/skills/devbotflow/SKILL.md')),false)
  assert.equal(fs.existsSync(file('.claude/skills')),false)
  assert.equal(fs.existsSync(file('CLAUDE.md')),false)
  assert.equal(read(note),'保留')
  assert.equal(read('.claude/agents/custom.md'),'项目角色')
  assert.equal(read('AGENTS.md'),rules)
  assert.equal(read('.codex/config.toml'),config)
  run(pkg,'rollback','--apply')
  assert.equal(read(lockFile),lock)
  assert.equal(read(home+'current'),index)
  run(pkg,'verify')
})

test('手改内容、断链和缺少本机安装记录均在卸载写入前停止',t=>{
  const {root,file,read,run}=setup(t)
  run(pkg,'install','--apply')
  const rules=read('AGENTS.md'),first=read(home+'current')
  run(pkg,'install','--client','workbuddy','--apply')
  const lock=read(lockFile),current=read(home+'current')
  fs.appendFileSync(file('AGENTS.md'),'项目补充')
  assert.throws(()=>uninstall(root,{apply:true}),/AGENTS.md/)
  assert.equal(read('AGENTS.md'),rules+'项目补充')
  fs.writeFileSync(file('AGENTS.md'),rules)
  const firstPath=home+first+'.json',backup=read(firstPath)
  const broken=JSON.parse(backup)
  broken.rows=broken.rows.filter(r=>r.key!=='.agents/skills/devbotflow/scripts/links.mjs')
  fs.writeFileSync(file(firstPath),JSON.stringify(broken))
  assert.throws(()=>uninstall(root,{apply:true}),/快照不完整/)
  const extra='.agents/skills/devbotflow/private.md'
  fs.writeFileSync(file(extra),'保留我的文件')
  const injected=JSON.parse(backup)
  injected.rows.push({key:extra,before:null,after:snapshot(root,extra)})
  fs.writeFileSync(file(firstPath),JSON.stringify(injected))
  assert.throws(()=>uninstall(root,{apply:true}),/未登记/)
  assert.equal(read(extra),'保留我的文件')
  fs.unlinkSync(file(home+first+'.json'))
  assert.throws(()=>uninstall(root,{apply:true}),/缺少备份/)
  assert.equal(read(home+'current'),current)
  fs.unlinkSync(file(home+'current'))
  assert.throws(()=>uninstall(root,{apply:true}),/本机快照/)
  assert.equal(read(lockFile),lock)
  run(pkg,'verify')
})
