const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {createRequire}=require('node:module');
const assetRequire=createRequire(path.resolve(__dirname,'../../apps/asset-service/package.json'));
const {validMaintenancePackage}=assetRequire('@pbl6/event-contracts');
const {models,packageBody,seedApplianceCatalogue}=require('./appliance-packages.cjs');
test('all seven appliance types have valid 3T/6T packages with complete work plans',()=>{
  assert.equal(models.length,14);
  assert.equal(new Set(models.map(m=>m.categoryCode)).size,7);
  for(const model of models)for(const cycle of [3,6]){
    const body=packageBody(model,cycle);
    assert.equal(validMaintenancePackage(body),true,`${model.modelCode}/${cycle}`);
    assert.equal(body.plans.flatMap(p=>p.occurrences).length,12/cycle);
    assert.ok(body.plans.every(p=>p.checklist[0].title));
  }
});
test('seed imports model-only policies and authors reusable packages through owning APIs, then resumes safely',async()=>{
 const calls=[],r={state:{markers:{}},save(){},async api(method,url,actor,body){
   calls.push({method,url,actor,body});
   if(url==='/api/assets/service-catalogue/import')return{valid:true};
   if(url==='/api/assets/service-catalogue?page=1')return{items:models.map((m,i)=>({modelId:`model-${i}`,model:{modelCode:m.modelCode}}))};
   if(url.startsWith('/api/maintenance/maintenance-packages/models/'))return method==='GET'?{items:[]}:{id:'package'};
   throw Error(url);
 }};
 await seedApplianceCatalogue(r,branch=>branch);
 const rows=calls[0].body.rows;
 assert.equal(rows.length,14);
 assert.ok(rows.every(row=>!('serialNumber'in row)&&!('maintenance'in row)));
 assert.equal(calls.filter(c=>c.method==='POST'&&c.url.includes('maintenance-packages')).length,30);
 for(const row of rows){
  const source=models.find(m=>m.modelCode===row.modelCode);
  assert.equal(row.warranty.durationMonths,source.durationMonths);
 }
 const count=calls.length;await seedApplianceCatalogue(r,branch=>branch);assert.equal(calls.length,count);
});
