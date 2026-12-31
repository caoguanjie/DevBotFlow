import {isDeepStrictEqual} from 'node:util'
import {progressFile} from '../skills/devbotflow/scripts/progress.mjs'
import {digest} from './bundle.mjs'
import {bytes,json,read} from './transaction.mjs'

// 将固定代码嵌入项目的命令，不从会话工作目录查找或加载可执行项目文件。
// 只使用 Node 内置模块，输入始终走 stdin。代码会折叠为一行，保留语句分号。
function devbotflowCompact(client,locate){
  try {
    const fs=require('node:fs'),path=require('node:path');
    const event=JSON.parse(fs.readFileSync(0,'utf8'));
    const {session_id:id,source}=event;
    if(event.hook_event_name!=='SessionStart'||!['compact','resume','startup'].includes(source)||event.agent_id)return;
    const from=process.env.DEVBOTFLOW_HANDOFF;
    if(source==='startup'&&!from)return;
    if(!path.isAbsolute(event.cwd))return;
    let dir=fs.realpathSync(event.cwd);
    if(dir!==fs.realpathSync(process.cwd()))return;
    const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false});
    while(dir!==path.dirname(dir)){
      const home=path.join(dir,'.devbotflow');
      if(stat(home)){
        const current=locate(fs,path,dir,id,client);
        let additionalContext;
        if(current){
          additionalContext='DevBotFlow 恢复。先完整读取项目根下的 .devbotflow/'+id+'/progress.md。按最新请求核对任务、授权、断点和在途操作，按需查阅阶段规则及实际证据，补齐遗漏后继续。';
        }else{
          if(source==='compact'||!from||!path.isAbsolute(from))return;
          const old=path.basename(path.dirname(from));
          if(from!==path.join(home,old,'progress.md')||!locate(fs,path,dir,old,client))return;
          additionalContext='DevBotFlow 交接。只读核对项目根下的 .devbotflow/'+old+'/progress.md。仅接续明确移交的任务，核实授权和在途操作后只在本会话维护，不改旧会话。';
        }
        process.stdout.write(JSON.stringify({hookSpecificOutput:{hookEventName:'SessionStart',additionalContext}}));
        return;
      }
      if(stat(path.join(dir,'.git'))||stat(path.join(dir,'.agents','devbotflow.lock.json')))return;
      dir=path.dirname(dir);
    }
  }catch{}
}

// 只迁移 1.1.2 已登记、命令逐字未改的组，用户自定义的同名命令仍然报冲突。
const original112={
  codex:'e4bdd9b07174c7a625f0fa830fa8d4d6852e744dea39e7ed7ffc26332c353f00',
  claude:'c22242f2214ac21cef232577eba3fb0abea864754fea0c06383fb1a71a52db9c'
}
const inline=fn=>fn.toString().replace(/\s*\r?\n\s*/g,' ')
const files={codex:'.codex/hooks.json',claude:'.claude/settings.json'}
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)
function settings(raw,client,allow112=false){
  const file=files[client]
  const command=`node --input-type=commonjs -e "(${inline(devbotflowCompact)})('${client}',${inline(progressFile)})"`
  const group={matcher:'^(compact|resume|startup)$',hooks:[{type:'command',command}]}
  const doc=raw===undefined?{}:JSON.parse(raw)
  if(!object(doc)||doc.hooks!==undefined&&!object(doc.hooks))throw Error('保留未知 Hook 配置 '+file)
  const hooks=doc.hooks??={}
  if(hooks.SessionStart===undefined)hooks.SessionStart=[]
  const list=hooks.SessionStart
  if(!Array.isArray(list)||list.some(g=>!object(g)||!Array.isArray(g.hooks)))throw Error('保留未知 SessionStart 配置 '+file)
  const matches=list.filter(g=>g.hooks.some(h=>h?.command?.includes('devbotflowCompact')))
  const previous=matches[0]?.hooks[0]?.command
  const legacy=allow112&&typeof previous==='string'&&digest(previous)===original112[client]&&
    isDeepStrictEqual(matches[0],{matcher:'compact',hooks:[{type:'command',command:previous}]})
  if(matches.length>1||matches.length&&!legacy&&!isDeepStrictEqual(matches[0],group))
    throw Error('DevBotFlow 压缩提示重复或已修改，请先核对 '+file)
  return {doc,list,group,found:matches.length===1,legacy:legacy?matches[0]:null}
}

export function planProgress(batch,state,enable,previousVersion){
  const clients=enable?state.clients.filter(c=>Object.hasOwn(files,c)):progressClients(state)
  if(enable&&!clients.length)throw Error('--progress-hooks 需要选择 codex 或 claude')
  for(const c of clients){
    const file=files[c],pending=batch.next.get(file)
    const raw=pending?bytes(pending):batch.read(file)
    if(c==='codex'&&batch.read('.codex/config.toml')?.includes('devbotflowCompact'))
      throw Error('请先核对 .codex/config.toml 中已有的 DevBotFlow 压缩提示')
    const migrate=previousVersion==='1.1.2'&&progressClients(state).includes(c)
    const {doc,list,group,found,legacy}=settings(raw,c,migrate)
    if(legacy)list[list.indexOf(legacy)]=group
    else if(found)continue
    else if(enable)list.push(group)
    else throw Error('已登记的恢复提示缺失，请核实后用 --progress-hooks 恢复 '+file)
    batch.put(file,json(doc))
  }
  if(clients.length)state.configFields.progressHooks=clients
}
function progressClients(state){
  const clients=state.configFields.progressHooks??[]
  if(!Array.isArray(clients)||clients.some(c=>!Object.hasOwn(files,c)||!state.clients.includes(c)))
    throw Error('压缩提示客户端清单无效')
  return clients
}
export function verifyProgress(root,state){
  for(const c of progressClients(state)){
    const file=files[c]
    if(!settings(read(root,file),c,state.version==='1.1.2').found)throw Error('压缩提示缺失 '+file)
  }
}
