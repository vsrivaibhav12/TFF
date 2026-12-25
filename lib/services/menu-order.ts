// The order a person gave the menu. Items stay in their own section. Pure.
interface Item { href: string; section?: string }

/** The menu in the saved order. An item the saved order does not know keeps the place the portal gives it. */
export function orderMenu<T extends Item>(nav: T[], saved: string[]): T[] {
  if (saved.length === 0) return nav;
  const sections = [...new Set(nav.map((n) => n.section))];
  return sections.flatMap((section) => {
    const items = nav.filter((n) => n.section === section);
    const out = items.filter((n) => saved.includes(n.href)).sort((a, b) => saved.indexOf(a.href) - saved.indexOf(b.href));
    items.forEach((n, i) => { if (!saved.includes(n.href)) out.splice(i, 0, n); });
    return out;
  });
}

/** The order after dragging one item onto another. Null when they are in different sections. */
export function moveInMenu<T extends Item>(nav: T[], from: string, onto: string): string[] | null {
  const a = nav.findIndex((n) => n.href === from);
  const b = nav.findIndex((n) => n.href === onto);
  if (a < 0 || b < 0 || a === b || nav[a].section !== nav[b].section) return null;
  const hrefs = nav.map((n) => n.href);
  hrefs.splice(a, 1);
  hrefs.splice(b, 0, from);
  return hrefs;
}
