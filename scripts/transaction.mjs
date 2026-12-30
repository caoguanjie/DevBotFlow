import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {isDeepStrictEqual as equal} from 'node:util'
import {writeWindowsFile} from './windows.mjs'

const win=process.platform==='win32'
const home='.devbotflow'
const previousHome='.agents/.devbotflow'
export const lockFile=home+'/devbotflow.lock.json'
export const previousLockFile='.agents/devbotflow.lock.json'
export const oldLockFile='.agents/devflow.lock.json'
const lockPaths=[lockFile,previousLockFile,oldLockFile]
const privateIgnore='*\n'
const sharedIgnore=privateIgnore+'!/devbotflow.lock.json\n'
const oldActive='.agents/.devflow/running.json'
export const json=value=>Buffer.from(JSON.stringify(value,null,2)+'\n')
// 摘要用于发现清单意外改写或部分写入，不代替对来源的信任。
export function ownership(state){
  return createHash('sha256').update(json([state.version,state.manifestSha256,state.sources,state.clients,state.files,state.links,state.configFields])).digest('hex')
}
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false})
export const bytes=state=>Buffer.from(state.data,'base64')
const isInside=(a,b)=>{const rel=path.relative(a,b);return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)}

export function targetRoot(target,source) {
  if(!target) throw Error('请指定已有工程目录 --target')
  const name=path.resolve(target)
  if(!stat(name)?.isDirectory()) throw Error('目标须为真实目录，不能是链接 '+name)
  const root=fs.realpathSync.native(name)
  if (root===path.parse(root).root || source&&(isInside(source,root)||isInside(root,source)))
    throw Error('目标须独立于源码或发行目录 '+root)
  return root
}

// 逐段拒绝越界路径和链接父目录，保留叶子链接的原文。
export function safe(root,key) {
  if(typeof key!=='string'||key.split('/').some(s=>!s||/[\\:*?\x22<>|\x00-\x1f]|[. ]$/.test(s)||
    /^(?:\.git|nul|con|prn|aux|lpt\d|com\d)(?:\.|$)/i.test(s))) throw Error('路径越界 '+key)
  let dir=root
  for(const part of key.split('/').slice(0,-1)){
    dir=path.join(dir,part)
    const info=stat(dir)
    if(info&&!info.isDirectory()) throw Error('拒绝链接或非目录 '+dir)
  }
  return path.join(root,key)
}
export function snapshot(root,key) {
  const p=safe(root,key), s=stat(p)
  if(!s) return null
  if(s.isSymbolicLink()) return {kind:'link',target:fs.readlinkSync(p)}
  const mode=s.mode&0o777
  if(s.isDirectory()) return {kind:'dir',mode}
  if(!s.isFile()) throw Error('不支持的文件类型 '+key)
  return {kind:'file',mode,data:fs.readFileSync(p).toString('base64')}
}
export function read(root,key) {
  const s=snapshot(root,key)
  if(!s) return undefined
  if(s.kind!=='file') throw Error('必须是普通文件 '+key)
  return bytes(s)
}
// 三种安装历史只能有一份有效清单。传入 Batch.read 可将不存在的路径也纳入并发检查。
export function projectLock(reader){
  let found
  for(const key of lockPaths){
    const data=reader(key)
    if(data===undefined)continue
    if(found)throw Error('工程同时存在新旧清单，请先核对归属 '+found.key+' 和 '+key)
    found={key,data}
  }
  return found
}
function runningHome(root){
  const dirs=[home,previousHome].filter(dir=>stat(safe(root,dir+'/running.json')))
  if(dirs.length>1)throw Error('新旧快照目录同时存在未完成的操作，请先核对两处 running.json')
  return dirs[0]
}
export const pending=root=>!!runningHome(root)
function historyHome(root,resume=false){
  const prior=safe(root,previousHome+'/current'),current=safe(root,home+'/current')
  if(!stat(prior))return home
  // 若发布 current 后被中断，只有同一文件的两条硬链接可在 update 时接续。
  if(stat(current)&&!(resume&&sameRecord(prior,current)))
    throw Error('新旧快照索引冲突，请先核对 '+previousHome+' 和 '+home)
  return previousHome
}
function check(root,key,expected) {
  if(!equal(snapshot(root,key),expected)) throw Error('与预演或备份不符，保留当前内容 '+key)
}
function privateFile(file,data) {
  if(win) writeWindowsFile(file,data)
  else fs.writeFileSync(file,data,{flag:'wx',mode:0o600,flush:true})
}
function allowed(key) {
  if(lockPaths.includes(key)||key==='.codex/hooks.json')return
  if(!/^(?:AGENTS\.md|CLAUDE\.md|skills-lock\.json|\.agents\/skills(?:\/.*)?|\.codex(?:\/(?:config\.toml|agents(?:\/.*)?|astra-local(?:\/.*)?|skills\/astra-workflow(?:\/.*)?))?|\.claude(?:\/(?:settings\.json|agents(?:\/.*)?|skills(?:\/[^/]+)?))?)$/.test(key))
    throw Error('超出受管范围 '+key)
}
function link(root,key,target) {
  if(!/^\.claude\/skills\/[^/]+$/.test(key)||typeof target!=='string'||!target||path.isAbsolute(target)||(!win&&target.includes('\\'))||
    !isInside(root,path.resolve(root,path.dirname(key),target))) throw Error('链接越界 '+key)
  try{fs.symlinkSync(target,safe(root,key),'dir')}
  catch(err){throw Error('无法创建相对链接 '+key+'，请检查符号链接权限 '+err.message)}
}

// 新文件不覆盖并发创建的实体。替换前在同目录写好候选并再次核对。
function change(root,{key,before,after}) {
  allowed(key)
  const file=safe(root,key)
  check(root,key,before)
  if(!after) return before.kind==='dir'?fs.rmdirSync(file):fs.unlinkSync(file)
  if(after.kind==='dir') {
    fs.mkdirSync(file,{mode:after.mode})
    if(!win) fs.chmodSync(file,after.mode)
    return
  }
  if(after.kind==='link') {
    // 不替换已有链接，避免先删除后创建导致中断时丢失原目标。
    if(before) throw Error('不能替换原链接或实体 '+key)
    return link(root,key,after.target)
  }
  if(after.kind!=='file'||before&&before.kind!=='file') throw Error('不允许的类型变化 '+key)
  const tmp=path.join(path.dirname(file),'.devbotflow-'+randomUUID())
  try{
    if(win&&before) writeWindowsFile(tmp,bytes(after),file)
    else fs.writeFileSync(tmp,bytes(after),{flag:'wx',mode:0o600,flush:true})
    if(!win) fs.chmodSync(tmp,after.mode)
    if(before){check(root,key,before);fs.renameSync(tmp,file)}
    else fs.linkSync(tmp,file)
  } finally {fs.rmSync(tmp,{force:true})}
}

function ignoreRule(root,dir){
  const rule=read(root,dir+'/.gitignore')?.toString()
  if(rule!==undefined&&rule!==privateIgnore&&!(dir===home&&rule===sharedIgnore))
    throw Error('本机快照忽略规则冲突，请核对 '+dir+'/.gitignore')
  return rule
}
function stateDir(root,dir){
  // 快照目录独立于受管文件。移除共享清单时仍需保留回退历史。
  for(const k of ['.agents',dir]){
    const file=safe(root,k)
    if(!stat(file)) fs.mkdirSync(file,{mode:0o700})
    if(!stat(file).isDirectory()) throw Error('备份路径冲突 '+file)
  }
  const rule=ignoreRule(root,dir),file=safe(root,dir+'/.gitignore')
  const expected=dir===home?sharedIgnore:privateIgnore
  if(rule===undefined)privateFile(file,Buffer.from(expected))
  else if(rule!==expected){
    // 仅替换安装器旧版的精确规则，始终先保护本机记录，再放行共享清单。
    const tmp=safe(root,dir+'/'+randomUUID()+'.tmp')
    privateFile(tmp,Buffer.from(expected))
    try{
      if(ignoreRule(root,dir)!==rule)throw Error('忽略规则已变化 '+dir)
      fs.renameSync(tmp,file)
    }finally{fs.rmSync(tmp,{force:true})}
  }
}
function pointer(root,dir) {
  const id=read(root,dir+'/current')?.toString()||''
  if(id&&!/^[a-f0-9-]{36}$/.test(id)) throw Error('备份索引损坏')
  return id
}
function point(root,dir,id) {
  const tmp=safe(root,dir+'/'+randomUUID()+'.tmp')
  privateFile(tmp,Buffer.from(id))
  fs.renameSync(tmp,safe(root,dir+'/current'))
}

// 合并中断后，仅复用已经指向同一个普通文件的硬链接。
function sameRecord(from,to){
  const a=fs.lstatSync(from,{bigint:true}),b=fs.lstatSync(to,{bigint:true})
  return a.isFile()&&b.isFile()&&a.ino!==0n&&a.ino===b.ino&&a.dev===b.dev
}
// 只迁移安装器自己的普通文件。两边的会话、用户文件和未知条目均不接管。
function migrationFiles(root) {
  ignoreRule(root,home)
  if(ignoreRule(root,previousHome)!==privateIgnore)throw Error('原快照目录缺少忽略规则')
  const names=fs.readdirSync(safe(root,previousHome))
  const records=names.filter(n=>/^[a-f0-9-]{36}\.json$/.test(n))
  const id=pointer(root,previousHome)
  if(id&&!records.includes(id+'.json'))throw Error('缺少备份 '+id)
  const files=[...records,'current'].map(name=>{
    const from=safe(root,previousHome+'/'+name),to=safe(root,home+'/'+name)
    const src=stat(from),dst=stat(to)
    if(!src?.isFile()||dst&&!sameRecord(from,to))
      throw Error('本机快照迁移冲突，保留原文件 '+name)
    return {from,to,linked:!!dst}
  })
  return {files,onlyRecords:names.length===files.length+1}
}

function moveHistory(root,expected){
  assertIdle(root)
  if(historyHome(root,true)!==previousHome||pointer(root,previousHome)!==expected)
    throw Error('本机快照已变化，请重新预演')
  const {files,onlyRecords}=migrationFiles(root)
  const source=safe(root,previousHome),target=safe(root,home)
  stateDir(root,home)
  // 同盘硬链接不会覆盖既有文件。先备齐整条快照链，最后发布 current。
  for(const {from,to,linked} of files)if(!linked)fs.linkSync(from,to)
  assertIdle(root)
  for(const {from,to} of files.reverse()){
    if(!sameRecord(from,to))throw Error('快照已变化，保留原文件 '+from)
    fs.unlinkSync(from)
  }
  if(onlyRecords&&equal(fs.readdirSync(source),['.gitignore'])&&ignoreRule(root,previousHome)===privateIgnore){
    fs.unlinkSync(safe(root,previousHome+'/.gitignore'))
    fs.rmdirSync(source)
  }
  console.log('本机快照已迁移到',target)
}

const reverse=rows=>[...rows].reverse().map(({key,before,after})=>({key,before:after,after:before}))
export function assertIdle(root) {
  const dir=runningHome(root)
  if(dir) throw Error('存在运行中或未完成的操作，请核查 '+safe(root,dir+'/running.json')+'，中断后用 rollback --recover')
  if(stat(safe(root,oldActive))) throw Error('请先用旧版工具处理未完成的 DevFlow 操作 '+safe(root,oldActive))
}
function start(root,dir,record) {
  assertIdle(root)
  if(dir!==historyHome(root))throw Error('快照位置已变化，请重新预演')
  stateDir(root,dir)
  if(dir!==home&&record.rows.some(r=>r.key===lockFile&&r.after))stateDir(root,home)
  const file=safe(root,dir+'/'+record.id+'.json')
  privateFile(file,json(record))
  // 完整写入后以独占硬链接发布运行记录。中断只会留下未启用的临时文件。
  const staged=safe(root,dir+'/'+record.id+'.tmp')
  try{
    privateFile(staged,json({id:record.id,pid:process.pid}))
    fs.linkSync(staged,safe(root,dir+'/running.json'))
  } finally {fs.rmSync(staged,{force:true})}
  return file
}
function finish(root,dir,id){
  point(root,dir,id)
  fs.unlinkSync(safe(root,dir+'/running.json'))
}
function load(root,dir,id){
  if(!/^[a-f0-9-]{36}$/.test(id)) throw Error('缺少可恢复的本机快照，请提供上一版发行物和对应的工程备份')
  const data=read(root,dir+'/'+id+'.json')
  if(!data) throw Error('缺少备份 '+id)
  const record=JSON.parse(data)
  if(record.id!==id||record.schemaVersion!==1||!Array.isArray(record.rows)) throw Error('无法识别备份 '+id)
  for(const r of record.rows){allowed(r.key);safe(root,r.key)}
  return record
}
function summary(rows,migrate=false){
  console.log((rows.length+Number(migrate))+' 项变更')
  for(const {key,before,after} of rows) console.log(!after?'-':!before?'+':'~',key)
  if(migrate)console.log('本机快照迁移',previousHome,'→',home)
}

// 逐项逆序恢复，保留并行改动和未完成标记。
function execute(root,dir,record,verify,checkpoint){
  const file=start(root,dir,record),done=[]
  try{
    if(pointer(root,dir)!==record.prev) throw Error('已有另一批操作更新了工程')
    for(const row of record.rows) check(root,row.key,row.before)
    for(const row of record.rows) {
      if(row.key===checkpoint?.key)checkpoint.verify()
      change(root,row)
      done.push(row)
    }
    for(const row of done) check(root,row.key,row.after)
    verify?.()
    finish(root,dir,record.next)
  } catch(e){
    const errors=[]
    for(const row of reverse(done)){
      try {change(root,row)}catch(err){errors.push(row.key+' '+err.message)}
    }
    if(errors.length) throw Error(e.message+'；未恢复 '+errors.join('，')+'，备份 '+file)
    if(pointer(root,dir)===record.next&&done.length) point(root,dir,record.prev)
    fs.unlinkSync(safe(root,dir+'/running.json'))
    throw e
  }
  if(dir===previousHome&&record.kind==='upgrade'){
    moveHistory(root,record.next)
    console.log('本机快照',safe(root,home+'/'+record.id+'.json'))
  }else console.log('本机快照',file)
}

export class Batch {
  constructor(root,kind='install'){
    assertIdle(root)
    this.root=root
    this.kind=kind
    this.initial=new Map()
    this.next=new Map()
    this.dir=historyHome(root,kind==='upgrade')
    this.prev=pointer(root,this.dir)
    this.migrate=kind==='upgrade'&&this.dir===previousHome
    if(this.migrate) migrationFiles(root)
  }
  get(key){
    if(!this.initial.has(key)) this.initial.set(key,snapshot(this.root,key))
    return this.initial.get(key)
  }
  read(key){
    const s=this.get(key)
    if(!s) return undefined
    if(s.kind!=='file') throw Error('不能接管非文件 '+key)
    return bytes(s)
  }
  set(key,after) {
    allowed(key)
    if(after){
      const parent=path.posix.dirname(key)
      if(parent!=='.'&&parent!=='.agents'&&parent!==home&&!this.next.has(parent)){
        const dir=this.get(parent)
        if(!dir) this.set(parent,{kind:'dir',mode:win?0o777:0o755})
        else if(dir.kind!=='dir') throw Error('父目录冲突 '+parent)
      }
    }
    this.get(key)
    this.next.set(key,after)
  }
  put(key,data,mode){
    const before=this.get(key)
    if(before&&before.kind!=='file') throw Error('已有目录或链接 '+key)
    this.set(key,{kind:'file',mode:win?0o666:(mode??before?.mode??0o644),data:Buffer.from(data).toString('base64')})
  }
  entries(){
    return [...this.next].map(([key,after])=>({key,before:this.get(key),after}))
      .filter(r=>!equal(r.before,r.after)).sort((a,b)=>Number(lockPaths.includes(a.key)&&!!a.after)-Number(lockPaths.includes(b.key)&&!!b.after))
  }
  checkpoint(key,verify){this.beforeRetire={key,verify}}
  show(){summary(this.entries(),this.migrate)}
  apply(verify) {
    const rows=this.entries()
    if(this.migrate&&stat(safe(this.root,home+'/current'))){
      moveHistory(this.root,this.prev)
      this.dir=home
      this.migrate=false
    }
    if(!rows.length){
      verify?.()
      if(this.migrate)moveHistory(this.root,this.prev)
      return
    }
    for(const [key,old] of this.initial) check(this.root,key,old)
    const id=randomUUID()
    execute(this.root,this.dir,{id,kind:this.kind,prev:this.prev,next:id,schemaVersion:1,rows},()=>{
      verify?.()
      if(this.migrate)migrationFiles(this.root)
    },this.beforeRetire)
  }
}

function installKeys({files,links,configFields},lock){
  const keys=new Set([lock,...Object.keys(files),...Object.keys(links),'skills-lock.json'])
  for(const key of ['AGENTS.md','CLAUDE.md'])if(configFields[key])keys.add(key)
  if(configFields['CLAUDE.md'])keys.add('.claude/settings.json')
  if(configFields.progressHooks?.includes('codex'))keys.add('.codex/hooks.json')
  if(configFields.models)keys.add('.codex/config.toml')
  for(const name of Object.keys(configFields.codexRoles??{}))keys.add('.codex/agents/'+name)
  return keys
}

// 仅凭本机完整的安装历史恢复原件。逐项核对每一版中间状态，最后只写一笔可回退事务。
export function uninstall(root,{apply}){
  const batch=new Batch(root,'uninstall')
  const current=projectLock(key=>batch.read(key))
  if(!current||current.key===oldLockFile)throw Error('请先核对 DevBotFlow 工程清单 '+lockFile)
  const state=JSON.parse(current.data)
  if(state.schemaVersion!==1||state.entryProtocol!==1||state.ownershipSha256!==ownership(state))
    throw Error('工程清单不兼容或已被改写')
  const seen=new Set(),original=new Map()
  let id=batch.prev
  while(true){
    if(seen.has(id))throw Error('本机快照链循环，请核对备份')
    seen.add(id)
    const record=load(root,batch.dir,id)
    if(record.next!==id)throw Error('本机快照索引不一致 '+id)
    id=record.prev
    // 链接修复可能同时创建项目自己的链接，只按安装时的记录移除受管链接。
    if(record.kind==='links')continue
    // 升级快照会同时删除旧路径和写入新路径。每一版以当时写出的那份清单校验。
    const locks=record.rows.filter(r=>lockPaths.includes(r.key)&&r.after)
    const [lock]=locks
    if(!['install','upgrade'].includes(record.kind)||locks.length!==1||lock.after.kind!=='file'||record.rows.some(r=>r.key===oldLockFile))
      throw Error('缺少完整的 DevBotFlow 首次安装记录，请核对工程备份')
    const registered=installKeys(JSON.parse(bytes(lock.after)),lock.key)
    for(const {key,before,after} of record.rows.toReversed()){
      const expected=original.has(key)?original.get(key):batch.get(key)
      if(!equal(expected,after))throw Error('与安装快照不符，保留当前内容 '+key)
      if(before!==null&&!['file','link','dir'].includes(before?.kind))throw Error('安装快照不完整 '+key)
      if(after&&after.kind!=='dir'&&!registered.has(key))
        throw Error('快照包含清单未登记的文件 '+key)
      // 按首次写入的逆序排列，先移除子项再检查目录。
      original.delete(key)
      original.set(key,before)
    }
    if(record.kind==='install'&&lock.before===null)break
  }
  // 接管第三方方法时，原有且未改动的文件不在快照中，卸载同样不碰。
  const prior=original.get('skills-lock.json'),adopted=prior?JSON.parse(bytes(prior)).skills:{}
  for(const key of Object.keys(state.files)){
    if(!original.has(key)&&!(key.startsWith('.agents/skills/')&&Object.hasOwn(adopted,key.split('/')[2])))
      throw Error('安装快照不完整 '+key)
  }
  for(const [key,value] of original){
    if(value===null&&batch.get(key)?.kind==='dir'&&
      fs.readdirSync(safe(root,key)).some(name=>batch.next.get(key+'/'+name)!==null))continue
    batch.set(key,value)
  }
  console.log('卸载工程',root,'版本',state.version)
  batch.show()
  if(apply)batch.apply()
  else console.log('仅预演，未写入工程')
}

export function rollback(root,{apply,recover},verify) {
  let id,dir
  if(recover){
    dir=runningHome(root)
    if(!dir) throw Error('没有未完成的操作')
    const running=read(root,dir+'/running.json')
    const info=JSON.parse(running)
    if(info.pid!==process.pid){
      try {process.kill(info.pid,0);throw Error('任务仍在运行 '+info.pid)}
      catch(err){if(err.code!=='ESRCH') throw err}
    }
    id=info.id
  } else {
    assertIdle(root)
    projectLock(key=>read(root,key))
    dir=historyHome(root)
    id=pointer(root,dir)
  }
  const record=load(root,dir,id)
  const rows=reverse(record.rows).filter(r=>{
    const now=snapshot(root,r.key)
    if(recover&&equal(now,r.after)) return false
    check(root,r.key,r.before)
    return true
  })
  const locks=rows.filter(r=>lockPaths.includes(r.key))
  if(locks.length){
    const version=side=>{
      const s=locks.find(row=>row[side])?.[side]
      return s?JSON.parse(bytes(s)).version:'未安装'
    }
    console.log('恢复版本',version('before'),'→',version('after'))
  }
  summary(rows)
  if(!apply)return
  if(!recover){
    execute(root,dir,{id:randomUUID(),kind:'rollback',schemaVersion:1,rows,prev:id,next:record.prev},verify)
  } else {
    for(const r of rows) change(root,r)
    verify?.()
    finish(root,dir,record.prev)
  }
}
