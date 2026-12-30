import path from 'node:path'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'

const prefix='.claude/skills/'
const valid=name=>typeof name==='string'&&/^[\p{L}\p{N}_-][\p{L}\p{N}._-]*$/u.test(name)&&!name.endsWith('.')
export const linksFor=names=>Object.fromEntries([...names].sort().map(name=>{
  if(!valid(name)) throw Error('无效技能名 '+name)
  return [prefix+name,'../../.agents/skills/'+name]
}))

// 项目清单只登记本工程的真实目录。两个来源不能同时维护一个名字。
function registered(managed,project){
  if(!project||typeof project!=='object'||Array.isArray(project)) throw Error('项目链接清单必须为名称到目录的对象')
  const entries=new Map()
  function add(name,source,location){
    const key=String(name).normalize().toLowerCase()
    if(entries.has(key))throw Error('链接重复登记 '+name+'，来源 '+entries.get(key).source+' 和 '+source)
    if(!valid(name)||typeof location!=='string'||!location.split('/').every(p=>valid(p)||p==='.agents'))
      throw Error('项目相对路径无效 '+name)
    entries.set(key,{name,location,source})
  }
  for(const [key,target] of Object.entries(managed)){
    const name=key.slice(prefix.length)
    if(key!==prefix+name||target!=='../../.agents/skills/'+name) throw Error('清单链接不匹配 '+key)
    add(name,'DevBotFlow','.agents/skills/'+name)
  }
  for(const [name,dir] of Object.entries(project))add(name,'项目',dir)
  return [...entries.values()]
}
export const linkText=(target,platform=process.platform)=>platform==='win32'?target.replaceAll('\\','/'):target

export function planLinks(batch,managed,{project={}}={}){
  const definitions=registered(managed,project)
  for(const {name,location} of definitions){
    const key=prefix+name
    const target=path.posix.relative('.claude/skills',location)
    const before=batch.get(key)
    const skill=location+'/SKILL.md'
    const dir=batch.next.get(location)??batch.get(location)
    const file=batch.next.get(skill)??batch.get(skill)
    if(dir?.kind!=='dir'||file?.kind!=='file') throw Error('目标不是本工程的技能目录 '+location)
    if(before){
      if(before.kind!=='link')throw Error('保留同名实体 '+key)
      if(linkText(before.target)===target)continue
      throw Error('保留未知链接 '+key+' → '+before.target)
    }
    batch.set(key,{kind:'link',target:target.split('/').join(path.sep)})
  }
  return definitions
}
export function verifyLinks(root,managed,project={}){
  for(const {name,location} of registered(managed,project)){
    const dest=path.join(root,location),p=path.join(root,prefix,name)
    const target=path.posix.relative('.claude/skills',location)
    if(linkText(fs.readlinkSync(p))!==target||path.relative(dest,fs.realpathSync.native(p))||
       path.relative(path.join(dest,'SKILL.md'),fs.realpathSync.native(path.join(p,'SKILL.md'))))
      throw Error('链接原文或实际落点不符 '+p)
  }
}

async function sync(){
  const {values:v}=parseArgs({options:{target:{type:'string'},project:{type:'string'},apply:{type:'boolean'},'dry-run':{type:'boolean'}}})
  if(v.apply&&v['dry-run']) throw Error('不能同时预演和应用')
  const modulePath=fs.existsSync(new URL('./transaction.mjs',import.meta.url))?'./transaction.mjs':'../../../scripts/transaction.mjs'
  const {Batch,targetRoot,projectLock,oldLockFile,ownership}=await import(modulePath)
  const root=targetRoot(v.target)
  const batch=new Batch(root,'links')
  const current=projectLock(key=>batch.read(key))
  if(current?.key===oldLockFile)throw Error('请先升级旧版 DevFlow')
  const state=JSON.parse(current?.data??'null')
  if(state?.schemaVersion!==1||state.entryProtocol!==1||!state.clients?.includes('claude')||!state.links)
    throw Error('缺少兼容的 Claude 工程清单')
  if(state.ownershipSha256!==ownership(state))throw Error('受管清单有变，请先核对归属')
  const project=v.project?JSON.parse(batch.read(v.project)):{}
  for(const key of Object.keys(state.links)){
    if(!state.files?.['.agents/skills/'+key.slice(prefix.length)+'/SKILL.md'])throw Error('未登记的技能 '+key)
  }
  planLinks(batch,state.links,{project})
  batch.show()
  if(v.apply)batch.apply(()=>verifyLinks(root,state.links,project))
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))
  sync().catch(e=>{console.error(e.message);process.exitCode=1})
