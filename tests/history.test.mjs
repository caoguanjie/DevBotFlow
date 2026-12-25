import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { test } from 'node:test';

const history = new URL('../docs/history/', import.meta.url);
const sample = '11-reviewer-samples.csv';
const files = [
  '01-整合背景与职责.md',
  '02-开发流程与案例.md',
  '03-安装与入口诊断.md',
  '04-上游更新与补丁维护.md',
  '05-模型配置与同步.md',
  '06-Explorer 使用指南 v1.md',
  '07-Researcher 使用指南 v1.md',
  '08-Worker 使用指南 v1.md',
  '09-Worker 八场景交付成本与代码质量对照实验 v1.md',
  '10-Astra Worker 推理档位与开发速度对照实验 v1.md',
  '11-Astra Reviewer 推理档位与缺陷检出能力对照实验 v1.md',
  sample,
  '12-Astra Worker 直接按 Design 开发与先写 Plan 对照实验 v1.md',
  '13-Astra Workflow 升级前后 Worker 三组对照实验 v1.md',
  'README.md',
];

function read(name) {
  return readFileSync(new URL(encodeURIComponent(name), history));
}

function markdownContent(content) {
  return content.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*$/gm, '');
}

function linkTargets(markdown) {
  return Array.from(markdown.matchAll(/\[[^\]\n]*\]\(([^()\n]+)\)/g), ([, target]) => target);
}

function markdownAnchors(markdown) {
  const anchors = new Set(Array.from(markdown.matchAll(/<a\s+id="([^"]+)"/g), ([, id]) => id));
  for (const [, heading] of markdown.matchAll(/^ {0,3}#{1,6} +(.+)$/gm)) {
    const slug = heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M} _-]/gu, '').replaceAll(' ', '-');
    let id = slug;
    for (let suffix = 1; anchors.has(id); suffix += 1) {
      id = `${slug}-${suffix}`;
    }
    anchors.add(id);
  }
  return anchors;
}

test('Astra 历史档案包含全部 14 项资料、索引和原始 CSV', () => {
  const entries = readdirSync(history, { withFileTypes: true });
  assert.deepEqual(entries.map(({ name }) => name).sort(), [...files].sort());
  assert.ok(entries.every((entry) => entry.isFile()), '档案内容须为普通文件');
  assert.equal(
    createHash('sha256').update(read(sample)).digest('hex'),
    '6cc9a9f2b1bff59f227cd65a90d64b146adfc31c2486bf6b0695bd1b3918f509',
  );
});

test('Astra 历史档案的本地链接和锚点可在档案内解析', () => {
  const documents = new Map(files.filter((name) => name.endsWith('.md'))
    .map((name) => [name, markdownContent(read(name).toString('utf8'))]));
  const anchors = new Map(Array.from(documents, ([name, markdown]) => [name, markdownAnchors(markdown)]));

  const indexTargets = linkTargets(documents.get('README.md')).map(decodeURIComponent);
  for (const name of files.filter((name) => name !== 'README.md')) {
    assert.ok(indexTargets.includes(name), `索引缺少 ${name}`);
  }

  for (const [name, markdown] of documents) {
    for (const target of linkTargets(markdown)) {
      const citation = `${name}: ${target}`;
      // 公共参考资料只做地址格式检查，测试全程离线。
      if (/^https?:\/\//.test(target)) {
        const url = new URL(target);
        assert.ok(url.hostname && !url.username && !url.password, citation);
        continue;
      }

      const [path, anchor] = target.split('#', 2).map(decodeURIComponent);
      assert.ok(!/[:\\]/.test(path) && !posix.isAbsolute(path), `非相对链接 ${citation}`);
      const destination = path ? posix.join(posix.dirname(name), path) : name;
      assert.ok(files.includes(destination), `目标不在档案内 ${citation}`);
      if (anchor) {
        assert.ok(anchors.get(destination)?.has(anchor), `找不到锚点 ${citation}`);
      }
    }
  }
});

test('Astra 历史档案记录固定来源和两处业务引用的定位', () => {
  const index = read('README.md').toString('utf8');
  assert.match(index, /3bf4fbe4f4cc7578977a34e5701d1e55ba78cb25/);
  assert.match(index, /砸我攒红包用户管理/);
  assert.match(index, /橱窗商品统一售价实施计划/);

  for (const chapter of [12, 13]) {
    const experiment = files.find((name) => name.startsWith(`${chapter}-`));
    assert.ok(linkTargets(read(experiment).toString('utf8'))
      .includes(`README.md#experiment-${chapter}-source`));
  }
  const machinePath = /(?:\bfile:\/\/|(?:^|[\s"'`])(?:[A-Za-z]:[\\/]|\/(?:Users|home|Volumes|private|tmp|opt)\/))/m;
  for (const name of files) {
    assert.doesNotMatch(read(name).toString('utf8'), machinePath, `${name} 含机器路径`);
  }
});
