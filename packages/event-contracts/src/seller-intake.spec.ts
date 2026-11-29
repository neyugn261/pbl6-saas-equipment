import { Events, payloadProblems, routingKey } from './catalog';
const id='11111111-1111-4111-8111-111111111111';
const payload={registrationId:id,equipmentId:id,assetCode:'00001',customerId:id,customerSiteId:id,effectiveDate:'2026-11-01',commitmentVersion:4,handoverStatus:'COMPLETED',snapshot:{schema:'seller-intake.v1',serialNumber:'0000001',maintenance:{count:2,fixedDates:['2026-12-01','2027-01-01']}}};
describe('seller completion producer contract',()=>{
  it('is a new additive versioned Asset registration event with serial evidence',()=>{
    expect(routingKey(Events.SellerEquipmentHandoverCompleted)).toBe('SellerEquipmentHandoverCompleted.v1');
    expect(Events.SellerEquipmentHandoverCompleted.producer).toBe('asset-service');
    expect(Events.SellerEquipmentHandoverCompleted.aggregateType).toBe('EquipmentRegistration');
    expect(payloadProblems(Events.SellerEquipmentHandoverCompleted,payload)).toEqual([]);
  });
  it('rejects missing owner references, wrong phase, invalid effective date and unversioned snapshots',()=>{
    for(const patch of [{equipmentId:'other'},{customerId:null},{customerSiteId:''},{handoverStatus:'PENDING'},{effectiveDate:'not-a-date'},{commitmentVersion:0},{snapshot:{}}]) {
      expect(payloadProblems(Events.SellerEquipmentHandoverCompleted,{...payload,...patch}).length).toBeGreaterThan(0);
    }
  });
});
