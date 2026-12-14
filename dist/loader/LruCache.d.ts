export declare class LruCache<K, V> extends Map<K, V> {
    readonly max: number;
    /** Count of entries evicted because the cache was full. */
    evictions: number;
    constructor(max: number);
    /** Read an entry and mark it as the most recently used. */
    get(key: K): V | undefined;
    /** Write an entry, evicting the least recently used ones when full. */
    set(key: K, value: V): this;
}
//# sourceMappingURL=LruCache.d.ts.map