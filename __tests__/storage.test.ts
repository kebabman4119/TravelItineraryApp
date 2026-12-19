import AsyncStorage from '@react-native-async-storage/async-storage';

import { loadJson, saveJson } from '../src/services/storage';

describe('saveJson', () => {
  it('says whether the value was stored', async () => {
    expect(await saveJson('k', { a: 1 })).toBe(true);
    expect(await loadJson('k')).toEqual({ a: 1 });
  });

  it('returns false, instead of pretending it saved, when storage refuses', async () => {
    const spy = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('quota'));
    expect(await saveJson('k2', { a: 1 })).toBe(false);
    spy.mockRestore();
  });
});
