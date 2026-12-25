export type Room = { id: string; parentId: string | null; name: string; type: string; status: string };
export function roomPaths(rooms: Room[]) {
  const byId = new Map(rooms.map(room => [room.id, room]));
  return rooms.map(room => {
    const path: string[] = [];
    const seen = new Set<string>();
    let node: Room | undefined = room;
    while (node && !seen.has(node.id)) {
      seen.add(node.id);
      path.unshift(node.name);
      node = node.parentId ? byId.get(node.parentId) : undefined;
    }
    return { ...room, path: path.join(' › ') };
  }).sort((a, b) => a.path.localeCompare(b.path, 'vi'));
}
