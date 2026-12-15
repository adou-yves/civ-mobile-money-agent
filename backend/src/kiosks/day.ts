/** [start, end) of a calendar day in ISO form. Côte d'Ivoire is UTC+0 all year. */
export function dayRange(day: string): [string, string] {
  const from = `${day}T00:00:00.000Z`;
  return [from, new Date(Date.parse(from) + 864e5).toISOString()];
}
