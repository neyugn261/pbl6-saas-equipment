import { batchGroupKey, mapBatchSchedule } from './batch-schedule';
import { calculateSchedulePreview } from './planning.calculator';
import type { PlanningScheduleDto } from './planning.dto';

const dto: PlanningScheduleDto = {
  items: [],
  name: 'Bảo trì lô',
  branchId: 'branch',
  sourceMode: 'CUSTOM_COMMITMENT',
  scheduleMode: 'RECURRING',
  frequencyUnit: 'MONTH',
  frequencyValue: 99,
  firstDueDate: '2026-01-01',
  maxOccurrences: 99,
  checklist: [],
};
describe('Batch maintenance mapping', () => {
  it('retains the original delivery day across month-end and ignores attempts to replace the source cadence', () => {
    const schedule = mapBatchSchedule({ ...dto, scheduleMode: 'FIXED_DATES', fixedDates: ['2026-03-01', '2026-04-01'] },
      { maintenanceCount: '2', frequencyUnit: 'MONTH', frequencyValue: '1' }, '2026-01-31');
    const result = calculateSchedulePreview({ dto: schedule, effectiveDate: '2026-01-31', commitmentEndDate: null,
      warrantyEndDate: null, handoverCompleted: true });
    expect(schedule.scheduleMode).toBe('RECURRING');
    expect(result.occurrences).toEqual(['2026-02-28', '2026-03-31']);
    expect(result.anchorDate).toBe('2026-01-31');
  });
  it('separates batches, models, customers, sites and differing terms', () => {
    const key = batchGroupKey(
      'customer-a',
      'model-a',
      'LO-01',
      { maintenanceCount: '2' },
      'reg-1',
      'site-a',
    );
    expect(
      batchGroupKey(
        'customer-a',
        'model-a',
        'LO-01',
        { maintenanceCount: '2' },
        'reg-2',
        'site-a',
      ),
    ).toBe(key);
    for (const args of [
      [
        'customer-a',
        'model-a',
        'LO-02',
        { maintenanceCount: '2' },
        'reg-2',
        'site-a',
      ],
      [
        'customer-b',
        'model-a',
        'LO-01',
        { maintenanceCount: '2' },
        'reg-2',
        'site-a',
      ],
      [
        'customer-a',
        'model-b',
        'LO-01',
        { maintenanceCount: '2' },
        'reg-2',
        'site-a',
      ],
      [
        'customer-a',
        'model-a',
        'LO-01',
        { maintenanceCount: '4' },
        'reg-2',
        'site-a',
      ],
      [
        'customer-a',
        'model-a',
        'LO-01',
        { maintenanceCount: '2' },
        'reg-2',
        'site-b',
      ],
    ] as const)
      expect(
        batchGroupKey(args[0], args[1], args[2], args[3], args[4], args[5]),
      ).not.toBe(key);
  });
  it('maps source count and frequency per serial; submitted overrides cannot replace rights', () => {
    const terms = {
      maintenanceCount: '2',
      frequencyUnit: 'MONTH',
      frequencyValue: '6',
    };
    expect(mapBatchSchedule(dto, terms, '2026-01-10')).toMatchObject({
      maxOccurrences: 2,
      frequencyValue: 6,
      firstDueDate: '2026-07-10',
    });
    expect(mapBatchSchedule(dto, terms, '2026-02-10')).toMatchObject({
      firstDueDate: '2026-08-10',
    });
  });
  it('uses exact fixed dates and rejects contradictory counts', () => {
    expect(
      mapBatchSchedule(
        dto,
        { maintenanceCount: '2', fixedDates: '2026-12-01;2027-06-01' },
        null,
      ),
    ).toMatchObject({
      scheduleMode: 'FIXED_DATES',
      maxOccurrences: 2,
      fixedDates: ['2026-12-01', '2027-06-01'],
    });
    expect(() =>
      mapBatchSchedule(
        dto,
        { maintenanceCount: '3', fixedDates: '2026-12-01' },
        null,
      ),
    ).toThrow();
  });
  it('does not invent a cycle for count-only input or accept a lot-wide count as per-device rights', () => {
    expect(() =>
      mapBatchSchedule(
        { ...dto, frequencyValue: undefined },
        { maintenanceCount: '2' },
        '2026-01-01',
      ),
    ).toThrow();
    expect(() =>
      mapBatchSchedule(
        dto,
        { countBasis: 'PER_BATCH', maintenanceCount: '2' },
        '2026-01-01',
      ),
    ).toThrow();
  });
  it('enforces source expiry and flags schedules that cannot deliver the committed count', () => {
    const schedule = mapBatchSchedule(
      dto,
      { maintenanceCount: '2', frequencyUnit: 'MONTH', frequencyValue: '6' },
      '2026-01-01',
    );
    const result = calculateSchedulePreview({
      dto: schedule,
      effectiveDate: '2026-01-01',
      commitmentEndDate: '2026-12-31',
      warrantyEndDate: null,
      handoverCompleted: true,
    });
    expect(result.errorCode).toBe('COMMITMENT_COUNT_OUTSIDE_TERM');
    const valid = calculateSchedulePreview({
      dto: schedule,
      effectiveDate: '2026-01-01',
      commitmentEndDate: '2027-01-01',
      warrantyEndDate: null,
      handoverCompleted: true,
    });
    expect(valid.error).toBeNull();
    expect(valid.endDate).toBe('2027-01-01');
  });
});
