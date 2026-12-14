/**
 * OPFS (Origin Private File System) Icon Cache
 *
 * Provides persistent caching for:
 * - Vector SVG icon files (reduces network fetches)
 * - Rasterized mask images (reduces canvas operations)
 */
/**
 * Checks if OPFS is supported in current environment
 */
export declare const isOPFSSupported: () => boolean;
/**
 * Initializes the OPFS cache directories
 */
export declare const initOPFSCache: () => Promise<boolean>;
/**
 * Stores a vector (SVG) icon in cache
 */
export declare const cacheVectorIcon: (key: string, svgContent: string | Blob) => Promise<boolean>;
/**
 * Retrieves a vector (SVG) icon from cache
 * Returns blob URL if found, null otherwise
 */
export declare const getCachedVectorIcon: (key: string) => Promise<string | null>;
/** SVG text for a cached vector, or null. Avoids a blob URL plus a second fetch. */
export declare const readCachedVectorSvg: (key: string) => Promise<string | null>;
/**
 * Checks if a vector icon exists in cache
 */
export declare const hasVectorIcon: (key: string) => Promise<boolean>;
/**
 * Stores a rasterized icon (PNG blob) in cache
 */
export declare const cacheRasterIcon: (key: string, bucket: number, blob: Blob) => Promise<boolean>;
/**
 * Retrieves a rasterized icon from cache
 * Returns blob URL if found, null otherwise
 */
export declare const getCachedRasterIcon: (key: string, bucket: number) => Promise<string | null>;
/**
 * Checks if a raster icon exists in cache
 */
export declare const hasRasterIcon: (key: string, bucket: number) => Promise<boolean>;
/**
 * Removes a specific vector icon from cache
 */
export declare const removeVectorIcon: (key: string) => Promise<boolean>;
/**
 * Removes a specific raster icon from cache
 */
export declare const removeRasterIcon: (key: string, bucket: number) => Promise<boolean>;
/**
 * Clears all cached icons
 */
export declare const clearAllCache: () => Promise<void>;
/**
 * Gets cache statistics
 */
export declare const getCacheStats: () => Promise<{
    vectorCount: number;
    rasterCount: number;
    totalSize: number;
} | null>;
/**
 * Validates and cleans up corrupted cache entries
 */
export declare const validateAndCleanCache: () => Promise<void>;
//# sourceMappingURL=OPFSCache.d.ts.map