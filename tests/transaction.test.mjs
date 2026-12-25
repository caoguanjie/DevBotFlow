import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Batch, pending, rollback} from '../scripts/transaction.mjs'

function setup(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'devbotflow-tx-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  fs.writeFileSync(path.join(root,'AGENTS.md'),'保留')
  const b=new Batch(root)
  b.put('AGENTS.md','修改')
  b.put('CLAUDE.md','引用')
  return {b,root}
}
test('验证失败时按逆序恢复旧说明和新建文件',t=>{
  const {b,root}=setup(t)
  assert.throws(()=>b.apply(()=>{throw Error('验收失败')}),/验收失败/)
  assert.equal(fs.readFileSync(path.join(root,'AGENTS.md'),'utf8'),'保留')
  assert.equal(fs.existsSync(path.join(root,'CLAUDE.md')),false)
  assert.equal(pending(root),false)
})
test('保留并行写入，阻塞下一批，解除冲突后恢复',t=>{
  const {b,root}=setup(t)
  const file=path.join(root,'AGENTS.md')
  assert.throws(()=>b.apply(()=>{fs.writeFileSync(file,'并行修改');throw Error('中断')}),/AGENTS.md/)
  assert.equal(pending(root),true)
  assert.equal(fs.readFileSync(file,'utf8'),'并行修改')
  assert.throws(()=>new Batch(root),/未完成/)
  assert.throws(()=>rollback(root,{recover:true,apply:true}),/AGENTS.md/)
  fs.writeFileSync(file,'修改')
  rollback(root,{recover:true,apply:true})
  assert.equal(fs.readFileSync(file,'utf8'),'保留')
  assert.equal(pending(root),false)
})
test('计划形成后修改的文件不会被覆盖',t=>{
  const {b,root}=setup(t)
  fs.writeFileSync(path.join(root,'AGENTS.md'),'刚修改')
  assert.throws(()=>b.apply(),/AGENTS.md/)
  assert.equal(fs.readFileSync(path.join(root,'AGENTS.md'),'utf8'),'刚修改')
})
