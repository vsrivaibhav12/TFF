/** The people named in one cell of a sheet, the main person first: one name, or several with commas or semicolons between. */
export function matchPeople(text: string | undefined, byName: Map<string, string>): { ids: string[] } | { unknown: string } {
  const find = (name: string) => byName.get(name.toLowerCase().trim());
  if (!text?.trim()) return { ids: [] };
  const whole = find(text); // a name may itself contain a comma
  if (whole) return { ids: [whole] };
  const names = text.split(/[,;]/).map((n) => n.trim()).filter(Boolean);
  const missing = names.find((n) => !find(n));
  return missing || names.length === 0 ? { unknown: missing ?? text } : { ids: [...new Set(names.map((n) => find(n)!))] };
}
