import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {test} from 'node:test'
import AdmZip from '../vendor/adm-zip/adm-zip.js'
import {digest, getSources, git, names, pkg} from '../scripts/bundle.mjs'

const version = '99.0.0'
const entry = 'skills/using-superpowers/SKILL.md'
const script = 'skills/subagent-driven-development/scripts/sdd-workspace'
const windows = process.platform === 'win32'

function sourceRepo(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'DevBotFlow 离线更新 ')))
  t.after(() => fs.rmSync(temp, {recursive:true, force:true, maxRetries:3}))
  const root = path.join(temp, 'DevBotFlow 源仓')
  const repo = path.join(temp, '上游快照')
  fs.mkdirSync(root)
  fs.mkdirSync(repo)
  fs.mkdirSync(path.join(root, 'scripts'))
  for (const item of ['sources.lock', 'patches', 'upstream', 'vendor', 'package.json',
    'scripts/update.mjs', 'scripts/bundle.mjs', 'scripts/windows.mjs']) {
    fs.cpSync(path.join(pkg, item), path.join(root, item), {recursive:true})
  }
  git(root, ['init', '-q', '--template='])
  git(repo, ['init', '-q', '--template=', '--object-format=sha1'])
  return {root, repo, temp}
}

const lockFile = root => path.join(root, 'sources.lock')
const archiveFile = (root, name) => path.join(root, 'upstream', `${name}.zip`)

function snapshot(dir) {
  return Object.fromEntries(fs.readdirSync(dir, {withFileTypes:true, recursive:true})
    .filter(item => item.name !== '.git' && !item.parentPath.split(path.sep).includes('.git'))
    .map(item => {
      const file = path.join(item.parentPath, item.name)
      const mode = fs.lstatSync(file).mode & 0o777
      const value = item.isSymbolicLink() ? fs.readlinkSync(file) : item.isFile() ? digest(fs.readFileSync(file)) : null
      return [path.relative(dir, file), {mode, value}]
    }))
}

function candidate({root, repo}, name, edit) {
  const archive = new AdmZip(fs.readFileSync(archiveFile(root, name)))
  const executables = []
  for (const item of archive.getEntries()) {
    if (item.isDirectory) continue
    const file = path.join(repo, item.entryName)
    fs.mkdirSync(path.dirname(file), {recursive:true})
    fs.writeFileSync(file, item.getData())
    if ((item.attr >>> 16) & 0o111) {
      executables.push(item.entryName)
      if (!windows) fs.chmodSync(file, 0o755)
    }
  }
  const metadata = path.join(repo, '.codex-plugin/plugin.json')
  const plugin = JSON.parse(fs.readFileSync(metadata))
  fs.writeFileSync(metadata, JSON.stringify({...plugin, version}))
  edit(repo)

  git(repo, ['add', '--all'])
  if (windows && executables.length) git(repo, ['update-index', '--chmod=+x', '--', ...executables])
  const tree = git(repo, ['write-tree']).toString().trim()
  // Create an unreferenced test object. No Git branch is changed.
  const ident = 'DevBotFlow Test <devbotflow@example.invalid> 1767225600 +0000'
  const commit = git(repo, ['hash-object', '-t', 'commit', '-w', '--stdin'], {
    input:`tree ${tree}\nauthor ${ident}\ncommitter ${ident}\n\nOffline fixture\n`,
  }).toString().trim()
  const bytes = git(repo, ['archive', '--format=zip', commit, '--', 'LICENSE', 'skills', '.codex-plugin/plugin.json'])
  return {bytes, version, commit, sha256:digest(bytes), args:[name, '--repo', repo, '--ref', commit]}
}

function cli(root, args, rejection, nodeArgs = []) {
  const result = spawnSync(process.execPath, [...nodeArgs, path.join(root, 'scripts/update.mjs'), ...args], {
    cwd:root, encoding:'utf8', timeout:30_000, windowsHide:true,
  })
  assert.ifError(result.error)
  assert.equal(result.signal, null)
  const output = result.stdout + result.stderr
  if (rejection) {
    assert.notEqual(result.status, 0, output)
    assert.match(output, rejection)
  } else assert.equal(result.status, 0, output)
  return output
}

const apply = next => [...next.args, '--apply', '--version', next.version, '--sha256', next.sha256]

for (const name of names) {
  test(`${name} 预演不写入，应用只替换所选上游 ZIP 与锁清单`, t => {
    const fixture = sourceRepo(t)
    const {root} = fixture
    const before = snapshot(root)
    const oldLock = JSON.parse(fs.readFileSync(lockFile(root)))
    const note = `skills/${oldLock[name].skills[0]}/更新说明 notes.md`
    const next = candidate(fixture, name, repo => fs.writeFileSync(path.join(repo, note), '离线更新\n'))
    const report = cli(root, [...next.args, '--dry-run'])
    for (const item of [next.commit, next.version, next.sha256, note]) assert.ok(report.includes(item), report)
    assert.deepEqual(snapshot(root), before)

    cli(root, apply(next))
    const file = archiveFile(root,name)
    const actual = fs.readFileSync(file)
    assert.deepEqual(actual, next.bytes)
    const source = getSources(actual, name)
    const lock = JSON.parse(fs.readFileSync(lockFile(root)))
    assert.deepEqual(lock, {...oldLock, [name]:{...oldLock[name], ...source.info}})
    assert.equal(source.files.get(note).toString(), '离线更新\n')
    if (name === 'superpowers') assert.ok(source.modes.has(script))
    const after = snapshot(root)
    assert.deepEqual(Object.keys(after).filter(file => !Object.hasOwn(before,file) ||
      before[file].value !== after[file].value || before[file].mode !== after[file].mode).sort(),
    ['sources.lock', path.join('upstream', `${name}.zip`)].sort())
    cli(root, apply(next))
    assert.deepEqual(snapshot(root), after)
  })
}

test('应用须指定完整提交，若给定版本或摘要则同时核对，参数错误零写入', t => {
  const fixture = sourceRepo(t)
  const {root} = fixture
  const next = candidate(fixture, 'ponytail', () => {})
  const before = snapshot(root)
  cli(root, ['ponytail', '--repo', fixture.repo, '--apply'], /完整提交号/)
  cli(root, [...next.args, '--apply', '--version', '98.0.0', '--sha256', next.sha256], /版本不一致/)
  cli(root, [...next.args, '--apply', '--version', next.version, '--sha256', 'a'.repeat(64)], /摘要不一致/)
  cli(root, [...next.args, '--target', fixture.temp, '--dry-run'], /target/)
  assert.deepEqual(snapshot(root), before)
  cli(root, [...next.args, '--apply'])
  assert.deepEqual(fs.readFileSync(archiveFile(root,'ponytail')),next.bytes)
})

for (const [label, rejection, edit] of [
  ['补丁冲突', /补丁冲突/, repo => {
    const file = path.join(repo, entry)
    fs.writeFileSync(file, fs.readFileSync(file,'utf8').replace(/^description: .+$/m, 'description: changed upstream'))
  }],
  ['许可变化', /许可变动/, repo => fs.appendFileSync(path.join(repo,'LICENSE'), '\nChanged license.\n')],
  ['方法移除', /移除或重命名/, repo => fs.rmSync(path.join(repo,'skills/brainstorming'),{recursive:true})],
  ['资源空缺', /缺少方法资源/, repo => fs.writeFileSync(path.join(repo,script), '')],
  ['断开的共享引用', /缺少共享方法引用/, repo => {
    fs.appendFileSync(path.join(repo,'skills/writing-skills/SKILL.md'), '\n[Missing](../brainstorming/missing.md)\n')
  }],
]) {
  test(`${label}时预演和应用均保护原件`, t => {
    const fixture = sourceRepo(t)
    const next = candidate(fixture, 'superpowers', edit)
    const before = snapshot(fixture.root)
    cli(fixture.root, [...next.args, '--dry-run'], rejection)
    cli(fixture.root, apply(next), rejection)
    assert.deepEqual(snapshot(fixture.root), before)
  })
}

test('只允许在源码仓维护，拒绝发行目录、预留事务及外部 upstream 链接', t => {
  const fixture = sourceRepo(t)
  const {root, temp} = fixture
  const next = candidate(fixture, 'ponytail', () => {})
  const marker = path.join(root,'manifest.json')
  fs.writeFileSync(marker, '{}')
  cli(root, apply(next), /发行目录/)
  fs.unlinkSync(marker)
  const txn = path.join(root,'.devbotflow-upstream-update')
  fs.mkdirSync(txn)
  cli(root, apply(next), /未完成.*更新/)
  fs.rmdirSync(txn)
  const upstream = path.join(root,'upstream')
  const outside = path.join(temp,'外部文件')
  fs.renameSync(upstream,outside)
  fs.symlinkSync(outside,upstream,windows ? 'junction' : 'dir')
  const before = snapshot(outside)
  cli(root, apply(next), /路径边界/)
  assert.deepEqual(snapshot(outside), before)
})

for (const parallel of [false, true]) {
  test(parallel ? '写入失败时保留并行改动及恢复副本' : '第二笔写入失败时撤销已替换的原件', t => {
    const fixture = sourceRepo(t)
    const {root} = fixture
    const next = candidate(fixture, 'ponytail', () => {})
    const before = snapshot(root)
    const original = fs.readFileSync(archiveFile(root,'ponytail'))
    const injection = `import fs from 'node:fs';
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        if (from.endsWith('sources.lock.after')) {
          if (${parallel}) fs.writeFileSync(${JSON.stringify(archiveFile(root,'ponytail'))}, '并行修改');
          throw new Error('模拟第二笔写入失败');
        }
        return rename(from, to);
      };`
    const loader = 'data:text/javascript;base64,' + Buffer.from(injection).toString('base64')
    const output = cli(root, apply(next), /模拟第二笔写入失败/, ['--import',loader])
    if (!parallel) return assert.deepEqual(snapshot(root), before)

    assert.match(output, /未恢复的文件/)
    assert.equal(fs.readFileSync(archiveFile(root,'ponytail'),'utf8'), '并行修改')
    assert.deepEqual(fs.readFileSync(path.join(root,'.devbotflow-upstream-update','ponytail.zip.before')), original)
    assert.equal(digest(fs.readFileSync(lockFile(root))), before['sources.lock'].value)
    cli(root, apply(next), /未完成的上游更新/)
  })
}
