import type { DataScope } from '@pbl6/auth';
import { LocationsService } from './locations.service';
import type { SitesRepository } from './sites.repository';
import type { SitesService } from './sites.service';

const scope = { tenantId: 'tenant', customerId: 'customer', customerSiteId: 'site' } as DataScope;
const site = { id: 'site', status: 'ACTIVE', customerId: 'customer' };
const rows = [
  { id: 'building', type: 'BUILDING', parentId: null },
  { id: 'floor', type: 'FLOOR', parentId: 'building' },
  { id: 'room', type: 'ROOM', parentId: 'floor' },
].map(row => ({ ...row, status: 'ACTIVE', customerSiteId: site.id, customerSite: site }));
const tree = {
  find: async (id: string) => rows.find(row => row.id === id),
  childTypes: async (id: string) => rows.filter(row => row.parentId === id),
  update: async (id: string, input: object) => ({ ...await tree.find(id), ...input }),
  create: async (input: object) => input,
};
const service = new LocationsService(
  { load: async () => site } as unknown as SitesService,
  {
    findLocation: (_tenant: string, id: string) => tree.find(id),
    inLockedSite: (_id: string, work: (value: typeof tree) => unknown) => work(tree),
  } as unknown as SitesRepository,
);

it('allows skipping levels and moving to the root', async () => {
  await expect(service.update(scope, 'room', { parentId: 'building' })).resolves.toMatchObject({ parentId: 'building' });
  await expect(service.update(scope, 'floor', { parentId: null })).resolves.toMatchObject({ parentId: null });
});

it('checks both existing parent and children when only the type changes', async () => {
  for (const type of ['BUILDING', 'ROOM'] as const) {
    await expect(service.update(scope, 'floor', { type })).rejects.toMatchObject({ status: 422 });
  }
  await expect(service.update(scope, 'floor', { type: 'AREA' })).resolves.toMatchObject({ type: 'AREA' });
});

it('rejects inverted imports, cycles and edits outside the assigned site', async () => {
  await expect(service.create(scope, site.id, { name: 'A', type: 'AREA', parentId: 'room' })).rejects.toMatchObject({ status: 422 });
  await expect(service.update(scope, 'floor', { parentId: 'room' })).rejects.toMatchObject({ status: 422 });
  await expect(service.update({ ...scope, customerSiteId: 'other' }, 'room', { name: 'B' })).rejects.toMatchObject({ status: 404 });
});
