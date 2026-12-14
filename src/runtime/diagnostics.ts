/*
 * Filename: diagnostics.ts
 * FullPath: modules/projects/icon.ts/src/runtime/diagnostics.ts
 * FIND:fest-diagnostics
 * TAG:icon,diagnostics,debug,repair
 * WHY: the OPFS icon cache and the in-memory load caches grow without bound.
 *      A full cache silently falls back to network loads — this module reports
 *      the cache state and offers a validated clean-up.
 * INVARIANT: `check()` is read-only; only `repair()` changes state.
 */

import {
    registerDiagnostics,
    type FestDiagnostic,
    type FestIssue,
    type FestRepairResult,
} from "@fest-lib/core";
import { getCacheStats, isOPFSSupported, validateAndCleanCache } from "../loader/OPFSCache";

const diagnostic: FestDiagnostic = {
    package: "@fest-lib/icon",

    async check(): Promise<FestIssue[]> {
        const issues: FestIssue[] = [];

        if (!isOPFSSupported?.()) {
            issues.push({
                code: "icon.opfs-unavailable",
                severity: "info",
                message: "OPFS is not available — icons are loaded without a persistent cache.",
            });
            return issues;
        }

        try {
            const stats = await getCacheStats?.();
            if (stats && typeof stats === "object") {
                const count = Number((stats as any).count ?? (stats as any).entries ?? 0);
                if (count > 0) {
                    issues.push({
                        code: "icon.cache-populated",
                        severity: "info",
                        message: `The OPFS icon cache holds ${count} entries.`,
                        detail: stats as Record<string, unknown>,
                    });
                }
            }
        } catch (error) {
            issues.push({
                code: "icon.cache-stats-failed",
                severity: "warning",
                message: `Reading the icon cache stats threw: ${(error as Error)?.message ?? error}`,
            });
        }

        return issues;
    },

    async repair(): Promise<FestRepairResult> {
        const fixed: string[] = [];
        const failed: { code: string; reason: string }[] = [];
        try {
            await validateAndCleanCache?.();
            fixed.push("icon.cache-populated");
        } catch (error) {
            failed.push({
                code: "icon.cache-populated",
                reason: String((error as Error)?.message ?? error),
            });
        }
        return { fixed, failed };
    },

    async inspect(): Promise<Record<string, unknown>> {
        let stats: unknown = null;
        try {
            stats = (await getCacheStats?.()) ?? null;
        } catch {
            stats = null;
        }
        return {
            opfsSupported: !!isOPFSSupported?.(),
            cache: stats,
        };
    },
};

/** Register icon.ts diagnostics. Called once from the package entry. */
export const installIconDiagnostics = (): (() => void) => registerDiagnostics(diagnostic);

export { diagnostic as iconDiagnostic };
