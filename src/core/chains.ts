/**
 * Spotting chain restaurants, cafés and bars (they aren't "unique to the area").
 * Uses OpenStreetMap's own brand tags first, then a small list of well-known
 * names for places that carry no brand tag. Only applied to food and drink.
 */

const norm = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’`.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Well-known international and national chains. Extend as needed; names are matched as whole words. */
export const CHAIN_NAMES = [
  'starbucks', 'costa coffee', 'costa', 'caffe nero', 'cafe nero', 'pret a manger', 'pret', 'greggs', 'mcdonalds', 'burger king', 'kfc',
  'subway', 'dominos', 'pizza hut', 'papa johns', 'wetherspoon', 'wetherspoons', 'nandos', 'wagamama', 'pizza express', 'prezzo', 'zizzi',
  'ask italian', 'five guys', 'taco bell', 'dunkin', 'dunkin donuts', 'tim hortons', 'panera bread', 'chipotle', 'wendys', 'dairy queen',
  'hard rock cafe', 'planet hollywood', 'hooters', 'tgi fridays', 'applebees', 'olive garden', 'red lobster', 'dennys', 'ihop',
  'itsu', 'yo sushi', 'wasabi', 'leon', 'harvester', 'toby carvery', 'beefeater', 'frankie and bennys', 'bills', 'carluccios',
  'cafe rouge', 'caffe ritazza', 'ritazza', 'krispy kreme', 'baskin robbins', 'haagen dazs', 'gong cha', 'mr bean', 'lavazza',
  'illy caffe', 'segafredo', 'columbus cafe', 'second cup', 'coffee island', 'jollibee', 'popeyes', 'chick fil a', 'sbarro', 'quiznos',
  'le pain quotidien', 'paul', 'brioche doree', 'exki', 'vapiano', 'ikea restaurant', 'tesco cafe', 'sainsburys cafe', 'asda cafe',
];

const CHAIN_RE = new RegExp(`(^| )(${CHAIN_NAMES.map((n) => norm(n).replace(/ /g, ' ')).join('|')})( |$)`);

export const isChainName = (name: string | undefined): boolean => !!name && CHAIN_RE.test(norm(name));

/**
 * A chain if OSM lists a brand with a Wikidata id (an established brand), or a
 * brand/network name that matches the place's own name, or the name is on the list.
 * A lone "brand" tag on a one-off local business isn't enough on its own.
 */
export function isChain(tags: Record<string, string | undefined>): boolean {
  if (tags['brand:wikidata']) return true;
  const brand = tags.brand ?? tags.network;
  const name = tags['name:en'] ?? tags.name;
  if (brand && name && norm(name).includes(norm(brand)) && norm(brand).length >= 3 && isChainName(brand)) return true;
  return isChainName(name) || isChainName(brand);
}

/** Categories where chains are filtered out: places to eat and drink. */
export const isFoodOrDrink = (categories: readonly string[]) => categories.includes('food') || categories.includes('nightlife');
