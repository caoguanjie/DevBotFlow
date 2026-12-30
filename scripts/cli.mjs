import {parseArgs} from 'node:util'
import {spawnSync} from 'node:child_process'
import {pkg} from './bundle.mjs'
import {findTool,systemTool} from './windows.mjs'
import {targetRoot,rollback,read,projectLock,oldLockFile} from './transaction.mjs'
import {clients,prepare,verifyActual} from './project.mjs'

function options(command) {
  const flag={type:'boolean'},str={type:'string'}
  const common={target:str,help:flag}
  const write={apply:flag,'dry-run':flag}
  const setup={...write,'progress-hooks':flag}
  const client={client:{type:'string',multiple:true}}
  const opts={
    install:{...setup,...client,prefer:str,'models-only':flag,'migrate-astra':flag,'adopt-upstream':flag,'disable-project-ponytail':flag},
    upgrade:{...setup,prefer:str},
    rollback:{...write,recover:flag},
    verify:{...client,entries:flag}
  }
  const {values:v}=parseArgs({options:{...common,...opts[command]}})
  if(v.help){
    console.log('node scripts/'+command+'.mjs --target <工程路径>',Object.keys(opts[command]).map(o=>'[--'+o+']').join(' '))
    return
  }
  const selected=v.client??[]
  if(selected.some(c=>!clients.includes(c)))throw Error('支持的客户端 '+clients.join(', '))
  if(v.apply&&v['dry-run'])throw Error('预演不能与应用同时使用')
  if(v['models-only']&&(v['progress-hooks']||selected.length!==1||selected[0]!=='codex'||v['migrate-astra']||v['adopt-upstream']||v['disable-project-ponytail']))
    throw Error('模型同步请只指定 --client codex --models-only')
  if(v['migrate-astra']&&!selected.includes('codex')) throw Error('旧版迁移必须显式选择 --client codex')
  if(v['disable-project-ponytail']&&(!v['migrate-astra']||!selected.includes('claude')))throw Error('仅旧版迁移可显式关闭重复的 Claude 项目插件')
  if(v.entries&&!selected.includes('codex'))throw Error('--entries 仅用于 --client codex')
  return {progressHooks:v['progress-hooks'],root:targetRoot(v.target,pkg),clients:selected,apply:v.apply,recover:v.recover,entries:v.entries,
    prefer:v.prefer,modelsOnly:v['models-only'],migrate:v['migrate-astra'],adopt:v['adopt-upstream'],disablePlugin:v['disable-project-ponytail']}
}

// 本机 CLI 诊断只输出入口计数，不复制提示词、项目内容和个人配置。
function diagnose(root,state){
  const exe=findTool('codex',true)
  const wrapper=exe.endsWith('.cmd')
  const cmd=wrapper?systemTool('cmd.exe'):exe
  const args=wrapper?['/d','/s','/c','""%DEVBOTFLOW_CODEX_CMD%" debug prompt-input devbotflow-entry-check"']:['debug','prompt-input','devbotflow-entry-check']
  const result=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024,
    windowsHide:true,windowsVerbatimArguments:wrapper,env:{...process.env,DEVBOTFLOW_CODEX_CMD:exe}})
  if(result.status!==0)throw Error('请核对本机 Codex CLI 是否支持 debug prompt-input')
  const raw=result.stdout
  if(!raw.includes('Available skills')||!raw.includes(': (file:')) throw Error('未识别 CLI 技能列表格式')
  const count=key=>raw.split('- '+key+': (file:').length-1
  const duplicates=[]
  for(const [group,src] of Object.entries(state.sources)){
    for(const name of src.skills)if(count(group+':'+name)||count(name))duplicates.push(name)
  }
  const oldEntries=count('astra-workflow')+count('devflow')
  console.log('Codex 新提示入口',count('devbotflow'),'旧入口',oldEntries,'额外方法入口',duplicates.join(', ')||'无')
  if(count('devbotflow')!==1||oldEntries||duplicates.length||!raw.includes('.agents/skills/devbotflow/SKILL.md'))
    throw Error('请核对项目入口、信任状态、同名插件和上级规则。未更改全局配置')
  console.log('仅验证入口发现，未调用模型')
}

export function main(command){
  try{
    const [major,minor]=process.versions.node.split('.').map(Number)
    if(major<22||major===22&&minor<14)throw Error('需要 Node.js 22.14 或以上')
    const opts=options(command)
    if(!opts)return
    const {root}=opts
    if(command==='rollback'){
      console.log('恢复工程',root)
      return rollback(root,opts,()=>{
        const restored=projectLock(key=>read(root,key))
        if(restored)verifyActual(root,JSON.parse(restored.data),{former:restored.key===oldLockFile})
      })
    }
    const {batch,state}=prepare(root,command,opts)
    if(command==='verify'){
      verifyActual(root,state)
      if(batch.entries().length){batch.show();throw Error('工程与发行物不一致')}
      console.log('静态校验通过',Object.keys(state.files).length,'个文件，',Object.keys(state.links).length,'个链接')
      if(opts.entries)diagnose(root,state)
    }else{
      batch.show()
      if(opts.apply)batch.apply(()=>verifyActual(root,state))
      else console.log('仅预演，未写入工程')
    }
  }catch(e){console.error('DevBotFlow',e.message);process.exitCode=1}
}
