import path from 'node:path'
import fs from 'node:fs'
import {pkg,digest,asPosix} from './bundle.mjs'
import {knownRole,migrateIndex,moveLockIndex,oldEntry} from './legacy.mjs'
import {codexTemplates,planModels,roleDigest} from './model_config.mjs'
import {safe,lockFile,previousLockFile,oldLockFile} from './transaction.mjs'
import toml from '../vendor/smol-toml/index.cjs'

const assets=path.join(pkg,'adapters/codex')
const title='研发、调试、审查与验收按本工程的 `.agents/skills/devbotflow/SKILL.md` 组织。先读适用的项目要求，按用户授权确定本次交付范围。仅在当前阶段需要时读取对应方法。'
const live=code=>{
  let fence=''
  return code.split(/(?<=\n)/).map(line=>{
    const start=/^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    const hide=fence||start
    if(start&&!fence)fence=start
    else if(start&&start[0]===fence[0]&&start.length>=fence.length)fence=''
    return hide?line.replace(/[^\r\n]/g,' '):line
  }).join('')
}
function section(text,tag,key){
  const body=live(text)
  const start='<!-- '+tag+':start -->',end='<!-- '+tag+':end -->'
  const markers=[...body.matchAll(new RegExp('^[\\t ]*(<!-- '+tag+':(?:start|end) -->)[\\t ]*\\r?$','gm'))]
  if(!markers.length)return
  if(markers.length!==2||markers[0][1]!==start||markers[1][1]!==end)
    throw Error('受管段不成对或重复 '+key+' '+tag)
  const offset=m=>m.index+m[0].indexOf(m[1])
  return text.slice(offset(markers[0]),offset(markers[1])+end.length)
}
export function entry(batch,key,previous,migrate=false,rename=false,moveLock=false) {
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
  let text=decoder.decode(batch.read(key)),eol=text.includes('\r\n')?'\r\n':'\n'
  const original=text
  const claude=key==='CLAUDE.md'
  const block=['<!-- devbotflow:start -->',claude?'@AGENTS.md':title,'<!-- devbotflow:end -->'].join(eol)
  const old=section(text,'astra-workflow',key)
  const former=section(text,'devflow',key)
  let current=section(text,'devbotflow',key)
  if(rename){
    if(current||old)throw Error('新旧受管段落冲突 '+key)
    if(previous?.owner==='devflow'){
      if(!former||digest(former)!==previous.sha256)throw Error('旧受管段落被修改或移除 '+key)
      text=text.replace(former,block)
      current=block
    } else if(former)throw Error('旧受管段落归属不明 '+key)
    text=text.replaceAll('.agents/skills/devflow/','.agents/skills/devbotflow/')
      .replaceAll(oldLockFile,lockFile)
      .replace(/^([│ \t]+├── )devflow\.lock\.json {14}(?=# 已安装版本与受管范围)/gm,'$1devbotflow.lock.json           ')
      .replace(/^([│ \t]+└── skills\/\s+# )DevFlow(?=、专业方法和项目扩展)/gm,'$1DevBotFlow')
  } else if(former)throw Error('发现旧版受管入口，请核对清单后升级 '+key)
  if(moveLock||rename){
    // 只改本工程清单的独立路径，不改代码示例、其他工程路径或同名前缀文件。
    const active=live(text)
    text=moveLockIndex(text.replaceAll(previousLockFile,(match,start)=>{
      if(!active.startsWith(match,start)||/[\w./\\-]/.test(text[start-1]??'')||
        /[\w./\\-]/.test(text[start+match.length]??''))return match
      return lockFile
    }))
  }
  if(old){
    if(!migrate||current||digest(old.replaceAll('\r\n','\n'))!==oldEntry) throw Error('请核对旧入口或手改段落 '+key)
    text=migrateIndex(text.replace(old,block))
    current=block
  }
  const external=live(current?text.replace(current,''):text).replace(/<!--[\s\S]*?(?:-->|$)/g,'')
  if(/astra-workflow|\.codex\/astra-local/i.test(external))throw Error('请核对手工维护的旧调度入口 '+key)
  const hasManual=claude?/^[\t ]*@(?:\.\/)?AGENTS\.md[\t ]*$/m.test(external):external.includes('.agents/skills/devbotflow/SKILL.md')
  if(current&&hasManual)throw Error('受管入口与项目入口重复 '+key)
  if(previous?.owner==='project'&&!hasManual)throw Error('项目自管入口缺失 '+key)
  if(previous?.owner==='devbotflow'&&(!current||digest(current)!==previous.sha256))throw Error('受管段落被修改或移除 '+key)
  if(hasManual){
    if(text!==original)batch.put(key,text)
    return {owner:'project'}
  }
  if(current){
    if(!old&&!previous&&current!==block)throw Error('未知的受管段落 '+key)
    text=text.replace(current,block)
  } else text+=(text&&!text.endsWith('\n')?eol:'')+(text?eol:'')+block+eol
  batch.put(key,text)
  return {owner:'devbotflow',sha256:digest(block)}
}

function checkExtraRoles(batch,client,names){
  const folder='.'+client+'/agents'
  if(!batch.get(folder))return
  if(batch.get(folder).kind!=='dir') throw Error('角色目录不是实体 '+folder)
  const ext=client==='codex'?'.toml':'.md'
  for(const file of fs.readdirSync(safe(batch.root,folder))){
    if(!file.endsWith(ext)||names.includes(file))continue
    const key=folder+'/'+file
    const data=batch.read(key).toString()
    const name=client==='codex'?toml.parse(data).name:data.match(/^name:\s*['"]?([a-zA-Z\d_-]+)/m)?.[1]
    if(names.includes(name+ext)) throw Error('同名自定义角色 '+key+' '+name)
  }
}
export function nativeNames(batch,client) {
  const list=fs.readdirSync(path.join(pkg,'adapters',client,'agents')).filter(n=>n.endsWith(client==='codex'?'.toml':'.md')).sort()
  if(list.length!==6) throw Error('角色模板不完整 '+client)
  checkExtraRoles(batch,client,list)
  return list
}

// 模型字段由三方比较处理。其余正文只接受已知旧模板或上次受管的版本。
export function codex(batch,config,opts,legacy){
  const roles=nativeNames(batch,'codex')
  const old=config.codexRoles
  const comments={}
  for(const name of roles){
    const key='.codex/agents/'+name,actual=batch.read(key)
    if(!actual){
      if(opts.modelsOnly||old)throw Error('缺少受管角色，请核对后完整安装 '+key)
      continue
    }
    if(old){
      if(old[name]?.sha256!==roleDigest(actual))throw Error('角色权限或非模型配置有改动 '+key)
    } else {
      const note=opts.migrate?knownRole(name,actual):null
      if(note===null)throw Error('保留未登记的同名角色 '+key)
      comments[name]=note
    }
  }
  const templates=codexTemplates(assets)
  const readFile=file=>batch.read(asPosix(path.relative(batch.root,file)))
  const previous=config.models
  const {plan,fields}=planModels(templates,batch.root,{readFile,modelsOnly:opts.modelsOnly,validateOnly:opts.preserveModels,
    prefer:opts.preserveModels?'project':opts.prefer??(!previous&&!legacy?'project':undefined),previous,legacy})
  const configKey='.codex/config.toml'
  const rootConfig=plan.get(path.join(batch.root,configKey))??batch.read(configKey)
  if(!rootConfig)throw Error('项目 Codex 配置缺失')
  const currentNote='# 本项目由 DevBotFlow 按需加载共享方法，避免重复触发插件入口。'
  let updated=rootConfig
  if(opts.migrate)updated=updated.toString().replace('# 本项目由 astra-workflow 加载两套方法，避免重复触发插件入口。',currentNote)
  if(opts.rename)updated=updated.toString().replace('# 本项目由 DevFlow 按需加载共享方法，避免重复触发插件入口。',currentNote)
  batch.put(configKey,updated)
  if(!opts.preserveModels){
    config.models=fields
    config.modelTemplate={version:opts.releaseVersion,sha256:digest(JSON.stringify(fields))}
  }
  config.codexRoles={}
  for(const name of roles){
    const key='.codex/agents/'+name
    const template=templates.get('agents/'+name)
    const fingerprint=roleDigest(template)
    const current=plan.get(path.join(batch.root,key))??batch.read(key)
    let data=current
    if(!opts.modelsOnly&&(!old||old[name].template!==fingerprint)){
      const parsed=toml.parse(current.toString())
      const note=comments[name]??(current.includes('# service_tier = "fast"')?'# 快速模式\n# service_tier = "fast"\n':'')
      const text=template.toString().replace(/^(model|model_reasoning_effort) = .*$/gm,
        (_,k)=>Object.hasOwn(parsed,k)?k+' = '+JSON.stringify(parsed[k]):'')
      data=Buffer.from(text.replace('developer_instructions =',note+'developer_instructions ='))
    }
    batch.put(key,data)
    config.codexRoles[name]={sha256:roleDigest(data),template:opts.modelsOnly?old[name].template:fingerprint}
  }
}
