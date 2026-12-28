import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, parse as parsePath, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import toml from '../vendor/smol-toml/index.cjs';

const CONFIG = 'config.toml';
const BUILDER_CHECKER = 'agents/builder_checker.toml';
const ROLE_FIELDS = ['model', 'model_reasoning_effort'];
const ROOT_FIELDS = [...ROLE_FIELDS, 'review_model'];
const DEFAULT_FIELDS = ['default_subagent_model', 'default_subagent_reasoning_effort'];
const ROLES = ['explorer', 'researcher', 'reviewer', 'tester', 'worker', 'builder_checker'];
const FIELDS = {
  [CONFIG]: [...ROOT_FIELDS, ...DEFAULT_FIELDS.map((field) => `agents.${field}`)],
  ...Object.fromEntries(ROLES.map((role) => [`agents/${role}.toml`, ROLE_FIELDS])),
};
const MISSING = Symbol('missing');
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const STRING = String.raw`(?:"(?:[^"\\\r\n]|\\[^\r\n])*"|'[^'\r\n]*')`;
const MULTILINE_STRING = String.raw`(?:"""(?:[^"\\]|\\[\s\S]|"{1,2}(?!"))*"{3,5}|'''(?:[^']|'{1,2}(?!'))*'{3,5})`;
const ASSIGNMENT = assignmentPattern(STRING);
const ROLE_ASSIGNMENT = assignmentPattern(MULTILINE_STRING + '|' + STRING);
const HEADER = /(?:^|(?<=\n))[ \t]*\[[^\r\n]*(?:\r?\n|$)/g;
const WINDOWS = process.platform === 'win32';

function assignmentPattern(valuePattern) {
  return new RegExp(
    String.raw`(?:^|(?<=\n))[ \t]*(?:[A-Za-z0-9_-]+|${STRING})[ \t]*=[ \t]*` +
    String.raw`(?<value>${valuePattern})(?=[ \t]*(?:#[^\r\n]*)?(?:\r?\n|$))`,
    'dg',
  );
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function absolutePath(path) {
  if (typeof path !== 'string' || path.includes('\0') || !isAbsolute(path) ||
      (WINDOWS && parsePath(path).root.length === 1)) {
    throw new TypeError('配置目录必须为绝对路径');
  }
  return resolve(path);
}

function checkedStat(path) {
  const parent = dirname(path);
  if (parent !== path) {
    const stat = checkedStat(parent);
    if (!stat) return undefined;
    if (!stat.isDirectory()) throw new Error(`无效配置路径 ${parent}`);
  }
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new Error(`不支持符号链接路径 ${path}`);
  return stat;
}

function read(path) {
  const stat = checkedStat(path);
  if (!stat) throw Object.assign(new Error(`缺少文件 ${path}`), { code: 'ENOENT' });
  if (!stat.isFile()) throw new Error(`不是普通文件 ${path}`);
  return readFileSync(path);
}

function readOptional(readFile, path) {
  try {
    return readFile(path);
  } catch (error) {
    if (error?.code === 'ENOENT') return undefined;
    throw error;
  }
}

function parse(source) {
  if (source.startsWith('\uFEFF')) return null;
  try {
    // BigInts preserve unrelated integers and deep comparison treats NaN as equal.
    return toml.parse(source, { integersAsBigInt: true });
  } catch {
    return null;
  }
}

function document(raw, label) {
  let source;
  try {
    source = UTF8.decode(raw);
  } catch {
    throw new Error(`无效 UTF-8 ${label}`);
  }
  const parsed = parse(source);
  if (parsed === null) throw new Error(`无效 TOML ${label}`);
  return [source, parsed];
}

function isRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || prototype === Object.prototype;
}

function hasKeys(record, keys) {
  return isRecord(record) && Object.keys(record).length === keys.length &&
    keys.every((key) => Object.hasOwn(record, key));
}

function fieldParts(field) {
  return field.includes('.') ? field.split('.') : ['', field];
}

function fieldValue(document, field) {
  const [section, key] = fieldParts(field);
  const table = section ? document[section] : document;
  if (table === undefined) return MISSING;
  if (!isRecord(table)) throw new Error(`需要 TOML 表 [${section}]`);
  return Object.hasOwn(table, key) ? table[key] : MISSING;
}

function validModelValue(value) {
  return typeof value === 'string' && value.isWellFormed() && /[^\p{White_Space}\u001c-\u001f]/u.test(value);
}

function checkRoleName(document, path) {
  const name = basename(path, '.toml');
  if (document.name !== name) throw new Error(`${path} 的 name 必须为 ${name}`);
}

function fieldHashes(values) {
  return Object.fromEntries(Object.entries(values).map(([field, value]) => [field, digest(value)]));
}

function baseline(data, legacy) {
  if (data === undefined) return undefined;
  const names = Object.keys(FIELDS).filter((name) =>
    !legacy || name !== BUILDER_CHECKER || (isRecord(data) && Object.hasOwn(data, name)));
  const validValue = legacy ? validModelValue : (value) =>
    typeof value === 'string' && value.length === 64 && /^[a-f0-9]+$/.test(value);
  if (!hasKeys(data, names) || !names.every((name) => hasKeys(data[name], FIELDS[name]) &&
      Object.values(data[name]).every(validValue))) {
    throw new Error(legacy ? '无效 Astra 模型快照 models.json' : '无效 DevBotFlow 模型基线 configFields.models');
  }
  if (!legacy) return data;
  return Object.fromEntries(names.map((name) => [name, fieldHashes(data[name])]));
}

function* matchingAssignments(source, key, pattern) {
  for (const match of source.matchAll(pattern)) {
    const assignment = parse(match[0]);
    if (assignment && Object.hasOwn(assignment, key) && parse(source.slice(0, match.index))) {
      yield match;
    }
  }
}

function* candidates(source, section, key, value, present) {
  const literal = JSON.stringify(value).replaceAll('\x7f', '\\u007f');
  if (present) {
    // shortcut: only standalone single-line strings are replaced, extend for other managed syntax if needed.
    for (const match of matchingAssignments(source, key, ASSIGNMENT)) {
      const [start, end] = match.indices.groups.value;
      yield source.slice(0, start) + literal + source.slice(end);
    }
    return;
  }

  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const assignment = `${key} = ${literal}${newline}`;
  if (!section) {
    yield assignment + source;
    return;
  }

  const header = `[${section}]`;
  const parsedHeader = parse(header);
  for (const match of source.matchAll(HEADER)) {
    if (isDeepStrictEqual(parse(match[0]), parsedHeader)) {
      const end = match.index + match[0].length;
      const separator = match[0].endsWith('\n') ? '' : newline;
      yield source.slice(0, end) + separator + assignment + source.slice(end);
    }
  }
  const separator = source && !source.endsWith('\n') ? newline : '';
  yield source + separator + header + newline + assignment;
}

function edit(source, document, name, changes) {
  for (const [field, value] of Object.entries(changes).reverse()) {
    const [section, key] = fieldParts(field);
    const table = section ? (document[section] ??= Object.create(null)) : document;
    const present = Object.hasOwn(table, key);
    table[key] = value;
    let edited;
    for (const candidate of candidates(source, section, key, value, present)) {
      if (isDeepStrictEqual(parse(candidate), document)) {
        edited = candidate;
        break;
      }
    }
    if (edited === undefined) throw new Error(`不支持安全修改 ${name} 的 ${field}`);
    source = edited;
  }
  return Buffer.from(source, 'utf8');
}

function withoutRoleField(source, parsed, field) {
  delete parsed[field];
  for (const match of matchingAssignments(source, field, ROLE_ASSIGNMENT)) {
    const [, end] = match.indices.groups.value;
    const newline = source.indexOf('\n', end);
    const lineEnd = newline === -1 ? source.length : newline + 1;
    // A comment on the assignment line is still project-owned text.
    const remainder = source.slice(end, lineEnd).trimStart().startsWith('#') ? end : lineEnd;
    const candidate = source.slice(0, match.index) + source.slice(remainder);
    if (isDeepStrictEqual(parse(candidate), parsed)) return candidate;
  }
  throw new Error(`无法安全计算角色摘要，字段 ${field}`);
}

export function roleDigest(buffer) {
  let [source, parsed] = document(buffer, '角色配置');
  for (const field of ROLE_FIELDS) {
    if (Object.hasOwn(parsed, field)) source = withoutRoleField(source, parsed, field);
  }
  return digest(source);
}

// Generate native templates before comparing them with the installed project's field hashes.
export function codexTemplates(assets) {
  const directory = absolutePath(assets);
  const [, models] = document(read(join(directory, 'models.toml')), 'models.toml');
  const sections = ['root', ...ROLES, 'default_subagent', 'review'];
  for (const name of sections) {
    const keys = name === 'review' ? ['model'] : ['model', 'effort'];
    const entry = models[name];
    if (!hasKeys(entry, keys)) throw new Error(`models.toml [${name}] 必须配置 ${keys.join('、')}`);
    for (const key of keys) {
      if (!validModelValue(entry[key]) || /\s|[\x00-\x1f\x7f]/u.test(entry[key])) {
        throw new Error(`models.toml [${name}] 的 ${key} 无效`);
      }
    }
  }
  if (!hasKeys(models, sections)) throw new Error('models.toml 存在未知角色');

  const native = {
    model: models.root.model,
    model_reasoning_effort: models.root.effort,
    review_model: models.review.model,
    agents: {
      default_subagent_model: models.default_subagent.model,
      default_subagent_reasoning_effort: models.default_subagent.effort,
    },
  };
  const templates = new Map([[CONFIG, Buffer.from(toml.stringify(native))]]);
  for (const role of ROLES) {
    const name = `agents/${role}.toml`;
    const [source, parsed] = document(read(join(directory, name)), name);
    if (ROLE_FIELDS.some(field => Object.hasOwn(parsed, field))) {
      throw new Error(`${name} 的模型字段应移至 models.toml [${role}]`);
    }
    templates.set(name, edit(source, parsed, name, {
      model: models[role].model,
      model_reasoning_effort: models[role].effort,
    }));
  }
  return templates;
}

export function planModels(templates, root, { prefer, modelsOnly = false, readFile = read, previous, legacy, validateOnly = false } = {}) {
  if (prefer != null && prefer !== 'project' && prefer !== 'template') {
    throw new Error('prefer 必须为 project 或 template');
  }
  const codex = join(absolutePath(root), '.codex');
  const baseFields = previous === undefined ? baseline(legacy, true) : baseline(previous, false);
  const fields = {};
  const plan = new Map();
  const pending = [];
  const conflicts = [];

  for (const [name, managedFields] of Object.entries(FIELDS)) {
    const rawTemplate = templates.get(name);
    if (rawTemplate === undefined) throw new Error(`缺少模板 ${name}`);
    const [, template] = document(rawTemplate, name);
    if (name !== CONFIG) checkRoleName(template, name);
    const incoming = Object.fromEntries(managedFields.map((field) => [field, fieldValue(template, field)]));
    if (!Object.values(incoming).every(validModelValue)) throw new Error(`无效模板模型字段 ${name}`);
    if (name === CONFIG && (!hasKeys(template, [...ROOT_FIELDS, 'agents']) ||
        !hasKeys(template.agents, DEFAULT_FIELDS))) {
      throw new Error('根配置模板仅允许受管模型字段');
    }
    const incomingHashes = fieldHashes(incoming);
    fields[name] = incomingHashes;
    const base = baseFields?.[name];

    const path = join(codex, name);
    const current = readOptional(readFile, path);
    if (current === undefined && name !== CONFIG) {
      if (base && managedFields.every((field) => incomingHashes[field] === base[field])) continue;
      if (!base || prefer === 'template') {
        if (modelsOnly) {
          const option = base ? '并指定 --prefer template' : '';
          throw new Error(`缺少角色 ${name}，请先完整安装${option}`);
        }
        plan.set(path, rawTemplate);
      } else if (prefer == null) {
        conflicts.push(`${name} 已删除且模板模型字段已变更，可用 --prefer project 保留删除`);
      }
      continue;
    }

    const [source, parsed] = document(current ?? Buffer.alloc(0), name);
    if (name !== CONFIG) checkRoleName(parsed, path);
    const changes = {};
    for (const [field, value] of Object.entries(incoming)) {
      const project = fieldValue(parsed, field);
      if (project !== MISSING && !validModelValue(project)) {
        throw new Error(`无效项目模型字段 ${name} ${field}`);
      }
      if (validateOnly || project === value) continue;
      const projectHash = project === MISSING ? MISSING : digest(project);
      const baseHash = base?.[field] ?? MISSING;
      const templateChanged = incomingHashes[field] !== baseHash;
      if (projectHash === baseHash || (templateChanged && prefer === 'template')) {
        changes[field] = value;
      } else if (templateChanged && prefer == null) {
        conflicts.push(`${name} ${field}`);
      }
    }
    if (Object.keys(changes).length) pending.push([path, source, parsed, name, changes]);
  }

  if (conflicts.length) throw new Error(`DevBotFlow 模型字段冲突 ${conflicts.join(', ')}`);
  for (const [path, source, parsed, name, changes] of pending) {
    plan.set(path, edit(source, parsed, name, changes));
  }
  return { plan, fields };
}
