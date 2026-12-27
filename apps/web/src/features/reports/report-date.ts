export function shift(day: string, n: number) {
  return new Date(Date.parse(day + "T00:00:00Z") + 86400000 * n)
    .toISOString()
    .slice(0, 10);
}
