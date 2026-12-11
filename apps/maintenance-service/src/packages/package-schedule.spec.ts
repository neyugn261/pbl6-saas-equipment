import { randomUUID } from 'node:crypto';
import {
  validMaintenancePackage,
  type MaintenancePackageBody,
} from '@pbl6/event-contracts';
import { packageSchedules } from './package-schedule';
import type { PlanningScheduleDto } from '../planning/planning.dto';
const item = () => ({
  id: randomUUID(),
  title: 'Đo áp suất',
  action: 'MEASURE' as const,
  instructions: 'Ghi thông số trước/sau',
  required: true,
  allowNotApplicable: false,
});
const body = (): MaintenancePackageBody => ({
  name: 'Gói 12 tháng',
  durationMonths: 12,
  frequencyUnit: 'MONTH',
  frequencyValue: 3,
  occurrenceCount: 4,
  price: '1200000',
  currency: 'VND',
  plans: [
    {
      id: randomUUID(),
      name: 'Cơ bản',
      occurrences: [1, 3],
      checklist: [item()],
    },
    {
      id: randomUUID(),
      name: 'Chuyên sâu',
      occurrences: [2, 4],
      checklist: [item()],
    },
  ],
});
const dto = {
  branchId: randomUUID(),
  items: [],
  name: 'Không dùng tên tùy chỉnh',
  checklist: [],
  sourceMode: 'CUSTOM_COMMITMENT',
  scheduleMode: 'RECURRING',
} as PlanningScheduleDto;
describe('Package visit mapping', () => {
  it('maps alternating work plans to exact dates, using the frozen total price and checklist', () => {
    const source = body();
    expect(validMaintenancePackage(source)).toBe(true);
    const mapped = packageSchedules(dto, JSON.stringify(source), '2026-12-10');
    expect(mapped.map((row) => row.fixedDates)).toEqual([
      ['2027-03-10', '2027-09-10'],
      ['2027-06-10', '2027-12-10'],
    ]);
    expect(mapped[0].checklist).toEqual(source.plans[0].checklist);
    expect(mapped[0].description).toContain('1200000 VND/thiết bị');
    expect(
      mapped.every(
        (row) => row.maxOccurrences === 2 && row.scheduleMode === 'FIXED_DATES',
      ),
    ).toBe(true);
    source.price = '2400000'; // changing today's package cannot mutate this returned snapshot
    expect(mapped[0].description).toContain('1200000');
  });
  it('keeps the original month-end anchor for all visits', () => {
    const source = body();
    source.frequencyValue = 1;
    source.plans[0].occurrences = [1, 3];
    const mapped = packageSchedules(dto, JSON.stringify(source), '2027-01-31');
    expect(mapped.map((row) => row.fixedDates)).toEqual([
      ['2027-02-28', '2027-04-30'],
      ['2027-03-31', '2027-05-31'],
    ]);
  });
  it.each([
    'duplicate',
    'missing',
    'wrong-price',
    'outside-term',
    'empty-checklist',
  ])('rejects invalid package: %s', (kind) => {
    const source = body();
    if (kind === 'duplicate') source.plans[1].occurrences = [1, 4];
    if (kind === 'missing') source.plans[1].occurrences = [2];
    if (kind === 'wrong-price') source.price = '-100';
    if (kind === 'outside-term') source.durationMonths = 6;
    if (kind === 'empty-checklist') source.plans[0].checklist = [];
    expect(validMaintenancePackage(source)).toBe(false);
    expect(() =>
      packageSchedules(dto, JSON.stringify(source), '2026-12-10'),
    ).toThrow();
  });
  it('keeps pending delivery unplanned until a real start date is available', () => {
    expect(() => packageSchedules(dto, JSON.stringify(body()), null)).toThrow(
      'Chưa có ngày bàn giao',
    );
  });
});
