import fs from 'node:fs'
import path from 'node:path'
import {digest,temporary} from './bundle.mjs'
import {unpack} from './release.mjs'

const repo='caoguanjie/DevBotFlow'
const latest='https://api.github.com/repos/'+repo+'/releases/latest'
const zipName=/^devbotflow-(\d+\.\d+\.\d+)\.zip$/
const maxZip=64*1024*1024

// 下载源固定在维护仓，项目配置和清单不能指定要执行的代码。
async function download(url,limit) {
  const signal=AbortSignal.timeout(60000)
  for(let n=0;n<5;n++){
    const response=await fetch(url,{signal,redirect:'manual',headers:{'User-Agent':'devbotflow-cli'}})
    if([301,302,303,307,308].includes(response.status)){
      await response.body?.cancel()
      const next=new URL(response.headers.get('location'),url)
      if(next.protocol!=='https:'||next.username||next.password||next.port||
        !['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(next.hostname))
        throw Error('发行包重定向目标不受支持')
      url=next.href
      continue
    }
    if(!response.ok||!response.body){
      await response.body?.cancel()
      throw Error('无法读取 GitHub Release，HTTP '+response.status)
    }
    const chunks=[]
    let size=0
    for await(const chunk of response.body){
      size+=chunk.length
      if(size>limit)throw Error('发行文件过大')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }
  throw Error('发行包重定向次数过多')
}

async function online(){
  const info=JSON.parse(await download(latest,1024*1024))
  const version=/^v?(\d+\.\d+\.\d+)$/.exec(info.tag_name)?.[1]
  if(!version||info.draft||info.prerelease)throw Error('最新正式发行版的标签应为 v主版本.次版本.修订号')
  const name='devbotflow-'+version+'.zip'
  const base='https://github.com/'+repo+'/releases/download/'+info.tag_name+'/'
  for(const file of [name,name+'.sha256']){
    if(!info.assets?.some(asset=>asset.name===file))throw Error('GitHub Release 缺少 '+file)
  }
  const checksum=await download(base+name+'.sha256',1024)
  const archive=await download(base+name,maxZip)
  return {name,archive,checksum,source:base+name}
}

function offline(from) {
  let source=path.resolve(from)
  if(fs.lstatSync(source).isDirectory()){
    const names=fs.readdirSync(source).filter(n=>zipName.test(n))
    if(!names.length)throw Error('目录中没有 devbotflow-<版本>.zip')
    source=path.join(source,names.sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).at(-1))
  }
  const name=path.basename(source)
  if(!zipName.test(name))throw Error('请提供 devbotflow-<版本>.zip 或发行包目录')
  function load(file,limit){
    const stat=fs.lstatSync(file)
    if(!stat.isFile()||stat.size>limit)throw Error('发行文件无效 '+file)
    return fs.readFileSync(file)
  }
  const checksum=load(source+'.sha256',1024)
  return {name,source,checksum,archive:load(source,maxZip)}
}

// 同步使用临时目录，子进程退出后无论成败均清理。来源和包内版本必须一致。
export async function withRelease(from,run){
  const {name,archive,checksum,source}=from===undefined?await online().catch(error=>{
    throw Error(error.message+'。请核对 '+repo+' 的正式发行版，或用 --from 指定本地发行包')
  }):offline(from)
  const version=zipName.exec(name)[1]
  if(checksum.toString().trim()!==digest(archive)+'  '+name)throw Error('发行包 SHA-256 与配套摘要不一致 '+name)
  return temporary(tmp=>{
    const dir=unpack(archive,tmp)
    const manifest=fs.readFileSync(path.join(dir,'manifest.json'))
    if(JSON.parse(manifest).version!==version)throw Error('发行包版本与文件名不一致 '+name)
    console.log('发行来源',source)
    return run({dir,version,manifestSha256:digest(manifest),source})
  })
}
