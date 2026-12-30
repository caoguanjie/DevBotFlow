#!/usr/bin/env node
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import {parseArgs} from 'node:util'
import path from 'node:path'
import {pkg} from './bundle.mjs'
import {withRelease} from './channel.mjs'
import {clients,validateState,verifyActual} from './project.mjs'
import {assertIdle,projectLock,oldLockFile,read,rollback,targetRoot,uninstall} from './transaction.mjs'

const cliVersion=JSON.parse(read(pkg,'package.json')).version
const help=`DevBotFlow CLI ${cliVersion} · 默认只操作当前目录，另选工程用 --target <目录>

  devbotflow install [--client codex|claude|workbuddy]  安装或增选客户端，可重复 --client
  devbotflow update                                    升级到最新正式版，沿用已选客户端
  devbotflow version                                   查看 CLI 和工程版本
  devbotflow verify                                    按本地工程清单校验
  devbotflow uninstall                                 按完整本机快照撤销安装
  devbotflow rollback [--recover] --apply              回退上次变更或恢复中断操作

install、update、uninstall 默认写入，加 --dry-run 仅预演。rollback 默认仅预演。
install 和 update 可加 --progress-hooks 在项目内启用压缩恢复提示。
install 和 update 默认读取 GitHub Releases，也可用 --from <可信 ZIP 或目录> 离线运行。
模型冲突用 --prefer project 或 --prefer template 指定保留哪一方。`

function installed(root){
  const current=projectLock(key=>read(root,key))
  if(!current)return
  const former=current.key===oldLockFile
  const state=JSON.parse(current.data)
  validateState(state,former)
  return {state,former}
}

function runInstaller(command,root,v,old,{dir,version,manifestSha256,source}){
  if(old?.version===version&&old.manifestSha256!==manifestSha256)
    throw Error('同版本发行物内容不一致，请核对来源')
  if(old&&old.version.localeCompare(version,'en',{numeric:true})>0)
    throw Error('工程版本 '+old.version+' 高于发行版 '+version+'，不能降级')
  if(command==='install'&&old&&old.version!==version)
    throw Error('请先运行 devbotflow update，再增选客户端')
  const script=command==='update'?'upgrade':'install'
  const args=['scripts/'+script+'.mjs','--target',root,v['dry-run']?'--dry-run':'--apply']
  for(const name of v.client??[])args.push('--client',name)
  if(v['progress-hooks'])args.push('--progress-hooks')
  if(v.prefer)args.push('--prefer',v.prefer)
  // 使用目标版本配套的迁移与合并逻辑，CLI 不需要随每次工作流发布重新安装。
  const result=spawnSync(process.execPath,args,{cwd:dir,stdio:'inherit',windowsHide:true})
  if(result.error)throw result.error
  if(result.status!==0){process.exitCode=result.status??1;return}
  if(!v['dry-run'])console.log('工程工作流已就绪',version)
  if(old?.clients.includes('workbuddy')||v.client?.includes('workbuddy'))
    console.log('临时目录将清理。请从',source,'解压 devbotflow/adapters/workbuddy/devbotflow.zip，在桌面端导入。')
}

async function main([command,...args]){
  const [major,minor]=process.versions.node.split('.').map(Number)
  if(major<22||major===22&&minor<14)throw Error('需要 Node.js 22.14 或以上')
  if(!command||['help','-h','--help'].includes(command))return console.log(help)
  if(['-v','--version'].includes(command))return console.log(cliVersion)
  const flag={type:'boolean'},str={type:'string'}
  const write={apply:flag,'dry-run':flag}
  const release={...write,from:str,prefer:str,'progress-hooks':flag}
  const options={
    install:{...release,client:{...str,multiple:true}},
    update:release,version:{},verify:{},uninstall:write,rollback:{...write,recover:flag}
  }
  if(!Object.hasOwn(options,command))throw Error('未知命令，请运行 devbotflow --help')
  const {values:v}=parseArgs({args,options:{...options[command],target:str,help:{...flag,short:'h'}}})
  if(v.help)return console.log(help)
  if(v.apply&&v['dry-run'])throw Error('预演不能与应用同时使用')
  if(v.client?.some(c=>!clients.includes(c)))throw Error('支持的客户端 '+clients.join(', '))
  if(v.prefer!==undefined&&!['project','template'].includes(v.prefer))throw Error('--prefer 仅支持 project 或 template')
  if(v.from==='')throw Error('请指定可信发行包或目录')
  const root=targetRoot(v.target??process.cwd(),command==='version'?undefined:pkg)
  const home=os.homedir()
  if(command!=='version'&&home&&fs.existsSync(home)&&!path.relative(root,fs.realpathSync.native(home)))
    throw Error('不能把用户主目录作为工程，请进入项目目录或指定 --target')
  if(command==='rollback'){
    console.log('恢复工程',root)
    return rollback(root,v,()=>{
      const restored=installed(root)
      if(restored)verifyActual(root,restored.state,restored)
    })
  }
  if(command!=='version')assertIdle(root)
  const current=installed(root)
  const old=current?.state
  if(command==='version'){
    console.log('DevBotFlow CLI',cliVersion)
    console.log('工程',root,current?.former?'DevFlow':'DevBotFlow',old?.version??'未安装')
    if(old)console.log('客户端',old.clients.join(', ')||'公共')
    return
  }
  if(!old&&command!=='install')throw Error('当前目标未安装，请在工程根目录运行或先运行 devbotflow install')
  if(command==='verify'||command==='uninstall'){
    verifyActual(root,old,current)
    if(command==='verify')return console.log('工程清单校验通过',old.version)
    return uninstall(root,{apply:!v['dry-run']})
  }
  await withRelease(v.from,release=>runInstaller(command,root,v,old,release))
}

main(process.argv.slice(2)).catch(e=>{
  console.error('DevBotFlow',e.message)
  process.exitCode=1
})
