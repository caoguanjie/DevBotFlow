// Read Git archives as data. No archive script or plugin hook runs during installation.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {isDeepStrictEqual} from 'node:util'
import AdmZip from '../vendor/adm-zip/adm-zip.js'
import {findTool} from './windows.mjs'

export const pkg = path.resolve(import.meta.dirname, '..')
export const lockPath = path.join(pkg, 'sources.lock')
export const names = ['superpowers', 'ponytail']
export const digest = data => createHash('sha256').update(data).digest('hex')
export const same = (a,b) => path.relative(a,b) === ''
export const asPosix = p => p.split(path.sep).join('/')
export const commitPattern = /^[0-9a-f]{40}$/
export const digestPattern = /^[0-9a-f]{64}$/
export const versionPattern = /^\d+\.\d+\.\d+(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?$/i
const skillPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const patchPattern = /^\d{3}-[a-z0-9-]+\.patch$/
const archiveKey = name => name.normalize().toLowerCase()

export function validPath(name) {
  // Use the same portable subset in Git archives and the generated-file manifest.
  return typeof name === 'string' && name.split('/').every(part => part &&
    !/[\\:*?"<>|\x00-\x1f]|[. ]$/.test(part) &&
    !/^(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³]|conin\$|conout\$|\.git) *(?:\.|$)/i.test(part))
}

export function readLock(read = fs.readFileSync) {
  const lock = JSON.parse(read(lockPath))
  if (!lock || !isDeepStrictEqual(Object.keys(lock).sort(), [...names].sort())) throw Error('来源清单不完整')
  for (const name of names) {
    const src = lock[name]
    if (!src || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\.git$/.test(src.url) ||
        !commitPattern.test(src.commit) || !versionPattern.test(src.version) || !digestPattern.test(src.sha256) ||
        !Array.isArray(src.skills) || !src.skills.length || !src.skills.every(s => skillPattern.test(s)) ||
        !isDeepStrictEqual(src.skills, [...new Set(src.skills)].sort())) {
      throw Error('来源版本、摘要或方法清单无效 ' + name)
    }
  }
  const patches = lock.superpowers.patches
  if (!patches || !Object.entries(patches).every(([name, sha256]) => patchPattern.test(name) && digestPattern.test(sha256))) {
    throw Error('流程补丁清单无效')
  }
  return lock
}

export function getSources(data, name, expected) {
  if (expected && digest(data) !== expected.sha256) throw Error(name + ' 原件校验失败')
  const z = new AdmZip(data)
  const commit = z.getZipComment()
  if (!commitPattern.test(commit)) throw Error('缺少上游 Git 提交号')
  const files = new Map(), modes = new Set(), seen = new Map()
  const metadata = '.codex-plugin/plugin.json'
  for (const entry of z.getEntries()) {
    const file = entry.isDirectory ? entry.entryName.slice(0, -1) : entry.entryName
    const entryType = entry.attr >>> 28
    if (entryType && entryType !== (entry.isDirectory ? 4 : 8)) throw Error('上游路径类型无效 ' + file)
    if ((entry.isDirectory && !entry.entryName.endsWith('/')) || !validPath(file) || !(file.startsWith('skills/') || (entry.isDirectory
      ? file === 'skills' || file === '.codex-plugin'
      : file === 'LICENSE' || file === metadata))) throw Error('来源中有意外路径 ' + file)

    // Check implicit directories too, including case and Unicode aliases.
    let parent = file
    let isDirectory = entry.isDirectory
    while (parent !== '.') {
      const key = archiveKey(parent)
      const prior = seen.get(key)
      if (prior && (prior.file !== parent || !prior.isDirectory || !isDirectory ||
          (prior.explicit && parent === file))) throw Error('来源路径冲突 ' + file)
      seen.set(key, {file:parent, isDirectory, explicit:parent === file || prior?.explicit})
      parent = path.posix.dirname(parent)
      isDirectory = true
    }
    if (entry.isDirectory) continue
    files.set(file, entry.getData())
    if ((entry.attr >>> 16) & 0o111) modes.add(file)
  }
  if (!files.has(metadata)) throw Error('缺少上游版本元数据 ' + name)
  const meta = JSON.parse(files.get(metadata))
  files.delete(metadata)
  modes.delete(metadata)
  if (!meta || meta.name !== name || !files.get('LICENSE')?.length || !versionPattern.test(meta.version)) {
    throw Error('许可或来源版本不符 ' + name)
  }
  const skills = [...files.keys()].filter(k => /^skills\/[^/]+\/SKILL\.md$/.test(k)).map(k=>k.split('/')[1]).sort()
  for (const skill of skills) {
    const content = files.get('skills/'+skill+'/SKILL.md').toString().replaceAll('\r\n','\n')
    const frontmatter = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(content)?.[1]
    if (!skillPattern.test(skill) || !frontmatter?.split('\n').includes('name: '+skill)) {
      throw Error('方法与目录不一致 ' + skill)
    }
  }
  if (!skills.length) throw Error('缺少方法原件 ' + name)
  const known = new Set(skills)
  for (const file of files.keys()) {
    const parts = file.split('/')
    if (parts.length > 2 && !known.has(parts[1])) throw Error('资源缺少所属方法 ' + file)
  }
  const info = {commit, version:meta.version, sha256:digest(data), skills}
  if (expected && Object.keys(info).some(k=>!isDeepStrictEqual(expected[k],info[k]))) {
    throw Error(name+' 版本或清单不一致')
  }
  return {files,modes,info}
}

export function git(cwd, args, {input,network=false} = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k)))
  env.GIT_NO_LAZY_FETCH = '1'
  env.GIT_CEILING_DIRECTORIES = path.dirname(cwd)
  env.GIT_CONFIG_NOSYSTEM = '1'
  env.GIT_CONFIG_GLOBAL = os.devNull
  env.GIT_ATTR_NOSYSTEM = '1'
  env.GIT_TERMINAL_PROMPT = '0'
  env.GIT_ALLOW_PROTOCOL = network ? 'https' : ''
  const result = spawnSync(findTool('git'), ['--no-optional-locks','-c','core.autocrlf=false', ...args],
    {cwd,env,input,windowsHide:true,timeout:120000,maxBuffer:64*1024*1024})
  if (result.error) throw result.error
  if (result.status !== 0) throw Error(result.stderr?.toString().trim() || 'Git 执行失败')
  return result.stdout
}

export function temporary(fn) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'devbotflow-')))
  try { return fn(dir) }
  finally { fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}) }
}

function applyPatches(files, locked, read) {
  const dir = path.join(pkg,'patches/superpowers')
  const patches = fs.readdirSync(dir).filter(n=>n.endsWith('.patch')).sort()
  if (!patches.length || !isDeepStrictEqual(patches,Object.keys(locked))) throw Error('流程补丁清单或顺序不符')
  temporary(tmp => {
    for (const [file, data] of files) {
      const out = path.join(tmp,file)
      fs.mkdirSync(path.dirname(out),{recursive:true})
      fs.writeFileSync(out,data,{flag:'wx'})
    }
    for (const name of patches) {
      const data = read(path.join(dir,name))
      if (digest(data) !== locked[name]) throw Error('补丁清单摘要不符 '+name)
      try {
        const summary = git(tmp,['apply','--summary','-'],{input:data})
        if (summary.length) throw Error('补丁不得增删、重命名或改变执行位')
        git(tmp,['apply','--whitespace=nowarn','-'],{input:data})
      }
      catch (error) { throw Error('补丁冲突 '+name+'，保留当前版本。'+error.message) }
    }
    const found = new Set()
    for (const file of fs.readdirSync(tmp,{recursive:true})) {
      const dest = path.join(tmp,file)
      const stat = fs.lstatSync(dest)
      if (stat.isDirectory()) continue
      const key = asPosix(file)
      if (!stat.isFile() || !files.has(key)) throw Error('补丁不得新增文件或链接 '+key)
      const edited = fs.readFileSync(dest)
      if (!key.endsWith('.md') && key !== 'skills/brainstorming/scripts/server.cjs' && !files.get(key).equals(edited)) {
        throw Error('补丁越过约定的文件范围 '+key)
      }
      files.set(key, edited)
      found.add(key)
    }
    if (found.size !== files.size) throw Error('补丁不得删除上游文件')
  })
}

function addSharedResources(files, version) {
  const resources = {
    'skills/brainstorming/upstream.json': {version},
    'skills/writing-skills/package.json': {type:'module', private:true},
  }
  const upstreamKeys = new Set([...files.keys()].map(archiveKey))
  for (const [file, value] of Object.entries(resources)) {
    if (upstreamKeys.has(archiveKey(file))) throw Error('共享布局资源与上游冲突 '+file)
    files.set(file, Buffer.from(JSON.stringify(value, null, 2)+'\n'))
  }
}

function validateResources(files, modes) {
  const requiredScripts = [
    'brainstorming/scripts/start-server.sh', 'brainstorming/scripts/stop-server.sh',
    'executing-plans/scripts/task-done', 'executing-plans/scripts/task-start',
    'subagent-driven-development/scripts/review-package', 'subagent-driven-development/scripts/sdd-repo',
    'subagent-driven-development/scripts/sdd-workspace', 'subagent-driven-development/scripts/task-brief',
    'systematic-debugging/find-polluter.sh', 'writing-skills/render-graphs.js',
  ]
  const requiredFiles = [
    ...requiredScripts, 'brainstorming/scripts/server.cjs', 'brainstorming/scripts/frame-template.html',
    'brainstorming/scripts/helper.js', 'brainstorming/builder-check-prompt.md',
    'brainstorming/visual-companion.md', 'requesting-code-review/code-reviewer.md',
  ]
  for (const file of requiredFiles) {
    if (!files.get('superpowers/skills/'+file)?.length) throw Error('缺少方法资源 '+file)
  }
  for (const file of requiredScripts) {
    if (!modes.has('superpowers/skills/'+file)) throw Error('缺少方法执行位 '+file)
  }
}

function validateSharedLinks(files) {
  for (const [file, bytes] of files) {
    if (!file.endsWith('.md')) continue
    let fence
    for (const line of bytes.toString().split(/\r?\n/)) {
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
      if (marker && !fence) { fence = marker[1]; continue }
      if (marker && marker[1].startsWith(fence) && !marker[2].trim()) { fence = undefined; continue }
      if (fence) continue
      for (const [, raw] of line.matchAll(/\]\(([^\s)]+)\)/g)) {
        const link = raw.split('#', 1)[0]
        if (!link || /^(?:[a-z][\w+.-]*:|\/)/i.test(link)) continue
        const target = path.posix.join(path.posix.dirname(file), decodeURIComponent(link))
        if (!files.has(target) && ![...files.keys()].some(key => key.startsWith(target.replace(/\/$/,'')+'/'))) {
          throw Error('缺少共享方法引用 '+file+' → '+link)
        }
      }
    }
  }
}

export function build(lock, overrides = {}, read = fs.readFileSync) {
  const files = new Map(), modes = new Set(), shared = new Map(), skills = new Set()
  for (const name of names) {
    if (!lock?.[name]) throw Error('缺少锁定来源 '+name)
    const data = overrides[name] ?? read(path.join(pkg,'upstream',name+'.zip'))
    const source = getSources(data,name,lock[name])
    for (const skill of source.info.skills) {
      if (skills.has(skill) || skill === 'devbotflow') throw Error('共享方法同名冲突 '+skill)
      skills.add(skill)
    }
    if (name === 'superpowers') {
      applyPatches(source.files,lock[name].patches,read)
      addSharedResources(source.files, source.info.version)
    }
    for (const [key, bytes] of source.files) {
      files.set(name+'/'+key,bytes)
      if (/^skills\/[^/]+\//.test(key)) shared.set(key,bytes)
    }
    for (const key of source.modes) modes.add(name+'/'+key)
  }
  validateResources(files, modes)
  validateSharedLinks(shared)
  return {files,modes}
}
