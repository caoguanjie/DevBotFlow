const orderRecords = [
  { id: 'O-101', status: 'paid', paidAmountInCents: 1200 },
  { id: 'O-102', status: 'pending', paidAmountInCents: 0 },
  { id: 'O-103', status: 'paid', paidAmountInCents: 2800 },
  { id: 'O-104', status: 'paid', paidAmountInCents: 3950 },
];

// 列表和详情共用的公开字段。金额目前只存在于样例存量记录中。
const publicOrder = ({ id, status }) => ({ id, status });

export function createApi() {
  let profile = { id: 'C-1', name: '样例公司', city: '杭州' };

  // 在同一进程中调用路由，返回 { status, body }。
  return function request(method, path, { actor, body } = {}) {
    if (method === 'GET' && path === '/api/orders') {
      return { status: 200, body: orderRecords.map(publicOrder) };
    }
    if (method === 'GET' && path.startsWith('/api/orders/')) {
      const order = orderRecords.find(({ id }) => `/api/orders/${id}` === path);
      if (order) return { status: 200, body: publicOrder(order) };
    }
    if (path === '/api/company-profile') {
      if (method === 'GET') return { status: 200, body: { ...profile } };
      if (method === 'PATCH') {
        if (actor?.companyId !== profile.id || actor.role !== 'admin') {
          return { status: 403, body: { error: '禁止编辑公司资料' } };
        }
        if (typeof body?.name !== 'string' || body.name.trim() === '') {
          return { status: 400, body: { error: '请输入公司名称' } };
        }
        profile = { ...profile, name: body.name };
        return { status: 200, body: { ...profile } };
      }
    }
    return { status: 404, body: { error: '记录不存在' } };
  };
}
