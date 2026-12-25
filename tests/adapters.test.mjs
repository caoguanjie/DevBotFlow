import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const shared = '.agents/skills/devbotflow';
const lock = '.agents/devbotflow.lock.json';
const roles = [
  { name: 'builder-checker', codex: 'builder_checker', model: 'codex-auto-review', effort: 'medium', tools: 'Read, Glob, Grep' },
  { name: 'explorer', codex: 'explorer', model: 'codex-auto-review', effort: 'medium', tools: 'Read, Glob, Grep' },
  { name: 'researcher', codex: 'researcher', model: 'codex-auto-review', effort: 'medium', tools: 'Read, Glob, Grep, WebSearch, WebFetch' },
  { name: 'reviewer', codex: 'reviewer', model: 'gpt-6.3-astra', effort: 'xhigh', tools: 'Read, Glob, Grep' },
  { name: 'tester', codex: 'tester', model: 'gpt-6.2-sol', effort: 'high', tools: 'Read, Glob, Grep, Bash, Edit, Write', writable: true },
  { name: 'worker', codex: 'worker', model: 'gpt-6.3-astra', effort: 'medium', tools: 'Read, Glob, Grep, Bash, Edit, Write', writable: true },
];

function read(path) {
  return readFileSync(new URL(path, root), 'utf8');
}

function frontmatter(path) {
  const match = read(path).match(/^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]+)$/u);
  assert.ok(match, `${path} 必须有 frontmatter 和正文`);

  const fields = {};
  for (const line of match[1].split(/\r?\n/u)) {
    const field = line.match(/^([\w-]+): (\S.*)$/u);
    assert.ok(field, `${path} 的元数据应为单行字段`);
    assert.ok(!Object.hasOwn(fields, field[1]), `${path} 的字段 ${field[1]} 重复`);
    fields[field[1]] = field[2];
  }
  return { fields, body: match[2] };
}

function assertRoles(directory, extension, names) {
  const files = readdirSync(new URL(`${directory}/`, root)).filter(file => file.endsWith(`.${extension}`));
  assert.deepEqual(files.sort(), names.map(name => `${name}.${extension}`).sort());
}

function assertRoleReference(prompt, name) {
  const references = [...prompt.matchAll(/(?:^|[\s`])(\.agents\/skills\/devbotflow\/roles\/[\w-]+\.md)(?=[\s`]|$)/gu)]
    .map(([, path]) => path);
  assert.deepEqual(references, [`${shared}/roles/${name}.md`]);
}

test('Codex 配置片段保留主模型、默认子模型和审查模型', async () => {
  const template = read('adapters/codex/config.fragment.toml');
  const { parse } = await import('../vendor/smol-toml/index.cjs');
  const config = parse(template);
  assert.deepEqual({ ...config, agents: { ...config.agents } }, {
    model: 'gpt-6.3-astra',
    model_reasoning_effort: 'medium',
    review_model: 'codex-auto-review',
    agents: {
      default_subagent_model: 'gpt-6.2-sol',
      default_subagent_reasoning_effort: 'medium',
    },
  });
});

test('Codex 六个原生角色沿用模型和沙箱并引用共享职责', async () => {
  const directory = 'adapters/codex/agents';
  assertRoles(directory, 'toml', roles.map(role => role.codex));
  const { parse } = await import('../vendor/smol-toml/index.cjs');

  for (const role of roles) {
    const { name, description, model, model_reasoning_effort, sandbox_mode, developer_instructions } =
      parse(read(`${directory}/${role.codex}.toml`));
    assert.equal(name, role.codex);
    assert.ok(description);
    assert.equal(model, role.model, name);
    assert.equal(model_reasoning_effort, role.effort, name);
    assert.equal(sandbox_mode, role.writable ? 'workspace-write' : 'read-only', name);
    assertRoleReference(developer_instructions, role.name);
  }
});

test('Claude 六个原生角色限制工具并引用同一份共享职责', () => {
  const defaults = {
    'explorer': ['haiku', 'high'],
    'researcher': ['sonnet', 'medium'],
    'worker': ['sonnet', 'medium'],
    'tester': ['sonnet', 'high'],
    'reviewer': ['opus', 'high'],
    'builder-checker': ['opus', 'high'],
  };
  const directory = 'adapters/claude/agents';
  assertRoles(directory, 'md', roles.map(role => role.name));

  for (const role of roles) {
    const { fields, body } = frontmatter(`${directory}/${role.name}.md`);
    assert.deepEqual(Object.keys(fields).sort(), ['description', 'effort', 'model', 'name', 'permissionMode', 'tools']);
    assert.equal(fields.name, role.name);
    assert.ok(fields.description);
    assert.deepEqual(fields.tools.split(', ').sort(), role.tools.split(', ').sort(), role.name);
    assert.deepEqual([fields.model, fields.effort], defaults[role.name], role.name);
    assert.equal(fields.permissionMode, role.writable ? 'default' : 'plan', role.name);
    assertRoleReference(body, role.name);
  }
});

test('待安装的六个共享角色目标均存在且可读', () => {
  for (const { name } of roles) {
    assert.ok(read(`skills/devbotflow/roles/${name}.md`).trim(), `${name} 的共享角色文件为空`);
  }
});

test('三端说明安装成共享 Skill 下的运行时指南', () => {
  const entries = { codex: '$devbotflow', claude: '/devbotflow', workbuddy: '本地工作空间' };
  for (const [client, entry] of Object.entries(entries)) {
    const guide = read(`adapters/${client}/README.md`);
    for (const required of [entry, 'AGENTS.md', lock, `${shared}/SKILL.md`, '协议', '独立', '证据']) {
      assert.ok(guide.includes(required), `${client} 指南缺少 ${required}`);
    }
    assert.doesNotMatch(guide, /\/(Users|home)\//u);
  }
});

test('Codex 适配说明区分真实派发、V1 关闭前状态和 V2 回收条件', () => {
  const guide = read('adapters/codex/README.md');
  assert.match(guide, /agent_type="explorer".*fork_context=false/);
  assert.match(guide, /previous_status.*关闭前状态/);
  assert.match(guide, /followup_task.*send_message.*不启动空闲代理/);
  assert.match(guide, /没有活动任务、待处理消息.*驻留子线程/);
  assert.match(guide, /interrupt_agent.*不代替永久关闭/);
});

test('WorkBuddy 导入入口由当前工程清单定位唯一共享入口', () => {
  const { fields, body } = frontmatter('adapters/workbuddy/devbotflow/SKILL.md');
  assert.equal(fields.name, 'devbotflow');
  assert.equal(fields.version, '1.0.0');
  for (const key of ['display_name', 'display_name_en', 'description', 'description_en', 'author']) {
    assert.ok(fields[key], `WorkBuddy 缺少 ${key}`);
  }
  for (const value of ['AGENTS.md', lock, `${shared}/SKILL.md`, 'entryProtocol', 'schemaVersion', 'clients', 'files', 'sha256', 'executable', 'purpose']) {
    assert.ok(body.includes(value), `WorkBuddy 缺少 ${value}`);
  }
  assert.match(body, /`entryProtocol`.*整数 `1`/u);
  assert.doesNotMatch(body, /\/(Users|home)\/|`\$devbotflow`|`\/devbotflow`/u);
});
