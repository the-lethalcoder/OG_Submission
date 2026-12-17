import { revalidateTag } from "next/cache";

interface MemoryEntry<T> {
  value: T;
  expiresAt: number;
  tags: string[];
}

declare global {
  // eslint-disable-next-line no-var
  var __ogCacheStore: Map<string, MemoryEntry<unknown>> | undefined;
  // eslint-disable-next-line no-var
  var __ogCacheTagIndex: Map<string, Set<string>> | undefined;
  // eslint-disable-next-line no-var
  var __ogInFlight: Map<string, Promise<unknown>> | undefined;
  // eslint-disable-next-line no-var
  var __ogCacheEpoch: Map<string, number> | undefined;
}

function getStore(): Map<string, MemoryEntry<unknown>> {
  if (!global.__ogCacheStore) {
    global.__ogCacheStore = new Map();
  }
  return global.__ogCacheStore;
}

function getTagIndex(): Map<string, Set<string>> {
  if (!global.__ogCacheTagIndex) {
    global.__ogCacheTagIndex = new Map();
  }
  return global.__ogCacheTagIndex;
}

function getInFlight(): Map<string, Promise<unknown>> {
  if (!global.__ogInFlight) {
    global.__ogInFlight = new Map();
  }
  return global.__ogInFlight;
}

function getEpochs(): Map<string, number> {
  if (!global.__ogCacheEpoch) {
    global.__ogCacheEpoch = new Map();
  }
  return global.__ogCacheEpoch;
}

function snapshotTagEpochs(tags: string[]): Map<string, number> {
  const epochs = getEpochs();
  const snap = new Map<string, number>();
  for (const tag of tags) {
    snap.set(tag, epochs.get(tag) ?? 0);
  }
  return snap;
}

function hasEpochChanged(snap: Map<string, number>): boolean {
  const epochs = getEpochs();
  for (const [tag, ver] of snap.entries()) {
    if ((epochs.get(tag) ?? 0) !== ver) {
      return true;
    }
  }
  return false;
}

const DEFAULT_MEMORY_TTL_MS = 15_000;
const MAX_MEMORY_ENTRIES = 200;

/**
 * In-memory TTL cache + single-flight deduplication with epoch-guarded tag invalidation.
 * Prevents stale in-flight fetches from repopulating the cache after a mutation.
 */
export async function cachedQuery<T>(params: {
  key: string;
  tags: string[];
  memoryTtlMs?: number;
  bypass?: boolean;
  fetcher: () => Promise<T>;
}): Promise<T> {
  const {
    key,
    tags,
    memoryTtlMs = DEFAULT_MEMORY_TTL_MS,
    bypass = false,
    fetcher,
  } = params;

  const store = getStore();
  const tagIndex = getTagIndex();

  if (!bypass) {
    const now = Date.now();
    const hit = store.get(key);
    if (hit && hit.expiresAt > now) {
      return hit.value as T;
    }

    const inFlight = getInFlight();
    const pending = inFlight.get(key);
    if (pending) {
      return pending as Promise<T>;
    }
  }

  const startEpoch = snapshotTagEpochs(tags);
  const inFlight = getInFlight();
  const promise = fetcher()
    .then((result) => {
      if (!hasEpochChanged(startEpoch)) {
        if (store.size >= MAX_MEMORY_ENTRIES) {
          const firstKey = store.keys().next().value;
          if (firstKey) store.delete(firstKey);
        }
        store.set(key, { value: result, expiresAt: Date.now() + memoryTtlMs, tags });
        for (const tag of tags) {
          let keys = tagIndex.get(tag);
          if (!keys) {
            keys = new Set();
            tagIndex.set(tag, keys);
          }
          keys.add(key);
        }
      }
      return result;
    })
    .finally(() => {
      if (!bypass) {
        inFlight.delete(key);
      }
    });

  if (!bypass) {
    inFlight.set(key, promise);
  }
  return promise;
}

export function invalidateCacheTags(tags: string[]): void {
  const store = getStore();
  const tagIndex = getTagIndex();
  const epochs = getEpochs();
  const inFlight = getInFlight();

  for (const tag of tags) {
    epochs.set(tag, (epochs.get(tag) ?? 0) + 1);

    const keys = tagIndex.get(tag);
    if (keys) {
      for (const k of keys) {
        store.delete(k);
        inFlight.delete(k);
      }
      tagIndex.delete(tag);
    }
    for (const [k, entry] of store.entries()) {
      if (k === tag || k.includes(tag) || entry.tags.includes(tag)) {
        store.delete(k);
        inFlight.delete(k);
      }
    }
    try {
      revalidateTag(tag);
    } catch {
      // Safe no-op outside Next.js request lifecycle
    }
  }
}
