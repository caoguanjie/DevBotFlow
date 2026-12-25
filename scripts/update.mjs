import fs from 'node:fs'
import path from 'node:path'
import {parseArgs, isDeepStrictEqual} from 'node:util'
import {
  build, commitPattern, digest, digestPattern, getSources, git, lockPath, names, pkg, readLock,
  same, temporary, versionPattern,
} from './bundle.mjs'
import {writeWindowsFile} from './windows.mjs'

const transaction = path.join(pkg, '.devbotflow-upstream-update')
const windows = process.platform === 'win32'

function checkPending() {
  if (fs.lstatSync(transaction, {throwIfNoEntry:false})) throw Error('有未完成的上游更新，请核对 '+transaction)
}

function checkSourceRepo() {
  if (fs.lstatSync(path.join(pkg, 'manifest.json'), {throwIfNoEntry:false})) {
    throw Error('请在 DevBotFlow 源码仓维护上游，发行目录仅用于使用工程')
  }
  const root = git(pkg, ['rev-parse', '--show-toplevel']).toString().trim()
  if (!same(fs.realpathSync.native(root), pkg)) throw Error('请在 DevBotFlow 源码仓根目录运行维护脚本')
  checkPending()
}

function candidate(source, ref, repo) {
  const pack = (cwd, revision) => {
    const commit = git(cwd, ['rev-parse','--verify','--end-of-options',revision+'^{commit}']).toString().trim()
    return git(cwd, ['archive','--format=zip',commit,'--','LICENSE','skills','.codex-plugin/plugin.json'])
  }
  if (repo !== undefined) {
    if (!repo.trim()) throw Error('请指定本地 Git 仓库')
    return pack(fs.realpathSync.native(repo), ref)
  }
  return temporary(dir => {
    git(dir, ['init','-q','--bare','--template=','--object-format=sha1'])
    const actual = git(dir, ['rev-parse','--absolute-git-dir']).toString().trim()
    if (!same(fs.realpathSync.native(actual), dir)) throw Error('临时仓库路径不符')
    git(dir, ['fetch','-q','--depth=1','--no-tags','--',source.url,ref], {network:true})
    return pack(dir, 'FETCH_HEAD')
  })
}

function snapshot(file) {
  const parent = path.dirname(file)
  const relative = path.relative(pkg,file)
  if (path.isAbsolute(relative) || relative.split(path.sep)[0] === '..' ||
      !same(fs.realpathSync.native(parent), parent)) {
    throw Error('上游路径边界检查失败 '+file)
  }
  const stat = fs.lstatSync(file, {throwIfNoEntry:false})
  if (!stat?.isFile()) throw Error('上游路径边界检查失败 '+file)
  return {data:fs.readFileSync(file), mode:stat.mode & 0o777}
}

function assertCurrent(file, expected) {
  if (!isDeepStrictEqual(snapshot(file), expected)) throw Error('上游文件已并行修改 '+file)
}

function stageFile(file, {data, mode}, original) {
  if (windows) writeWindowsFile(file, data, original)
  else {
    fs.writeFileSync(file, data, {flag:'wx', mode:0o600})
    fs.chmodSync(file, mode)
  }
  assertCurrent(file, {data, mode})
}

function applyChanges(changes, initial) {
  checkPending()
  fs.mkdirSync(transaction, {mode:0o700})
  const done = []
  let preserve = false
  try {
    const edits = [...changes].map(([file, data]) => {
      const backup = path.join(transaction, path.basename(file)+'.before')
      const staged = path.join(transaction, path.basename(file)+'.after')
      const previous = initial.get(file)
      const expected = {data, mode:previous.mode}
      assertCurrent(file, previous)
      stageFile(backup, previous, file)
      stageFile(staged, expected, file)
      return {file, backup, staged, previous, expected}
    })
    for (const [file, state] of initial) assertCurrent(file, state)
    for (const edit of edits) {
      assertCurrent(edit.file, edit.previous)
      assertCurrent(edit.staged, edit.expected)
      fs.renameSync(edit.staged, edit.file)
      done.push(edit)
      assertCurrent(edit.file, edit.expected)
    }
    build(readLock(snapshotFile), {}, snapshotFile)
    for (const edit of edits) assertCurrent(edit.file, edit.expected)
  } catch (error) {
    const failures = []
    for (const edit of done.reverse()) {
      try {
        assertCurrent(edit.file, edit.expected)
        assertCurrent(edit.backup, edit.previous)
        fs.renameSync(edit.backup, edit.file)
        assertCurrent(edit.file, edit.previous)
      } catch (restore) { failures.push(restore.message) }
    }
    if (failures.length) {
      preserve = true
      throw Error(`${error.message}\n未恢复的文件：${failures.join('，')}\n变更前副本：${transaction}`)
    }
    throw error
  } finally {
    if (!preserve) fs.rmSync(transaction, {recursive:true, force:true, maxRetries:3})
  }
}

function snapshotFile(file) { return snapshot(file).data }

function reportDiff(old, next) {
  const removed = [...old.files.keys()].filter(key => !next.files.has(key)).sort()
  const added = [...next.files.keys()].filter(key => !old.files.has(key)).sort()
  const matched = new Set()
  const byContent = (source, keys) => {
    const matches = new Map()
    for (const key of keys) {
      const signature = digest(source.files.get(key))+Number(source.modes.has(key))
      const group = matches.get(signature) ?? []
      group.push(key)
      matches.set(signature, group)
    }
    return matches
  }
  const removedByContent = byContent(old, removed)
  const addedByContent = byContent(next, added)
  const renames = new Map()
  for (const [signature, previous] of removedByContent) {
    const possible = addedByContent.get(signature)
    if (previous.length === 1 && possible?.length === 1) renames.set(previous[0], possible[0])
  }
  for (const key of removed) {
    const replacement = renames.get(key)
    if (replacement) {
      matched.add(replacement)
      console.log('疑似改名', key, '→', replacement)
    } else console.log('移除', key)
  }
  for (const key of added) if (!matched.has(key)) console.log('新增', key)
  for (const key of [...old.files.keys()].sort()) {
    if (!next.files.has(key)) continue
    if (!old.files.get(key).equals(next.files.get(key))) console.log('内容变化', key)
    if (old.modes.has(key) !== next.modes.has(key)) console.log('执行位变化', key)
  }
}

function main() {
  const flag = {type:'boolean'}
  const {values:v, positionals} = parseArgs({allowPositionals:true, options:{
    repo:{type:'string'}, ref:{type:'string',default:'HEAD'}, version:{type:'string'}, sha256:{type:'string'},
    'dry-run':flag, apply:flag, help:flag,
  }})
  if (v.help) return console.log('node scripts/update.mjs superpowers|ponytail [--repo 路径] [--ref 提交号] [--dry-run | --apply] [--version 版本] [--sha256 摘要]')
  if (positionals.length !== 1 || !names.includes(positionals[0])) throw Error('请选择 superpowers 或 ponytail')
  if (v.apply && v['dry-run']) throw Error('预演和应用不能同时指定')
  if (v.apply && !commitPattern.test(v.ref)) throw Error('应用时请用 --ref 指定预演得到的完整提交号')
  if (!v.ref || v.ref.startsWith('-')) throw Error('无效 Git 引用')
  if (v.version !== undefined && !versionPattern.test(v.version)) throw Error('无效 --version')
  if (v.sha256 !== undefined && !digestPattern.test(v.sha256)) throw Error('无效 --sha256')
  checkSourceRepo()

  const initial = new Map()
  const read = file => {
    if (!initial.has(file)) initial.set(file, snapshot(file))
    return initial.get(file).data
  }
  const name = positionals[0]
  const lock = readLock(read)
  const source = lock[name]
  const file = path.join(pkg, 'upstream', name+'.zip')
  const old = getSources(read(file), name, source)
  const bytes = candidate(source, v.ref, v.repo)
  const next = getSources(bytes, name)
  console.log(name, source.version, '→', next.info.version, next.info.commit)
  console.log('候选 SHA-256', next.info.sha256)
  if (v.apply && v.ref !== next.info.commit) throw Error('候选提交与指定提交不一致')
  if (v.version !== undefined && v.version !== next.info.version) throw Error('候选版本不一致')
  if (v.sha256 !== undefined && v.sha256 !== next.info.sha256) throw Error('候选摘要不一致')
  reportDiff(old, next)
  if (!old.files.get('LICENSE').equals(next.files.get('LICENSE'))) throw Error('上游许可变动，请先核对分发条件')
  if (source.skills.some(skill => !next.info.skills.includes(skill))) throw Error('上游移除或重命名现用方法，请先调整对应流程')

  const changed = source.commit !== next.info.commit
  if (!changed && (!isDeepStrictEqual(old.files, next.files) || !isDeepStrictEqual(old.modes, next.modes) ||
      next.info.version !== source.version)) throw Error('提交相同但原件不同')
  if (changed) Object.assign(source, next.info)
  build(lock, changed ? {[name]:bytes} : {}, read)
  if (!changed) return console.log('当前版本已锁定，无需写入')
  if (!v.apply) return console.log(`预演完成。应用时使用 --ref ${next.info.commit} --version ${next.info.version} --sha256 ${next.info.sha256} --apply`)

  applyChanges(new Map([[file,bytes], [lockPath,Buffer.from(JSON.stringify(lock,null,2)+'\n')]]), initial)
  console.log('已更新 upstream/'+name+'.zip 和 sources.lock')
}

try { main() } catch (error) { console.error('更新失败，'+error.message); process.exitCode = 1 }
