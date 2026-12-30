import fs from 'node:fs'
import path from 'node:path'
import {digest,pkg,getSources} from './bundle.mjs'
import {safe,read,lockFile} from './transaction.mjs'
import {roleDigest} from './model_config.mjs'

const known=JSON.parse(read(pkg,'adapters/codex/legacy.json'))
export const oldSkill='.codex/skills/astra-workflow'
export const local='.codex/astra-local'
export const explicit=Buffer.from('policy:\n  allow_implicit_invocation: false\n')
export const oldEntry=known.entry
const quick='# 快速模式\n# service_tier = "fast"\n'
export function knownRole(name,data){
  const plain=data.toString().replace(quick,'')
  return known.roles[name]===roleDigest(Buffer.from(plain)) ? (data.includes(quick)?quick:'') : null
}

// 只替换已知的目录索引，其他项目说明保持原排版。
const sharedTree=[
  ('├── '+lockFile).padEnd(39)+'# 已安装版本与受管范围',
  '├── .agents/                           # 共享研发流程与项目技能',
  '│   └── skills/                        # DevBotFlow、专业方法和项目扩展',
]
export function moveLockIndex(text){
  const eol=text.includes('\r\n')?'\r\n':'\n'
  const old=[sharedTree[1],'│   ├── devbotflow.lock.json           # 已安装版本与受管范围',sharedTree[2]]
  return text.replace(old.join(eol),sharedTree.join(eol))
}
export function migrateIndex(text){
  const old=[
    '│   ├── agents/                        # 子智能体角色与权限',
    '│   └── skills/astra-workflow/         # Codex 开发流程、方法原件和角色模板',
    '├── .agents/skills/                    # 项目共享 Skills',
  ]
  const eol=text.includes('\r\n')?'\r\n':'\n'
  return text.replace(old.join(eol),[
    '│   └── agents/                        # 子智能体角色与权限',
    ...sharedTree,
  ].join(eol))
}
function collect(batch,dir,out,validate){
  for(const name of fs.readdirSync(safe(batch.root,dir)).sort()){
    const key=dir+'/'+name
    const state=batch.get(key)
    if(state.kind==='dir') collect(batch,key,out,validate)
    else if(state.kind==='file')validate(key,batch.read(key))
    else throw Error('不跟随旧目录中的未知链接 '+key)
  }
  out.push(dir)
}
function checkTree(batch,dir,hashes,allowBackup=false){
  const dirs=[],files=[],missing=new Set(Object.keys(hashes))
  collect(batch,dir,dirs,(key,data)=>{
    const name=key.slice(dir.length+1)
    const backup=allowBackup&&/^backups\/\d{4}-[\dTZ-]+-[a-f0-9]{8}\.zip$/.test(name)&&data.subarray(0,2).toString()==='PK'
    if(!backup&&hashes[name]!==digest(data)) throw Error('保留旧目录中未识别或已修改的文件 '+key)
    missing.delete(name)
    files.push(key)
  })
  if(missing.size) throw Error('旧包缺少文件 '+dir+'/'+[...missing][0])
  return [...files,...dirs]
}
export function inspectLegacy(batch,migrate){
  const retire=[]
  let models
  for(const dir of [oldSkill,local]){
    const obj=batch.get(dir)
    if(!obj)continue
    if(obj.kind!=='dir') throw Error('旧入口为链接或未知实体，保留原件 '+dir)
    if(!migrate) throw Error('检测到旧安装，需核实后使用 --migrate-astra '+dir)
    if(dir===oldSkill) {
      retire.push(...checkTree(batch,dir,known.files))
      continue
    }
    const methods=batch.read(dir+'/methods.json'),raw=batch.read(dir+'/models.json')
    if(!methods||digest(methods)!==known.methods||!raw) throw Error('无法确认旧版方法或模型记录 '+dir)
    models=JSON.parse(raw)
    if(!raw.equals(Buffer.from(JSON.stringify(models,null,2)+'\n')))throw Error('请核对旧版模型记录格式和重复键 '+dir)
    retire.push(...checkTree(batch,dir,{...JSON.parse(methods),'methods.json':known.methods,
      'models.json':digest(raw),'.gitignore':digest('*\n')},true))
  }
  return {retire,models}
}

// 只移交来源、提交、路径和实际文件同时吻合的技能。第三方记录保持原样。
export function transfer(batch,sources,adopt){
  const allowed=new Set()
  const raw=batch.read('skills-lock.json')
  if(!raw)return allowed
  const obj=JSON.parse(raw)
  const records=obj.skills
  if(!records||typeof records!=='object'||Array.isArray(records))throw Error('无法核对 skills-lock.json')
  const changed=[]
  for(const [group,src] of Object.entries(sources)){
    const names=src.skills.filter(name=>Object.hasOwn(records,name))
    if(!names.length)continue
    if(!adopt)throw Error('skills-lock.json 中的同名方法需核实后移交 --adopt-upstream '+names.join(', '))
    const {files}=getSources(read(pkg,'upstream/'+group+'.zip'),group,src)
    for(const name of names){
      const r=records[name],prefix='skills/'+name+'/'
      if(r?.commit!==src.commit||r.skillPath!==prefix+'SKILL.md'||r.sourceType!=='github'||
         'https://github.com/'+r.source+'.git'!==src.url)throw Error('skills-lock.json 来源不明 '+name)
      for(const [key,data] of files){
        if(!key.startsWith(prefix))continue
        const target='.agents/'+key
        if(!batch.read(target)?.equals(data)) throw Error('上游原件被修改或缺失 '+target)
        allowed.add(target)
      }
      const yaml='.agents/'+prefix+'agents/openai.yaml'
      if(batch.read(yaml)?.equals(explicit))allowed.add(yaml)
      changed.push(name)
      delete records[name]
    }
  }
  if(changed.length){
    // 原锁可能另有用户记录。按原文删掉移交项，重新解析并验证其余内容。
    let text=raw.toString()
    for(const name of changed){
      const re=new RegExp('^([ \\t]*)"'+name+'"[ \\t]*:[ \\t]*\\{[^{}]*?\\},?[ \\t]*\\r?\\n','m')
      if(!re.test(text))throw Error('技能锁格式不支持安全局部移交 '+name)
      text=text.replace(re,'')
    }
    text=text.replace(/,(\s*\})/g,'$1')
    if(JSON.stringify(JSON.parse(text))!==JSON.stringify(obj))throw Error('技能锁含重复或非标准记录')
    batch.put('skills-lock.json',text)
  }
  return allowed
}

export function pluginCheck(batch,disable){
  const key='.claude/settings.json'
  const raw=batch.read(key)
  if(!raw)return
  const settings=JSON.parse(raw)
  for(const [id,value] of Object.entries(settings.enabledPlugins??{})){
    if(value!==true||! /^(?:ponytail|superpowers|devflow|devbotflow)@/.test(id))continue
    if(!disable||id!=='ponytail@ponytail'||settings.extraKnownMarketplaces?.ponytail?.source?.repo!=='DietrichGebert/ponytail'){
      throw Error('已启用同名项目插件 '+key+' '+id+'，请核对入口')
    }
    const updated=raw.toString().replace(/("ponytail@ponytail"\s*:\s*)true/,'$1false')
    settings.enabledPlugins[id]=false
    if(JSON.stringify(JSON.parse(updated))!==JSON.stringify(settings)) throw Error('项目插件字段已自定义 '+key)
    batch.put(key,updated)
    console.log('将关闭项目内重复的 ponytail@ponytail 开关，保留插件和其他设置')
  }
}
