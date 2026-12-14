/**
 * Clears the persistent registry state
 */
export declare const clearRegistryState: () => void;
/**
 * Reinitializes the registry - useful for page refreshes or when needing to reload all rules
 */
export declare const reinitializeRegistry: () => void;
/**
 * Gets or creates the shared icon stylesheet
 */
export declare const ensureStyleSheet: () => CSSStyleSheet | null;
/**
 * Registers an icon rule in the stylesheet
 * Rules are batched and deduplicated automatically
 */
export declare const registerIconRule: (iconName: string, iconStyle: string, imageUrl: string, bucket?: number) => void;
/**
 * Registers multiple bucket sizes for an icon
 * Useful for responsive icons that need different resolutions
 */
export declare const registerIconRuleWithBuckets: (iconName: string, iconStyle: string, imageUrl: string, buckets?: number[]) => void;
/**
 * Checks if an icon rule is already registered
 */
export declare const hasIconRule: (iconName: string, iconStyle: string, bucket?: number) => boolean;
/**
 * Generates a container query based rule for bucket sizing
 * This allows icons to automatically use the right resolution based on their size
 */
export declare const registerResponsiveIconRule: (iconName: string, iconStyle: string, baseUrl: string, bucketUrls: Map<number, string>) => void;
/**
 * Clears all registered icon rules
 * Useful for hot reload or cache invalidation
 */
export declare const clearIconRules: () => void;
/**
 * Gets statistics about registered rules
 */
export declare const getRegistryStats: () => {
    ruleCount: number;
    pendingCount: number;
    hasStyleSheet: boolean;
};
/**
 * Pre-registers common icon styles to reduce layout shifts
 * Call this early in app initialization if you know which icons will be used
 */
export declare const preregisterIcons: (icons: Array<{
    name: string;
    style: string;
    url: string;
}>) => void;
//# sourceMappingURL=CSSIconRegistry.d.ts.map