import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  cacheEquipment,
  fetchEquipment,
  getCachedEquipment,
  setSelectedBarbell,
} from '../../services/equipmentService';
import { makeSession } from '../fixtures/users';
import { installFetch } from '../test-utils/fetch';

jest.mock('../../config/api', () => ({
  API_URL: 'https://api.rhythm.test',
  getApiEndpoint: (path: string) => `https://api.rhythm.test${path}`,
}));

const TOKEN = makeSession().access_token;
const serverBarbell = { id: 'bar-1', name: 'Gym Bar', weight: 45 };

describe('fetchEquipment', () => {
  // The server does not store which barbell is selected, so a refresh (for
  // example after a Realtime change) must keep this device's choice.
  it('keeps the selected barbell chosen on this device', async () => {
    await cacheEquipment({
      barbells: [serverBarbell],
      plates: [],
      selectedBarbellId: 'bar-1',
    });
    installFetch(() => ({ body: { barbells: [serverBarbell], plates: [] } }));

    const config = await fetchEquipment(TOKEN);

    expect(config.selectedBarbellId).toBe('bar-1');
    expect((await getCachedEquipment()).selectedBarbellId).toBe('bar-1');
  });

  it('falls back to the default barbell when none was chosen', async () => {
    await cacheEquipment({
      barbells: [serverBarbell],
      plates: [],
      selectedBarbellId: null,
    });
    installFetch(() => ({ body: { barbells: [serverBarbell], plates: [] } }));
    expect((await fetchEquipment(TOKEN)).selectedBarbellId).toBe(
      'olympic-mens'
    );
  });
});

describe('fetchEquipment keeps local state', () => {
  it('falls back to the default when the selected barbell is gone', async () => {
    await cacheEquipment({
      barbells: [serverBarbell, { id: 'bar-2', name: 'Old', weight: 35 }],
      plates: [],
      selectedBarbellId: 'bar-2',
    });
    installFetch(() => ({ body: { barbells: [serverBarbell], plates: [] } }));
    expect((await fetchEquipment(TOKEN)).selectedBarbellId).toBe(
      'olympic-mens'
    );
  });

  it('keeps barbells and plates added offline', async () => {
    const offlineBar = { id: 'temp_1', name: 'Offline Bar', weight: 20 };
    const offlinePlate = { id: 'temp_2', weight: 50, count: 2 };
    await cacheEquipment({
      barbells: [
        offlineBar,
        // Uploaded; the server copy replaces it.
        { id: 'temp_3', name: 'gym bar', weight: 45 },
      ],
      plates: [offlinePlate, { id: 'temp_4', weight: 45, count: 2 }],
      selectedBarbellId: 'temp_1',
    });
    const serverPlate = { id: 'plate-1', weight: 45, count: 2 };
    installFetch(() => ({
      body: { barbells: [serverBarbell], plates: [serverPlate] },
    }));

    const config = await fetchEquipment(TOKEN);

    expect(config).toEqual({
      barbells: [serverBarbell, offlineBar],
      plates: [serverPlate, offlinePlate],
      selectedBarbellId: 'temp_1',
    });
    expect(await getCachedEquipment()).toEqual(config);
  });

  it('writes nothing when the caller no longer wants the result', async () => {
    const before = {
      barbells: [{ id: 'mine', name: 'Mine', weight: 45 }],
      plates: [],
      selectedBarbellId: 'mine',
    };
    await cacheEquipment(before);
    installFetch(() => ({ body: { barbells: [serverBarbell], plates: [] } }));

    await fetchEquipment(TOKEN, () => false);

    expect(await getCachedEquipment()).toEqual(before);
  });
});

describe('fetchEquipment ordering and concurrency', () => {
  it('keeps plates sorted by weight after adding offline plates', async () => {
    await cacheEquipment({
      barbells: [serverBarbell],
      plates: [{ id: 'temp_1', weight: 7.5, count: 2 }],
      selectedBarbellId: 'bar-1',
    });
    installFetch(() => ({
      body: {
        barbells: [serverBarbell],
        plates: [
          { id: 'p-1', weight: 5, count: 2 },
          { id: 'p-2', weight: 10, count: 2 },
        ],
      },
    }));
    const config = await fetchEquipment(TOKEN);
    expect(config.plates.map(plate => plate.weight)).toEqual([5, 7.5, 10]);
  });

  // A local change between the refresh's cache read and its write.
  it('a refresh does not overwrite a local change made while it writes', async () => {
    const other = { id: 'bar-2', name: 'Other', weight: 35 };
    await cacheEquipment({
      barbells: [serverBarbell, other],
      plates: [],
      selectedBarbellId: 'bar-1',
    });
    installFetch(() => ({
      body: { barbells: [serverBarbell, other], plates: [] },
    }));
    const setItem = jest.mocked(AsyncStorage.setItem);
    const realSetItem = setItem.getMockImplementation()!;
    let releaseWrite: () => void = () => {};
    setItem.mockImplementationOnce(async (key, value) => {
      await new Promise<void>(resolve => {
        releaseWrite = resolve;
      });
      return realSetItem(key, value);
    });

    const refresh = fetchEquipment(TOKEN);
    await new Promise(resolve => setTimeout(resolve, 0));
    const select = setSelectedBarbell('bar-2');
    await new Promise(resolve => setTimeout(resolve, 0));
    releaseWrite();
    await Promise.all([refresh, select]);

    expect((await getCachedEquipment()).selectedBarbellId).toBe('bar-2');
  });
});
