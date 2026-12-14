import { UIPhosphorIcon } from "./loader/Phosphor";
export * from "./runtime/diagnostics";
export default UIPhosphorIcon;
export { UIPhosphorIcon };
export { isOPFSSupported, initOPFSCache, clearAllCache as clearIconCache, getCacheStats as getIconCacheStats, validateAndCleanCache, } from "./loader/OPFSCache";
export { clearIconCaches, invalidateIconCache, testIconRacing, debugIconSystem, prefetchIcon, type IconLoadOptions, } from "./loader/Loader";
export { ensureStyleSheet, registerIconRule, hasIconRule, clearIconRules, clearRegistryState, reinitializeRegistry, getRegistryStats, preregisterIcons, } from "./loader/CSSIconRegistry";
//# sourceMappingURL=index.d.ts.map