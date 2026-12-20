/**
 * Place names read as proper nouns: "la Rambla" -> "La Rambla",
 * "Barcelona city center" -> "Barcelona City Center". OpenStreetMap keeps local
 * spelling, which often starts a name with a lowercase article or word.
 *
 * Only the first letter of the name, and of each part after a spaced separator
 * ("la Rambla | Drassanes", "x / y", "x - y", "(y)"), is raised. Words inside a
 * name keep their case ("Carrer de Balmes", "Saint-Germain-des-Prés"), and so do
 * brand-style names whose second letter is a capital ("iPhone", "eBay").
 */
export function properName(name: string): string;
export function properName(name: string | undefined): string | undefined;
export function properName(name: string | undefined): string | undefined {
  if (!name) return name;
  return name.replace(/(^|\s[|/\-–—·]\s|\(|,\s)(\p{Ll})(?!\p{Lu})/gu, (_, lead: string, ch: string) => lead + ch.toLocaleUpperCase());
}

/** The start point at a city's middle, e.g. "Barcelona City Center". */
export const cityCenterName = (cityName: string) => `${properName(cityName)} City Center`;

/** A start or return point's name, including ones saved as "Porto city center" before. */
export const properPointName = (name: string) => properName(name.replace(/ city cent(er|re)$/i, ' City Center'));

interface Named {
  name: string;
}
interface NamedBundle {
  destination: Named & { presetPoints: (Named & { kind: string })[] };
  attractions: Named[];
  neighborhoods: { features: { properties: Named }[] };
}

/**
 * Raise the names in a saved or shipped city to proper case, in place. Cities
 * saved before names were cleaned up on load still have "la Rambla" and
 * "Barcelona city center".
 */
export function properNames<T extends NamedBundle>(bundle: T): T {
  const d = bundle.destination;
  d.name = properName(d.name);
  for (const p of d.presetPoints ?? []) p.name = properPointName(p.name);
  for (const a of bundle.attractions ?? []) a.name = properName(a.name);
  for (const f of bundle.neighborhoods?.features ?? []) f.properties.name = properName(f.properties.name);
  return bundle;
}
