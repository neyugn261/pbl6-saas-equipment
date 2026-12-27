import {
  PricingVisibilityInterceptor,
  redactCostPrice,
} from './pricing.interceptor';
import { firstValueFrom, of } from 'rxjs';
import type { ExecutionContext } from '@nestjs/common';
describe('Cost-price visibility', () => {
  const read = (roles: string[], permissions: string[]) => {
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          user: {
            userType: 'TENANT_STAFF',
            roles,
            permissions: new Set(permissions),
          },
        }),
      }),
    } as unknown as ExecutionContext;
    return firstValueFrom(
      new PricingVisibilityInterceptor().intercept(context, {
        handle: () =>
          of({ part: { costPrice: '120000', standardPrice: '150000' } }),
      }),
    );
  };
  it('lets the business owner review cost without granting stock mutation permission', async () => {
    expect(await read(['TENANT_ADMIN'], ['inventory:read'])).toEqual({
      part: { costPrice: '120000', standardPrice: '150000' },
    });
  });
  it('keeps service managers without cost access redacted', async () => {
    expect(await read(['SERVICE_MANAGER'], ['inventory:read'])).toEqual({
      part: { standardPrice: '150000' },
    });
  });
  it('retains existing inventory staff cost visibility', async () => {
    expect(await read(['INVENTORY_STAFF'], ['inventory:manage'])).toEqual({
      part: { costPrice: '120000', standardPrice: '150000' },
    });
  });
  it('redacts nested includes and audit snapshots without mutating the source', () => {
    const value = {
      items: [
        {
          part: { costPrice: '12.30', standardPrice: '25.00' },
          before: { cost_price: '10.00' },
          after: { costPrice: null },
        },
      ],
    };
    expect(redactCostPrice(value)).toEqual({
      items: [{ part: { standardPrice: '25.00' }, before: {}, after: {} }],
    });
    expect(value.items[0].part.costPrice).toBe('12.30');
  });
});
