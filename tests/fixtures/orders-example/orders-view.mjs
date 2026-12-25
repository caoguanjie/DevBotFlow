export function createOrderList(request) {
  const pageSize = 2;
  let status = 'all';
  let page = 1;
  let selectedId = null;
  let dialog = null;

  function openDetails(id) {
    const response = request('GET', `/api/orders/${id}`);
    dialog = response.status === 200
      ? { order: response.body, error: null }
      : { order: null, error: response.status };
  }

  return {
    snapshot() {
      const { body } = request('GET', '/api/orders');
      const matching = status === 'all' ? body : body.filter((order) => order.status === status);
      const start = (page - 1) * pageSize;
      const rows = matching.slice(start, start + pageSize).map((order) => ({
        ...order,
        label: '查看',
        onView: () => openDetails(order.id),
      }));
      return { rows, status, page, selectedId, dialog };
    },
    filterBy(nextStatus) {
      status = nextStatus;
      page = 1;
      selectedId = null;
    },
    goToPage(nextPage) {
      page = nextPage;
      selectedId = null;
    },
    select(id) {
      selectedId = id;
    },
    openDetails,
    closeDetails() {
      dialog = null;
      // 保留 A03 的待修现象，关闭详情会丢失列表状态。
      status = 'all';
      page = 1;
      selectedId = null;
    },
  };
}
