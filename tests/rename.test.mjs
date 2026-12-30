import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {digest,pkg} from '../scripts/bundle.mjs'
import {json,lockFile,oldLockFile,ownership} from '../scripts/transaction.mjs'
import {entry} from '../scripts/entries.mjs'

test('项目自管入口保留所有权并写入新路径',()=>{
  const original='工程自己的规则\n使用 `.agents/skills/devflow/SKILL.md`，版本见 `.agents/devflow.lock.json`。\n'
  let result
  const batch={read:()=>Buffer.from(original),put:(key,text)=>{result={key,text}}}
  assert.deepEqual(entry(batch,'AGENTS.md',{owner:'project'},false,true),{owner:'project'})
  assert.deepEqual(result,{key:'AGENTS.md',text:original.replace(oldLockFile,lockFile).replaceAll('devflow','devbotflow')})
})

test('旧清单升级只改本工程入口路径，保留示例与非清单文件',()=>{
  const old='.agents/devbotflow.lock.json'
  const prefix='使用 `.agents/skills/devbotflow/SKILL.md`，版本见 '
  const notes='\n'+old+'.bak\n../other/'+old+'\n```text\n'+old+'\n```\n'
  let result
  const batch={read:()=>Buffer.from(prefix+old+notes),put:(_,text)=>{result=text}}
  assert.deepEqual(entry(batch,'AGENTS.md',{owner:'project'},false,false,true),{owner:'project'})
  assert.equal(result,prefix+lockFile+notes)
})

test('旧名称升级和回退保留项目规则、校验清单和链接',t=>{
  const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'devbotflow-rename-')))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const file=key=>path.join(root,key)
  const read=key=>fs.readFileSync(file(key),'utf8')
  const exists=key=>fs.existsSync(file(key))
  const write=(key,data)=>fs.writeFileSync(file(key),data)
  const run=(command,args=[],error)=>{
    const result=spawnSync(process.execPath,['scripts/'+command+'.mjs','--target',root,...args],
      {cwd:pkg,encoding:'utf8'})
    if(error){
      assert.notEqual(result.status,0)
      assert.match(result.stderr,error)
    } else assert.equal(result.status,0,result.stderr)
  }
  run('install',['--client','claude','--apply'])

  // 生成与旧安装相同的路径、受管段落和摘要。
  const previous=JSON.parse(read(lockFile))
  previous.version='1.0.2'
  const rename=value=>value.replaceAll('devbotflow','devflow').replaceAll('DevBotFlow','DevFlow')
  for(const key of ['AGENTS.md','CLAUDE.md']){
    const block=rename(read(key)).trimEnd()
    const prefix=key==='AGENTS.md'?'项目自己的规则\n\n':''
    write(key,prefix+block+'\n')
    previous.configFields[key]={owner:'devflow',sha256:digest(block)}
  }
  previous.files=Object.fromEntries(Object.entries(previous.files).map(([key,record])=>[rename(key),record]))
  previous.links=Object.fromEntries(Object.entries(previous.links).map(([key,target])=>[rename(key),rename(target)]))
  fs.renameSync(file('.agents/skills/devbotflow'),file('.agents/skills/devflow'))
  fs.unlinkSync(file('.claude/skills/devbotflow'))
  fs.symlinkSync(path.join('..','..','.agents','skills','devflow'),file('.claude/skills/devflow'),'dir')
  previous.ownershipSha256=ownership(previous)
  write(oldLockFile,json(previous))
  fs.unlinkSync(file(lockFile))

  run('install',['--apply'],/upgrade/)
  const unknown='.agents/skills/devflow/project-note.md'
  write(unknown,'自定义内容')
  run('upgrade',['--apply'],/未登记内容/)
  assert.equal(read(unknown),'自定义内容')
  fs.unlinkSync(file(unknown))
  run('upgrade',['--dry-run'])
  assert.equal(exists(lockFile),false)
  assert.equal(read(oldLockFile),json(previous).toString())
  run('upgrade',['--apply'])
  run('verify')
  assert.equal(exists(oldLockFile),false)
  assert.equal(exists('.agents/skills/devflow'),false)
  assert.equal(exists('.claude/skills/devflow'),false)
  assert.match(read('AGENTS.md'),/^项目自己的规则\n\n<!-- devbotflow:start -->/)

  run('rollback',['--apply'])
  assert.equal(exists(lockFile),false)
  assert.equal(read(oldLockFile),json(previous).toString())
  assert.match(read('AGENTS.md'),/^项目自己的规则\n\n<!-- devflow:start -->/)
  assert.equal(exists('.claude/skills/devflow/SKILL.md'),true)
})
