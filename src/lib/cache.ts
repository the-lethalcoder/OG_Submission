import { unstable_cache, revalidateTag } from "next/cache";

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

const DEFAULT_MEMORY_TTL_MS = 30_000;
const MAX_MEMORY_ENTRIES = 200;

/**
 * Two-tier cache:
 * 1. In-memory TTL + single-flight deduplication (zero DB connections on warm hits or concurrent bursts)
 * 2. Next.js Data Cache (persists across serverless invocations with tag-based instant invalidation)
 */
export async function cachedQuery<T>(params: {
  key: string;
  tags: string[];
  revalidateSeconds?: number;
  memoryTtlMs?: number;
  fetcher: () => Promise<T>;
}): Promise<T> {
  const {
    key,
    tags,
    revalidateSeconds = 60,
    memoryTtlMs = DEFAULT_MEMORY_TTL_MS,
    fetcher,
  } = params;

  const store = getStore();
  const tagIndex = getTagIndex();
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

  const nextCached = unstable_cache(fetcher, [key], {
    revalidate: revalidateSeconds,
    tags,
  });

  const promise = nextCached()
    .then((result) => {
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
      return result;
    })
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}

export function invalidateCacheTags(tags: string[]): void {
  const store = getStore();
  const tagIndex = getTagIndex();
  for (const tag of tags) {
    const keys = tagIndex.get(tag);
    if (keys) {
      for (const k of keys) {
        store.delete(k);
      }
      tagIndex.delete(tag);
    }
    for (const [k, entry] of store.entries()) {
      if (k === tag || k.includes(tag) || entry.tags.includes(tag)) {
        store.delete(k);
      }
    }
    try {
      revalidateTag(tag);
    } catch {
      // Safe no-op outside Next.js request lifecycle
    }
  }
}
