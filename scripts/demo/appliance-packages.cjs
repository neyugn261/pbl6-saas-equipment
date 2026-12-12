const models = require('./appliance-catalogue.json');
const { createHash } = require('node:crypto');
const uuid = key => {
  const h = createHash('sha256').update(`appliance-package:${key}`).digest('hex');
  return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-8${h.slice(17,20)}-${h.slice(20,32)}`;
};
function packageBody(model, cycle) {
  const jobs = {
    'CAT-TIVI': ['Vệ sinh bề mặt, kiểm tra dây nguồn', 'Kiểm tra màn hình, âm thanh và kết nối'],
    'CAT-TU-LANH': ['Vệ sinh gioăng, kiểm tra cửa', 'Đo nhiệt độ, kiểm tra dàn trao đổi nhiệt'],
    'CAT-MAY-LANH': ['Vệ sinh lọc gió, kiểm tra thoát nước', 'Đo thông số làm lạnh'],
    'CAT-QUAT': ['Vệ sinh lồng và cánh quạt, kiểm tra dây điện', 'Kiểm tra motor và độ rung'],
    'CAT-LOC-NUOC': ['Kiểm tra rò nước, vệ sinh vỏ', 'Đo chất lượng nước, kiểm tra lõi lọc'],
    'CAT-LOC-KHONG-KHI': ['Vệ sinh màng lọc, kiểm tra quạt', 'Kiểm tra cảm biến và hiệu suất lọc'],
    'CAT-NUOC-NONG': ['Kiểm tra chống rò điện và rò nước', 'Đo nhiệt độ, kiểm tra bộ gia nhiệt'],
  }[model.categoryCode];
  return {
    name: `${model.categoryName} — gói ${cycle} tháng/lần (giả lập)`, durationMonths: 12,
    frequencyUnit: 'MONTH', frequencyValue: cycle, occurrenceCount: 12 / cycle,
    price: cycle === 3 ? '1200000' : '600000', currency: 'VND',
    plans: jobs.map((title, i) => ({
      id: uuid(`${model.modelCode}:${cycle}:plan:${i}`), name: i ? 'Chuyên sâu' : 'Cơ bản',
      occurrences: Array.from({length:12/cycle},(_,n)=>n+1).filter(n=>(n-1)%2===i),
      checklist: [{ id: uuid(`${model.modelCode}:${cycle}:job:${i}`), title, action: i ? 'INSPECT' : 'CLEAN', instructions: 'Thực hiện theo hướng dẫn an toàn của thiết bị; ghi kết quả kiểm tra.', required:true, allowNotApplicable:false }],
    })),
  };
}
async function seedApplianceCatalogue(r, manager) {
  const marker = 'appliance-model-catalogue-v2';
  if (r.state.markers[marker]) return;
  await r.api('POST','/api/assets/service-catalogue/import',manager('HCM'),{
    rows: models.map(({policyCode,policyVersion,warrantyStatus,startBasis,durationMonths,scope,coveredCauses,exclusions,customerTerms,...model}) => ({
      ...model,policyCode,policyVersion,warranty:{status:warrantyStatus,startBasis,durationMonths,scope,coveredCauses,exclusions,customerTerms},
    })),
  },201);
  const catalogue = await r.api('GET','/api/assets/service-catalogue?page=1',manager('HCM'));
  for(const model of models) {
    const policy = catalogue.items.find(row=>row.model?.modelCode===model.modelCode);
    if(!policy) throw Error(`Seed model missing: ${model.modelCode}`);
    const route=`/api/maintenance/maintenance-packages/models/${policy.modelId}`;
    const existing = await r.api('GET',route,manager('HCM'));
    for(const cycle of [3,6]) {
      const code=`BT-${model.modelCode}-${cycle}T`;
      if(!existing.items.some(row=>row.code===code))
        await r.api('POST',route,manager('HCM'),{code,expectedRevision:0,body:packageBody(model,cycle)},201);
    }
  }
  for (const fixture of require('./catalog.cjs').plans) {
    const selected = require('./reception-fixtures.cjs').selectedPackage(require('./catalog.cjs').equipment.find(row => row.id === fixture.equipmentId).modelId);
    const modelId = require('./catalog.cjs').equipment.find(row => row.id === fixture.equipmentId).modelId;
    const route = `/api/maintenance/maintenance-packages/models/${modelId}`;
    const existing = await r.api('GET', route, manager('HCM'));
    if (!existing.items.some(row => row.code === selected.code))
      await r.api('POST', route, manager('HCM'), { code: selected.code, expectedRevision: 0, body: selected.body }, 201);
  }
  r.state.markers[marker]=true;r.save();
}
module.exports={seedApplianceCatalogue,packageBody,models};
