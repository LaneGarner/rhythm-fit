import {
  addToLibrary,
  fetchLibrary,
  getCachedLibrary,
  LibraryItem,
} from '../../services/libraryService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { makeSession } from '../fixtures/users';
import { installFetch } from '../test-utils/fetch';

jest.mock('../../config/api', () => ({
  API_URL: 'https://api.rhythm.test',
  getApiEndpoint: (path: string) => `https://api.rhythm.test${path}`,
}));

const TOKEN = makeSession().access_token;
const LIBRARY_KEY = 'rhythm_activity_library';
const cache = (items: LibraryItem[]) =>
  AsyncStorage.setItem(LIBRARY_KEY, JSON.stringify(items));
const serverItem: LibraryItem = { id: 'lib-1', name: 'Bench', type: 'x' };

beforeEach(() => AsyncStorage.clear());

describe('fetchLibrary', () => {
  it('replaces server items and keeps items added offline', async () => {
    await cache([
      { id: 'old', name: 'Deleted elsewhere', type: 'x' },
      { id: 'temp_1', name: 'Offline add', type: 'x' },
      // Uploaded; the server copy replaces it.
      { id: 'temp_2', name: 'bench', type: 'x' },
    ]);
    installFetch(() => ({ body: { items: [serverItem] } }));

    await fetchLibrary(TOKEN);

    expect(await getCachedLibrary()).toEqual([
      serverItem,
      { id: 'temp_1', name: 'Offline add', type: 'x' },
    ]);
  });

  it('writes nothing when the caller no longer wants the result', async () => {
    const before = [{ id: 'mine', name: 'Mine', type: 'x' }];
    await cache(before);
    installFetch(() => ({ body: { items: [serverItem] } }));

    await fetchLibrary(TOKEN, () => false);

    expect(await getCachedLibrary()).toEqual(before);
  });
});

describe('cache writes do not lose each other', () => {
  // The add's own echo can refresh the cache while its POST is in flight.
  it('an add keeps items a refresh brought in during its upload', async () => {
    const mine = { id: 'mine', name: 'Mine', type: 'x' };
    const other = { id: 'other', name: 'From another device', type: 'x' };
    const added = { id: 'lib-9', name: 'Row', type: 'x' };
    await cache([mine]);
    let releasePost: () => void = () => {};
    installFetch(async request => {
      if (request.method === 'POST') {
        await new Promise<void>(resolve => {
          releasePost = resolve;
        });
        return { body: { item: added } };
      }
      return { body: { items: [mine, other] } };
    });

    const adding = addToLibrary(TOKEN, { name: 'Row', type: 'x' });
    await new Promise(resolve => setTimeout(resolve, 0));
    await fetchLibrary(TOKEN);
    releasePost();
    await adding;

    expect((await getCachedLibrary()).map(item => item.id)).toEqual([
      'mine',
      'other',
      'lib-9',
    ]);
  });
});
