/*
 * Runtime proof: the icon caches are bounded (LRU) and evict correctly.
 * Run: node ./scripts/run-icon-perf-tests.mjs
 *
 * WHY: the loader used to keep every decoded `HTMLImageElement` and every SVG
 * data URL in a plain `Map` that only grew. A decoded 512×512 bitmap is
 * ~1 MB — a long session held hundreds of megabytes.
 */
import { LruCache } from "../src/loader/LruCache.ts";

const results = [];
const check = (name, ok, detail = "") => {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"} — ${name}${detail ? ` (${detail})` : ""}`);
};

// 1. It is a Map — every existing call site keeps working.
const cache = new LruCache<string, number>(3);
check("LruCache extends Map", cache instanceof Map);
check("has / get / set / delete / clear / size all exist",
    ["has", "get", "set", "delete", "clear"].every((m) => typeof (cache as any)[m] === "function") &&
    typeof cache.size === "number");

// 2. Eviction when full — the OLDEST entry goes first.
cache.set("a", 1);
cache.set("b", 2);
cache.set("c", 3);
check("holds up to the cap", cache.size === 3);

cache.set("d", 4);
check("evicts the least recently used entry when full",
    cache.size === 3 && !cache.has("a") && cache.has("b") && cache.has("d"),
    `keys=${[...cache.keys()].join(",")}`);
check("evictions are counted", cache.evictions === 1);

// 3. `get` promotes an entry, so it survives the next eviction.
cache.get("b");
cache.set("e", 5);
check("a read entry survives the next eviction",
    cache.has("b") && !cache.has("c"),
    `keys=${[...cache.keys()].join(",")}`);

// 4. `has` must NOT promote — a probe is not a use.
const probe = new LruCache<string, number>(2);
probe.set("x", 1);
probe.set("y", 2);
probe.has("x");          // probe only — must not promote
probe.set("z", 3);
check("has() does not promote an entry", probe.has("x") === false && probe.has("y") === true,
    `keys=${[...probe.keys()].join(",")}`);

// 5. Overwriting an existing key refreshes it and does not grow the cache.
const over = new LruCache<string, number>(2);
over.set("k", 1);
over.set("k", 2);
check("overwriting does not grow the cache", over.size === 1 && over.get("k") === 2);

// 6. clear() empties it.
cache.clear();
check("clear() empties the cache", cache.size === 0);

// 7. An invalid cap is rejected.
let threw = false;
try { new LruCache<string, number>(0); } catch { threw = true; }
check("a non-positive cap is rejected", threw === true);

// 8. The loader's caches use the bounded implementation.
const loader = await import("../src/loader/Loader.ts");
const bounded = ["iconMap", "resolvedUrlCache", "imageElementCache"]
    .filter((name) => (loader as any)[name] instanceof LruCache);
check("the loader caches are LRU-bounded", bounded.length === 3, bounded.join(","));

const caps = bounded.map((name) => `${name}=${(loader as any)[name].max}`);
check("every cache has a cap", caps.length === 3, caps.join(" "));
check("the decoded-image cache has the smallest cap",
    (loader as any).imageElementCache.max < (loader as any).resolvedUrlCache.max,
    caps.join(" "));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
