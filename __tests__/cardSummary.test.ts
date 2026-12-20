import { cardSummary, sentences } from '../src/core/describe';
import { cleanExtract } from '../src/data/sources/live/wikipedia';

describe('sentences', () => {
  it('does not split at abbreviations or initials', () => {
    expect(sentences("St. Peter's Church in the U.S. state of Ohio is old. J. R. R. Tolkien lived here. Mt. Royal is big!")).toEqual([
      "St. Peter's Church in the U.S. state of Ohio is old.",
      'J. R. R. Tolkien lived here.',
      'Mt. Royal is big!',
    ]);
  });
});

describe('cardSummary', () => {
  it('drops the address sentence and the bracketed aside (Mariano Park)', () => {
    const t =
      'Mariano Park (also known as Mariano Plaza) is a small public park in Chicago at the intersection of Rush Street and State Street in Gold Coast. It has an official address of 1031 North State Street.';
    expect(cardSummary(t)).toBe('Mariano Park is a small public park in Chicago at the intersection of Rush Street and State Street in Gold Coast.');
  });

  it('adds a second whole sentence only while it fits', () => {
    const t = 'Agora is an installation of 106 iron sculptures in Grant Park. Designed by Magdalena Abakanowicz, they were cast in Poland. A third sentence that is long enough to go past the budget for sure, honestly.';
    expect(cardSummary(t)).toBe('Agora is an installation of 106 iron sculptures in Grant Park. Designed by Magdalena Abakanowicz, they were cast in Poland.');
  });

  it('never ends mid-word', () => {
    const out = cardSummary('Big Beaver Totem Pole is a 55-foot tall outdoor totem pole sculpture by Norman Tait, of the Nisga\'a people of British Columbia, located in front of the north entrance to the Field Museum of Natural History in…');
    expect(out).toMatch(/\.$/);
    expect(out).not.toContain('…');
  });

  it('drops "also known as" asides', () => {
    expect(cardSummary('Berlin Cathedral, also known as the Evangelical Supreme Parish and Collegiate Church, is a monumental Protestant church on Museum Island.')).toBe(
      'Berlin Cathedral is a monumental Protestant church on Museum Island.',
    );
  });

  it('keeps an address sentence when it is all there is', () => {
    expect(cardSummary('It has an official address of 1 Main Street.')).toBe('It has an official address of 1 Main Street.');
    expect(cardSummary(undefined)).toBe('');
  });

  it('drops the old "not yet verified" line', () => {
    expect(cardSummary('Pub in Greater London. Listed on OpenStreetMap; details not yet verified.')).toBe('Pub in Greater London.');
  });
});

describe('cardSummary: what it is known for', () => {
  const mariano =
    'Mariano Park (also known as Mariano Plaza) is a small public park in Chicago at the intersection of Rush Street and State Street in Gold Coast. It has an official address of 1031 North State Street. The land was initially acquired by the city in 1848 but was not transferred to the Chicago Park District until 1959. The park and surrounding area is colloquially known as "Viagra Triangle" for the many older gentlemen taking young ladies on dates at bars and restaurants.';

  it('skips filler to reach the sentence that says what it is known for', () => {
    expect(cardSummary(mariano)).toBe(
      'Mariano Park is a small public park in Chicago at the intersection of Rush Street and State Street in Gold Coast. The park and surrounding area is colloquially known as "Viagra Triangle" for the many older gentlemen taking young ladies on dates at bars and restaurants.',
    );
  });

  it('drops a "Located within …," lead-in', () => {
    const g =
      "Grant Park is a large urban park in the Loop community area of Chicago, Illinois. Located within the city's central business district, the 319-acre (1.29 km2) park's features include Millennium Park, Buckingham Fountain, the Art Institute of Chicago, and the Museum Campus. Originally known as Lake Park, it was renamed in 1901 to honor U.S. president Ulysses S. Grant.";
    expect(cardSummary(g)).toBe(
      "Grant Park is a large urban park in the Loop community area of Chicago, Illinois. The 319-acre park's features include Millennium Park, Buckingham Fountain, the Art Institute of Chicago, and the Museum Campus.",
    );
  });

  it("falls back to Google's one-liner when the text doesn't say", () => {
    const t = 'Mariano Park is a small public park in Chicago at Rush Street and State Street. It has an official address of 1031 North State Street.';
    expect(cardSummary(t, 'Small plaza with a kiosk café, popular for people-watching')).toBe(
      'Mariano Park is a small public park in Chicago at Rush Street and State Street. Small plaza with a kiosk café, popular for people-watching.',
    );
  });

  it("doesn't treat an old name as a reason to go", () => {
    expect(cardSummary('Grant Park is a large urban park in Chicago. Originally known as Lake Park, it was renamed in 1901 to honor Ulysses S. Grant, and the long name keeps going well past any budget.')).toBe(
      'Grant Park is a large urban park in Chicago.',
    );
  });
});

describe('cleanExtract', () => {
  it('cuts at a real sentence end, not at "U.S."', () => {
    const t = `${'The statue stands in Madison Square in the U.S. state of New York and is by Augustus Saint-Gaudens. '.repeat(3)}`.trim();
    const out = cleanExtract(t, 150);
    expect(out.endsWith('Saint-Gaudens.')).toBe(true);
  });
});
