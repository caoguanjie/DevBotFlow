import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {test} from 'node:test'
import {digest,pkg} from '../scripts/bundle.mjs'
import {makeRelease,unpack} from '../scripts/release.mjs'
import {lockFile} from '../scripts/transaction.mjs'
import {withRelease} from '../scripts/channel.mjs'
import {previousLayout} from './fixtures/previous-lock.mjs'

const sourceCli=path.join(pkg,'scripts/devbotflow.mjs')
function scratch(t){
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'devbotflow CLI 测试 ')))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  return dir
}

function save(dir,version,archive){
  const name='devbotflow-'+version+'.zip',file=path.join(dir,name)
  fs.writeFileSync(file,archive)
  fs.writeFileSync(file+'.sha256',digest(archive)+'  '+name+'\n')
  return file
}

// 全流程离线。模拟 GitHub API、附件与重定向，任何意外请求都直接失败。
function fakeRelease(file,version){
  const name=path.basename(file)
  const base='https://github.com/caoguanjie/DevBotFlow/releases/download/v'+version+'/'
  return 'data:text/javascript,'+encodeURIComponent(`
    import fs from 'node:fs'
    globalThis.fetch=async url=>{
      const base=${JSON.stringify(base)},name=${JSON.stringify(name)},file=${JSON.stringify(file)}
      if(url==='https://api.github.com/repos/caoguanjie/DevBotFlow/releases/latest')
        return Response.json({tag_name:'v${version}',assets:[{name},{name:name+'.sha256'}]})
      if(url===base+name+'.sha256')return new Response(fs.readFileSync(file+'.sha256'))
      if(url===base+name)return Response.redirect('https://release-assets.githubusercontent.com/test')
      if(url==='https://release-assets.githubusercontent.com/test')return new Response(fs.readFileSync(file))
      throw Error('意外请求 '+url)
    }
  `)
}

test('全局命令在当前工程安装并升级，CLI 不必重装，版本、校验、回退和卸载离线可用',t=>{
  const dir=scratch(t),app=path.join(dir,'工程')
  fs.mkdirSync(app)
  // 只复制 npm 白名单，防止全局命令意外依赖源码目录或随工作流一起升版。
  const prefix=path.join(dir,'cli')
  const metadata=JSON.parse(fs.readFileSync(path.join(pkg,'package.json')))
  for(const key of metadata.files)fs.cpSync(path.join(pkg,key),path.join(prefix,key),{recursive:true})
  fs.writeFileSync(path.join(prefix,'package.json'),JSON.stringify({...metadata,version:'0.9.8'}))
  const cli=path.join(prefix,metadata.bin.devbotflow)
  const {archive,version}=makeRelease()
  const file=save(dir,version,archive)
  const old=unpack(archive,dir)
  fs.unlinkSync(path.join(old,'manifest.json'))
  fs.mkdirSync(path.join(old,'tests'))
  fs.writeFileSync(path.join(old,'tests/release.test.mjs'),'')
  const meta=path.join(old,'package.json')
  fs.writeFileSync(meta,JSON.stringify({...JSON.parse(fs.readFileSync(meta)),version:'0.9.9'}))
  const build=spawnSync(process.execPath,['scripts/release.mjs','--apply'],{cwd:old,encoding:'utf8'})
  assert.equal(build.status,0,build.stderr)
  const from=path.join(old,'dist')
  const current=()=>fs.readFileSync(path.join(app,lockFile),'utf8')
  const run=(...args)=>{
    const error=args.at(-1) instanceof RegExp?args.pop():null
    const r=spawnSync(process.execPath,['--import',fakeRelease(file,version),cli,...args],{cwd:app,encoding:'utf8'})
    if(error){assert.notEqual(r.status,0);assert.match(r.stderr,error)}
    else assert.equal(r.status,0,r.stderr)
    return r.stdout
  }
  assert.match(run('version'),/未安装/)
  run('update',/未安装/)
  run('install','--from',from,'--client','codex','--dry-run')
  assert.deepEqual(fs.readdirSync(app),[])
  run('install','--from',from,'--client','codex')
  const before=current()
  const home=path.join(app,'.devbotflow'),legacy=path.join(app,'.agents/.devbotflow')
  assert.equal(fs.existsSync(legacy),false)
  previousLayout(app)
  const previous=path.join(app,'.agents/devbotflow.lock.json')
  assert.match(run('version'),/工程 .*0\.9\.9/)
  assert.match(run('verify'),/校验通过/)
  const original=fs.readFileSync(path.join(legacy,'current'),'utf8')
  const history=fs.readFileSync(path.join(legacy,original+'.json'))
  const preview=run('update','--dry-run')
  assert.match(preview,/0\.9\.9 → /)
  assert.match(preview,/\.agents\/\.devbotflow.*→.*\.devbotflow/)
  assert.equal(fs.existsSync(home),false)
  assert.equal(fs.readFileSync(path.join(legacy,'current'),'utf8'),original)
  assert.equal(fs.readFileSync(previous,'utf8'),before)
  assert.ok(preview.includes('- .agents/devbotflow.lock.json'))
  assert.ok(preview.includes('+ .devbotflow/devbotflow.lock.json'))
  run('update','--apply','--dry-run',/预演/)
  run('update','--client','claude',/client/)
  run('update','--progress-hooks')
  assert.equal(JSON.parse(fs.readFileSync(path.join(app,'.codex/hooks.json'))).hooks.SessionStart[0].matcher,'^(compact|resume|startup)$')
  assert.equal(fs.existsSync(legacy),false)
  assert.deepEqual(fs.readFileSync(path.join(home,original+'.json')),history)
  assert.equal(fs.existsSync(previous),false)
  assert.match(fs.readFileSync(path.join(home,'.gitignore'),'utf8'),/!\/?devbotflow\.lock\.json/)
  const after=current()
  assert.equal(JSON.parse(after).version,version)
  assert.deepEqual(JSON.parse(after).clients,['codex'])
  const versions=run('version')
  assert.ok(versions.includes('DevBotFlow '+version))
  assert.match(versions,/DevBotFlow CLI 0\.9\.8/)
  assert.match(run('verify'),/校验通过/)
  const running=path.join(home,'running.json')
  fs.writeFileSync(running,'{}')
  run('verify',/未完成/)
  run('update',/未完成/)
  fs.unlinkSync(running)
  assert.match(run('update','--from',dir,'--dry-run'),/0 项变更/)
  run('update','--from',from,/不能降级/)
  fs.appendFileSync(file,'damaged')
  run('update',/SHA-256/)
  assert.equal(current(),after)
  run('rollback','--apply')
  assert.equal(fs.existsSync(path.join(app,'.codex/hooks.json')),false)
  assert.equal(fs.existsSync(path.join(app,lockFile)),false)
  assert.equal(fs.readFileSync(previous,'utf8'),before)
  assert.match(run('verify'),/校验通过/)
  assert.equal(fs.readFileSync(path.join(home,'current'),'utf8'),original)
  run('uninstall','--dry-run')
  assert.equal(fs.readFileSync(previous,'utf8'),before)
  run('uninstall')
  assert.match(run('version'),/未安装/)
})

test('全局命令拒绝把用户主目录当工程，显式目标也一样',t=>{
  const home=scratch(t),other=scratch(t)
  for(const cwd of [home,other]){
    const args=[sourceCli,'install','--client','codex','--from',other]
    if(cwd!==home)args.push('--target',home)
    const r=spawnSync(process.execPath,args,{cwd,encoding:'utf8',env:{...process.env,HOME:home,USERPROFILE:home}})
    assert.notEqual(r.status,0)
    assert.match(r.stderr,/主目录/)
    assert.deepEqual(fs.readdirSync(home),[])
  }
})

test('来源不完整、下载失败、重定向到外站或摘要错误时不运行安装器',async t=>{
  const fail=()=>assert.fail('不应调用安装器')
  const request=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:404}))
  await assert.rejects(withRelease(undefined,fail),/404/)
  request.mock.mockImplementation(async()=>Response.json({tag_name:'v1.0.0',assets:[]}))
  await assert.rejects(withRelease(undefined,fail),/缺少/)
  request.mock.mockImplementation(async()=>Response.redirect('https://other.invalid/'))
  await assert.rejects(withRelease(undefined,fail),/重定向/)
  const dir=scratch(t)
  save(dir,'1.0.9',Buffer.from('old'))
  const newer=save(dir,'1.0.10',Buffer.from('new'))
  fs.unlinkSync(newer+'.sha256')
  await assert.rejects(withRelease(dir,fail),/1\.0\.10\.zip\.sha256/)
  fs.writeFileSync(newer+'.sha256',digest('new')+'  devbotflow-1.0.9.zip\n')
  await assert.rejects(withRelease(dir,fail),/SHA-256/)
})
