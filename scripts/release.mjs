import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import AdmZip from '../vendor/adm-zip/adm-zip.js'
import {pkg,build,readLock,digest,validPath} from './bundle.mjs'
import {json,safe,read} from './transaction.mjs'

export const wbPath='adapters/workbuddy/devbotflow.zip'
const entry='adapters/workbuddy/devbotflow/'
const roots=['README.md','CHANGELOG.md','NOTICE.md','package.json','sources.lock','skills','adapters','scripts','upstream','patches','vendor']
// 源码 docs 还存有原始实验、设计、迁移及验收记录，只分发明确列出的读者资料。
const publicFiles=[
  'INSTALL.md','assets/devbotflow.png','docs/research/README.md',
  'docs/guides/01-设计思想.md','docs/guides/02-开发流程与案例.md','docs/guides/03-角色与分工.md',
  'docs/guides/04-跨客户端协作.md','docs/guides/05-模型选择与配置.md',
  'docs/maintenance/上游更新与补丁.md','docs/maintenance/升级诊断与恢复.md'
]
const publicRoots=[...new Set(publicFiles.map(key=>key.split('/')[0]))]
function zip(map,prefix){
  const z=new AdmZip()
  for(const key of [...map.keys()].sort()){
    const {data,executable}=map.get(key)
    const file=z.addFile(prefix+key,data,'',executable?0o755:0o644)
    file.header.time=new Date(2000,0,1,0,0,0)
  }
  return z.toBuffer()
}
function manifest(files){
  const {version}=JSON.parse(files.get('package.json').data)
  if(!/^\d+\.\d+\.\d+$/.test(version)) throw Error('发行版本须为三段整数')
  return json({schemaVersion:1,version,entryProtocol:1,files:[...files.keys()].sort().map(key=>{
    const {data,executable}=files.get(key)
    return {path:key,sha256:digest(data),executable}
  })})
}

// 只从可发行的目录收集文件，源码树的工作记录不参与安装。
export function inventory(){
  const installed=read(pkg,'manifest.json')
  const files=new Map()
  function add(key){
    if(path.posix.basename(key)==='.DS_Store')return
    if(!validPath(key)||/(?:^|\/)(?:\.env(?:\..*)?|\.git|.*\.(?:pem|key|log|tmp))$/.test(key)) throw Error('不可发行路径 '+key)
    if(publicRoots.includes(key.split('/')[0])&&!publicFiles.some(p=>p===key||p.startsWith(key+'/')))
      throw Error('发行清单外的文件 '+key)
    const file=safe(pkg,key),stat=fs.lstatSync(file)
    if(stat.isDirectory()){
      for(const name of fs.readdirSync(file).sort()) add(key+'/'+name)
    } else {
      if(!stat.isFile()) throw Error('包内不能含链接 '+key)
      // Windows 的 stat 不报告 POSIX 执行位，跨平台发行时按 npm 入口还原该属性。
      const executable=!!(stat.mode&0o111)||process.platform==='win32'&&key==='scripts/devbotflow.mjs'
      files.set(key,{data:fs.readFileSync(file),executable})
    }
  }
  for(const key of roots) add(key)
  // 解压后遍历整个公开目录，清单校验也能发现多出的文件。
  for(const key of installed?publicRoots:publicFiles) add(key)
  for(const key of publicFiles) if(!files.has(key)) throw Error('发行清单缺少文件 '+key)
  if(!installed){
    if(!fs.existsSync(path.join(pkg,'tests','release.test.mjs'))) throw Error('发行物缺少 manifest.json 清单')
    const wb=new Map([...files].filter(([k])=>k.startsWith(entry)).map(([k,v])=>[k.slice(entry.length),v]))
    if(!wb.has('SKILL.md'))throw Error('缺少 WorkBuddy 入口')
    files.set(wbPath,{data:zip(wb,'devbotflow/'),executable:false})
  } else {
    for(const file of fs.readdirSync(pkg)) if(![...roots,...publicRoots,'manifest.json','.DS_Store'].includes(file))
      throw Error('发行清单外的文件 '+file)
  }
  const data=manifest(files)
  if(installed&&!data.equals(installed))throw Error('发行清单与文件摘要或执行权限不符，请恢复原版')
  const {version}=JSON.parse(data)
  return {files,data,version,manifestSha256:digest(data),released:!!installed}
}
export function makeRelease(){
  const {files,data,version,released}=inventory()
  if(released) throw Error('请在独立源码仓构建发行物')
  build(readLock())
  files.set('manifest.json',{data,executable:false})
  return {version,archive:zip(files,'devbotflow/'),workbuddy:files.get(wbPath).data}
}

// 校验所有名字、重复条目、类型、清单后才创建新根目录。
export function unpack(archive,directory){
  const dir=path.resolve(directory)
  if(!fs.lstatSync(dir).isDirectory()) throw Error('解压目标须为真实目录')
  const files=new Map(),seen=new Set()
  for(const e of new AdmZip(archive).getEntries()){
    const key=e.entryName.slice('devbotflow/'.length)
    const unique=key.normalize().toLowerCase()
    if(!e.entryName.startsWith('devbotflow/')||!validPath(key)||seen.has(unique)||(e.attr>>>28)!==8) throw Error('无效发行条目 '+e.entryName)
    seen.add(unique)
    files.set(key,{data:e.getData(),executable:!!((e.attr>>>16)&0o111)})
  }
  const meta=files.get('manifest.json')
  files.delete('manifest.json')
  if(!meta||!manifest(files).equals(meta.data))throw Error('发行物摘要校验失败')
  const dest=path.join(dir,'devbotflow')
  fs.mkdirSync(dest)
  files.set('manifest.json',meta)
  try{
    for(const [key,{data,executable}] of files){
      const file=safe(dest,key)
      fs.mkdirSync(path.dirname(file),{recursive:true})
      fs.writeFileSync(file,data,{flag:'wx',mode:executable?0o755:0o644})
    }
  }catch(e){fs.rmSync(dest,{recursive:true,force:true});throw e}
  return dest
}

function release(){
  const args=process.argv.slice(2)
  if(args.length>1||args.some(a=>!['--apply','--dry-run'].includes(a))) throw Error('release.mjs [--dry-run|--apply]')
  const {archive,workbuddy,version}=makeRelease()
  const name='devbotflow-'+version+'.zip'
  const outputs=[[name,archive],[name+'.sha256',Buffer.from(digest(archive)+'  '+name+'\n')],['workbuddy-'+version+'/devbotflow.zip',workbuddy]]
  for(const [key,data] of outputs){
    const prev=read(pkg,'dist/'+key)
    if(prev&&!prev.equals(data)) throw Error('相同版本已有不同内容，先调整版本 '+key)
    console.log('dist/'+key,digest(data))
  }
  if(args.includes('--apply')){
    for(const [key,data] of outputs){
      const file=safe(pkg,'dist/'+key)
      if(fs.existsSync(file))continue
      fs.mkdirSync(path.dirname(file),{recursive:true})
      fs.writeFileSync(file,data,{flag:'wx'})
    }
  }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{release()}catch(e){console.error(e.message);process.exitCode=1}
}
