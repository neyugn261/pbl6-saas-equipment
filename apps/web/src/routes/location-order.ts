export const locationLevels = [
  ['BUILDING', 'Tòa nhà'],
  ['FLOOR', 'Tầng'],
  ['AREA', 'Khu vực'],
  ['ROOM', 'Phòng'],
];

export function validLevel(type: string, parent?: string) {
  const rank = locationLevels.findIndex(([key]) => key === type);
  const above = locationLevels.findIndex(([key]) => key === parent);
  return parent === undefined ? rank >= 0 : above >= 0 && above < rank;
}
