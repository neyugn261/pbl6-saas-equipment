import test from 'node:test';
import assert from 'node:assert/strict';
import { hooks, nodes, webTab } from './helpers/web-tab.mjs';

test('location names select the filter without toggling the branch, and selection propagates to nested rooms', () => {
  const tab = webTab(() => { throw Error('Unexpected network'); }), h = hooks(), selected = [];
  const { LocationTreeView } = tab.load('features/workspace/LocationTreeView.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx,
    'lucide-react': { Building2: 'building', DoorOpen: 'room', Layers: 'floor', MapPin: 'pin' },
    '../../api/client': { api: {} }, '../../auth/session': tab.session,
    '../../routes/registration-data': { useDirectory: () => ({}) },
    './location-tree': tab.load('features/workspace/location-tree.ts'), './management.css': {},
  });
  const view = LocationTreeView({ locations: [
    { id: 'area', name: 'Khu kỹ thuật', type: 'AREA' },
    { id: 'room', parentId: 'area', name: 'Phòng vận hành', type: 'ROOM' },
  ], selectedLocationId: 'room', onSelectLocation: id => selected.push(id) });
  const [root] = nodes(view, node => typeof node.type === 'function');
  const parent = root.type(root.props);
  const [child] = nodes(parent, node => typeof node.type === 'function');
  const room = child.type(child.props);
  const [button] = nodes(room, node => node.type === 'button');
  assert.equal(button.props['aria-pressed'], true);
  let prevented = false, stopped = false;
  button.props.onClick({ preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
  assert.deepEqual(selected, ['room']);
  assert.equal(prevented && stopped, true);
  nodes(parent, node => node.type === 'button')[0].props.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(selected, ['room', 'area']);
  assert.equal(nodes(parent, node => node.type === 'details')[0].props.open, true);
});


test('occupied locations keep ancestors, remove empty branches after a move, and preserve unknown counts', () => {
  const tab = webTab(async () => {});
  const { buildLocationTree } = tab.load('features/workspace/location-tree.ts');
  const rows = [
    { id: 'building', name: 'Tòa nhà' },
    { id: 'floor', name: 'Tầng 1', parentId: 'building' },
    { id: 'old', name: 'Phòng cũ', parentId: 'floor' },
    { id: 'new', name: 'Phòng mới', parentId: 'floor' },
    { id: 'empty', name: 'Khu trống' },
  ];
  const current = buildLocationTree(rows, { new: 2 }, true);
  assert.deepEqual(Array.from(current.roots, node => node.id), ['building']);
  const floor = current.roots[0].children[0];
  assert.equal(floor.equipmentCount, 2);
  assert.deepEqual(Array.from(floor.children, node => node.id), ['new']);
  assert.equal(buildLocationTree(rows, {}, true).roots.length, 0);
  assert.equal(buildLocationTree(rows, undefined, true).roots.length, 2);
  assert.equal(buildLocationTree(rows, { new: 2 }).roots.length, 2);
});
