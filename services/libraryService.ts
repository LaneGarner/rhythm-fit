import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_URL, getApiEndpoint } from '../config/api';
import { createSerialQueue } from '../utils/serialQueue';

const LIBRARY_CACHE_KEY = 'rhythm_activity_library';
// Serializes each read-modify-write of the cache, so a refresh and a local
// change cannot overwrite each other. Never held across a network call.
const withCache = createSerialQueue();

export interface LibraryItem {
  id?: string;
  name: string;
  type: string;
  category?: string;
  muscle_groups?: string[];
  difficulty?: string;
}

// Get cached library items from local storage
export async function getCachedLibrary(): Promise<LibraryItem[]> {
  try {
    const cached = await AsyncStorage.getItem(LIBRARY_CACHE_KEY);
    return cached ? JSON.parse(cached) : [];
  } catch {
    return [];
  }
}

// Save library items to local cache
async function cacheLibrary(items: LibraryItem[]): Promise<void> {
  try {
    await AsyncStorage.setItem(LIBRARY_CACHE_KEY, JSON.stringify(items));
  } catch (err) {
    console.error('Failed to cache library:', err);
  }
}

// Fetch library from server and update cache. `shouldApply` lets a caller
// drop a result it no longer wants (for example after sign-out started).
export async function fetchLibrary(
  accessToken: string,
  shouldApply: () => boolean = () => true
): Promise<LibraryItem[]> {
  if (!API_URL) {
    return getCachedLibrary();
  }

  try {
    const response = await fetch(getApiEndpoint('/api/library'), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (response.ok) {
      const data = await response.json();
      const serverItems: LibraryItem[] = data.items || [];
      // Keep items added on this device that have not reached the server.
      const serverNames = new Set(
        serverItems.map(item => item.name.toLowerCase())
      );
      return await withCache(async () => {
        const localOnly = (await getCachedLibrary()).filter(
          item =>
            item.id?.startsWith('temp_') &&
            !serverNames.has(item.name.toLowerCase())
        );
        const items = [...serverItems, ...localOnly];
        if (shouldApply()) await cacheLibrary(items);
        return items;
      });
    }
  } catch (err) {
    console.error('Failed to fetch library:', err);
  }

  // Fallback to cache if fetch fails
  return getCachedLibrary();
}

// Add item to library (saves to server and updates cache)
export async function addToLibrary(
  accessToken: string | null,
  item: LibraryItem
): Promise<{ success: boolean; error?: string }> {
  const sameName = (i: LibraryItem) =>
    i.name.toLowerCase() === item.name.toLowerCase();
  // Always add to local cache first, with a temporary ID
  const tempItem = { ...item, id: `temp_${Date.now()}` };
  const added = await withCache(async () => {
    const cached = await getCachedLibrary();
    if (cached.some(sameName)) return false;
    await cacheLibrary([...cached, tempItem]);
    return true;
  });

  if (!added) {
    return { success: false, error: 'Item already exists in library' };
  }

  // If we have an access token and API URL, sync to server
  if (accessToken && API_URL) {
    try {
      const response = await fetch(getApiEndpoint('/api/library'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(item),
      });

      if (response.ok) {
        const data = await response.json();
        // Update cache with server-generated ID. Re-read it: a refresh may
        // have changed it during the upload.
        await withCache(async () => {
          const updatedCache = (await getCachedLibrary()).filter(
            i => !sameName(i)
          );
          updatedCache.push(data.item);
          await cacheLibrary(updatedCache);
        });
        return { success: true };
      } else if (response.status === 409) {
        return { success: false, error: 'Item already exists in library' };
      }
    } catch (err) {
      console.error('Failed to add to library:', err);
      // Keep in local cache even if server sync fails
    }
  }

  return { success: true };
}

// Remove item from library
export async function removeFromLibrary(
  accessToken: string | null,
  itemId: string
): Promise<boolean> {
  // Remove from cache
  await withCache(async () => {
    const cached = await getCachedLibrary();
    await cacheLibrary(cached.filter(i => i.id !== itemId));
  });

  // Sync to server if possible
  if (accessToken && API_URL && !itemId.startsWith('temp_')) {
    try {
      await fetch(getApiEndpoint(`/api/library?id=${itemId}`), {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
    } catch (err) {
      console.error('Failed to remove from library:', err);
    }
  }

  return true;
}

// Update item in library
export async function updateLibraryItem(
  accessToken: string | null,
  itemId: string,
  updates: Partial<LibraryItem>
): Promise<{ success: boolean; error?: string }> {
  // Update in cache
  const checked = await withCache(async () => {
    const cached = await getCachedLibrary();
    const itemIndex = cached.findIndex(i => i.id === itemId);

    if (itemIndex === -1) {
      return { error: 'Item not found in library' };
    }

    // Check for duplicate name if name is being changed
    if (updates.name) {
      const duplicate = cached.some(
        i =>
          i.id !== itemId &&
          i.name.toLowerCase() === updates.name!.toLowerCase()
      );
      if (duplicate) {
        return { error: 'An item with this name already exists' };
      }
    }

    // Store original item for potential rollback
    const originalItem = { ...cached[itemIndex] };
    cached[itemIndex] = { ...cached[itemIndex], ...updates };
    await cacheLibrary(cached);
    return { originalItem };
  });
  if ('error' in checked) {
    return { success: false, error: checked.error };
  }
  const { originalItem } = checked;
  // Revert to the original item in the current cache, keeping any change a
  // refresh made meanwhile.
  const revert = () =>
    withCache(async () => {
      const cached = await getCachedLibrary();
      const index = cached.findIndex(i => i.id === itemId);
      if (index === -1) return;
      cached[index] = originalItem;
      await cacheLibrary(cached);
    });

  // Sync to server if possible
  if (accessToken && API_URL && !itemId.startsWith('temp_')) {
    try {
      const response = await fetch(
        getApiEndpoint(`/api/library?id=${itemId}`),
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify(updates),
        }
      );

      if (!response.ok) {
        // Revert cache on failure
        await revert();

        const data = await response.json().catch(() => ({}));
        return { success: false, error: data.error || 'Failed to update item' };
      }
    } catch (err) {
      console.error('Failed to update library item:', err);
      // Revert cache on network error
      await revert();
      return { success: false, error: 'Network error - please try again' };
    }
  }

  return { success: true };
}

// Clear local library cache
export async function clearLibraryCache(): Promise<void> {
  try {
    await AsyncStorage.removeItem(LIBRARY_CACHE_KEY);
  } catch (err) {
    console.error('Failed to clear library cache:', err);
  }
}
