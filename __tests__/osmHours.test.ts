import { parseOsmOpeningHours as p } from '../src/core/osmHours';

describe('OSM opening_hours parser', () => {
  it('handles 24/7 and plain daily times', () => {
    expect(p('24/7')).toEqual({ alwaysOpen: true });
    expect(p('09:00-17:00')!.weekly!.sun).toEqual([{ open: '09:00', close: '17:00' }]);
  });

  it('parses day ranges, lists, splits and off days', () => {
    const h = p('Mo-Fr 09:00-12:00,14:00-18:00; Sa 10:00-14:00; Su off')!;
    expect(h.weekly!.wed).toEqual([{ open: '09:00', close: '12:00' }, { open: '14:00', close: '18:00' }]);
    expect(h.weekly!.sat).toEqual([{ open: '10:00', close: '14:00' }]);
    expect(h.weekly!.sun).toBeUndefined();
    expect(p('Mo,We,Fr 8:00-12:00')!.weekly).toEqual({
      mon: [{ open: '08:00', close: '12:00' }], wed: [{ open: '08:00', close: '12:00' }], fri: [{ open: '08:00', close: '12:00' }],
    });
  });

  it('wraps the week and midnight', () => {
    const h = p('Fr-Mo 18:00-02:00')!;
    expect(Object.keys(h.weekly!).sort()).toEqual(['fri', 'mon', 'sat', 'sun']);
    expect(h.weekly!.sat).toEqual([{ open: '18:00', close: '02:00' }]);
  });

  it('lets later rules override earlier ones and ignores holidays', () => {
    const h = p('Mo-Su 10:00-18:00; Tu off; PH off')!;
    expect(h.weekly!.tue).toBeUndefined();
    expect(h.weekly!.mon).toEqual([{ open: '10:00', close: '18:00' }]);
    expect(p('Sa,PH 10:00-14:00')!.weekly).toEqual({ sat: [{ open: '10:00', close: '14:00' }] });
  });

  it('gives up on things it cannot read rather than guess', () => {
    for (const v of ['Apr-Oct Mo-Su 09:00-19:00', 'sunrise-sunset', 'Mo-Fr 10:00+', 'Mo-Fr 09:00-17:00 "by appointment"', 'Mo 10:00-12:00 || "call"', '', undefined]) {
      expect(p(v)).toBeUndefined();
    }
  });
});
