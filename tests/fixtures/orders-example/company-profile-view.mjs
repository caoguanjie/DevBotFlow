export function canShowCompanyEdit(actor, companyId = 'C-1') {
  return actor?.companyId === companyId && actor.role === 'admin';
}
