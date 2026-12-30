import {isDeepStrictEqual} from 'node:util'
import {bytes,json,read} from './transaction.mjs'

// 将固定代码嵌入项目的命令，不从会话工作目录查找或加载可执行项目文件。
// 只使用 Node 内置模块，输入始终走 stdin。代码会折叠为一行，保留语句分号。
function devbotflowCompact(client){
  try {
    const fs=require('node:fs'),path=require('node:path');
    const event=JSON.parse(fs.readFileSync(0,'utf8'));
    const id=event.session_id;
    if(event.hook_event_name!=='SessionStart'||event.source!=='compact'||event.agent_id)return;
    if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(id)||/^(current|con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(id))return;
    if(!path.isAbsolute(event.cwd))return;
    let dir=fs.realpathSync(event.cwd);
    if(dir!==fs.realpathSync(process.cwd()))return;
    const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false});
    while(dir!==path.dirname(dir)){
      const home=path.join(dir,'.devbotflow');
      if(stat(home)){
        const lock=path.join(home,'devbotflow.lock.json');
        if(!stat(home).isDirectory()||!stat(lock)?.isFile())return;
        const state=JSON.parse(fs.readFileSync(lock,'utf8'));
        if(state.schemaVersion!==1||state.entryProtocol!==1||!state.configFields?.progressHooks?.includes(client))return;
        if(stat(path.join(home,'running.json'))||stat(path.join(dir,'.agents','.devbotflow','running.json')))return;
        const folder=path.join(home,id),file=path.join(folder,'progress.md');
        if(!stat(folder)?.isDirectory()||!stat(file)?.isFile())return;
        fs.accessSync(file,fs.constants.R_OK);
        const additionalContext='DevBotFlow 恢复。先完整读取项目根下的 .devbotflow/'+id+'/progress.md。按最新请求核对任务、授权、断点和在途操作，按需查阅阶段规则及实际证据，补齐遗漏后继续。';
        process.stdout.write(JSON.stringify({hookSpecificOutput:{hookEventName:'SessionStart',additionalContext}}));
        return;
      }
      if(stat(path.join(dir,'.git'))||stat(path.join(dir,'.agents','devbotflow.lock.json')))return;
      dir=path.dirname(dir);
    }
  }catch{}
}

const body=devbotflowCompact.toString().replace(/\s*\r?\n\s*/g,' ')
const files={codex:'.codex/hooks.json',claude:'.claude/settings.json'}
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)
function settings(raw,client){
  const file=files[client]
  const command=`node --input-type=commonjs -e "(${body})('${client}')"`
  const group={matcher:'compact',hooks:[{type:'command',command}]}
  const doc=raw===undefined?{}:JSON.parse(raw)
  if(!object(doc)||doc.hooks!==undefined&&!object(doc.hooks))throw Error('保留未知 Hook 配置 '+file)
  const hooks=doc.hooks??={}
  if(hooks.SessionStart===undefined)hooks.SessionStart=[]
  const list=hooks.SessionStart
  if(!Array.isArray(list)||list.some(g=>!object(g)||!Array.isArray(g.hooks)))throw Error('保留未知 SessionStart 配置 '+file)
  const matches=list.filter(g=>g.hooks.some(h=>h?.command?.includes('devbotflowCompact')))
  if(matches.length>1||matches.length&&!isDeepStrictEqual(matches[0],group))
    throw Error('DevBotFlow 压缩提示重复或已修改，请先核对 '+file)
  return {doc,list,group,found:matches.length===1}
}

export function planProgress(batch,state,enable){
  const clients=enable?state.clients.filter(c=>Object.hasOwn(files,c)):progressClients(state)
  if(enable&&!clients.length)throw Error('--progress-hooks 需要选择 codex 或 claude')
  for(const c of clients){
    const file=files[c],pending=batch.next.get(file)
    const raw=pending?bytes(pending):batch.read(file)
    if(c==='codex'&&batch.read('.codex/config.toml')?.includes('devbotflowCompact'))
      throw Error('请先核对 .codex/config.toml 中已有的 DevBotFlow 压缩提示')
    const {doc,list,group,found}=settings(raw,c)
    if(found)continue
    if(!enable)throw Error('已登记的压缩提示缺失，请核实后用 --progress-hooks 恢复 '+file)
    list.push(group)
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
    if(!settings(read(root,file),c).found)throw Error('压缩提示缺失 '+file)
  }
}
