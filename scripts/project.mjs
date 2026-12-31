import fs from 'node:fs'
import path from 'node:path'
import {isDeepStrictEqual as equal} from 'node:util'
import {build,readLock,digest,names,pkg} from './bundle.mjs'
import {Batch,bytes,lockFile,previousLockFile,oldLockFile,projectLock,json,read,safe,snapshot,ownership} from './transaction.mjs'
import {linksFor,planLinks,verifyLinks,linkText} from '../skills/devbotflow/scripts/links.mjs'
import {inventory,wbPath} from './release.mjs'
import {codex,entry,nativeNames} from './entries.mjs'
import {explicit,transfer,pluginCheck,inspectLegacy} from './legacy.mjs'
import {planProgress,verifyProgress} from './progress.mjs'
import {roleDigest} from './model_config.mjs'

export const clients=['claude','codex','workbuddy']
const skills='.agents/skills/'
const base=skills+'devbotflow/'
const formerSkill='devflow'
const formerDir=skills+formerSkill
const digestRE=/^[0-9a-f]{64}$/
const isMap=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const has=(obj,key)=>Object.hasOwn(obj??{},key)
const sourceInfo=sources=>Object.fromEntries(names.map(name=>{
  const {commit,version,sha256,skills}=sources[name]
  return [name,{commit,version,sha256,skills}]
}))
function managedNames(state,former=false) {
  return [former?formerSkill:'devbotflow',...names.flatMap(group=>state.sources[group].skills)]
}

export function validateState(state,former=false){
  if(state?.schemaVersion!==1||state.entryProtocol!==1||!/^\d+\.\d+\.\d+$/.test(state.version)||
    !digestRE.test(state.manifestSha256)||!Array.isArray(state.clients)||!state.clients.every(c=>clients.includes(c))||
    !equal(state.clients,[...new Set(state.clients)].sort())||![state.files,state.links,state.configFields,state.sources].every(isMap))
      throw Error('工程清单结构或入口协议不兼容 '+lockFile)
  for(const group of names){
    const g=state.sources[group]
    if(!g||typeof g.version!=='string'||!/^[a-f0-9]{40}$/.test(g.commit)||!Array.isArray(g.skills)||
      !g.skills.length||g.skills.some(n=>!/^[a-z0-9-]+$/.test(n))) throw Error('无效的上游来源 '+group)
  }
  if(state.ownershipSha256!==ownership(state))throw Error('工程受管清单已被改写，请恢复对应版本的原清单')
  const list=managedNames(state,former)
  if(!equal(state.links,state.clients.includes('claude')?linksFor(list):{}))throw Error('受管链接清单不完整')
  for(const name of list)if(!state.files[skills+name+'/SKILL.md'])throw Error('缺少受管入口 '+name)
  for(const [key,entry] of Object.entries(state.files)){
    const own=key.startsWith(skills)&&list.includes(key.split('/')[2])&&key.split('/').length>3
    const role=state.clients.includes('claude')&&/^\.claude\/agents\/(explorer|researcher|worker|reviewer|tester|builder-checker)\.md$/.test(key)
    if(!(own||role)||typeof entry?.executable!=='boolean'||!digestRE.test(entry?.sha256)||!entry.purpose)
      throw Error('工程清单登记了不支持的文件 '+key)
  }
  if(!state.configFields['AGENTS.md']||state.clients.includes('claude')&&!state.configFields['CLAUDE.md']||
    state.clients.includes('codex')&&(!isMap(state.configFields.models)||!isMap(state.configFields.codexRoles)))
    throw Error('工程配置基线不完整')
}
function assertFile(key,file,expected){
  if(file?.kind!=='file'||digest(bytes(file))!==expected.sha256||
    process.platform!=='win32'&&!!(file.mode&0o111)!==expected.executable)
    throw Error('受管文件缺失、内容或执行权限有变 '+key)
}
function disabled(data){
  const text=data.toString()
  if(!text.startsWith('---\n')||text.includes('\ndisable-model-invocation:')) throw Error('请复核上游技能元数据变更')
  return Buffer.from('---\ndisable-model-invocation: true\n'+text.slice(4))
}
function runtime(files,groups,selected){
  const result=new Map()
  const add=(key,data,purpose,executable=false)=>{
    if(result.has(key))throw Error('派生文件重名 '+key)
    result.set(key,{data,purpose,executable})
  }
  for(const [key,file] of files) {
    if(key.startsWith('skills/devbotflow/'))add('.agents/'+key,file.data,'devbotflow',file.executable)
  }
  for(const name of ['transaction','windows'])add(base+'scripts/'+name+'.mjs',files.get('scripts/'+name+'.mjs').data,'links')
  for(const c of selected)add(base+'adapters/'+c+'.md',files.get('adapters/'+c+'/README.md').data,c)
  const {files:methods,modes}=build(groups)
  for(const [file,data] of methods) {
    const [group,...tail]=file.split('/')
    const skillPath=tail.join('/')
    if(!/^skills\/[^/]+\//.test(skillPath)){
      add(base+'third-party/'+file,data,group,modes.has(file))
      continue
    }
    const key='.agents/'+skillPath
    const method=/^skills\/[^/]+\/SKILL\.md$/.test(skillPath)
    add(key,method&&selected.includes('claude')?disabled(data):data,group,modes.has(file))
    if(method&&selected.includes('codex'))add(path.posix.dirname(key)+'/agents/openai.yaml',explicit,'codex')
  }
  return result
}

// 验证实际内容，既可用于当前发行版，也可在离线回退后按上一版清单验证。
export function verifyActual(root,state,{beforeRetire=false,former=false}={}){
  validateState(state,former)
  for(const [key,expected] of Object.entries(state.files))assertFile(key,snapshot(root,key),expected)
  for(const [name,record] of Object.entries(state.configFields.codexRoles??{})){
    const key='.codex/agents/'+name
    const data=read(root,key)
    if(!data||record.sha256!==roleDigest(data))throw Error('Codex 角色正文不符 '+key)
  }
  if(state.clients.includes('codex')&&!read(root,'.codex/config.toml'))throw Error('缺少 Codex 项目配置')
  for(const key of ['AGENTS.md','CLAUDE.md']){
    const prev=state.configFields[key]
    if(prev){
      const raw=read(root,key)
      entry({read:()=>raw,put:()=>{}},key,prev,false,former)
    }
  }
  verifyLinks(root,state.links)
  verifyProgress(root,state)
  if(!beforeRetire){
    const installed=projectLock(key=>read(root,key))
    if(!installed||former!==(installed.key===oldLockFile)||!installed.data.equals(json(state)))
      throw Error('最终工程清单不一致')
  }
}

function checkVersion(command,old,release,opts,rename) {
  if(!old){
    if(command!=='install'||opts.modelsOnly)throw Error('请先完整安装 DevBotFlow')
    return
  }
  validateState(old,rename)
  if(opts.modelsOnly){
    if(!old.clients.includes('codex'))throw Error('请先完整安装 Codex 适配器')
    return
  }
  if(old.version===release.version&&old.manifestSha256!==release.manifestSha256)
    throw Error('同版本发行物内容不一致，请确认来源或更新版本')
  if(old.version!==release.version&&command!=='upgrade') throw Error('版本不同，请先单独 upgrade '+old.version+' → '+release.version)
  if(command==='upgrade'&&old.version.localeCompare(release.version,'en',{numeric:true})>0) throw Error('不能使用 upgrade 降级，请用 rollback')
  if(command==='verify'&&opts.clients.some(c=>!old.clients.includes(c)))throw Error('未启用指定客户端')
}

// 旧技能树只退役已登记文件及其目录，遇到项目自行添加的内容即保留原件。
function retireFormerSkill(batch,files,dir=formerDir) {
  for(const name of fs.readdirSync(safe(batch.root,dir))){
    const key=dir+'/'+name
    if(files[key])continue
    if(batch.get(key)?.kind!=='dir'||!Object.keys(files).some(file=>file.startsWith(key+'/')))
      throw Error('保留旧技能中的未登记内容 '+key)
    retireFormerSkill(batch,files,key)
  }
  batch.set(dir,null)
}
function ensureOwned(batch,old,allowed,desired,state) {
  const records=old?.files??{}
  for(const [key,item] of Object.entries(records))assertFile(key,batch.get(key),item)
  for(const name of managedNames(state)){
    const dir=skills+name
    if(batch.get(dir)&&!records[dir+'/SKILL.md']&&!allowed.has(dir+'/SKILL.md'))
      throw Error('保留未登记的同名目录 '+dir)
  }
  for(const [key,{data,purpose,executable}] of [...desired].sort(([a],[b])=>a<b?-1:a>b?1:0)){
    if(batch.get(key)&&!has(records,key)&&!allowed.has(key))throw Error('保留同名未受管文件 '+key)
    state.files[key]={sha256:digest(data),executable,purpose}
    batch.put(key,data,executable?0o755:0o644)
  }
  for(const key of Object.keys(records))if(!desired.has(key)){
    if(old.version===state.version)throw Error('同版本清单出现未识别的受管文件 '+key)
    batch.set(key,null)
  }
  for(const [key,target] of Object.entries(old?.links??{})){
    const before=batch.get(key)
    if(before?.kind!=='link'||linkText(before.target)!==target)throw Error('受管链接已变化，请先核实或用 links.mjs 修复 '+key)
    if(!has(state.links,key))batch.set(key,null)
  }
}

// 全程只读生成候选。退役旧目录排在共享内容之后，版本清单最后落盘。
export function prepare(root,command,opts) {
  const release=inventory(),sources=readLock()
  const batch=new Batch(root,command)
  const current=projectLock(key=>batch.read(key))
  const rename=current?.key===oldLockFile
  const relocate=current?.key===previousLockFile
  if(rename&&command!=='upgrade')throw Error('检测到 DevFlow 安装，请先用 upgrade 迁移名称')
  if(relocate&&command==='install'&&!opts.modelsOnly)throw Error('检测到旧清单，请先用 upgrade 迁移清单')
  if(!rename&&batch.get(formerDir))throw Error('保留缺少旧清单的技能目录 '+formerDir)
  const installed=current?.data
  const old=installed?JSON.parse(installed):null
  if(installed&&!old)throw Error('无效的工程清单')
  checkVersion(command,old,release,opts,rename)
  const selected=[...new Set([...(old?.clients??[]),...opts.clients])].sort()
  const config=structuredClone(old?.configFields??{})
  // 单独同步的模型有自己的版本。增选客户端、重装和验证均不能将其降回旧模板。
  const preserveModels=!opts.modelsOnly&&config.modelTemplate&&(
    old.version===release.version||config.modelTemplate.version.localeCompare(release.version,'en',{numeric:true})>0)
  const modelOptions={...opts,preserveModels,releaseVersion:release.version,rename}
  console.log('工程',root,'版本',old?.version??'未安装','→',opts.modelsOnly?old.version:release.version,'客户端',selected.join(', ')||'公共')
  if(opts.modelsOnly){
    codex(batch,config,modelOptions)
    const state={...old,configFields:config}
    state.ownershipSha256=ownership(state)
    batch.put(current.key,json(state))
    return {batch,state}
  }
  const state={schemaVersion:1,version:release.version,manifestSha256:release.manifestSha256,entryProtocol:1,
    sources:sourceInfo(sources),clients:selected,files:{},links:{},configFields:config}
  const desired=runtime(release.files,sources,selected)
  const legacy=selected.includes('codex')?inspectLegacy(batch,opts.migrate):{retire:[]}
  const allowed=transfer(batch,sources,!old&&(opts.adopt||opts.migrate))
  const moveLock=relocate&&command==='upgrade'
  config['AGENTS.md']=entry(batch,'AGENTS.md',config['AGENTS.md'],opts.migrate,rename,moveLock)
  if(selected.includes('codex')) {
    codex(batch,config,modelOptions,legacy.models)
    for(const name of managedNames(state)) {
      const key='.codex/skills/'+name
      if(batch.get(key))throw Error('检测到重复的 Codex Skill '+key)
    }
  }
  if(selected.includes('claude')) {
    pluginCheck(batch,opts.disablePlugin)
    config['CLAUDE.md']=entry(batch,'CLAUDE.md',config['CLAUDE.md'],false,rename,moveLock)
    for(const name of nativeNames(batch,'claude')){
      const key='.claude/agents/'+name
      desired.set(key,{data:release.files.get('adapters/claude/agents/'+name).data,purpose:'claude',executable:false})
    }
    state.links=linksFor(managedNames(state))
  }
  ensureOwned(batch,old,allowed,desired,state)
  if(selected.includes('claude')) planLinks(batch,state.links)
  if(rename){
    retireFormerSkill(batch,old.files)
    batch.set(oldLockFile,null)
  }
  if(selected.includes('workbuddy')){
    const loc=release.released?wbPath:'dist/workbuddy-'+release.version+'/devbotflow.zip'
    console.log('WorkBuddy 本地入口包',path.join(pkg,loc),fs.existsSync(path.join(pkg,loc))?'导入状态须在桌面端核实':'待打包')
  }
  planProgress(batch,state,opts.progressHooks,old?.version)
  state.ownershipSha256=ownership(state)
  validateState(state)
  if(legacy.retire.length)batch.checkpoint(legacy.retire[0],()=>verifyActual(root,state,{beforeRetire:true}))
  for(const key of legacy.retire)batch.set(key,null)
  if(moveLock)batch.set(previousLockFile,null)
  batch.put(relocate&&!moveLock?previousLockFile:lockFile,json(state))
  return {state,batch}
}
