import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import AdmZip from '../vendor/adm-zip/adm-zip.js'
import {inventory, makeRelease, unpack} from '../scripts/release.mjs'

test('发行物自足，清单不含开发资料，篡改后拒绝安装',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'devbotflow-release-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const {archive}=makeRelease()
  assert.deepEqual(archive,makeRelease().archive)
  const pkg=unpack(archive,root)
  const meta=JSON.parse(fs.readFileSync(path.join(pkg,'manifest.json')))
  assert.equal(meta.schemaVersion,1)
  assert.equal(meta.entryProtocol,1)
  assert.ok(!meta.files.some(f=>/^(?:AGENTS\.md|tests\/|manifest\.json)/.test(f.path)))
  assert.deepEqual(meta.files.map(f=>f.path),meta.files.map(f=>f.path).sort())
  const wb=new AdmZip(path.join(pkg,'adapters/workbuddy/devbotflow.zip'))
  assert.ok(wb.readAsText('devbotflow/SKILL.md').includes('.devbotflow/devbotflow.lock.json'))
  assert.ok(wb.getEntries().every(e=>e.entryName.startsWith('devbotflow/')&&!e.entryName.includes('upstream')))
  const dir=path.join(root,'app')
  fs.mkdirSync(dir)
  const run=()=>spawnSync(process.execPath,['scripts/install.mjs','--target',dir,'--client','workbuddy','--apply'],{cwd:pkg,encoding:'utf8'})
  const r=run()
  assert.equal(r.status,0,r.stderr)
  const templates=meta.files.filter(f=>f.path.startsWith('skills/devbotflow/templates/progress/'))
  assert.equal(templates.length,11)
  for(const {path:key} of templates){
    assert.deepEqual(fs.readFileSync(path.join(dir,'.agents',key)),fs.readFileSync(path.join(pkg,key)),key)
  }
  assert.ok(!meta.files.some(f=>f.path.startsWith('docs/superpowers/specs/')))
  for(const key of ['README.md','INSTALL.md','assets','docs']) assert.ok(!fs.existsSync(path.join(dir,key)),key)
  const extra=path.join(pkg,'docs','private.md')
  fs.writeFileSync(extra,'private')
  assert.match(run().stderr,/清单|摘要/)
  fs.unlinkSync(extra)
  const guide=path.join(pkg,'INSTALL.md')
  const original=fs.readFileSync(guide)
  fs.appendFileSync(guide,'changed')
  assert.match(run().stderr,/清单|摘要/)
  fs.writeFileSync(guide,original)
  fs.appendFileSync(path.join(pkg,'skills/devbotflow/SKILL.md'),'changed')
  assert.match(run().stderr,/清单|摘要/)
})
test('离线包随附封面和公开指南，所有文档链接和锚点可在包内打开',()=>{
  const {files}=inventory()
  const read=key=>files.get(key).data.toString('utf8')
  const docs=['INSTALL.md','assets/devbotflow.png','docs/research/README.md',
    'docs/guides/01-设计思想.md','docs/guides/02-开发流程与案例.md','docs/guides/03-角色与分工.md',
    'docs/guides/04-跨客户端协作.md','docs/guides/05-模型选择与配置.md',
    'docs/maintenance/上游更新与补丁.md','docs/maintenance/升级诊断与恢复.md']
  const paths=[...files.keys()].filter(p=>/^(INSTALL\.md|docs\/|assets\/)/.test(p))
  assert.deepEqual(paths.sort(),docs.sort())
  assert.ok(read('README.md').includes('(assets/devbotflow.png)'))
  assert.equal(files.get('assets/devbotflow.png').data.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  for(const key of ['README.md','CHANGELOG.md',...docs.filter(p=>p.endsWith('.md'))]){
    const page=read(key).replace(/^```[^\n]*\n[\s\S]*?^```[ \t]*$/gm,'')
    for(const [,href] of page.matchAll(/\[[^\]\n]*\]\(([^)\n]+)\)/g)){
      if(/^https?:\/\//.test(href))continue
      const [file,anchor]=decodeURIComponent(href).split('#')
      const dest=file?path.posix.join(path.posix.dirname(key),file):key
      assert.ok(files.has(dest),key+' 链接缺失 '+href)
      if(anchor){
        const target=read(dest)
        const headings=Array.from(target.matchAll(/^#{1,6} (.+)$/gm),([,title])=>
          title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').replaceAll(' ','-'))
        assert.ok(target.includes('id="'+anchor+'"')||headings.includes(anchor),key+' 锚点缺失 '+href)
      }
    }
  }
})
test('解压前拒绝非单根条目',t=>{
  const outer=fs.mkdtempSync(path.join(os.tmpdir(),'devbotflow-badzip-'))
  t.after(()=>fs.rmSync(outer,{recursive:true,force:true}))
  const z=new AdmZip()
  z.addFile('other/unsafe',Buffer.from('...'))
  assert.throws(()=>unpack(z.toBuffer(),outer))
  assert.deepEqual(fs.readdirSync(outer),[])
})
