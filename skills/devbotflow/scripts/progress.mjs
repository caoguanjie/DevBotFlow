import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'

// 同一段代码也内嵌到只读 Hook。只有确实没有记录才返回空，异常路径不能退到其他会话。
export function progressFile(fs,path,root,id,client){
  const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false});
  const home=path.join(root,'.devbotflow'),lock=path.join(home,'devbotflow.lock.json');
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(id)||/^(current|con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(id))
    throw Error('主会话 ID 无效');
  if(!stat(home)?.isDirectory()||!stat(lock)?.isFile()||stat(path.join(home,'running.json'))||
    stat(path.join(root,'.agents','.devbotflow','running.json'))||stat(path.join(root,'.agents','devbotflow.lock.json')))
    throw Error('请先确认工程根和安装状态');
  const state=JSON.parse(fs.readFileSync(lock,'utf8'));
  if(state.schemaVersion!==1||state.entryProtocol!==1||client&&
    !(Array.isArray(state.configFields?.progressHooks)&&state.configFields.progressHooks.includes(client)))
    throw Error('工程清单或恢复配置不匹配');
  const folder=path.join(home,id),file=path.join(folder,'progress.md');
  const dir=stat(folder);
  if(!dir)return null;
  if(!dir.isDirectory())throw Error('会话目录异常');
  const record=stat(file);
  if(!record)return null;
  if(!record.isFile()||record.nlink!==1)throw Error('进度文件异常');
  fs.accessSync(file,fs.constants.R_OK);
  return file;
}

// 只替换已核实完成的一段。其他段落逐字保留，不根据最近修改时间或段落顺序选任务。
export function completed(text,title,summary){
  if(!title?.trim()||!summary?.trim()||/[\r\n]/.test(title+summary))
    throw Error('请提供原任务名和一行完成结论及证据')
  // 模板只含普通标题。遇到代码围栏，不能把示例中的标题当成待改任务。
  if(/^ {0,3}(?:`{3,}|~{3,})/m.test(text))throw Error('进度含代码围栏，请手动核实原段')
  const lines=[...text.matchAll(/^ {0,3}(#{1,2})[ \t]+(.+?)\r?$/gm)]
  const matches=lines.filter(([,level,heading])=>level==='##'&&heading.replace(/（[^（）]+）$/u,'')===title)
  if(matches.length!==1)throw Error('任务缺失或同名，请按来源核实原段')
  const [item]=matches
  const end=lines[lines.indexOf(item)+1]?.index??text.length
  const nl=text.includes('\r\n')?'\r\n':'\n'
  const section='## '+title+'（已完成）'+nl+'- 已核　'+summary.trim()+nl+(end<text.length?nl:'')
  const old=text.slice(item.index,end)
  if(old===section)return text
  if(!['（当前）','（暂停）'].includes(item[2].slice(title.length)))
    throw Error('原段状态已变化，请核对后再收尾')
  return text.slice(0,item.index)+section+text.slice(end)
}

function finish(id,title,summary){
  const root=fs.realpathSync(process.cwd())
  const file=progressFile(fs,path,root,id)
  if(!file)throw Error('当前会话没有进度记录')
  if(file===process.env.DEVBOTFLOW_HANDOFF)throw Error('交接来源只读，请在接手会话收尾')
  const before=fs.readFileSync(file,'utf8')
  const next=completed(before,title,summary)
  if(next===before)return
  const temp=path.join(path.dirname(file),randomUUID()+'.tmp')
  fs.writeFileSync(temp,next,{flag:'wx',mode:0o600})
  try{
    if(progressFile(fs,path,root,id)!==file||fs.readFileSync(file,'utf8')!==before)
      throw Error('进度已变化，保留原件，请重新核对')
    fs.renameSync(temp,file)
    if(fs.readFileSync(file,'utf8')!==next)throw Error('收尾回读不一致，请核对当前进度')
  }finally{fs.rmSync(temp,{force:true})}
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    if(process.argv[2]!=='finish'||process.argv.length!==6)throw Error('finish <主会话 ID> <原任务名> <结论和证据>')
    finish(...process.argv.slice(3))
  }catch(error){console.error(error.message);process.exitCode=1}
}
