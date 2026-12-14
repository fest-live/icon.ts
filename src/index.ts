import { UIPhosphorIcon } from "./loader/Phosphor";

/* WHY: side-effect — register the runtime diagnostics so an app (or an agent)
 * can inspect the OPFS icon cache. */
import { installIconDiagnostics } from "./runtime/diagnostics";
installIconDiagnostics();
export * from "./runtime/diagnostics";

export default UIPhosphorIcon;
export { UIPhosphorIcon };

// OPFS cache utilities for icon management
export {
    isOPFSSupported,
    initOPFSCache,
    clearAllCache as clearIconCache,
    getCacheStats as getIconCacheStats,
    validateAndCleanCache,
} from "./loader/OPFSCache";

// Icon loading cache utilities
export {
    clearIconCaches,
    invalidateIconCache,
    testIconRacing,
    debugIconSystem,
    prefetchIcon,
    type IconLoadOptions,
} from "./loader/Loader";

// CSS-based icon registry utilities
export {
    ensureStyleSheet,
    registerIconRule,
    hasIconRule,
    clearIconRules,
    clearRegistryState,
    reinitializeRegistry,
    getRegistryStats,
    preregisterIcons,
} from "./loader/CSSIconRegistry";
