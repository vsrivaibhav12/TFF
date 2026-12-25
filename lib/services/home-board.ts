// Where each panel of a home page sits, as the person arranged it. Pure.
export const ZONES = ['top', 'main', 'side', 'bottom'] as const;
export type Zone = (typeof ZONES)[number];
export type BoardLayout = Record<Zone | 'hidden', string[]>;
export interface PanelPlace { id: string; zone: Zone }

const PLACES = [...ZONES, 'hidden'] as const;

/** What was saved, made to fit today's panels: gone ones are dropped, new ones appear where the page puts them. */
export function placePanels(saved: unknown, panels: PanelPlace[]): BoardLayout {
  const known = new Set(panels.map((p) => p.id));
  const seen = new Set<string>();
  const from = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const out = Object.fromEntries(PLACES.map((z) => {
    const ids = Array.isArray(from[z]) ? (from[z] as unknown[]) : [];
    return [z, ids.filter((id): id is string => typeof id === 'string' && known.has(id) && !seen.has(id) && !!seen.add(id))];
  })) as BoardLayout;
  for (const p of panels) {
    if (seen.has(p.id)) continue;
    // After the nearest earlier panel of the same place that is still there.
    const before = panels.slice(0, panels.indexOf(p)).filter((x) => x.zone === p.zone).map((x) => out[p.zone].indexOf(x.id)).filter((i) => i >= 0);
    out[p.zone].splice(before.length ? Math.max(...before) + 1 : 0, 0, p.id);
    seen.add(p.id);
  }
  return out;
}

/** Put a panel before another one, or last in a place. */
export function movePanel(layout: BoardLayout, id: string, to: Zone | 'hidden', before: string | null = null): BoardLayout {
  if (before === id) return layout;
  const out = Object.fromEntries(PLACES.map((z) => [z, layout[z].filter((x) => x !== id)])) as BoardLayout;
  const at = before === null ? -1 : out[to].indexOf(before);
  out[to].splice(at < 0 ? out[to].length : at, 0, id);
  return out;
}

/** One step up or down within its place. */
export function nudgePanel(layout: BoardLayout, id: string, step: 1 | -1): BoardLayout {
  const zone = ZONES.find((z) => layout[z].includes(id));
  if (!zone) return layout;
  const list = layout[zone];
  const to = list.indexOf(id) + step;
  if (to < 0 || to >= list.length) return layout;
  const next = list.filter((x) => x !== id);
  next.splice(to, 0, id);
  return { ...layout, [zone]: next };
}
