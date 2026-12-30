import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {Batch,rollback,pending} from '../scripts/transaction.mjs'
import {entry} from '../scripts/entries.mjs'
import {linkText} from '../skills/devbotflow/scripts/links.mjs'

test('Windows 相对链接可和可移植清单比较，保留原始文本',()=>{
  const raw='..\\..\\.agents\\skills\\devbotflow'
  assert.equal(linkText(raw,'win32'),'../../.agents/skills/devbotflow')
  assert.equal(linkText(raw,'darwin'),raw)
})

function setup(t){
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'devbotflow-恢复-')))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('进程退出后先诊断未完成操作，再按同一份记录恢复',t=>{
  const root=setup(t)
  const file=path.join(root,'AGENTS.md')
  fs.writeFileSync(file,'原件')
  const code=[
    "import {Batch} from './scripts/transaction.mjs'",
    'const batch=new Batch(process.argv[1])',
    "batch.put('AGENTS.md','新版')",
    "batch.put('CLAUDE.md','@AGENTS.md')",
    'batch.apply(()=>process.exit(17))',
  ].join('\n')
  const r=spawnSync(process.execPath,['--input-type=module','-e',code,root],{cwd:path.resolve(import.meta.dirname,'..')})
  assert.equal(r.status,17)
  assert.equal(pending(root),true)
  assert.throws(()=>new Batch(root),/未完成/)
  rollback(root,{recover:true})
  assert.equal(fs.readFileSync(file,'utf8'),'新版')
  rollback(root,{recover:true,apply:true})
  assert.equal(fs.readFileSync(file,'utf8'),'原件')
  assert.equal(fs.existsSync(path.join(root,'CLAUDE.md')),false)
  assert.equal(pending(root),false)
})
test('旧入口只在新共享内容已经校验后退役，失败不退出',t=>{
  const root=setup(t),old='.codex/astra-local/models.json'
  const full=path.join(root,old)
  fs.mkdirSync(path.dirname(full),{recursive:true})
  fs.writeFileSync(full,'旧版')
  const b=new Batch(root)
  b.put('.agents/skills/devbotflow/SKILL.md','新版')
  b.checkpoint(old,()=>{
    assert.equal(fs.readFileSync(full,'utf8'),'旧版')
    assert.equal(fs.readFileSync(path.join(root,'.agents/skills/devbotflow/SKILL.md'),'utf8'),'新版')
    throw Error('候选未通过')
  })
  b.set(old,null)
  assert.throws(()=>b.apply(),/候选未通过/)
  assert.equal(fs.readFileSync(full,'utf8'),'旧版')
  assert.equal(fs.existsSync(path.join(root,'.agents/skills')),false)
})
test('项目自管内容可以改，入口块丢失或重复则停止，示例不算入口',t=>{
  const dir=setup(t)
  const file=path.join(dir,'AGENTS.md')
  const sample='```md\n<!-- devbotflow:start -->\n.agents/skills/devbotflow/SKILL.md\n<!-- devbotflow:end -->\n```\n'
  fs.writeFileSync(file,sample+'规则\n')
  const b=new Batch(dir)
  const state=entry(b,'AGENTS.md')
  assert.equal(state.owner,'devbotflow')
  b.apply()
  const text=fs.readFileSync(file,'utf8')
  fs.writeFileSync(file,text+'补充\n')
  assert.deepEqual(entry(new Batch(dir),'AGENTS.md',state),state)
  fs.writeFileSync(file,text+text)
  assert.throws(()=>entry(new Batch(dir),'AGENTS.md',state),/重复/)
  fs.writeFileSync(file,sample)
  assert.throws(()=>entry(new Batch(dir),'AGENTS.md',state),/移除/)
})
test('行内标记示例不得解释成真正的受管段落',t=>{
  const dir=setup(t)
  fs.writeFileSync(path.join(dir,'AGENTS.md'),'说明里演示 `<!-- devbotflow:start -->`。\n')
  assert.equal(entry(new Batch(dir),'AGENTS.md').owner,'devbotflow')
})
test('只有注释中的路径不算项目入口',t=>{
  const dir=setup(t)
  fs.writeFileSync(path.join(dir,'AGENTS.md'),'<!-- 历史参考 .agents/skills/devbotflow/SKILL.md -->')
  assert.equal(entry(new Batch(dir),'AGENTS.md').owner,'devbotflow')
})
for(const home of ['.devbotflow','.agents/.devbotflow']) test('备份目录不能指向目标外部 '+home,t=>{
  const dir=setup(t),external=setup(t)
  fs.mkdirSync(path.join(dir,'.agents'))
  fs.symlinkSync(external,path.join(dir,home),'dir')
  assert.throws(()=>new Batch(dir),/拒绝/)
  assert.deepEqual(fs.readdirSync(external),[])
})
