import { properName, properNames, properPointName } from '../src/core/properName';

describe('properName', () => {
  it('raises the first letter of a name and of each part', () => {
    expect(properName('la Rambla | Drassanes')).toBe('La Rambla | Drassanes');
    expect(properName('la Rambla')).toBe('La Rambla');
    expect(properName('de Pijp')).toBe('De Pijp');
    expect(properName('gare du Nord / gare de l’Est')).toBe('Gare du Nord / Gare de l’Est');
    expect(properName('museu (antic hospital)')).toBe('Museu (Antic hospital)');
  });

  it('keeps words inside a name, hyphenated names and brand-style names', () => {
    expect(properName('Carrer de Balmes')).toBe('Carrer de Balmes');
    expect(properName('Saint-Germain-des-Prés')).toBe('Saint-Germain-des-Prés');
    expect(properName('Barcelona-Terminal F3')).toBe('Barcelona-Terminal F3');
    expect(properName('iPhone store')).toBe('iPhone store');
    expect(properName("'s-Hertogenbosch")).toBe("'s-Hertogenbosch");
    expect(properName('京都駅')).toBe('京都駅');
    expect(properName('')).toBe('');
    expect(properName(undefined)).toBeUndefined();
  });

  it('fixes saved start points and cities', () => {
    expect(properPointName('Barcelona city center')).toBe('Barcelona City Center');
    expect(properPointName('la Rambla')).toBe('La Rambla');
    const b = properNames({
      destination: { name: 'barcelona', presetPoints: [{ name: 'Barcelona city center', kind: 'city-center' }, { name: 'la Rambla | Drassanes', kind: 'train-station' }] },
      attractions: [{ name: 'la Boqueria' }],
      neighborhoods: { features: [{ properties: { name: 'el Raval' } }] },
    });
    expect(b.destination.name).toBe('Barcelona');
    expect(b.destination.presetPoints.map((p) => p.name)).toEqual(['Barcelona City Center', 'La Rambla | Drassanes']);
    expect(b.attractions[0].name).toBe('La Boqueria');
    expect(b.neighborhoods.features[0].properties.name).toBe('El Raval');
  });
});
