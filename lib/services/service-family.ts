// Which kind of work a service is, read from its name, so its tile is the same colour on every screen.
export type ServiceFamily = 'gst' | 'income_tax' | 'roc' | 'other';

const RULES: Array<[ServiceFamily, RegExp]> = [
  ['gst', /\bgst|\be-?way\b|\be-?invoic|\bcmp-?\d/i],
  ['roc', /\b(roc|mca|aoc|mgt|adt|dir|dpt|msme-?1|inc|llp|company|companies|incorporation|din|form ?(8|11))\b/i],
  ['income_tax', /\b(it|itr|tds|tcs|income|advance tax|tax audit|26q|24q|27q|3cb|3cd|15ca|15cb)\b/i],
];
const LABEL: Record<Exclude<ServiceFamily, 'other'>, string> = { gst: 'GST', income_tax: 'IT', roc: 'ROC' };

export function serviceFamily(name: string | null | undefined): ServiceFamily {
  return RULES.find(([, re]) => re.test(name ?? ''))?.[0] ?? 'other';
}

/** The two or three letters on the tile. TDS keeps its own name, as the team calls it that. */
export function serviceLabel(name: string | null | undefined): string {
  const n = name ?? '';
  if (/\btds\b/i.test(n)) return 'TDS';
  const f = serviceFamily(n);
  if (f !== 'other') return LABEL[f];
  const words = n.match(/[A-Za-z0-9]+/g) ?? [];
  return (words.length > 1 ? words.map((w) => w[0]).join('') : words[0] ?? '?').slice(0, 3).toUpperCase();
}
