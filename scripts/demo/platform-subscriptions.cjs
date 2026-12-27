const { tenant: minhPhat } = require('./catalog.cjs');

function endOfPeriod(day) {
  const d = new Date(day), month = d.getUTCMonth() + 12;
  const end = new Date(Date.UTC(d.getUTCFullYear(), month, Math.min(d.getUTCDate(), new Date(Date.UTC(d.getUTCFullYear(), month + 1, 0)).getUTCDate())));
  return { endsOn: new Date(+end - 86400000).toISOString().slice(0, 10), next: end.toISOString().slice(0, 10) };
}

// The original MP fixture has a legal contract but no commercial period.
async function seedTenantSubscription(runtime, token, basic) {
  if (!basic) return;
  const path = '/api/organization/tenants/' + minhPhat.id + '/contracts';
  const terms = await runtime.api('GET', '/api/organization/platform/tenants/' + minhPhat.id + '/subscription', token);
  if (terms.state !== 'MISSING_TERMS') return;
  const contracts = await runtime.api('GET', path + '?q=PBL6-DEMO-MP', token);
  const original = contracts.items.find(c => c.number === 'PBL6-DEMO-MP');
  if (!original || original.revision !== 1 || original.status === 'TERMINATED' || original.plan !== 'BASIC') return;
  const start = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const { endsOn } = endOfPeriod(start);
  if (endsOn <= original.endsOn) return;
  await runtime.api('POST', path + '/' + original.id + '/renew', token, {
    signedOn: start, startsOn: start, endsOn, planId: basic.id, plan: basic.code, months: 12,
    platformRepresentative: original.platformRepresentative, vendorRepresentative: original.vendorRepresentative,
    scope: original.scope, reason: 'Minh họa theo dõi hạn mức và đề xuất nâng cấp gói của Minh Phát.',
  }, 201);
}

/** Idempotent illustrative catalogue. Never updates prices chosen by an administrator. */
async function seedPlatformSubscriptions(runtime, platformToken) {
  const plans = require('./subscription-plans.json');
  for (const plan of plans) {
    const result = await runtime.api('GET', `/api/organization/platform/plans?q=${plan.code}&pageSize=100`, platformToken);
    if (!result.items.some(row => row.code === plan.code)) await runtime.api('POST', '/api/organization/platform/plans', platformToken,
      { ...plan, active: true, description: 'Dữ liệu minh họa PBL6; không phải bảng giá thương mại đã duyệt.' }, 201);
  }
  const O = '/api/organization';
  const catalogue = await runtime.api('GET', `${O}/platform/plans?active=true&pageSize=100`, platformToken);
  await seedTenantSubscription(runtime, platformToken, catalogue.items.find(p => p.code === 'BASIC'));
  const existing = await runtime.api('GET', `${O}/tenants?q=SERVIO-PA-DEMO&pageSize=100`, platformToken);
  const tenant = existing.items.find(t => t.code === 'SERVIO-PA-DEMO') ?? await runtime.api('POST', `${O}/tenants`, platformToken,
    { code: 'SERVIO-PA-DEMO', name: 'Doanh nghiệp minh họa thuê bao Servio' }, 201);
  const current = await runtime.api('GET', `${O}/tenants/${tenant.id}/contracts?pageSize=100`, platformToken);
  const existingContract = current.items.find(c => c.number === 'DEMO-SUBSCRIPTION-001');
  if (existingContract && (existingContract.revision > 1 || existingContract.status === 'TERMINATED')) return;
  const standard = catalogue.items.find(p => p.code === 'STANDARD');
  const premium = catalogue.items.find(p => p.code === 'PREMIUM');
  if (!standard || !premium) return; // Respect withdrawal, never silently reopen a plan.
  const start = existingContract?.startsOn ?? new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const term = endOfPeriod(start), nextTerm = endOfPeriod(term.next);
  const legal = { platformRepresentative: 'Đại diện Servio (demo)', vendorRepresentative: 'Đại diện doanh nghiệp (demo)',
    signedOn: start, scope: 'Dữ liệu minh họa thuê bao phần mềm; không phải hợp đồng thương mại thật.', months: 12, discountBps: 1000 };
  const first = existingContract ?? await runtime.api('POST', `${O}/tenants/${tenant.id}/contracts`, platformToken, {
    ...legal, number: 'DEMO-SUBSCRIPTION-001', startsOn: start, endsOn: term.endsOn, planId: standard.id, plan: standard.code,
  }, 201);
  await runtime.api('POST', `${O}/tenants/${tenant.id}/contracts/${first.id}/renew`, platformToken, {
    ...legal, startsOn: term.next, endsOn: nextTerm.endsOn, planId: premium.id, plan: premium.code, reason: 'Minh họa ký gia hạn sớm; kỳ hiện tại giữ nguyên',
  }, 201);
}
module.exports = { seedPlatformSubscriptions, seedTenantSubscription };
