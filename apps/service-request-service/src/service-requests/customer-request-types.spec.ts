import { validateSync } from 'class-validator';
import { CreateServiceRequestDto, REQUEST_TYPES } from './dto';
import { Forward } from './issues.controller';

describe('Customer Admin support needs', () => {
  for (const Dto of [CreateServiceRequestDto, Forward]) {
    it.each(['REPAIR', 'MAINTENANCE', 'WARRANTY', 'INSPECTION', 'OTHER', undefined])(
      Dto.name + ' validates %s',
      type => {
        const dto = Object.assign(new Dto(), {
          equipmentId: '00000000-0000-4000-8000-000000001101',
          type, title: 'Equipment', description: 'Service requested',
        });
        expect(validateSync(dto).map(error => error.property)).toEqual(
          type === 'REPAIR' || type === 'MAINTENANCE' ? [] : ['type'],
        );
      },
    );
  }

  it('retains historical classifications for existing requests', () => {
    expect(REQUEST_TYPES).toEqual(expect.arrayContaining(['WARRANTY', 'INSPECTION']));
  });
});
