
import { isHigherPlan, reachedLimits, supportsUpgrade } from './upgrade-policy';
const basic = { planCode: 'BASIC', equipmentLimit: 500, userLimit: 10, branchLimit: 1 };
const standard = { code: 'STANDARD', active: true, equipmentLimit: 3000, userLimit: 50, branchLimit: 5 };
describe('upgrade proposal eligibility', () => {
  it.each(['BASIC', 'STANDARD', 'basic'])('supports source %s', code => expect(supportsUpgrade(code)).toBe(true));
  it.each(['PREMIUM', 'CUSTOM', ''])('excludes source %s', code => expect(supportsUpgrade(code)).toBe(false));
  it('does not offer below-limit usage', () => expect(reachedLimits({ equipment: 499, users: {total:9}, branches:0 }, basic)).toEqual([]));
  it('offers exactly at the limit and above, for each resource', () =>
    expect(reachedLimits({ equipment:500, users:{total:11}, branches:1 },basic)).toEqual(['equipment','users','branches']));
  it('never infers an effective contract or unknown usage', () => {
    expect(reachedLimits({equipment:900,users:null,branches:3},null)).toEqual([]);
    expect(reachedLimits({equipment:null,users:null,branches:0},basic)).toEqual([]);
  });
  it('offers an active higher tier which accommodates current usage', () =>
    expect(isHigherPlan(standard,basic,{equipment:500,users:{total:10},branches:1})).toBe(true));
  it('rejects inactive, same-tier, reduced-limit and insufficient targets', () => {
    const usage={equipment:500,users:{total:10},branches:1};
    for (const plan of [{...standard,active:false},{...standard,code:'BASIC'},{...standard,userLimit:5},{...standard,equipmentLimit:499}])
      expect(isHigherPlan(plan,basic,usage)).toBe(false);
    expect(isHigherPlan(standard,basic,{...usage,equipment:3001})).toBe(false);
  });
});
