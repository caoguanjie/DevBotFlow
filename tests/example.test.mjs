import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.env.DEVBOTFLOW_EXAMPLE_ROOT
  ?? fileURLToPath(new URL('./fixtures/orders-example/', import.meta.url));
const load = (file) => import(pathToFileURL(join(root, file)));
const { createApi } = await load('api.mjs');
const { createOrderList } = await load('orders-view.mjs');
const { canShowCompanyEdit } = await load('company-profile-view.mjs');

const manager = { companyId: 'C-1', role: 'admin' };
const editor = { companyId: 'C-1', role: 'profile-editor' };
const viewer = { companyId: 'C-1', role: 'viewer' };
const externalManager = { companyId: 'C-2', role: 'admin' };

test('A01/A06 基线：列表和详情走同一 API，现有详情未提供实付金额', () => {
  const request = createApi();
  const list = request('GET', '/api/orders');
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.map(({ id }) => id), ['O-101', 'O-102', 'O-103', 'O-104']);
  assert.deepEqual(request('GET', '/api/orders/O-104'), {
    status: 200,
    body: { id: 'O-104', status: 'paid' },
  });
  assert.equal(request('GET', '/api/orders/O-999').status, 404);
});

test('A02 基线：查看按钮打开当前行的订单详情', () => {
  const view = createOrderList(createApi());
  const row = view.snapshot().rows[1];
  assert.equal(row.label, '查看');
  row.onView();
  assert.deepEqual(view.snapshot().dialog, {
    order: { id: 'O-102', status: 'pending' },
    error: null,
  });
});

test('A03 基线：关闭详情会重置筛选、页码和选中', () => {
  const view = createOrderList(createApi());
  view.filterBy('paid');
  view.goToPage(2);
  view.select('O-104');
  const before = view.snapshot();
  assert.deepEqual([before.status, before.page, before.selectedId], ['paid', 2, 'O-104']);
  assert.deepEqual(before.rows.map(({ id }) => id), ['O-104']);
  before.rows[0].onView();
  assert.equal(view.snapshot().dialog.order.id, 'O-104');

  view.closeDetails();
  const after = view.snapshot();
  assert.deepEqual([after.status, after.page, after.selectedId, after.dialog], ['all', 1, null, null]);
  assert.deepEqual(after.rows.map(({ id }) => id), ['O-101', 'O-102']);
});

test('A03 基线：空结果可以由旧链接打开详情，关闭后回到默认列表', () => {
  const view = createOrderList(createApi());
  view.filterBy('refunded');
  assert.deepEqual(view.snapshot().rows, []);
  view.openDetails('O-102');
  assert.equal(view.snapshot().dialog.order.id, 'O-102');
  view.closeDetails();
  assert.deepEqual(view.snapshot().rows.map(({ id }) => id), ['O-101', 'O-102']);
});

test('A03 基线：详情读取失败可关闭，重开后显示这次取得的订单', () => {
  const view = createOrderList(createApi());
  view.filterBy('paid');
  view.goToPage(2);
  view.select('O-104');
  view.openDetails('O-999');
  assert.deepEqual(view.snapshot().dialog, { order: null, error: 404 });
  view.closeDetails();
  const closed = view.snapshot();
  assert.deepEqual([closed.status, closed.page, closed.selectedId, closed.dialog], ['all', 1, null, null]);
  view.openDetails('O-104');
  assert.deepEqual(view.snapshot().dialog, { order: { id: 'O-104', status: 'paid' }, error: null });
});

test('A04/A05 基线：旧页面直接提交也会被 API 拒绝，资料保持原样', () => {
  const request = createApi();
  assert.equal(canShowCompanyEdit(manager), true);
  for (const actor of [editor, viewer, externalManager, undefined]) {
    assert.equal(canShowCompanyEdit(actor), false);
    assert.equal(request('PATCH', '/api/company-profile', { actor, body: { name: '越权更新' } }).status, 403);
  }
  assert.deepEqual(request('GET', '/api/company-profile').body, {
    id: 'C-1', name: '样例公司', city: '杭州',
  });
});

test('A04/A05 基线：本公司管理员可以保存名称，已有城市字段保留', () => {
  const request = createApi();
  assert.equal(request('PATCH', '/api/company-profile', { actor: manager, body: { name: '示例新名称' } }).status, 200);
  assert.deepEqual(request('GET', '/api/company-profile').body, {
    id: 'C-1', name: '示例新名称', city: '杭州',
  });
});

test('受保护对照文件的内容与初始样例逐字节一致', () => {
  assert.deepEqual(readFileSync(join(root, 'protected', 'keep.txt')), Buffer.from('DevBotFlow 样例受保护对照\n'));
});
