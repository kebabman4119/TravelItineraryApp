import { applyGuide, areaNameParts, checkedNoWarning, cityLine, findingFor, mentions, staySafeSection, type SafetyGuide } from '../src/core/safetyGuide';
import { pickGuideTitles } from '../src/data/sources/live/safetyGuide';
import type { NeighborhoodFeature } from '../src/core/types';

// Excerpt of Wikivoyage "Lisbon" (CC BY-SA), as read 2026-12-19.
const LISBON = `==Sleep==
Hotels.

==Stay safe==
Lisbon is generally safe, but use common sense precautions, especially at train stations and on public transport.

Some areas are best avoided late at night because of the risk of mugging: Bairro Alto, the alleys, Cais do Sodre. Some night clubs in Lisboa have a poor reputation.

===Crime===
The most common crime against tourists is '''pickpocketing and theft''' from rental cars or on public transport.

It's also encouraged to be wary of the Intendente-Martim Moniz area. During the day, however, Martim-Moniz is quite safe and pleasant.

During the day [[Belém]] is very safe and full of visitors.

* {{listing | name=Police | phone=112 }}

==Connect==
Wi-fi everywhere.`;

// Excerpt of Wikivoyage "Osaka" (CC BY-SA): the section opens with a sub-heading.
const OSAKA = `==Stay safe==
===Crime===
Osaka has a reputation among the Japanese for being crime-ridden, but it is still '''remarkably safe''' compared to any Western city of similar size. However, some areas in the southern suburbs, particularly Shinsekai and Tobita Shinchi, may be a little dodgy at night and the Airin/Kamagasaki area is best avoided after dark.
`;

const area = (name: string, over: Partial<NeighborhoodFeature['properties']> = {}): NeighborhoodFeature => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
  properties: {
    id: `x:${name}`, destinationId: 'x', name, character: '', description: '', tags: [],
    visitorStatus: 'unknown', cautionLevel: 'unknown', cautionReason: 'No cited safety source for this area yet. Check local advice.',
    statusNote: '', statusSources: [], interesting: false, verified: false, ...over,
  },
});

const guideOf = (title: string, wikitext: string): SafetyGuide => ({ pages: [{ title, text: staySafeSection(wikitext)! }] });

describe('staySafeSection', () => {
  it('takes only the Stay safe section, with its sub-sections, as plain text', () => {
    const t = staySafeSection(LISBON)!;
    expect(t).toMatch(/^Lisbon is generally safe/);
    expect(t).toContain('pickpocketing and theft'); // ''' markup removed
    expect(t).not.toContain('Wi-fi');
    expect(t).not.toContain('Hotels');
    expect(t).not.toContain('Crime\n');
    expect(t).not.toContain('listing');
  });
  it('drops pictures and boxes, and keeps list items apart', () => {
    const t = staySafeSection(`==Stay safe==
[[File:Police.jpg|thumb|right|A [[police]] car]]
{{cautionbox|boldtext=Guns|Some text
over lines {{nested}}}}
On the whole, the city is a safe place to visit.
* Malasaña attracts seedy crowds late at night.
* Most places near metro stations are safe.
`)!;
    expect(t).not.toMatch(/thumb|cautionbox|Guns/);
    expect(t.split('\n\n')).toEqual(['On the whole, the city is a safe place to visit.', 'Malasaña attracts seedy crowds late at night.', 'Most places near metro stations are safe.']);
  });
  it('handles a section that starts with a sub-heading, and pages without one', () => {
    expect(staySafeSection(OSAKA)).toMatch(/^Osaka has a reputation/);
    expect(staySafeSection('==See==\nA museum.\n==Eat==\nFood.')).toBeUndefined();
  });
});

describe('area names', () => {
  it('splits compound names and skips generic words', () => {
    expect(areaNameParts('Old Town/Chinatown')).toEqual(expect.arrayContaining(['old town chinatown', 'chinatown']));
    expect(areaNameParts('Old Town/Chinatown')).not.toContain('old');
    expect(areaNameParts('União das freguesias de Cedofeita, Santo Ildefonso, Sé, Miragaia, São Nicolau e Vitória')).toEqual(
      expect.arrayContaining(['cedofeita', 'santo ildefonso', 'miragaia', 'sao nicolau', 'vitoria']),
    );
    expect(areaNameParts('Centre')).toEqual([]);
  });
  it('matches whole words, ignoring accents', () => {
    expect(mentions('Avoid Cais do Sodre at night.', 'Cais do Sodré')).toBe(true);
    expect(mentions('Santos Dumont airport is far.', 'Santo')).toBe(false);
  });
});

describe('findingFor', () => {
  const g = guideOf('Lisbon', LISBON);
  it('flags an area a sentence names and warns about, noting night', () => {
    const f = findingFor(g, 'Bairro Alto')!;
    expect(f.level).toBe('elevated');
    expect(f.atNight).toBe(true);
    expect(f.sentence).toMatch(/^Some areas are best avoided late at night/);
  });
  it('lets a warning win over a "safe" sentence about the same area', () => {
    expect(findingFor(g, 'Martim Moniz')!.level).toBe('elevated');
  });
  it('rates "low" only when the guide calls a named area safe', () => {
    const f = findingFor(g, 'Belém')!;
    expect(f.level).toBe('low');
    expect(f.sentence).toContain('very safe');
  });
  it('quotes the strongest warning, not a passing mention', () => {
    const g2: SafetyGuide = { pages: [{ title: 'Berlin', text: 'The violent riots in Kreuzberg have become rather small since 2005.\nAround Kottbusser Tor in Kreuzberg the risk of robberies and assaults is higher at night.' }] };
    expect(findingFor(g2, 'Kreuzberg')!.sentence).toMatch(/^Around Kottbusser Tor/);
  });
  it('says nothing about areas the guide does not name', () => {
    expect(findingFor(g, 'Alfama')).toBeUndefined();
    expect(findingFor(guideOf('Osaka', OSAKA), 'Kita')).toBeUndefined();
    expect(findingFor(guideOf('Osaka', OSAKA), 'Shinsekai')!.atNight).toBe(true);
  });
});

describe('applyGuide', () => {
  it('rates named areas with the quote as source, and says what was checked for the rest', () => {
    const areas = [area('Bairro Alto'), area('Alfama'), area('Belém')];
    applyGuide(areas, guideOf('Lisbon', LISBON), 'Lisbon', '2026-12-19');
    const [ba, al, be] = areas.map((a) => a.properties);
    expect(ba.cautionLevel).toBe('elevated');
    expect(ba.visitorStatus).toBe('fine'); // never "avoid": routing is unchanged
    expect(ba.cautionReason).toMatch(/at night/);
    expect(ba.statusSources[0]).toMatchObject({ url: 'https://en.wikivoyage.org/wiki/Lisbon#Stay_safe', accessed: '2026-12-19' });
    expect(ba.statusSources[0].supports).toContain('Bairro Alto');
    expect(be.cautionLevel).toBe('low');
    expect(al.cautionLevel).toBe('unknown');
    expect(al.visitorStatus).toBe('unknown');
    expect(checkedNoWarning(al)).toBe(true);
    expect(al.cautionReason).toContain('City-wide: "Lisbon is generally safe');
    expect(al.statusNote).toMatch(/doesn't mean risk-free/);
  });
  it('never lowers or replaces a rating from official data, but adds a warning on top', () => {
    const police = { publisher: 'data.police.uk (UK police forces, Open Government Licence)', title: 't', url: 'https://data.police.uk/', accessed: '2026-12-01', supports: 's' };
    const low = area('Alfama', { cautionLevel: 'low', visitorStatus: 'fine', statusSources: [police], cautionReason: 'crime ok' });
    const warned = area('Bairro Alto', { cautionLevel: 'low', visitorStatus: 'fine', statusSources: [police] });
    applyGuide([low, warned], guideOf('Lisbon', LISBON), 'Lisbon');
    expect(low.properties.cautionLevel).toBe('low');
    expect(low.properties.cautionReason).toBe('crime ok');
    expect(warned.properties.cautionLevel).toBe('elevated');
    expect(warned.properties.statusSources.map((s) => s.url)).toEqual(['https://en.wikivoyage.org/wiki/Lisbon#Stay_safe', 'https://data.police.uk/']);
  });
  it('without a guide, keeps "unknown" and says no source covers the area', () => {
    const a = area('Graslei');
    applyGuide([a], undefined, 'Ghent');
    expect(a.properties.cautionLevel).toBe('unknown');
    expect(a.properties.statusSources).toEqual([]);
    expect(a.properties.cautionReason).toMatch(/No travel guide or crime source/);
  });
  it('quotes a city-wide line only from the city page itself', () => {
    expect(cityLine({ pages: [{ title: 'Lisbon/Alfama', text: 'Watch for pickpockets on tram 28 every day.' }] })).toBeUndefined();
  });
});

it('picks the city page and its districts from nearby guides', () => {
  const near = ['Portland (Oregon)/Downtown', 'Vancouver (Washington)', 'Portland (Oregon)', 'Portland (Oregon)/Northwest'];
  expect(pickGuideTitles(near, 'Portland')).toEqual(['Portland (Oregon)', 'Portland (Oregon)/Downtown', 'Portland (Oregon)/Northwest']);
  expect(pickGuideTitles(['Lisbon', 'Sintra'], 'Lisbon')).toEqual(['Lisbon']);
  expect(pickGuideTitles(['Sintra'], 'Lisbon')).toEqual([]);
});
