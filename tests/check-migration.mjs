import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {parseArgs} from 'node:util'
import toml from '../vendor/smol-toml/index.cjs'
import {verifyActual} from '../scripts/project.mjs'
import {digest} from '../scripts/bundle.mjs'
import {targetRoot,lockFile} from '../scripts/transaction.mjs'

// 只读核对已有还原件和迁移目标。报告路径与计数，不打印业务配置或正文。
const {values:v}=parseArgs({options:{before:{type:'string'},target:{type:'string'},restored:{type:'boolean'}}})
const before=targetRoot(v.before),target=targetRoot(v.target)
assert.notEqual(target,before)
const paths=['AGENTS.md','CLAUDE.md','skills-lock.json','.codex/config.toml','.codex/agents','.codex/skills/astra-workflow',
  '.codex/astra-local','.claude/settings.json','.claude/agents','.claude/skills','.agents/skills',lockFile]
function index(root){
  const files=new Map()
  function add(key){
    const file=path.join(root,key)
    const stat=fs.lstatSync(file,{throwIfNoEntry:false})
    if(!stat||key.endsWith('/.DS_Store'))return
    if(stat.isDirectory()){
      for(const name of fs.readdirSync(file))add(key+'/'+name)
    }else if(stat.isSymbolicLink())files.set(key,'link '+fs.readlinkSync(file))
    else if(stat.isFile())files.set(key,(stat.mode&0o777)+' '+digest(fs.readFileSync(file)))
    else throw Error('无法识别文件类型 '+key)
  }
  for(const key of paths)add(key)
  return files
}
const old=index(before),now=index(target)
const diff=[...new Set([...old.keys(),...now.keys()])].filter(k=>old.get(k)!==now.get(k))
if(v.restored){
  assert.deepEqual(diff,[])
  console.log('恢复一致，核对文件、权限和链接共',old.size,'项')
}else{
  const read=(r,k)=>fs.readFileSync(path.join(r,k),'utf8')
  const state=JSON.parse(read(target,lockFile))
  verifyActual(target,state)
  for(const key of diff){
    if(key.startsWith('.codex/astra-local/')||key.startsWith('.codex/skills/astra-workflow/'))continue
    if(key.startsWith('.codex/agents/')&&Object.hasOwn(state.configFields.codexRoles,path.basename(key)))continue
    if([lockFile,'AGENTS.md','.codex/config.toml','.claude/settings.json','skills-lock.json'].includes(key)) continue
    assert.ok(Object.hasOwn(state.files,key)||Object.hasOwn(state.links,key),'扩展或未登记文件发生变化 '+key)
  }
  for(const key of ['.codex/astra-local','.codex/skills/astra-workflow'])assert.equal(fs.existsSync(path.join(target,key)),false)
  const text=read(target,'AGENTS.md')
  assert.equal(text.split('<!-- devbotflow:start -->').length,2)
  assert.doesNotMatch(text,/astra-workflow|astra-local/)
  const original=read(before,'AGENTS.md')
  const outside=(content,tag,tree)=>content
    .replace(new RegExp('^<!-- '+tag+':start -->[\\s\\S]*?^<!-- '+tag+':end -->','m'),'<entry>')
    .replace(tree,'<index>')
  const prior=outside(original,'astra-workflow',/^│   ├── agents\/ +# 子智能体角色与权限\n│   └── skills\/astra-workflow\/ +# [^\n]+\n├── \.agents\/skills\/ +# 项目共享 Skills$/m)
  const current=outside(text,'devbotflow',/^│   └── agents\/ +# 子智能体角色与权限\n├── \.devbotflow\/devbotflow\.lock\.json +# 已安装版本与受管范围\n├── \.agents\/ +# 共享研发流程与项目技能\n│   └── skills\/ +# DevBotFlow、专业方法和项目扩展$/m)
  assert.ok(prior.includes('<entry>')&&prior.includes('<index>')&&current===prior,'项目规则超出入口或目录索引的获准替换范围')
  const oldLock=JSON.parse(read(before,'skills-lock.json'))
  let transferred=0
  for(const name of state.sources.superpowers.skills)if(oldLock.skills[name]){delete oldLock.skills[name];transferred++}
  assert.ok(JSON.stringify(oldLock)===JSON.stringify(JSON.parse(read(target,'skills-lock.json'))),'第三方技能记录有变化')
  const config='.codex/config.toml'
  assert.ok(JSON.stringify(toml.parse(read(before,config)))===JSON.stringify(toml.parse(read(target,config))),'项目 TOML 字段有变化')
  let roles=0
  for(const file of Object.keys(state.configFields.codexRoles)){
    const key='.codex/agents/'+file
    const a=toml.parse(read(before,key)),b=toml.parse(read(target,key))
    for(const k of ['name','model','model_reasoning_effort','sandbox_mode'])assert.ok(a[k]===b[k],key+' 字段变化 '+k)
    if(read(before,key).includes('# 快速模式'))assert.ok(read(target,key).includes('# 快速模式'))
    roles++
  }
  const settings='.claude/settings.json'
  const expected=JSON.parse(read(before,settings))
  expected.enabledPlugins['ponytail@ponytail']=false
  assert.ok(JSON.stringify(expected)===JSON.stringify(JSON.parse(read(target,settings))),'插件变动超出范围')
  assert.equal(now.get('CLAUDE.md'),old.get('CLAUDE.md'))
  assert.ok(!read(target,lockFile).includes(before)&&!read(target,lockFile).includes(target))
  console.log('迁移范围校验通过，变更实体',diff.length,'技能移交',transferred,'角色',roles,'原样保留',old.size-diff.filter(k=>old.has(k)).length)
}
