import { FALLBACK_ICON_DATA_URL } from "./fallback-icon-data-url";
export { FALLBACK_ICON_DATA_URL };
import { LruCache } from "./LruCache";
/** In-flight resolutions. Bounded by how many icons can be resolving at once. */
export declare const iconMap: LruCache<string, Promise<string>>;
/** URL → resolved URL. Cheap strings — the largest cap. */
export declare const resolvedUrlCache: LruCache<string, string>;
/** DECODED images — the expensive one, so the smallest cap. */
export declare const imageElementCache: LruCache<string, Promise<HTMLImageElement>>;
export { registerIconRule, hasIconRule } from "./CSSIconRegistry";
export declare const MAX_RASTER_SIZE = 512;
export declare const MIN_RASTER_SIZE = 32;
/**
 * Try URLs in waves of `ICON_FETCH_PARALLEL`; first successful SVG wins.
 */
export type IconLoadOptions = {
    /** Browser fetch priority hint (Chromium). Prefetch uses `low`. */
    fetchPriority?: "high" | "low";
};
export type DevicePixelSize = {
    inline: number;
    block: number;
};
export declare const fallbackMaskValue: (url: string) => string;
export declare const resolveAssetUrl: (input: string) => string;
export declare const quantizeToBucket: (value: number) => number;
export declare const loadImageElement: (url: string) => Promise<HTMLImageElement>;
export declare const createCanvas: (size: number) => OffscreenCanvas | HTMLCanvasElement;
export declare const canvasToImageUrl: (canvas: OffscreenCanvas | HTMLCanvasElement) => Promise<string>;
export declare const rasterizeSvgToMask: (url: string, bucket: number, cacheKey?: string) => Promise<string>;
/**
 * Ensures a mask value is available for an icon.
 * Uses CSS registry for caching - the result is registered as a CSS rule
 * with attribute selectors, so the browser handles caching.
 */
export declare const ensureMaskValue: (url: string, cacheKey: string | undefined, bucket: number) => Promise<string>;
export declare const camelToKebab: (camel: string) => string;
/** Pin to published npm tag so CDN asset paths resolve (major-only @2 often 404s). */
export declare const PHOSPHOR_CORE_NPM_VERSION = "2.1.1";
export declare const resolvePhosphorIconFileBase: (iconName: string) => string;
/** True when `icon` names a Phosphor registry glyph (not a URL / path / data URL). */
export declare const isPhosphorIconName: (value: unknown) => boolean;
export declare const toCssImageUrl: (value: string) => string;
/**
 * Creates an image-set CSS value for resolution-aware icons.
 * Used by the CSS registry for generating rules.
 */
export declare const createImageSetValue: (url: string, resolutions?: Array<{
    scale: number;
    size: number;
}>) => string;
/**
 * Registers an icon in the CSS registry.
 * This generates a CSS rule with attribute selectors and image-set.
 *
 * @param iconName - The icon name (e.g., "house", "arrow-right")
 * @param iconStyle - The icon style (e.g., "duotone", "fill")
 * @param url - The resolved icon URL
 * @param bucket - The size bucket for the icon
 */
export declare const generateIconImageVariable: (iconName: string, url: string, bucket: number) => void;
export declare const isPathURL: (url: unknown) => url is string;
export declare const rasterizeSVG: (blob: Blob | string) => string;
export declare const loadAsImage: (name: any, creator?: (name: any) => any, loadOpts?: IconLoadOptions) => Promise<string>;
/**
 * Warm vector cache (OPFS + in-memory) for an icon URL without blocking the main path.
 * Uses idle scheduling and low fetch priority when supported. Failed loads are not cached.
 */
export declare const prefetchIcon: (url: string) => void;
/**
 * Clears in-memory caches for icon loading
 * Useful when switching themes or when cache becomes stale
 */
export declare const clearIconCaches: () => void;
/**
 * Forces cache invalidation for a specific icon
 * @param iconName The icon name/URL to invalidate
 */
export declare const invalidateIconCache: (iconName: string) => void;
/**
 * Tests the racing loading functionality by loading an icon with verbose logging
 * @param iconUrl The icon URL to test
 * @returns Promise that resolves to the loaded data URL
 */
export declare const testIconRacing: (iconUrl: string) => Promise<string>;
/**
 * Debug function to check icon system status
 */
export declare const debugIconSystem: () => void;
//# sourceMappingURL=Loader.d.ts.map