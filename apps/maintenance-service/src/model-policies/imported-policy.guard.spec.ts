import type { ExecutionContext } from '@nestjs/common';
import { ImportedPolicyGuard } from './imported-policy.guard';

describe('Imported policy API', () => {
  const context = (method: string) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ method }) }),
    }) as unknown as ExecutionContext;
  it('preserves historical reads and refuses manual model policy mutations', () => {
    const guard = new ImportedPolicyGuard();
    expect(guard.canActivate(context('GET'))).toBe(true);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
      expect(() => guard.canActivate(context(method))).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ code: 'POLICY_IMPORT_REQUIRED' }),
        }),
      );
  });
});
