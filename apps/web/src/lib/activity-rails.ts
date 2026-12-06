export const isTachiRail = (id: string) => /^tachi(?:$|[-:])/i.test(id);

export function selectActivityRails<T extends { id: string }>(rails: T[], hidden: string[], tachiOnly: boolean): T[] {
  if (tachiOnly) return rails.filter(rail => isTachiRail(rail.id));
  const chosen = rails.filter(rail => !hidden.includes(rail.id));
  // If a refresh removes the sole selected rail, show the available rails.
  return chosen.length ? chosen : rails;
}
