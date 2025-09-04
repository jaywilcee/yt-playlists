// Simple in-memory TTL cache (server-side only)
type Entry<T = any> = { value: T; expires: number };

class SSCache {
  private store = new Map<string, Entry>();
  get<T=any>(key: string): T | undefined {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    if (Date.now() > hit.expires) { this.store.delete(key); return undefined; }
    return hit.value as T;
    }
  set<T=any>(key: string, value: T, ttlMs: number) {
    this.store.set(key, { value, expires: Date.now() + ttlMs });
  }
  del(key: string) { this.store.delete(key); }
  invalidatePrefix(prefix: string) {
    for (const k of this.store.keys()) if (k.startsWith(prefix)) this.store.delete(k);
  }
}

export const sscache = new SSCache();

// TTLs (tweak if needed)
export const TTL = {
  playlists: 5 * 60 * 1000,       // 5 min
  playlistItems: 10 * 60 * 1000,  // 10 min
  videos: 60 * 60 * 1000,         // 60 min
};
