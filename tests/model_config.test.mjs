import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { planModels, roleDigest } from '../scripts/model_config.mjs';

const roles = ['explorer', 'researcher', 'reviewer', 'tester', 'worker', 'builder_checker'];
const fragment = `model = "root-template"
model_reasoning_effort = "high"
review_model = "review-template"

[agents]
default_subagent_model = "default-template"
default_subagent_reasoning_effort = "medium"
`;
const role = (name) => `name = "${name}"
model = "role-template"
model_reasoning_effort = "low"
sandbox_mode = "read-only"
developer_instructions = """
model = "instruction only"
"""
`;
const hash = (value) => createHash('sha256').update(value).digest('hex');

function fixture() {
  const base = resolve('virtual-model-test');
  const assets = join(base, 'release', 'adapters', 'codex');
  const root = join(base, 'project');
  const config = join(root, '.codex', 'config.toml');
  const fragmentPath = join(assets, 'config.fragment.toml');
  const agent = (name) => join(root, '.codex', 'agents', `${name}.toml`);
  const template = (name) => join(assets, 'agents', `${name}.toml`);
  const paths = new Set([fragmentPath, config, ...roles.map(agent), ...roles.map(template)]);
  const files = new Map();
  const write = (path, value) => files.set(path, Buffer.from(value));
  const read = (path) => files.get(path).toString();
  const readFile = (path) => {
    assert.ok(paths.has(path), `unexpected read of ${path}`);
    if (!files.has(path)) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    return files.get(path);
  };
  const apply = (plan) => { for (const [path, value] of plan) write(path, value); };
  write(fragmentPath, fragment);
  for (const name of roles) write(template(name), role(name));
  return {
    assets, root, config, fragmentPath, agent, template, files, write, read, readFile, apply,
    plan: (options) => {
      const templates = new Map([['config.toml', files.get(fragmentPath)]]);
      for (const name of roles) templates.set(`agents/${name}.toml`, files.get(template(name)));
      return planModels(templates, root, { readFile, ...options });
    },
  };
}

function oldSnapshot() {
  return {
    'config.toml': {
      model: 'root-template',
      model_reasoning_effort: 'high',
      review_model: 'review-template',
      'agents.default_subagent_model': 'default-template',
      'agents.default_subagent_reasoning_effort': 'medium',
    },
    ...Object.fromEntries(roles.slice(0, 5).map((name) => [
      `agents/${name}.toml`, { model: 'role-template', model_reasoning_effort: 'low' },
    ])),
  };
}

test('returns only absolute TOML writes and template field hashes, then converges', () => {
  const { config, agent, files, plan, apply } = fixture();
  const original = new Map(files);
  const { plan: writes, fields } = plan();
  assert.deepEqual(files, original);
  assert.deepEqual(new Set(writes.keys()), new Set([config, ...roles.map(agent)]));
  assert.deepEqual(writes.get(agent('worker')), Buffer.from(role('worker')));
  for (const bytes of writes.values()) assert.ok(Buffer.isBuffer(bytes));
  const values = oldSnapshot();
  values['agents/builder_checker.toml'] = values['agents/worker.toml'];
  const expected = Object.fromEntries(Object.entries(values).map(([path, record]) => [
    path, Object.fromEntries(Object.entries(record).map(([field, value]) => [field, hash(value)])),
  ]));
  assert.deepEqual(fields, expected);
  apply(writes);
  assert.deepEqual(plan({ previous: JSON.parse(JSON.stringify(fields)) }), { plan: new Map(), fields });
});

test('merges template-only changes, keeps local values and compares against the updated template', () => {
  const { config, agent, fragmentPath, template, plan, read, write, apply } = fixture();
  const initial = plan();
  apply(initial.plan);
  const worker = agent('worker');
  write(config, read(config).replace('root-template', 'root-project'));
  write(worker, read(worker).replace('"low"', '"medium"'));
  write(fragmentPath, fragment.replace('"high"', '"xhigh"'));
  write(template('worker'), role('worker').replace('role-template', 'role-v2'));

  const merged = plan({ previous: initial.fields, modelsOnly: true });
  assert.deepEqual(merged.plan.get(config), Buffer.from(read(config).replace('"high"', '"xhigh"')));
  assert.deepEqual(merged.plan.get(worker), Buffer.from(read(worker).replace('role-template', 'role-v2')));
  assert.deepEqual([...merged.plan.keys()], [config, worker]);
  apply(merged.plan);

  write(fragmentPath, read(fragmentPath).replace('root-template', 'root-v2'));
  write(template('worker'), read(template('worker')).replace('"low"', '"high"'));
  assert.throws(() => plan({ previous: merged.fields }), (error) => {
    assert.match(error.message, /冲突.*config\.toml model.*agents\/worker\.toml model_reasoning_effort/);
    assert.doesNotMatch(error.message, /root-project|root-v2/);
    return true;
  });
  const local = plan({ previous: merged.fields, prefer: 'project' });
  assert.equal(local.plan.size, 0);
  assert.equal(local.fields['config.toml'].model, hash('root-v2'));
  const upstream = plan({ previous: merged.fields, prefer: 'template' });
  assert.deepEqual(upstream.plan.get(config), Buffer.from(read(config).replace('root-project', 'root-v2')));
  assert.deepEqual(upstream.plan.get(worker), Buffer.from(read(worker).replace('"medium"', '"high"')));
  assert.deepEqual(plan({ previous: local.fields }).plan, new Map());
  write(config, read(config).replace('root-project', 'root-v2'));
  assert.equal(plan({ previous: local.fields }).plan.size, 0);
});

test('requires an explicit choice for previously untracked project values', () => {
  const { config, plan, read, write, apply } = fixture();
  write(config, 'model = "project-secret"\n');
  assert.throws(() => plan(), (error) => /config\.toml model/.test(error.message) &&
    !/project-secret/.test(error.message));
  const fresh = plan({ prefer: 'project' });
  assert.equal(fresh.fields['config.toml'].model, hash('root-template'));
  apply(fresh.plan);
  assert.match(read(config), /model = "project-secret"/);
  assert.equal(plan({ previous: fresh.fields, prefer: 'template' }).plan.size, 0);
});

test('requires a full install before a models-only sync can add an untracked role', () => {
  const { files, plan } = fixture();
  const before = new Map(files);
  for (const prefer of [undefined, 'project', 'template']) {
    assert.throws(() => plan({ modelsOnly: true, prefer }), /explorer\.toml.*完整安装/);
  }
  assert.deepEqual(files, before);
});

test('retains deleted fields and roles while their template stays unchanged', () => {
  const { config, agent, fragmentPath, template, files, plan, read, write, apply } = fixture();
  const initial = plan();
  apply(initial.plan);
  files.delete(agent('worker'));
  write(config, read(config).replace('model = "root-template"\n', ''));
  const options = { previous: initial.fields, modelsOnly: true };
  assert.equal(plan(options).plan.size, 0);
  assert.equal(plan({ ...options, prefer: 'template' }).plan.size, 0);
  write(fragmentPath, fragment.replace('root-template', 'root-v2'));
  write(template('worker'), role('worker').replace('role-template', 'role-v2'));
  assert.throws(() => plan(options), /冲突.*config\.toml model.*worker\.toml.*删除/);
  assert.throws(() => plan({ ...options, prefer: 'template' }), /worker\.toml.*完整安装/);
  assert.equal(plan({ ...options, prefer: 'project' }).plan.size, 0);
  const restored = plan({ previous: initial.fields, prefer: 'template' });
  assert.match(restored.plan.get(config).toString(), /model = "root-v2"/);
  assert.match(restored.plan.get(agent('worker')).toString(), /model = "role-v2"/);
});

test('migrates an uninstalled sixth role from the five-role baseline', () => {
  const { config, agent, template, files, plan, read, write, apply } = fixture();
  apply(plan().plan);
  const legacy = oldSnapshot();
  files.delete(agent('builder_checker'));
  files.delete(agent('worker'));
  write(agent('reviewer'), read(agent('reviewer')).replace('role-template', 'local-reviewer'));
  write(template('reviewer'), role('reviewer').replace('"low"', '"medium"'));
  assert.throws(() => plan({ legacy, modelsOnly: true }), /builder_checker\.toml.*完整安装/);
  const migrated = plan({ legacy });
  assert.deepEqual([...migrated.plan.keys()].sort(), [agent('builder_checker'), agent('reviewer')]);
  assert.match(migrated.plan.get(agent('reviewer')).toString(), /local-reviewer/);
  assert.ok(!migrated.plan.has(config));
  apply(migrated.plan);
  assert.equal(plan({ previous: migrated.fields, legacy }).plan.size, 0);

  const sixthRole = { model: 'role-template', model_reasoning_effort: 'low' };
  assert.equal(plan({ legacy: { ...legacy, 'agents/builder_checker.toml': sixthRole } }).plan.size, 0);
  delete legacy['agents/explorer.toml'];
  assert.throws(() => plan({ legacy }), /models\.json/);
});

test('protects unrelated TOML including private roles, CRLF, permissions, and instructions', () => {
  const { config, agent, plan, write, read, files } = fixture();
  const original = `banner = """
model = "fake-root"
[agents]
default_subagent_model = "fake-default"
"""
 'model' = 'local#model'  # keep root comment
sandbox_mode = 'danger-full-access'
sample = nan
[plugins."example@local"]
model = "plugin-model"
enabled = true
['agents'] # keep header comment
default_subagent_model = 'local-default' # keep default comment
[agents.explorer]
default_subagent_model = 'nested-default' `.replaceAll('\n', '\r\n');
  const worker = `name = "worker"
developer_instructions = '''
model = "fake-worker"
model_reasoning_effort = 'fake-effort'
'''
model = "local-role" # keep role comment
model_reasoning_effort = 'low'
sandbox_mode = "workspace-write"
[nested]
model = "nested-model"
`;
  write(config, original);
  write(agent('worker'), worker);
  write(agent('private'), Buffer.from([0xff]));
  const before = new Map(files);
  const { plan: writes } = plan({ prefer: 'template' });
  const expected = original
    .replace("'local#model'", '"root-template"')
    .replace("'local-default'", '"default-template"')
    .replace("['agents'] # keep header comment\r\n",
      "['agents'] # keep header comment\r\ndefault_subagent_reasoning_effort = \"medium\"\r\n");
  const prefix = 'model_reasoning_effort = "high"\r\nreview_model = "review-template"\r\n';
  assert.deepEqual(writes.get(config), Buffer.from(prefix + expected));
  assert.deepEqual(writes.get(agent('worker')), Buffer.from(worker.replace('"local-role"', '"role-template"')));
  assert.equal(read(config), original);
  assert.deepEqual(files, before);
  assert.ok(!writes.has(agent('private')));
});

test('rejects invalid baselines and unsupported writes without disclosing TOML values', () => {
  const { config, agent, fragmentPath, files, plan, write, readFile } = fixture();
  const { fields } = plan();
  assert.throws(() => plan({ prefer: 'invalid' }), /prefer/);
  assert.throws(() => plan({ legacy: { ...oldSnapshot(), 'private.toml': { model: 'secret' } } }), /models\.json/);
  assert.throws(() => plan({ previous: { ...fields, 'config.toml': { model: 'secret' } } }), /configFields\.models/);
  const denied = Object.assign(new Error('forbidden'), { code: 'EACCES' });
  assert.throws(() => plan({ readFile: (path) => {
    if (path === config) throw denied;
    return readFile(path);
  } }), (error) => error === denied);
  for (const original of [
    'model = """secret-multiline\nmodel = "fake"\n"""\n',
    'agents = { default_subagent_model = "secret-inline", max_threads = 3 }\n',
    'agents.default_subagent_model = "secret-dotted"\n',
    '[[agents]]\nmax_threads = 3\n',
    'model = "secret-invalid\n',
    'model = 17\n',
    Buffer.from([0xff, 0xfe, 0x61]),
  ]) {
    write(config, original);
    assert.throws(() => plan({ prefer: 'template' }), (error) => !/secret/.test(error.message));
    assert.deepEqual(files.get(config), Buffer.from(original));
  }
  files.delete(config);
  write(agent('worker'), role('reviewer'));
  assert.throws(() => plan({ prefer: 'template' }), /worker\.toml.*name/);
  files.delete(agent('worker'));
  write(fragmentPath, 'api_key = "template-secret"\n' + fragment);
  assert.throws(() => plan(), /根配置模板/);
  files.delete(fragmentPath);
  assert.throws(() => plan(), /缺少模板.*config\.toml/);
});

test('roleDigest ignores managed model assignments and preserves all other role text', () => {
  const base = role('worker').replace('model = "role-template"', 'model = "role-template" # role comment') +
    '\n[nested]\nmodel = "nested"\n';
  const digest = (content) => roleDigest(Buffer.from(content));
  assert.match(digest(base), /^[a-f0-9]{64}$/);
  assert.equal(digest(base), digest(base.replace('"role-template"', "'custom'").replace('"low"', '"high"')));
  assert.equal(digest(base), digest(base.replace('"role-template"', '"""multi\nline"""')));
  assert.equal(digest(base), digest(base.replace('"role-template"', "'''multi\nline'''")));
  assert.equal(digest(base), digest(base.replace('model_reasoning_effort = "low"\n', '')));
  for (const [from, to] of [
    ['name = "worker"', 'name = "tester"'],
    ['read-only', 'workspace-write'],
    ['instruction only', 'altered instruction'],
    ['role comment', 'altered comment'],
    ['"nested"', '"altered nested"'],
  ]) assert.notEqual(digest(base), digest(base.replace(from, to)));
  assert.throws(() => roleDigest(Buffer.from('invalid secret')), (error) => !/secret/.test(error.message));
});
