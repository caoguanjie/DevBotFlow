import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {test} from 'node:test'
import AdmZip from '../vendor/adm-zip/adm-zip.js'
import {build, getSources, pkg, readLock, temporary, validPath} from '../scripts/bundle.mjs'

const upstream = name => fs.readFileSync(path.join(pkg, 'upstream', `${name}.zip`))

test('锁定原件构建出 15 + 6 个原名方法、许可及执行位', () => {
  const lock = readLock()
  const {files, modes} = build(lock)
  assert.equal(lock.superpowers.skills.length, 15)
  assert.equal(lock.ponytail.skills.length, 6)
  for (const name of Object.keys(lock)) {
    const original = getSources(upstream(name), name, lock[name])
    for (const skill of lock[name].skills) assert.ok(files.has(`${name}/skills/${skill}/SKILL.md`))
    assert.deepEqual(files.get(`${name}/LICENSE`), original.files.get('LICENSE'))
    for (const mode of original.modes) assert.ok(modes.has(`${name}/${mode}`))
    if (name === 'ponytail') {
      for (const skill of lock[name].skills) {
        const file = `skills/${skill}/SKILL.md`
        assert.deepEqual(files.get(`${name}/${file}`), original.files.get(file))
      }
    }
  }
  assert.match(files.get('superpowers/skills/using-superpowers/SKILL.md').toString(), /return to DevBotFlow/)
  const brainstorming = files.get('superpowers/skills/brainstorming/SKILL.md').toString()
  assert.doesNotMatch(brainstorming.split('\n')[2], /any creative work/)
  assert.match(brainstorming, /DevBotFlow owns the dispatch of the required\nindependent read-only Builder Check/)
  assert.match(brainstorming, /leave it pending\nwhen qualified review is unavailable/)
  assert.match(brainstorming, /explicit approval\nof the exact Design version after the applicable design check/)
  assert.doesNotMatch(brainstorming, /dispatch a fresh subagent|as that builder yourself|short design doc as approved|go on to the plan/i)
})

test('一个补丁字节变化即拒绝构建', () => {
  assert.throws(() => build(readLock(), {}, file => {
    const bytes = fs.readFileSync(file)
    return file.endsWith('001-routing.patch') ? Buffer.concat([bytes, Buffer.from('\n')]) : bytes
  }), /补丁清单摘要不符/)
})

test('拒绝不安全的归档路径和文件目录冲突', () => {
  for (const name of ['.', '..', 'skills/../escape', 'skills/aux.md', 'skills/dir\\x', 'skills/a.']) {
    assert.equal(validPath(name), false, name)
  }
  for (const name of ['outside/', 'skills/PONYTAIL/SKILL.md', 'skills/ponytail/SKILL.md/nested']) {
    const zip = new AdmZip(upstream('ponytail'))
    zip.addFile(name, Buffer.from('冲突'))
    assert.throws(() => getSources(zip.toBuffer(), 'ponytail'), /意外路径|路径冲突/)
  }
})

test('共享方法携带各自脚本需要的元数据', () => {
  const lock = readLock()
  const {files} = build(lock)
  const brainstorm = 'superpowers/skills/brainstorming/'
  assert.equal(JSON.parse(files.get(`${brainstorm}upstream.json`)).version, lock.superpowers.version)
  assert.match(files.get(`${brainstorm}scripts/server.cjs`).toString(), /path\.join\(__dirname, '\.\.\/upstream\.json'\)/)
  assert.equal(JSON.parse(files.get('superpowers/skills/writing-skills/package.json')).type, 'module')
})

test('独立移动的 CommonJS 工程能加载脚本和跨方法资源', () => temporary(tmp => {
  const {files, modes} = build(readLock())
  const target = path.join(tmp, '原工程')
  for (const [key, bytes] of files) {
    const method = /^[^/]+\/skills\/(.+\/.+)$/.exec(key)?.[1]
    if (!method) continue
    const file = path.join(target,'.agents','skills',method)
    fs.mkdirSync(path.dirname(file), {recursive:true})
    fs.writeFileSync(file, bytes, {mode:modes.has(key) ? 0o755 : 0o644})
  }
  fs.writeFileSync(path.join(target,'package.json'), '{"type":"commonjs"}')
  const moved = path.join(tmp, '移过的工程')
  fs.renameSync(target, moved)
  const skill = name => path.join(moved,'.agents','skills',name)
  const server = skill('brainstorming/scripts/server.cjs')
  const required = spawnSync(process.execPath, ['-e', 'require(process.argv[1])',server], {cwd:moved,encoding:'utf8'})
  assert.ifError(required.error)
  assert.equal(required.status, 0, required.stderr)
  const graph = spawnSync(process.execPath,[skill('writing-skills/render-graphs.js')], {cwd:moved,encoding:'utf8'})
  assert.ifError(graph.error)
  assert.equal(graph.status, 1, graph.stderr)
  assert.match(graph.stderr, /Usage: render-graphs\.js/)
  if (process.platform !== 'win32') {
    const start = skill('executing-plans/scripts/task-start')
    assert.ok(fs.statSync(start).mode & 0o100)
    const shell = spawnSync('bash', [start,'plan.md','1'], {cwd:moved,encoding:'utf8'})
    assert.ifError(shell.error)
    assert.notEqual(shell.status, 0)
    assert.match(shell.stderr, /SDD scripts must run from inside the git working tree/)
  }
}))
