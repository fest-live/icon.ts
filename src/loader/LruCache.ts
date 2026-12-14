/*
 * Filename: LruCache.ts
 * FullPath: modules/projects/icon.ts/src/loader/LruCache.ts
 * FIND:icon-perf
 * TAG:icon,performance,cache
 * WHY: the icon loader kept every resolved URL, every decoded
 *      `HTMLImageElement` and every SVG data URL in plain `Map`s that only
 *      grew. A decoded 512×512 bitmap is ~1 MB, so a long session with a few
 *      hundred icons held hundreds of megabytes and slowed the whole system
 *      down before anything looked wrong.
 * INVARIANT: `LruCache` extends `Map`, so every existing call site
 *            (`has` / `get` / `set` / `delete` / `clear` / `size`) keeps
 *            working — only the eviction policy is new.
 * INVARIANT: `has()` does NOT promote an entry; only `get()` does. A cache
 *            probe must not make an entry look hot.
 */

export class LruCache<K, V> extends Map<K, V> {
    readonly max: number;
    /** Count of entries evicted because the cache was full. */
    evictions = 0;

    constructor(max: number) {
        super();
        if (!Number.isFinite(max) || max < 1) {
            throw new RangeError(`LruCache max must be a positive number, got ${max}`);
        }
        this.max = max;
    }

    /** Read an entry and mark it as the most recently used. */
    override get(key: K): V | undefined {
        if (!super.has(key)) return undefined;
        const value = super.get(key) as V;
        // Map keeps insertion order — re-inserting moves the entry to the end.
        super.delete(key);
        super.set(key, value);
        return value;
    }

    /** Write an entry, evicting the least recently used ones when full. */
    override set(key: K, value: V): this {
        if (super.has(key)) super.delete(key);
        super.set(key, value);
        while (super.size > this.max) {
            const oldest = super.keys().next();
            if (oldest.done) break;
            super.delete(oldest.value);
            this.evictions++;
        }
        return this;
    }
}
