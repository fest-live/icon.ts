import { a as getCachedRasterIcon, d as readCachedVectorSvg, n as cacheVectorIcon, o as getCachedVectorIcon, t as cacheRasterIcon, u as isOPFSSupported } from "./OPFSCache-B2VGfQL0.js";
import { a as registerIconRule, i as hasIconRule } from "./CSSIconRegistry-DLxm2soO.js";
import { t as LruCache } from "./LruCache-rDQdAyoj.js";
// src/loader/fallback-icon-data-url.ts
/**
* Standalone fallback data URL for failed icon loads.
* Kept in a tiny module so Phosphor.ts does not depend on Loader.ts for this binding
* (avoids Vite dev / circular graph issues with missing named exports).
*/
var FALLBACK_SVG_TEXT = `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
  <path fill="currentColor" fill-rule="evenodd" d="M6 2a4 4 0 0 0-4 4v12a4 4 0 0 0 4 4h12a4 4 0 0 0 4-4V6a4 4 0 0 0-4-4H6zm0 2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" clip-rule="evenodd"/>
  <path fill="currentColor" d="M11 7h2v7h-2z"/>
  <path fill="currentColor" d="M11 16h2v2h-2z"/>
</svg>`;
var toSvgDataUrl$1 = (svgText) => {
	if (!svgText || typeof svgText !== "string") throw new Error("Invalid SVG text: empty or not a string");
	const trimmed = svgText.trim();
	if (!trimmed.includes("<svg") || !trimmed.includes("</svg>")) throw new Error("Invalid SVG: missing svg tags");
	if (trimmed.length < 50) throw new Error("Invalid SVG: content too small");
	if (trimmed.length > 1048576) throw new Error("Invalid SVG: content too large");
	const openTags = trimmed.match(/<[^/?][^>]*>/g) || [];
	const closeTags = trimmed.match(/<\/[^>]+>/g) || [];
	const selfClosingTags = trimmed.match(/<[^>]+\/>/g) || [];
	if (openTags.length + selfClosingTags.length < closeTags.length) throw new Error("Invalid SVG: unbalanced tags");
	try {
		const utf8Bytes = new TextEncoder().encode(svgText);
		const binaryString = Array.from(utf8Bytes, (byte) => String.fromCharCode(byte)).join("");
		return `data:image/svg+xml;base64,${btoa(binaryString)}`;
	} catch {
		try {
			return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgText)))}`;
		} catch {
			return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
		}
	}
};
var FALLBACK_ICON_DATA_URL = (() => {
	try {
		return toSvgDataUrl$1(FALLBACK_SVG_TEXT);
	} catch {
		return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(FALLBACK_SVG_TEXT)}`;
	}
})();
// src/loader/Loader.ts
/** In-flight resolutions. Bounded by how many icons can be resolving at once. */
var iconMap = new LruCache(256);
/** URL → resolved URL. Cheap strings — the largest cap. */
var resolvedUrlCache = new LruCache(1024);
/** DECODED images — the expensive one, so the smallest cap. */
var imageElementCache = new LruCache(64);
/** Decoded SVG data URLs (a few KB each). */
var vectorDataUrlCache = new LruCache(256);
var MAX_RASTER_SIZE = 512;
var MIN_RASTER_SIZE = 32;
var FETCH_TIMEOUT_MS = 4500;
/** Parallel fetch attempts per wave (same icon, multiple mirrors). */
var ICON_FETCH_PARALLEL = 2;
/** OPFS read budget — slightly above micro-task to avoid false misses on slow storage. */
var OPFS_READ_BUDGET_MS = 120;
var RETRY_DELAY_MS = 1e3;
var MAX_RETRIES = 5;
var isOnline = () => {
	try {
		return navigator.onLine !== false;
	} catch {
		return true;
	}
};
var isSlowConnection = () => {
	try {
		const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
		if (!connection) return false;
		return [
			"slow-2g",
			"2g",
			"3g"
		].includes(connection.effectiveType) || connection.saveData === true || connection.downlink < 1.5;
	} catch {
		return false;
	}
};
var retryQueue = [];
var retryScheduled = false;
var scheduleRetryQueue = () => {
	if (retryScheduled || retryQueue.length === 0) return;
	retryScheduled = true;
	setTimeout(processRetryQueue, RETRY_DELAY_MS);
};
var processRetryQueue = () => {
	retryScheduled = false;
	if (!isOnline()) {
		if (typeof console !== "undefined") console.log?.("[icon-loader] Skipping retries - device is offline");
		retryQueue.length = 0;
		return;
	}
	const batch = retryQueue.splice(0, Math.min(2, retryQueue.length));
	for (const item of batch) {
		const delay = RETRY_DELAY_MS * Math.pow(1.5, item.retries - 1);
		setTimeout(() => {
			loadAsImageInternal(item.name, item.creator, item.retries, item.loadOpts).then(item.resolve).catch((error) => {
				if (typeof console !== "undefined") console.warn?.(`[icon-loader] Retry ${item.retries}/${MAX_RETRIES} failed for ${item.name}:`, error?.message || error);
				item.reject(error);
			});
		}, delay);
	}
	if (retryQueue.length > 0) {
		const nextDelay = isSlowConnection() ? RETRY_DELAY_MS * 2 : RETRY_DELAY_MS;
		setTimeout(processRetryQueue, nextDelay);
	}
};
var promiseAny = async (items) => {
	if (items.length === 0) return Promise.reject(/* @__PURE__ */ new Error("promiseAny: empty"));
	const anyFn = Promise.any;
	if (typeof anyFn === "function") return anyFn.call(Promise, items);
	return new Promise((resolve, reject) => {
		let pending = items.length;
		const errors = [];
		for (const p of items) Promise.resolve(p).then(resolve, (e) => {
			errors.push(e instanceof Error ? e : new Error(String(e)));
			pending -= 1;
			if (pending <= 0) reject(new AggregateError(errors, "All promises rejected"));
		});
	});
};
var getLocationOrigin = () => {
	try {
		return String(globalScope.location?.origin || "").trim();
	} catch {
		return "";
	}
};
var isSameOriginAbsoluteUrl = (url) => {
	const origin = getLocationOrigin();
	if (!origin || !url) return false;
	try {
		return new URL(url, origin).origin === origin;
	} catch {
		return false;
	}
};
/** Prefer same-origin (local / icon-base) URLs, then cross-origin CDNs. */
var sortCandidatesSameOriginFirst = (urls) => {
	const same = [];
	const other = [];
	const seen = /* @__PURE__ */ new Set();
	for (const u of urls) {
		if (!u || seen.has(u)) continue;
		seen.add(u);
		(isSameOriginAbsoluteUrl(u) ? same : other).push(u);
	}
	return [...same, ...other];
};
var fetchSvgFirstWaveWin = async (urls, timeoutMs, fetchOpts) => {
	const errors = [];
	for (let i = 0; i < urls.length; i += ICON_FETCH_PARALLEL) {
		const wave = urls.slice(i, i + ICON_FETCH_PARALLEL);
		try {
			return await promiseAny(wave.map((url) => fetchSvgBlob(url, timeoutMs, fetchOpts).then((blob) => {
				if (!blob || blob.size === 0) throw new Error("Empty SVG response");
				return {
					blob,
					url
				};
			})));
		} catch (e) {
			const agg = e;
			if (agg?.errors?.length) for (const err of agg.errors) errors.push(err instanceof Error ? err : new Error(String(err)));
			else errors.push(e instanceof Error ? e : new Error(String(e)));
		}
	}
	throw new Error(`All icon sources failed: ${errors.map((x) => x.message).join("; ")}`);
};
var withTimeout = (promise, ms) => {
	let timeoutId;
	const timeoutPromise = new Promise((_, reject) => {
		timeoutId = setTimeout(() => reject(/* @__PURE__ */ new Error("Timeout")), ms);
	});
	return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timeoutId));
};
var globalScope = typeof globalThis !== "undefined" ? globalThis : {};
var hasChromeRuntime = () => {
	try {
		return !!(globalThis?.chrome?.runtime)?.id;
	} catch {
		return false;
	}
};
var getExtensionBaseUrl = () => {
	try {
		const runtime = globalThis?.chrome?.runtime;
		if (runtime?.id && typeof runtime.getURL === "function") return runtime.getURL("/");
	} catch {}
};
var pickBaseUrl = () => {
	const extensionBase = getExtensionBaseUrl();
	if (extensionBase) return extensionBase;
	try {
		if (typeof document !== "undefined" && typeof document.baseURI === "string" && document.baseURI !== "about:blank") return document.baseURI;
	} catch {}
	try {
		const { location } = globalScope;
		if (location?.href && location.href !== "about:blank") return location.href;
		if (location?.origin) return location.origin;
	} catch {}
};
var DEFAULT_BASE_URL = pickBaseUrl();
var fallbackMaskValue = (url) => !url ? "none" : `url("${url}")`;
var resolveAssetUrl = (input) => {
	if (!input || typeof input !== "string") return "";
	const cached = resolvedUrlCache.get(input);
	if (cached) return cached;
	let resolved = input;
	if (typeof URL === "function") try {
		resolved = DEFAULT_BASE_URL ? new URL(input, DEFAULT_BASE_URL).href : new URL(input).href;
	} catch {
		try {
			resolved = new URL(input, globalScope.location?.origin ?? void 0).href;
		} catch {
			resolved = input;
		}
	}
	resolvedUrlCache.set(input, resolved);
	if (!resolvedUrlCache.has(resolved)) resolvedUrlCache.set(resolved, resolved);
	return resolved;
};
var inflightPromises = /* @__PURE__ */ new Map();
var isSafeCssMaskUrl = (url) => {
	if (!url || typeof url !== "string") return false;
	const trimmed = url.trim();
	if (!trimmed) return false;
	if (trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return true;
	if (trimmed.startsWith("/") || trimmed.startsWith("./") || trimmed.startsWith("../")) return true;
	if (typeof URL === "function") try {
		const base = globalScope.location?.origin ?? DEFAULT_BASE_URL;
		const parsed = new URL(trimmed, base);
		const origin = globalScope.location?.origin;
		if (origin && parsed.origin === origin) return true;
	} catch {
		return false;
	}
	return false;
};
/**
* Generates cache key for icon lookup
*/
var makeCacheKey = (cacheKey, normalizedUrl, bucket) => {
	const sanitizedKey = (cacheKey ?? "").trim();
	return sanitizedKey ? `${sanitizedKey}@${bucket}` : `${normalizedUrl}@${bucket}`;
};
var quantizeToBucket = (value) => {
	if (!Number.isFinite(value) || value <= 0) value = 32;
	const bucket = 2 ** Math.ceil(Math.log2(Math.max(value, 32)));
	return Math.min(512, bucket);
};
var loadImageElement = (url) => {
	const resolvedUrl = resolveAssetUrl(url);
	if (!resolvedUrl) return Promise.reject(/* @__PURE__ */ new Error("Invalid icon URL"));
	if (!imageElementCache.has(resolvedUrl)) {
		const promise = (async () => {
			let effectiveUrl = resolvedUrl;
			if (isOPFSSupported()) try {
				const cachedUrl = await getCachedVectorIcon(resolvedUrl);
				if (cachedUrl) effectiveUrl = cachedUrl;
			} catch {}
			return new Promise((resolve, reject) => {
				const img = new Image();
				let settled = false;
				const timeoutId = setTimeout(() => {
					if (!settled) {
						settled = true;
						img.onload = img.onerror = null;
						reject(/* @__PURE__ */ new Error(`Timeout loading icon: ${url}`));
					}
				}, FETCH_TIMEOUT_MS);
				try {
					img.decoding = "async";
				} catch (_) {}
				try {
					img.crossOrigin = "anonymous";
				} catch (_) {}
				img.style.display = "none";
				img.style.position = "absolute";
				img.style.visibility = "hidden";
				img.onload = () => {
					if (settled) return;
					settled = true;
					clearTimeout(timeoutId);
					if (img.naturalWidth === 0 || img.naturalHeight === 0) {
						reject(/* @__PURE__ */ new Error(`Invalid image dimensions for: ${url}`));
						return;
					}
					resolve(img);
				};
				img.onerror = (_event) => {
					if (settled) return;
					settled = true;
					clearTimeout(timeoutId);
					if (effectiveUrl !== resolvedUrl) {
						const retryImg = new Image();
						try {
							retryImg.decoding = "async";
						} catch (_) {}
						try {
							retryImg.crossOrigin = "anonymous";
						} catch (_) {}
						retryImg.style.display = retryImg.style.position = retryImg.style.visibility = "none";
						retryImg.onload = () => {
							if (retryImg.naturalWidth === 0 || retryImg.naturalHeight === 0) {
								reject(/* @__PURE__ */ new Error(`Invalid retry image dimensions for: ${url}`));
								return;
							}
							resolve(retryImg);
						};
						retryImg.onerror = () => reject(/* @__PURE__ */ new Error(`Failed to load icon: ${url}`));
						retryImg.src = resolvedUrl;
						return;
					}
					reject(/* @__PURE__ */ new Error(`Failed to load icon: ${url}`));
				};
				img.src = effectiveUrl;
			});
		})().then(async (img) => {
			if (typeof img.decode === "function") try {
				await img.decode();
			} catch (_) {}
			if (isOPFSSupported() && img.src === resolvedUrl) fetch(resolvedUrl).then((r) => r.blob()).then((blob) => cacheVectorIcon(resolvedUrl, blob)).catch(() => {});
			return img;
		}).catch((error) => {
			imageElementCache.delete(resolvedUrl);
			throw error;
		});
		imageElementCache.set(resolvedUrl, promise);
	}
	return imageElementCache.get(resolvedUrl);
};
var createCanvas = (size) => {
	const dimension = Math.max(size, 32);
	if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(dimension, dimension);
	const canvas = document.createElement("canvas");
	canvas.width = dimension;
	canvas.height = dimension;
	return canvas;
};
var canvasToImageUrl = async (canvas) => {
	if ("convertToBlob" in canvas) {
		const blob = await canvas.convertToBlob({ type: "image/png" });
		return URL.createObjectURL(blob);
	}
	const htmlCanvas = canvas;
	if (typeof htmlCanvas.toBlob === "function") {
		const blob = await new Promise((resolve, reject) => {
			htmlCanvas.toBlob((blobValue) => {
				if (blobValue) resolve(blobValue);
				else reject(/* @__PURE__ */ new Error("Canvas toBlob returned null"));
			}, "image/png");
		});
		return URL.createObjectURL(blob);
	}
	return htmlCanvas.toDataURL("image/png");
};
/**
* Converts canvas to blob for OPFS caching
*/
var canvasToBlob = async (canvas) => {
	try {
		if ("convertToBlob" in canvas) return await canvas.convertToBlob({ type: "image/png" });
		const htmlCanvas = canvas;
		if (typeof htmlCanvas.toBlob === "function") return await new Promise((resolve) => {
			htmlCanvas.toBlob((blob) => resolve(blob), "image/png");
		});
	} catch {}
	return null;
};
var rasterizeSvgToMask = async (url, bucket, cacheKey) => {
	const size = Math.max(bucket, 32);
	const opfsCacheKey = cacheKey || url;
	if (isOPFSSupported()) try {
		const cachedRaster = await getCachedRasterIcon(opfsCacheKey, size);
		if (cachedRaster) return fallbackMaskValue(cachedRaster);
	} catch (error) {
		console.warn("[ui-icon] OPFS cache read failed:", error);
	}
	const img = await loadImageElement(url);
	const canvas = createCanvas(size);
	const context = canvas.getContext("2d", {
		alpha: true,
		desynchronized: true,
		willReadFrequently: false
	});
	if (!context) throw new Error("Unable to acquire 2d context for rasterization");
	context.clearRect(0, 0, size, size);
	context.imageSmoothingEnabled = true;
	context.imageSmoothingQuality = "high";
	context.globalCompositeOperation = "source-over";
	const naturalWidth = img.naturalWidth || img.width || size;
	const naturalHeight = img.naturalHeight || img.height || size;
	const safeWidth = Math.max(1, naturalWidth);
	const safeHeight = Math.max(1, naturalHeight);
	const scale = Math.min(size / safeWidth, size / safeHeight);
	const drawWidth = Math.max(1, Math.floor(safeWidth * scale));
	const drawHeight = Math.max(1, Math.floor(safeHeight * scale));
	const offsetX = Math.floor((size - drawWidth) / 2);
	const offsetY = Math.floor((size - drawHeight) / 2);
	context.clearRect(0, 0, size, size);
	try {
		context.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
	} catch (error) {
		console.warn("[ui-icon] Failed to draw image on canvas:", error);
		context.fillStyle = "rgba(128, 128, 128, 0.5)";
		context.fillRect(offsetX, offsetY, drawWidth, drawHeight);
	}
	if (isOPFSSupported()) canvasToBlob(canvas).then((blob) => {
		if (blob && blob.size > 0) return cacheRasterIcon(opfsCacheKey, size, blob);
	}).catch((error) => {
		console.warn("[ui-icon] OPFS cache write failed:", error);
	});
	return fallbackMaskValue(await canvasToImageUrl(canvas));
};
/**
* Ensures a mask value is available for an icon.
* Uses CSS registry for caching - the result is registered as a CSS rule
* with attribute selectors, so the browser handles caching.
*/
var ensureMaskValue = (url, cacheKey, bucket) => {
	const safeUrl = typeof url === "string" ? url : "";
	const normalizedUrl = resolveAssetUrl(safeUrl);
	const effectiveUrl = normalizedUrl || safeUrl;
	const key = makeCacheKey(cacheKey, normalizedUrl, bucket);
	if (!effectiveUrl) return Promise.resolve(fallbackMaskValue(""));
	const inflight = inflightPromises.get(key);
	if (inflight) return inflight;
	const promise = loadAsImage(effectiveUrl).catch((error) => {
		if (effectiveUrl && typeof console !== "undefined") console.warn?.("[ui-icon] Mask generation failed; refusing to use cross-origin CSS url() fallback", error);
		return fallbackMaskValue(isSafeCssMaskUrl(effectiveUrl) ? effectiveUrl : "");
	}).finally(() => {
		inflightPromises.delete(key);
	});
	inflightPromises.set(key, promise);
	return promise;
};
var camelToKebab = (camel) => {
	if (typeof camel !== "string") return "";
	return camel.replace(/[_\s]+/g, "-").replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z])([A-Z][a-z])/g, "$1-$2").toLowerCase();
};
/** Pin to published npm tag so CDN asset paths resolve (major-only @2 often 404s). */
var PHOSPHOR_CORE_NPM_VERSION = "2.1.1";
/** Phosphor file stems differ from common UI labels (e.g. tab “History”). */
var PHOSPHOR_KEBAB_ALIASES = { history: "clock-counter-clockwise" };
var resolvePhosphorIconFileBase = (iconName) => {
	const k = camelToKebab(iconName);
	return PHOSPHOR_KEBAB_ALIASES[k] ?? k;
};
/** True when `icon` names a Phosphor registry glyph (not a URL / path / data URL). */
var isPhosphorIconName = (value) => {
	if (typeof value !== "string") return false;
	const v = value.trim();
	if (!v) return false;
	if (v.startsWith("data:") || v.startsWith("blob:")) return false;
	if (/^https?:\/\//i.test(v)) return false;
	if (v.startsWith("/") || v.startsWith("./") || v.startsWith("../")) return false;
	if (/\.(svg|png|jpe?g|webp|gif|avif|ico)(\?|#|$)/i.test(v)) return false;
	const kebab = resolvePhosphorIconFileBase(v);
	return Boolean(kebab && /^[a-z0-9-]+$/i.test(kebab));
};
var toCssImageUrl = (value) => {
	const v = String(value || "").trim();
	if (!v) return "none";
	if (v.startsWith("url(")) return v;
	return `url("${v.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}")`;
};
/**
* Creates an image-set CSS value for resolution-aware icons.
* Used by the CSS registry for generating rules.
*/
var createImageSetValue = (url, resolutions = []) => {
	if (!url) return "linear-gradient(#0000, #0000)";
	const baseSet = [`url("${url}") 1x`];
	for (const { scale } of resolutions) if (scale > 1) baseSet.push(`url("${url}") ${scale}x`);
	return `image-set(${baseSet.join(", ")})`;
};
/**
* Registers an icon in the CSS registry.
* This generates a CSS rule with attribute selectors and image-set.
*
* @param iconName - The icon name (e.g., "house", "arrow-right")
* @param iconStyle - The icon style (e.g., "duotone", "fill")
* @param url - The resolved icon URL
* @param bucket - The size bucket for the icon
*/
var generateIconImageVariable = (iconName, url, bucket) => {
	const parts = iconName.split(":");
	const [iconStyle, name] = parts.length === 2 ? parts : ["duotone", iconName];
	registerIconRule(name, iconStyle, url, bucket);
};
var isPathURL = (url) => {
	if (typeof url !== "string" || !url) return false;
	if (typeof URL === "undefined") return /^([a-z]+:)?\/\//i.test(url) || url.startsWith("/") || url.startsWith("./") || url.startsWith("../");
	if (typeof URL.canParse === "function") try {
		if (URL.canParse(url, DEFAULT_BASE_URL)) return true;
		if (globalScope.location?.origin && URL.canParse(url, globalScope.location.origin)) return true;
	} catch {}
	try {
		new URL(url, DEFAULT_BASE_URL ?? globalScope.location?.origin ?? void 0);
		return true;
	} catch {
		return false;
	}
};
var rasterizeSVG = (blob) => {
	return isPathURL(blob) ? resolveAssetUrl(blob) : URL.createObjectURL(blob);
};
/**
* Fetches SVG content with a hard timeout and abort support.
* This prevents “fetch storms” from piling up and timing out later.
*/
var fetchSvgBlob = async (url, timeoutMs, opts) => {
	const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
	const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
	try {
		const init = {
			credentials: "omit",
			mode: "cors",
			signal: controller?.signal
		};
		if (opts?.fetchPriority === "low") init.priority = "low";
		else if (opts?.fetchPriority === "high") init.priority = "high";
		const response = await fetch(url, init);
		if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
		const blob = await response.blob();
		if (!blob || blob.size === 0) throw new Error("Empty SVG response");
		return blob;
	} catch (e) {
		if (e instanceof DOMException && e.name === "AbortError") throw new Error("Timeout");
		throw e;
	} finally {
		if (timeoutId) clearTimeout(timeoutId);
	}
};
var rememberVectorDataUrl = (key, dataUrl) => {
	if (key && dataUrl && dataUrl !== FALLBACK_ICON_DATA_URL) vectorDataUrlCache.set(key, dataUrl);
	return dataUrl;
};
var tryLoadFromVectorCache = async (canonicalUrl) => {
	if (!canonicalUrl) return null;
	const memorized = vectorDataUrlCache.get(canonicalUrl);
	if (memorized) return memorized;
	if (!isOPFSSupported()) return null;
	try {
		const svgText = await readCachedVectorSvg(canonicalUrl);
		if (!svgText) return null;
		return rememberVectorDataUrl(canonicalUrl, toSvgDataUrl(svgText));
	} catch {
		return null;
	}
};
/**
* Validates and converts SVG text to data URL
*/
var toSvgDataUrl = (svgText) => {
	if (!svgText || typeof svgText !== "string") throw new Error("Invalid SVG text: empty or not a string");
	const trimmed = svgText.trim();
	if (!trimmed.includes("<svg") || !trimmed.includes("</svg>")) throw new Error("Invalid SVG: missing svg tags");
	if (trimmed.length < 50) throw new Error("Invalid SVG: content too small");
	if (trimmed.length > 1048576) throw new Error("Invalid SVG: content too large");
	const openTags = trimmed.match(/<[^/?][^>]*>/g) || [];
	const closeTags = trimmed.match(/<\/[^>]+>/g) || [];
	const selfClosingTags = trimmed.match(/<[^>]+\/>/g) || [];
	if (openTags.length + selfClosingTags.length < closeTags.length) throw new Error("Invalid SVG: unbalanced tags");
	try {
		const utf8Bytes = new TextEncoder().encode(svgText);
		const binaryString = Array.from(utf8Bytes, (byte) => String.fromCharCode(byte)).join("");
		return `data:image/svg+xml;base64,${btoa(binaryString)}`;
	} catch {
		try {
			return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgText)))}`;
		} catch {
			return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
		}
	}
};
var rewritePhosphorUrl = (url) => {
	if (!url || typeof url !== "string") return url;
	try {
		const isHttpOrigin = (() => {
			const proto = globalScope.location?.protocol || "";
			return proto === "http:" || proto === "https:";
		})();
		const isExtensionRuntime = hasChromeRuntime();
		const toNpmAssetUrl = (style, baseName) => {
			const resolvedBase = resolvePhosphorIconFileBase(baseName);
			return `https://cdn.jsdelivr.net/npm/@phosphor-icons/core@${PHOSPHOR_CORE_NPM_VERSION}/assets/${style}/${style === "duotone" ? `${resolvedBase}-duotone` : style !== "regular" ? `${resolvedBase}-${style}` : resolvedBase}.svg`;
		};
		const urlObj = new URL(url);
		if ((isExtensionRuntime || !isHttpOrigin) && urlObj.pathname.startsWith("/assets/icons/")) {
			const parts = urlObj.pathname.split("/").filter(Boolean);
			const validStyles = [
				"thin",
				"light",
				"regular",
				"bold",
				"fill",
				"duotone"
			];
			let style = "duotone";
			let baseName = "";
			if (parts[2] === "phosphor") {
				style = (parts[3] || "duotone").toLowerCase();
				baseName = (parts[4] || "").replace(/\.svg$/i, "");
			} else if (parts[2] === "duotone") {
				style = "duotone";
				baseName = (parts[3] || "").replace(/\.svg$/i, "");
			} else if (parts.length >= 4) {
				style = (parts[2] || "duotone").toLowerCase();
				baseName = (parts[3] || "").replace(/\.svg$/i, "");
			} else if (parts.length === 3) {
				style = "duotone";
				baseName = (parts[2] || "").replace(/\.svg$/i, "");
			}
			if (validStyles.includes(style) && baseName && /^[a-z0-9-]+$/.test(baseName)) return toNpmAssetUrl(style, baseName);
			return url;
		}
		if (urlObj.hostname === "cdn.jsdelivr.net" && urlObj.pathname.startsWith("/gh/phosphor-icons/phosphor-icons/")) {
			const pathParts = urlObj.pathname.split("/").filter(Boolean);
			const srcIndex = pathParts.indexOf("src");
			if (srcIndex >= 0 && pathParts.length >= srcIndex + 3) {
				const style = pathParts[srcIndex + 1];
				const fileName = pathParts[srcIndex + 2];
				if (style && fileName && fileName.endsWith(".svg")) {
					let iconName = fileName.replace(/\.svg$/i, "");
					if (style === "duotone" && iconName.endsWith("-duotone")) iconName = iconName.replace(/-duotone$/, "");
					else if (style !== "regular" && iconName.endsWith(`-${style}`)) iconName = iconName.replace(new RegExp(`-${style}$`), "");
					if ([
						"thin",
						"light",
						"regular",
						"bold",
						"fill",
						"duotone"
					].includes(style) && iconName && /^[a-z0-9-]+$/.test(iconName)) return toNpmAssetUrl(style, iconName);
				}
			}
		}
		if (urlObj.hostname === "cdn.jsdelivr.net" && urlObj.pathname.startsWith("/npm/@phosphor-icons/")) {
			const pathParts = urlObj.pathname.split("/").filter(Boolean);
			const assetsIndex = pathParts.indexOf("assets");
			if (assetsIndex >= 0 && pathParts.length >= assetsIndex + 3) {
				const style = pathParts[assetsIndex + 1];
				const fileName = pathParts[assetsIndex + 2];
				if (style && fileName && fileName.endsWith(".svg")) {
					let iconName = fileName.replace(/\.svg$/i, "");
					if (style === "duotone" && iconName.endsWith("-duotone")) iconName = iconName.replace(/-duotone$/, "");
					else if (style !== "regular" && iconName.endsWith(`-${style}`)) iconName = iconName.replace(new RegExp(`-${style}$`), "");
					if ([
						"thin",
						"light",
						"regular",
						"bold",
						"fill",
						"duotone"
					].includes(style) && iconName && /^[a-z0-9-]+$/.test(iconName)) return toNpmAssetUrl(style, iconName);
				}
			}
		}
	} catch (error) {
		console.warn("[ui-icon] Invalid URL for phosphor rewrite:", url, error);
	}
	return url;
};
var isClientErrorStatus = (error) => {
	if (!(error instanceof Error)) return false;
	if (/\bHTTP\s*4\d\d\b/.test(error.message) || /\b4\d\d\b/.test(error.message)) return !/408/.test(error.message);
	return /network|timeout|offline|connection|aborted/i.test(error.message) || error.name === "TypeError" && /fetch/i.test(error.message);
};
var loadAsImageInternal = async (name, creator, attempt = 0, loadOpts) => {
	if (isPathURL(name)) {
		const resolvedUrl = resolveAssetUrl(name);
		if (resolvedUrl.startsWith("data:")) return resolvedUrl;
		const effectiveUrl = rewritePhosphorUrl(resolvedUrl);
		try {
			const memorized = vectorDataUrlCache.get(effectiveUrl);
			if (memorized) return memorized;
			if (isOPFSSupported()) try {
				const svgText = await withTimeout(readCachedVectorSvg(effectiveUrl), OPFS_READ_BUDGET_MS);
				if (svgText) return rememberVectorDataUrl(effectiveUrl, toSvgDataUrl(svgText));
			} catch {}
			const candidates = [effectiveUrl];
			if (effectiveUrl !== resolvedUrl) candidates.push(resolvedUrl);
			for (const candidate of [...candidates]) {
				if (candidate.startsWith("https://cdn.jsdelivr.net/npm/")) {
					const unpkg = candidate.replace("https://cdn.jsdelivr.net/npm/", "https://unpkg.com/");
					if (!candidates.includes(unpkg)) candidates.push(unpkg);
				}
				if (candidate.startsWith("https://") && candidate.includes("cdn.jsdelivr.net")) {
					const mirror = candidate.replace("cdn.jsdelivr.net", "unpkg.com").replace("/npm/", "/");
					if (!candidates.includes(mirror)) candidates.push(mirror);
				}
			}
			const { blob } = await fetchSvgFirstWaveWin(sortCandidatesSameOriginFirst(candidates), FETCH_TIMEOUT_MS, loadOpts);
			if (blob.size > 1048576) throw new Error(`Blob too large (${blob.size} bytes)`);
			const dataUrl = rememberVectorDataUrl(effectiveUrl, toSvgDataUrl(await blob.text()));
			if (isOPFSSupported()) cacheVectorIcon(effectiveUrl, blob).catch(() => {});
			return dataUrl;
		} catch (error) {
			console.warn(`[ui-icon] Failed to load icon: ${effectiveUrl}`, error);
			if (attempt < MAX_RETRIES && !isClientErrorStatus(error)) return new Promise((resolve, reject) => {
				retryQueue.push({
					name,
					creator,
					resolve,
					reject,
					retries: attempt + 1,
					loadOpts
				});
				scheduleRetryQueue();
			});
			const cachedDataUrl = await tryLoadFromVectorCache(effectiveUrl);
			if (cachedDataUrl) {
				console.warn(`[ui-icon] Using OPFS cached icon after failures: ${effectiveUrl}`);
				return cachedDataUrl;
			}
			console.warn(`[ui-icon] All loading methods failed, using fallback SVG for: ${effectiveUrl}`, error);
			return FALLBACK_ICON_DATA_URL;
		}
	}
	const doLoad = async () => {
		const element = await (creator ? creator?.(name) : name);
		if (isPathURL(element)) return loadAsImageInternal(element, void 0, attempt, loadOpts);
		let file = name;
		if (element instanceof Blob || element instanceof File) file = element;
		else {
			const text = typeof element == "string" ? element : element.outerHTML;
			file = new Blob([`<?xml version=\"1.0\" encoding=\"UTF-8\"?>`, text], { type: "image/svg+xml" });
		}
		return rasterizeSVG(file);
	};
	try {
		return await withTimeout(doLoad(), FETCH_TIMEOUT_MS);
	} catch (error) {
		if (attempt < MAX_RETRIES && error instanceof Error && error.message === "Timeout") return new Promise((resolve, reject) => {
			retryQueue.push({
				name,
				creator,
				resolve,
				reject,
				retries: attempt + 1,
				loadOpts
			});
			scheduleRetryQueue();
		});
		throw error;
	}
};
var loadAsImage = async (name, creator, loadOpts) => {
	if (isPathURL(name)) name = resolveAssetUrl(name) || name;
	const inFlight = iconMap.get(name);
	if (inFlight) return inFlight;
	const created = loadAsImageInternal(name, creator, 0, loadOpts);
	iconMap.set(name, created);
	return created;
};
/**
* Warm vector cache (OPFS + in-memory) for an icon URL without blocking the main path.
* Uses idle scheduling and low fetch priority when supported. Failed loads are not cached.
*/
var prefetchIcon = (url) => {
	if (!url || typeof url !== "string") return;
	const resolved = isPathURL(url) ? resolveAssetUrl(url) || url : url;
	if (!resolved || resolved.startsWith("data:")) return;
	if (iconMap.has(resolved)) return;
	const run = () => {
		if (iconMap.has(resolved)) return;
		loadAsImage(resolved, void 0, { fetchPriority: "low" }).catch(() => {});
	};
	if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 4e3 });
	else setTimeout(run, 32);
};
/**
* Clears in-memory caches for icon loading
* Useful when switching themes or when cache becomes stale
*/
var clearIconCaches = () => {
	resolvedUrlCache.clear();
	vectorDataUrlCache.clear();
	imageElementCache.clear();
	iconMap.clear();
	retryQueue.length = 0;
	if (typeof console !== "undefined") console.log?.("[icon-loader] Cleared all in-memory caches");
};
/**
* Forces cache invalidation for a specific icon
* @param iconName The icon name/URL to invalidate
*/
var invalidateIconCache = (iconName) => {
	if (!iconName) return;
	resolvedUrlCache.delete(iconName);
	vectorDataUrlCache.delete(iconName);
	imageElementCache.delete(iconName);
	iconMap.delete(iconName);
	if (typeof import("./OPFSCache-DcOXpG2Y.js") !== "undefined") import("./OPFSCache-DcOXpG2Y.js").then(({ clearAllCache }) => {
		clearAllCache().catch(() => {});
	}).catch(() => {});
	if (typeof console !== "undefined") console.log?.(`[icon-loader] Invalidated cache for: ${iconName}`);
};
/**
* Tests the racing loading functionality by loading an icon with verbose logging
* @param iconUrl The icon URL to test
* @returns Promise that resolves to the loaded data URL
*/
var testIconRacing = async (iconUrl) => {
	console.log(`[icon-test] Testing racing for: ${iconUrl}`);
	clearIconCaches();
	const startTime = performance.now();
	const result = await loadAsImage(iconUrl);
	const endTime = performance.now();
	console.log(`[icon-test] Racing test completed in ${(endTime - startTime).toFixed(2)}ms`);
	console.log(`[icon-test] Result:`, result.substring(0, 100) + "...");
	return result;
};
/**
* Debug function to check icon system status
*/
var debugIconSystem = () => {
	console.group("[icon-debug] Icon System Status");
	console.log("Resolved URL cache size:", resolvedUrlCache.size);
	console.log("Image element cache size:", imageElementCache.size);
	console.log("Icon map size:", iconMap.size);
	console.log("Retry queue length:", retryQueue.length);
	Promise.all([import("./CSSIconRegistry-C3SP1y7W.js").then(({ getRegistryStats, ensureStyleSheet }) => {
		const sheet = ensureStyleSheet();
		const stats = getRegistryStats();
		console.log("CSS Registry:", stats);
		console.log("StyleSheet exists:", !!sheet);
		console.log("Adopted sheets:", document.adoptedStyleSheets?.length || 0);
		console.log("CSS rules in sheet:", sheet?.cssRules?.length || 0);
	}).catch((e) => console.error("CSS Registry error:", e)), import("./OPFSCache-DcOXpG2Y.js").then(({ isOPFSSupported, getCacheStats }) => {
		console.log("OPFS supported:", isOPFSSupported());
		return getCacheStats().then((stats) => {
			console.log("OPFS cache stats:", stats);
		});
	}).catch((e) => console.error("OPFS check error:", e))]).catch(() => {});
	console.log("Network online:", navigator.onLine);
	console.log("Slow connection:", isSlowConnection());
	console.groupEnd();
};
export { FALLBACK_ICON_DATA_URL, MAX_RASTER_SIZE, MIN_RASTER_SIZE, PHOSPHOR_CORE_NPM_VERSION, camelToKebab, canvasToImageUrl, clearIconCaches, createCanvas, createImageSetValue, debugIconSystem, ensureMaskValue, fallbackMaskValue, generateIconImageVariable, hasIconRule, iconMap, imageElementCache, invalidateIconCache, isPathURL, isPhosphorIconName, loadAsImage, loadImageElement, prefetchIcon, quantizeToBucket, rasterizeSVG, rasterizeSvgToMask, registerIconRule, resolveAssetUrl, resolvePhosphorIconFileBase, resolvedUrlCache, testIconRacing, toCssImageUrl };

//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiTG9hZGVyLUJ5dDhjY1RJLmpzIiwibmFtZXMiOlsidG9TdmdEYXRhVXJsIl0sInNvdXJjZXMiOlsiLi4vLi4vc3JjL2xvYWRlci9mYWxsYmFjay1pY29uLWRhdGEtdXJsLnRzIiwiLi4vLi4vc3JjL2xvYWRlci9Mb2FkZXIudHMiXSwic291cmNlc0NvbnRlbnQiOlsiLyoqXG4gKiBTdGFuZGFsb25lIGZhbGxiYWNrIGRhdGEgVVJMIGZvciBmYWlsZWQgaWNvbiBsb2Fkcy5cbiAqIEtlcHQgaW4gYSB0aW55IG1vZHVsZSBzbyBQaG9zcGhvci50cyBkb2VzIG5vdCBkZXBlbmQgb24gTG9hZGVyLnRzIGZvciB0aGlzIGJpbmRpbmdcbiAqIChhdm9pZHMgVml0ZSBkZXYgLyBjaXJjdWxhciBncmFwaCBpc3N1ZXMgd2l0aCBtaXNzaW5nIG5hbWVkIGV4cG9ydHMpLlxuICovXG5cbmNvbnN0IEZBTExCQUNLX1NWR19URVhUID0gYDxzdmcgd2lkdGg9XCIyNFwiIGhlaWdodD1cIjI0XCIgdmlld0JveD1cIjAgMCAyNCAyNFwiIHhtbG5zPVwiaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmdcIj5cbiAgPHBhdGggZmlsbD1cImN1cnJlbnRDb2xvclwiIGZpbGwtcnVsZT1cImV2ZW5vZGRcIiBkPVwiTTYgMmE0IDQgMCAwIDAtNCA0djEyYTQgNCAwIDAgMCA0IDRoMTJhNCA0IDAgMCAwIDQtNFY2YTQgNCAwIDAgMC00LTRINnptMCAyaDEyYTIgMiAwIDAgMSAyIDJ2MTJhMiAyIDAgMCAxLTIgMkg2YTIgMiAwIDAgMS0yLTJWNmEyIDIgMCAwIDEgMi0yelwiIGNsaXAtcnVsZT1cImV2ZW5vZGRcIi8+XG4gIDxwYXRoIGZpbGw9XCJjdXJyZW50Q29sb3JcIiBkPVwiTTExIDdoMnY3aC0yelwiLz5cbiAgPHBhdGggZmlsbD1cImN1cnJlbnRDb2xvclwiIGQ9XCJNMTEgMTZoMnYyaC0yelwiLz5cbjwvc3ZnPmA7XG5cbmNvbnN0IHRvU3ZnRGF0YVVybCA9IChzdmdUZXh0OiBzdHJpbmcpOiBzdHJpbmcgPT4ge1xuICAgIGlmICghc3ZnVGV4dCB8fCB0eXBlb2Ygc3ZnVGV4dCAhPT0gXCJzdHJpbmdcIikge1xuICAgICAgICB0aHJvdyBuZXcgRXJyb3IoXCJJbnZhbGlkIFNWRyB0ZXh0OiBlbXB0eSBvciBub3QgYSBzdHJpbmdcIik7XG4gICAgfVxuXG4gICAgY29uc3QgdHJpbW1lZCA9IHN2Z1RleHQudHJpbSgpO1xuICAgIGlmICghdHJpbW1lZC5pbmNsdWRlcyhcIjxzdmdcIikgfHwgIXRyaW1tZWQuaW5jbHVkZXMoXCI8L3N2Zz5cIikpIHtcbiAgICAgICAgdGhyb3cgbmV3IEVycm9yKFwiSW52YWxpZCBTVkc6IG1pc3Npbmcgc3ZnIHRhZ3NcIik7XG4gICAgfVxuXG4gICAgaWYgKHRyaW1tZWQubGVuZ3RoIDwgNTApIHtcbiAgICAgICAgdGhyb3cgbmV3IEVycm9yKFwiSW52YWxpZCBTVkc6IGNvbnRlbnQgdG9vIHNtYWxsXCIpO1xuICAgIH1cblxuICAgIGlmICh0cmltbWVkLmxlbmd0aCA+IDEwMjQgKiAxMDI0KSB7XG4gICAgICAgIHRocm93IG5ldyBFcnJvcihcIkludmFsaWQgU1ZHOiBjb250ZW50IHRvbyBsYXJnZVwiKTtcbiAgICB9XG5cbiAgICBjb25zdCBvcGVuVGFncyA9IHRyaW1tZWQubWF0Y2goLzxbXi8/XVtePl0qPi9nKSB8fCBbXTtcbiAgICBjb25zdCBjbG9zZVRhZ3MgPSB0cmltbWVkLm1hdGNoKC88XFwvW14+XSs+L2cpIHx8IFtdO1xuICAgIGNvbnN0IHNlbGZDbG9zaW5nVGFncyA9IHRyaW1tZWQubWF0Y2goLzxbXj5dK1xcLz4vZykgfHwgW107XG5cbiAgICBpZiAob3BlblRhZ3MubGVuZ3RoICsgc2VsZkNsb3NpbmdUYWdzLmxlbmd0aCA8IGNsb3NlVGFncy5sZW5ndGgpIHtcbiAgICAgICAgdGhyb3cgbmV3IEVycm9yKFwiSW52YWxpZCBTVkc6IHVuYmFsYW5jZWQgdGFnc1wiKTtcbiAgICB9XG5cbiAgICB0cnkge1xuICAgICAgICBjb25zdCBlbmNvZGVyID0gbmV3IFRleHRFbmNvZGVyKCk7XG4gICAgICAgIGNvbnN0IHV0ZjhCeXRlcyA9IGVuY29kZXIuZW5jb2RlKHN2Z1RleHQpO1xuICAgICAgICBjb25zdCBiaW5hcnlTdHJpbmcgPSBBcnJheS5mcm9tKHV0ZjhCeXRlcywgKGJ5dGUpID0+IFN0cmluZy5mcm9tQ2hhckNvZGUoYnl0ZSkpLmpvaW4oXCJcIik7XG4gICAgICAgIHJldHVybiBgZGF0YTppbWFnZS9zdmcreG1sO2Jhc2U2NCwke2J0b2EoYmluYXJ5U3RyaW5nKX1gO1xuICAgIH0gY2F0Y2gge1xuICAgICAgICB0cnkge1xuICAgICAgICAgICAgcmV0dXJuIGBkYXRhOmltYWdlL3N2Zyt4bWw7YmFzZTY0LCR7YnRvYSh1bmVzY2FwZShlbmNvZGVVUklDb21wb25lbnQoc3ZnVGV4dCkpKX1gO1xuICAgICAgICB9IGNhdGNoIHtcbiAgICAgICAgICAgIHJldHVybiBgZGF0YTppbWFnZS9zdmcreG1sO2NoYXJzZXQ9dXRmLTgsJHtlbmNvZGVVUklDb21wb25lbnQoc3ZnVGV4dCl9YDtcbiAgICAgICAgfVxuICAgIH1cbn07XG5cbmV4cG9ydCBjb25zdCBGQUxMQkFDS19JQ09OX0RBVEFfVVJMID0gKCgpID0+IHtcbiAgICB0cnkge1xuICAgICAgICByZXR1cm4gdG9TdmdEYXRhVXJsKEZBTExCQUNLX1NWR19URVhUKTtcbiAgICB9IGNhdGNoIHtcbiAgICAgICAgcmV0dXJuIGBkYXRhOmltYWdlL3N2Zyt4bWw7Y2hhcnNldD11dGYtOCwke2VuY29kZVVSSUNvbXBvbmVudChGQUxMQkFDS19TVkdfVEVYVCl9YDtcbiAgICB9XG59KSgpO1xuIiwiaW1wb3J0IHtcbiAgICBpc09QRlNTdXBwb3J0ZWQsXG4gICAgZ2V0Q2FjaGVkVmVjdG9ySWNvbixcbiAgICByZWFkQ2FjaGVkVmVjdG9yU3ZnLFxuICAgIGNhY2hlVmVjdG9ySWNvbixcbiAgICBnZXRDYWNoZWRSYXN0ZXJJY29uLFxuICAgIGNhY2hlUmFzdGVySWNvbixcbn0gZnJvbSBcIi4vT1BGU0NhY2hlXCI7XG5cbmltcG9ydCB7XG4gICAgcmVnaXN0ZXJJY29uUnVsZSxcbiAgICBoYXNJY29uUnVsZSxcbn0gZnJvbSBcIi4vQ1NTSWNvblJlZ2lzdHJ5XCI7XG5cbmltcG9ydCB7IEZBTExCQUNLX0lDT05fREFUQV9VUkwgfSBmcm9tIFwiLi9mYWxsYmFjay1pY29uLWRhdGEtdXJsXCI7XG5cbmV4cG9ydCB7IEZBTExCQUNLX0lDT05fREFUQV9VUkwgfTtcblxuLy9cbi8vaW1wb3J0ICogYXMgaWNvbnMgZnJvbSBcImx1Y2lkZVwiO1xuXG4vKlxuICogUEVSRjogZXZlcnkgY2FjaGUgYmVsb3cgaXMgYW4gTFJVIHdpdGggYSBjYXAuXG4gKlxuICogV0hZOiB0aGVzZSB1c2VkIHRvIGJlIHBsYWluIGBNYXBgcyB0aGF0IG9ubHkgZ3Jldy4gYGltYWdlRWxlbWVudENhY2hlYCBob2xkc1xuICogREVDT0RFRCBiaXRtYXBzIOKAlCBhIDUxMsOXNTEyIFJHQkEgaW1hZ2UgaXMgfjEgTUIsIHNvIGEgbG9uZyBzZXNzaW9uIHdpdGggYVxuICogZmV3IGh1bmRyZWQgaWNvbnMgaGVsZCBodW5kcmVkcyBvZiBtZWdhYnl0ZXMgYW5kIHNsb3dlZCB0aGUgd2hvbGUgc3lzdGVtXG4gKiBkb3duIGxvbmcgYmVmb3JlIGFueXRoaW5nIGxvb2tlZCB3cm9uZy5cbiAqXG4gKiBJTlZBUklBTlQ6IHRoZSBjYXBzIGFyZSBzaXplZCBieSB3aGF0IHRoZSBlbnRyeSBjb3N0cywgbm90IGJ5IGhvdyBtYW55XG4gKiBlbnRyaWVzIHRoZXJlIGFyZSDigJQgYSBkZWNvZGVkIGJpdG1hcCBpcyBmYXIgbW9yZSBleHBlbnNpdmUgdGhhbiBhIFVSTCBzdHJpbmcuXG4gKi9cbmltcG9ydCB7IExydUNhY2hlIH0gZnJvbSBcIi4vTHJ1Q2FjaGVcIjtcblxuLyoqIEluLWZsaWdodCByZXNvbHV0aW9ucy4gQm91bmRlZCBieSBob3cgbWFueSBpY29ucyBjYW4gYmUgcmVzb2x2aW5nIGF0IG9uY2UuICovXG5leHBvcnQgY29uc3QgaWNvbk1hcCA9IG5ldyBMcnVDYWNoZTxzdHJpbmcsIFByb21pc2U8c3RyaW5nPj4oMjU2KTtcblxuLyoqIFVSTCDihpIgcmVzb2x2ZWQgVVJMLiBDaGVhcCBzdHJpbmdzIOKAlCB0aGUgbGFyZ2VzdCBjYXAuICovXG5leHBvcnQgY29uc3QgcmVzb2x2ZWRVcmxDYWNoZSA9IG5ldyBMcnVDYWNoZTxzdHJpbmcsIHN0cmluZz4oMTAyNCk7XG5cbi8qKiBERUNPREVEIGltYWdlcyDigJQgdGhlIGV4cGVuc2l2ZSBvbmUsIHNvIHRoZSBzbWFsbGVzdCBjYXAuICovXG5leHBvcnQgY29uc3QgaW1hZ2VFbGVtZW50Q2FjaGUgPSBuZXcgTHJ1Q2FjaGU8c3RyaW5nLCBQcm9taXNlPEhUTUxJbWFnZUVsZW1lbnQ+Pig2NCk7XG5cbi8qKiBEZWNvZGVkIFNWRyBkYXRhIFVSTHMgKGEgZmV3IEtCIGVhY2gpLiAqL1xuY29uc3QgdmVjdG9yRGF0YVVybENhY2hlID0gbmV3IExydUNhY2hlPHN0cmluZywgc3RyaW5nPigyNTYpO1xuXG4vLyBSZS1leHBvcnQgcmVnaXN0cnkgZnVuY3Rpb25zIGZvciBleHRlcm5hbCB1c2VcbmV4cG9ydCB7IHJlZ2lzdGVySWNvblJ1bGUsIGhhc0ljb25SdWxlIH0gZnJvbSBcIi4vQ1NTSWNvblJlZ2lzdHJ5XCI7XG5cbmV4cG9ydCBjb25zdCBNQVhfUkFTVEVSX1NJWkUgPSA1MTI7XG5leHBvcnQgY29uc3QgTUlOX1JBU1RFUl9TSVpFID0gMzI7XG5cbi8vIFRpbWVvdXQgYW5kIHJldHJ5IHF1ZXVlIGNvbmZpZ3VyYXRpb25cbmNvbnN0IEZFVENIX1RJTUVPVVRfTVMgPSA0NTAwO1xuLyoqIFBhcmFsbGVsIGZldGNoIGF0dGVtcHRzIHBlciB3YXZlIChzYW1lIGljb24sIG11bHRpcGxlIG1pcnJvcnMpLiAqL1xuY29uc3QgSUNPTl9GRVRDSF9QQVJBTExFTCA9IDI7XG4vKiogT1BGUyByZWFkIGJ1ZGdldCDigJQgc2xpZ2h0bHkgYWJvdmUgbWljcm8tdGFzayB0byBhdm9pZCBmYWxzZSBtaXNzZXMgb24gc2xvdyBzdG9yYWdlLiAqL1xuY29uc3QgT1BGU19SRUFEX0JVREdFVF9NUyA9IDEyMDtcbmNvbnN0IFJFVFJZX0RFTEFZX01TID0gMTAwMDsgLy8gUHJvZ3Jlc3NpdmUgZGVsYXlcbmNvbnN0IE1BWF9SRVRSSUVTID0gNTsgLy8gTW9yZSByZXRyaWVzIGZvciB1bnJlbGlhYmxlIG5ldHdvcmtzXG5cbi8vIE5ldHdvcmsgZGV0ZWN0aW9uIHV0aWxpdGllc1xuY29uc3QgaXNPbmxpbmUgPSAoKTogYm9vbGVhbiA9PiB7XG4gICAgdHJ5IHtcbiAgICAgICAgcmV0dXJuIG5hdmlnYXRvci5vbkxpbmUgIT09IGZhbHNlO1xuICAgIH0gY2F0Y2gge1xuICAgICAgICByZXR1cm4gdHJ1ZTsgLy8gQXNzdW1lIG9ubGluZSBpZiBjYW4ndCBkZXRlY3RcbiAgICB9XG59O1xuXG5jb25zdCBpc1Nsb3dDb25uZWN0aW9uID0gKCk6IGJvb2xlYW4gPT4ge1xuICAgIHRyeSB7XG4gICAgICAgIGNvbnN0IGNvbm5lY3Rpb24gPSAobmF2aWdhdG9yIGFzIGFueSkuY29ubmVjdGlvbiB8fFxuICAgICAgICAgICAgICAgICAgICAgICAgICAobmF2aWdhdG9yIGFzIGFueSkubW96Q29ubmVjdGlvbiB8fFxuICAgICAgICAgICAgICAgICAgICAgICAgICAobmF2aWdhdG9yIGFzIGFueSkud2Via2l0Q29ubmVjdGlvbjtcbiAgICAgICAgaWYgKCFjb25uZWN0aW9uKSByZXR1cm4gZmFsc2U7XG5cbiAgICAgICAgLy8gQ2hlY2sgZm9yIHNsb3cgY29ubmVjdGlvbiB0eXBlc1xuICAgICAgICBjb25zdCBzbG93VHlwZXMgPSBbJ3Nsb3ctMmcnLCAnMmcnLCAnM2cnXTtcbiAgICAgICAgcmV0dXJuIHNsb3dUeXBlcy5pbmNsdWRlcyhjb25uZWN0aW9uLmVmZmVjdGl2ZVR5cGUpIHx8XG4gICAgICAgICAgICAgICBjb25uZWN0aW9uLnNhdmVEYXRhID09PSB0cnVlIHx8XG4gICAgICAgICAgICAgICBjb25uZWN0aW9uLmRvd25saW5rIDwgMS41OyAvLyBMZXNzIHRoYW4gMS41IE1icHNcbiAgICB9IGNhdGNoIHtcbiAgICAgICAgcmV0dXJuIGZhbHNlO1xuICAgIH1cbn07XG5cbi8vIERlbGF5ZWQgcmV0cnkgcXVldWVcbnR5cGUgUXVldWVkSXRlbSA9IHtcbiAgICBuYW1lOiBzdHJpbmc7XG4gICAgY3JlYXRvcj86IChuYW1lOiBhbnkpID0+IGFueTtcbiAgICByZXNvbHZlOiAodjogc3RyaW5nKSA9PiB2b2lkO1xuICAgIHJlamVjdDogKGU6IEVycm9yKSA9PiB2b2lkO1xuICAgIHJldHJpZXM6IG51bWJlcjtcbiAgICBsb2FkT3B0cz86IEljb25Mb2FkT3B0aW9ucztcbn07XG5jb25zdCByZXRyeVF1ZXVlOiBRdWV1ZWRJdGVtW10gPSBbXTtcbmxldCByZXRyeVNjaGVkdWxlZCA9IGZhbHNlO1xuXG5jb25zdCBzY2hlZHVsZVJldHJ5UXVldWUgPSAoKSA9PiB7XG4gICAgaWYgKHJldHJ5U2NoZWR1bGVkIHx8IHJldHJ5UXVldWUubGVuZ3RoID09PSAwKSB7IHJldHVybjsgfVxuICAgIHJldHJ5U2NoZWR1bGVkID0gdHJ1ZTtcbiAgICBzZXRUaW1lb3V0KHByb2Nlc3NSZXRyeVF1ZXVlLCBSRVRSWV9ERUxBWV9NUyk7XG59O1xuXG5jb25zdCBwcm9jZXNzUmV0cnlRdWV1ZSA9ICgpID0+IHtcbiAgICByZXRyeVNjaGVkdWxlZCA9IGZhbHNlO1xuXG4gICAgLy8gU2tpcCByZXRyaWVzIGlmIG9mZmxpbmVcbiAgICBpZiAoIWlzT25saW5lKCkpIHtcbiAgICAgICAgaWYgKHR5cGVvZiBjb25zb2xlICE9PSBcInVuZGVmaW5lZFwiKSB7XG4gICAgICAgICAgICBjb25zb2xlLmxvZz8uKFwiW2ljb24tbG9hZGVyXSBTa2lwcGluZyByZXRyaWVzIC0gZGV2aWNlIGlzIG9mZmxpbmVcIik7XG4gICAgICAgIH1cbiAgICAgICAgLy8gQ2xlYXIgcXVldWUgdG8gcHJldmVudCBhY2N1bXVsYXRpb25cbiAgICAgICAgcmV0cnlRdWV1ZS5sZW5ndGggPSAwO1xuICAgICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgY29uc3QgYmF0Y2ggPSByZXRyeVF1ZXVlLnNwbGljZSgwLCBNYXRoLm1pbigyLCByZXRyeVF1ZXVlLmxlbmd0aCkpOyAvLyBFdmVuIHNtYWxsZXIgYmF0Y2hlc1xuICAgIGZvciAoY29uc3QgaXRlbSBvZiBiYXRjaCkge1xuICAgICAgICAvLyBBZGQgcHJvZ3Jlc3NpdmUgZGVsYXkgZm9yIHJldHJpZXNcbiAgICAgICAgY29uc3QgZGVsYXkgPSBSRVRSWV9ERUxBWV9NUyAqIE1hdGgucG93KDEuNSwgaXRlbS5yZXRyaWVzIC0gMSk7XG4gICAgICAgIHNldFRpbWVvdXQoKCkgPT4ge1xuICAgICAgICAgICAgbG9hZEFzSW1hZ2VJbnRlcm5hbChpdGVtLm5hbWUsIGl0ZW0uY3JlYXRvciwgaXRlbS5yZXRyaWVzLCBpdGVtLmxvYWRPcHRzKVxuICAgICAgICAgICAgICAgIC50aGVuKGl0ZW0ucmVzb2x2ZSlcbiAgICAgICAgICAgICAgICAuY2F0Y2goKGVycm9yKSA9PiB7XG4gICAgICAgICAgICAgICAgICAgIC8vIEVuaGFuY2VkIGVycm9yIGxvZ2dpbmcgZm9yIGRlYnVnZ2luZ1xuICAgICAgICAgICAgICAgICAgICBpZiAodHlwZW9mIGNvbnNvbGUgIT09IFwidW5kZWZpbmVkXCIpIHtcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnNvbGUud2Fybj8uKGBbaWNvbi1sb2FkZXJdIFJldHJ5ICR7aXRlbS5yZXRyaWVzfS8ke01BWF9SRVRSSUVTfSBmYWlsZWQgZm9yICR7aXRlbS5uYW1lfTpgLCBlcnJvcj8ubWVzc2FnZSB8fCBlcnJvcik7XG4gICAgICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgICAgICAgICAgaXRlbS5yZWplY3QoZXJyb3IpO1xuICAgICAgICAgICAgICAgIH0pO1xuICAgICAgICB9LCBkZWxheSk7XG4gICAgfVxuXG4gICAgLy8gU2NoZWR1bGUgbmV4dCBiYXRjaCB3aXRoIGxvbmdlciBkZWxheSBpZiB3ZSBoYXZlIG1vcmUgaXRlbXNcbiAgICBpZiAocmV0cnlRdWV1ZS5sZW5ndGggPiAwKSB7XG4gICAgICAgIGNvbnN0IG5leHREZWxheSA9IGlzU2xvd0Nvbm5lY3Rpb24oKSA/IFJFVFJZX0RFTEFZX01TICogMiA6IFJFVFJZX0RFTEFZX01TO1xuICAgICAgICBzZXRUaW1lb3V0KHByb2Nlc3NSZXRyeVF1ZXVlLCBuZXh0RGVsYXkpO1xuICAgIH1cbn07XG5cbmNvbnN0IHByb21pc2VBbnkgPSBhc3luYyA8VCw+KGl0ZW1zOiBQcm9taXNlPFQ+W10pOiBQcm9taXNlPFQ+ID0+IHtcbiAgICBpZiAoaXRlbXMubGVuZ3RoID09PSAwKSB7XG4gICAgICAgIHJldHVybiBQcm9taXNlLnJlamVjdChuZXcgRXJyb3IoXCJwcm9taXNlQW55OiBlbXB0eVwiKSk7XG4gICAgfVxuICAgIGNvbnN0IGFueUZuID0gKFByb21pc2UgYXMgdW5rbm93biBhcyB7IGFueT86IChwOiBQcm9taXNlPFQ+W10pID0+IFByb21pc2U8VD4gfSkuYW55O1xuICAgIGlmICh0eXBlb2YgYW55Rm4gPT09IFwiZnVuY3Rpb25cIikge1xuICAgICAgICByZXR1cm4gYW55Rm4uY2FsbChQcm9taXNlLCBpdGVtcyk7XG4gICAgfVxuICAgIHJldHVybiBuZXcgUHJvbWlzZTxUPigocmVzb2x2ZSwgcmVqZWN0KSA9PiB7XG4gICAgICAgIGxldCBwZW5kaW5nID0gaXRlbXMubGVuZ3RoO1xuICAgICAgICBjb25zdCBlcnJvcnM6IEVycm9yW10gPSBbXTtcbiAgICAgICAgZm9yIChjb25zdCBwIG9mIGl0ZW1zKSB7XG4gICAgICAgICAgICB2b2lkIFByb21pc2UucmVzb2x2ZShwKS50aGVuKHJlc29sdmUsIChlOiB1bmtub3duKSA9PiB7XG4gICAgICAgICAgICAgICAgZXJyb3JzLnB1c2goZSBpbnN0YW5jZW9mIEVycm9yID8gZSA6IG5ldyBFcnJvcihTdHJpbmcoZSkpKTtcbiAgICAgICAgICAgICAgICBwZW5kaW5nIC09IDE7XG4gICAgICAgICAgICAgICAgaWYgKHBlbmRpbmcgPD0gMCkge1xuICAgICAgICAgICAgICAgICAgICByZWplY3QobmV3IEFnZ3JlZ2F0ZUVycm9yKGVycm9ycywgXCJBbGwgcHJvbWlzZXMgcmVqZWN0ZWRcIikpO1xuICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgIH0pO1xuICAgICAgICB9XG4gICAgfSk7XG59O1xuXG5jb25zdCBnZXRMb2NhdGlvbk9yaWdpbiA9ICgpOiBzdHJpbmcgPT4ge1xuICAgIHRyeSB7XG4gICAgICAgIHJldHVybiBTdHJpbmcoZ2xvYmFsU2NvcGUubG9jYXRpb24/Lm9yaWdpbiB8fCBcIlwiKS50cmltKCk7XG4gICAgfSBjYXRjaCB7XG4gICAgICAgIHJldHVybiBcIlwiO1xuICAgIH1cbn07XG5cbmNvbnN0IGlzU2FtZU9yaWdpbkFic29sdXRlVXJsID0gKHVybDogc3RyaW5nKTogYm9vbGVhbiA9PiB7XG4gICAgY29uc3Qgb3JpZ2luID0gZ2V0TG9jYXRpb25PcmlnaW4oKTtcbiAgICBpZiAoIW9yaWdpbiB8fCAhdXJsKSByZXR1cm4gZmFsc2U7XG4gICAgdHJ5IHtcbiAgICAgICAgcmV0dXJuIG5ldyBVUkwodXJsLCBvcmlnaW4pLm9yaWdpbiA9PT0gb3JpZ2luO1xuICAgIH0gY2F0Y2gge1xuICAgICAgICByZXR1cm4gZmFsc2U7XG4gICAgfVxufTtcblxuLyoqIFByZWZlciBzYW1lLW9yaWdpbiAobG9jYWwgLyBpY29uLWJhc2UpIFVSTHMsIHRoZW4gY3Jvc3Mtb3JpZ2luIENETnMuICovXG5jb25zdCBzb3J0Q2FuZGlkYXRlc1NhbWVPcmlnaW5GaXJzdCA9ICh1cmxzOiBzdHJpbmdbXSk6IHN0cmluZ1tdID0+IHtcbiAgICBjb25zdCBzYW1lOiBzdHJpbmdbXSA9IFtdO1xuICAgIGNvbnN0IG90aGVyOiBzdHJpbmdbXSA9IFtdO1xuICAgIGNvbnN0IHNlZW4gPSBuZXcgU2V0PHN0cmluZz4oKTtcbiAgICBmb3IgKGNvbnN0IHUgb2YgdXJscykge1xuICAgICAgICBpZiAoIXUgfHwgc2Vlbi5oYXModSkpIGNvbnRpbnVlO1xuICAgICAgICBzZWVuLmFkZCh1KTtcbiAgICAgICAgKGlzU2FtZU9yaWdpbkFic29sdXRlVXJsKHUpID8gc2FtZSA6IG90aGVyKS5wdXNoKHUpO1xuICAgIH1cbiAgICByZXR1cm4gWy4uLnNhbWUsIC4uLm90aGVyXTtcbn07XG5cbi8qKlxuICogVHJ5IFVSTHMgaW4gd2F2ZXMgb2YgYElDT05fRkVUQ0hfUEFSQUxMRUxgOyBmaXJzdCBzdWNjZXNzZnVsIFNWRyB3aW5zLlxuICovXG5leHBvcnQgdHlwZSBJY29uTG9hZE9wdGlvbnMgPSB7XG4gICAgLyoqIEJyb3dzZXIgZmV0Y2ggcHJpb3JpdHkgaGludCAoQ2hyb21pdW0pLiBQcmVmZXRjaCB1c2VzIGBsb3dgLiAqL1xuICAgIGZldGNoUHJpb3JpdHk/OiBcImhpZ2hcIiB8IFwibG93XCI7XG59O1xuXG5jb25zdCBmZXRjaFN2Z0ZpcnN0V2F2ZVdpbiA9IGFzeW5jIChcbiAgICB1cmxzOiBzdHJpbmdbXSxcbiAgICB0aW1lb3V0TXM6IG51bWJlcixcbiAgICBmZXRjaE9wdHM/OiBJY29uTG9hZE9wdGlvbnNcbik6IFByb21pc2U8eyBibG9iOiBCbG9iOyB1cmw6IHN0cmluZyB9PiA9PiB7XG4gICAgY29uc3QgZXJyb3JzOiBFcnJvcltdID0gW107XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCB1cmxzLmxlbmd0aDsgaSArPSBJQ09OX0ZFVENIX1BBUkFMTEVMKSB7XG4gICAgICAgIGNvbnN0IHdhdmUgPSB1cmxzLnNsaWNlKGksIGkgKyBJQ09OX0ZFVENIX1BBUkFMTEVMKTtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICAgIGNvbnN0IHdpbm5lciA9IGF3YWl0IHByb21pc2VBbnkoXG4gICAgICAgICAgICAgICAgd2F2ZS5tYXAoKHVybCkgPT5cbiAgICAgICAgICAgICAgICAgICAgZmV0Y2hTdmdCbG9iKHVybCwgdGltZW91dE1zLCBmZXRjaE9wdHMpLnRoZW4oKGJsb2IpID0+IHtcbiAgICAgICAgICAgICAgICAgICAgICAgIGlmICghYmxvYiB8fCBibG9iLnNpemUgPT09IDApIHtcbiAgICAgICAgICAgICAgICAgICAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoXCJFbXB0eSBTVkcgcmVzcG9uc2VcIik7XG4gICAgICAgICAgICAgICAgICAgICAgICB9XG4gICAgICAgICAgICAgICAgICAgICAgICByZXR1cm4geyBibG9iLCB1cmwgfTtcbiAgICAgICAgICAgICAgICAgICAgfSlcbiAgICAgICAgICAgICAgICApXG4gICAgICAgICAgICApO1xuICAgICAgICAgICAgcmV0dXJuIHdpbm5lcjtcbiAgICAgICAgfSBjYXRjaCAoZSkge1xuICAgICAgICAgICAgY29uc3QgYWdnID0gZSBhcyBBZ2dyZWdhdGVFcnJvcjtcbiAgICAgICAgICAgIGlmIChhZ2c/LmVycm9ycz8ubGVuZ3RoKSB7XG4gICAgICAgICAgICAgICAgZm9yIChjb25zdCBlcnIgb2YgYWdnLmVycm9ycykge1xuICAgICAgICAgICAgICAgICAgICBlcnJvcnMucHVzaChlcnIgaW5zdGFuY2VvZiBFcnJvciA/IGVyciA6IG5ldyBFcnJvcihTdHJpbmcoZXJyKSkpO1xuICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgICAgICAgZXJyb3JzLnB1c2goZSBpbnN0YW5jZW9mIEVycm9yID8gZSA6IG5ldyBFcnJvcihTdHJpbmcoZSkpKTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgIH1cbiAgICB0aHJvdyBuZXcgRXJyb3IoYEFsbCBpY29uIHNvdXJjZXMgZmFpbGVkOiAke2Vycm9ycy5tYXAoKHgpID0+IHgubWVzc2FnZSkuam9pbihcIjsgXCIpfWApO1xufTtcblxuY29uc3Qgd2l0aFRpbWVvdXQgPSA8VD4ocHJvbWlzZTogUHJvbWlzZTxUPiwgbXM6IG51bWJlcik6IFByb21pc2U8VD4gPT4ge1xuICAgIGxldCB0aW1lb3V0SWQ6IFJldHVyblR5cGU8dHlwZW9mIHNldFRpbWVvdXQ+O1xuICAgIGNvbnN0IHRpbWVvdXRQcm9taXNlID0gbmV3IFByb21pc2U8bmV2ZXI+KChfLCByZWplY3QpID0+IHtcbiAgICAgICAgdGltZW91dElkID0gc2V0VGltZW91dCgoKSA9PiByZWplY3QobmV3IEVycm9yKFwiVGltZW91dFwiKSksIG1zKTtcbiAgICB9KTtcbiAgICByZXR1cm4gUHJvbWlzZS5yYWNlKFtwcm9taXNlLCB0aW1lb3V0UHJvbWlzZV0pLmZpbmFsbHkoKCkgPT4gY2xlYXJUaW1lb3V0KHRpbWVvdXRJZCkpO1xufTtcblxuZXhwb3J0IHR5cGUgRGV2aWNlUGl4ZWxTaXplID0geyBpbmxpbmU6IG51bWJlcjsgYmxvY2s6IG51bWJlciB9O1xuXG5jb25zdCBnbG9iYWxTY29wZSA9IHR5cGVvZiBnbG9iYWxUaGlzICE9PSBcInVuZGVmaW5lZFwiID8gKGdsb2JhbFRoaXMgYXMgeyBsb2NhdGlvbj86IExvY2F0aW9uIH0pIDoge307XG5jb25zdCBoYXNDaHJvbWVSdW50aW1lID0gKCk6IGJvb2xlYW4gPT4ge1xuICAgIHRyeSB7XG4gICAgICAgIGNvbnN0IGNocm9tZVJ1bnRpbWUgPSAoZ2xvYmFsVGhpcyBhcyBhbnkpPy5jaHJvbWU/LnJ1bnRpbWU7XG4gICAgICAgIHJldHVybiAhIWNocm9tZVJ1bnRpbWU/LmlkO1xuICAgIH0gY2F0Y2gge1xuICAgICAgICByZXR1cm4gZmFsc2U7XG4gICAgfVxufTtcblxuY29uc3QgZ2V0RXh0ZW5zaW9uQmFzZVVybCA9ICgpOiBzdHJpbmcgfCB1bmRlZmluZWQgPT4ge1xuICAgIHRyeSB7XG4gICAgICAgIGNvbnN0IHJ1bnRpbWUgPSAoZ2xvYmFsVGhpcyBhcyBhbnkpPy5jaHJvbWU/LnJ1bnRpbWU7XG4gICAgICAgIGlmIChydW50aW1lPy5pZCAmJiB0eXBlb2YgcnVudGltZS5nZXRVUkwgPT09IFwiZnVuY3Rpb25cIikge1xuICAgICAgICAgICAgcmV0dXJuIHJ1bnRpbWUuZ2V0VVJMKFwiL1wiKTtcbiAgICAgICAgfVxuICAgIH0gY2F0Y2gge1xuICAgICAgICAvKiBub29wICovXG4gICAgfVxuICAgIHJldHVybiB1bmRlZmluZWQ7XG59O1xuXG5jb25zdCBwaWNrQmFzZVVybCA9ICgpOiBzdHJpbmcgfCB1bmRlZmluZWQgPT4ge1xuICAgIGNvbnN0IGV4dGVuc2lvbkJhc2UgPSBnZXRFeHRlbnNpb25CYXNlVXJsKCk7XG4gICAgaWYgKGV4dGVuc2lvbkJhc2UpIHtcbiAgICAgICAgcmV0dXJuIGV4dGVuc2lvbkJhc2U7XG4gICAgfVxuXG4gICAgdHJ5IHtcbiAgICAgICAgaWYgKHR5cGVvZiBkb2N1bWVudCAhPT0gXCJ1bmRlZmluZWRcIiAmJiB0eXBlb2YgZG9jdW1lbnQuYmFzZVVSSSA9PT0gXCJzdHJpbmdcIiAmJiBkb2N1bWVudC5iYXNlVVJJICE9PSBcImFib3V0OmJsYW5rXCIpIHtcbiAgICAgICAgICAgIHJldHVybiBkb2N1bWVudC5iYXNlVVJJO1xuICAgICAgICB9XG4gICAgfSBjYXRjaCB7XG4gICAgICAgIC8qIG5vb3AgKi9cbiAgICB9XG5cbiAgICB0cnkge1xuICAgICAgICBjb25zdCB7IGxvY2F0aW9uIH0gPSBnbG9iYWxTY29wZTtcbiAgICAgICAgaWYgKGxvY2F0aW9uPy5ocmVmICYmIGxvY2F0aW9uLmhyZWYgIT09IFwiYWJvdXQ6YmxhbmtcIikge1xuICAgICAgICAgICAgcmV0dXJuIGxvY2F0aW9uLmhyZWY7XG4gICAgICAgIH1cbiAgICAgICAgaWYgKGxvY2F0aW9uPy5vcmlnaW4pIHtcbiAgICAgICAgICAgIHJldHVybiBsb2NhdGlvbi5vcmlnaW47XG4gICAgICAgIH1cbiAgICB9IGNhdGNoIHtcbiAgICAgICAgLyogbm9vcCAqL1xuICAgIH1cbiAgICByZXR1cm4gdW5kZWZpbmVkO1xufTtcblxuY29uc3QgREVGQVVMVF9CQVNFX1VSTCA9IHBpY2tCYXNlVXJsKCk7XG5cbmV4cG9ydCBjb25zdCBmYWxsYmFja01hc2tWYWx1ZSA9ICh1cmw6IHN0cmluZykgPT4gKCF1cmwgPyBcIm5vbmVcIiA6IGB1cmwoXCIke3VybH1cIilgKTtcblxuZXhwb3J0IGNvbnN0IHJlc29sdmVBc3NldFVybCA9IChpbnB1dDogc3RyaW5nKTogc3RyaW5nID0+IHtcbiAgICBpZiAoIWlucHV0IHx8IHR5cGVvZiBpbnB1dCAhPT0gXCJzdHJpbmdcIikgeyByZXR1cm4gXCJcIjsgfVxuICAgIGNvbnN0IGNhY2hlZCA9IHJlc29sdmVkVXJsQ2FjaGUuZ2V0KGlucHV0KTtcbiAgICBpZiAoY2FjaGVkKSB7IHJldHVybiBjYWNoZWQ7IH1cblxuICAgIGxldCByZXNvbHZlZCA9IGlucHV0O1xuICAgIGlmICh0eXBlb2YgVVJMID09PSBcImZ1bmN0aW9uXCIpIHtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICAgIHJlc29sdmVkID0gREVGQVVMVF9CQVNFX1VSTCA/IG5ldyBVUkwoaW5wdXQsIERFRkFVTFRfQkFTRV9VUkwpLmhyZWYgOiBuZXcgVVJMKGlucHV0KS5ocmVmO1xuICAgICAgICB9IGNhdGNoIHtcbiAgICAgICAgICAgIHRyeSB7XG4gICAgICAgICAgICAgICAgcmVzb2x2ZWQgPSBuZXcgVVJMKGlucHV0LCBnbG9iYWxTY29wZS5sb2NhdGlvbj8ub3JpZ2luID8/IHVuZGVmaW5lZCkuaHJlZjtcbiAgICAgICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgICAgICAgIHJlc29sdmVkID0gaW5wdXQ7XG4gICAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICB9XG5cbiAgICByZXNvbHZlZFVybENhY2hlLnNldChpbnB1dCwgcmVzb2x2ZWQpO1xuICAgIGlmICghcmVzb2x2ZWRVcmxDYWNoZS5oYXMocmVzb2x2ZWQpKSB7XG4gICAgICAgIHJlc29sdmVkVXJsQ2FjaGUuc2V0KHJlc29sdmVkLCByZXNvbHZlZCk7XG4gICAgfVxuICAgIHJldHVybiByZXNvbHZlZDtcbn07XG5cbi8vIEluLWZsaWdodCBwcm9taXNlIHRyYWNraW5nIHRvIHByZXZlbnQgZHVwbGljYXRlIGxvYWRzXG5jb25zdCBpbmZsaWdodFByb21pc2VzID0gbmV3IE1hcDxzdHJpbmcsIFByb21pc2U8c3RyaW5nPj4oKTtcblxuY29uc3QgaXNTYWZlQ3NzTWFza1VybCA9ICh1cmw6IHN0cmluZyk6IGJvb2xlYW4gPT4ge1xuICAgIGlmICghdXJsIHx8IHR5cGVvZiB1cmwgIT09IFwic3RyaW5nXCIpIHJldHVybiBmYWxzZTtcbiAgICBjb25zdCB0cmltbWVkID0gdXJsLnRyaW0oKTtcbiAgICBpZiAoIXRyaW1tZWQpIHJldHVybiBmYWxzZTtcbiAgICBpZiAodHJpbW1lZC5zdGFydHNXaXRoKFwiZGF0YTpcIikgfHwgdHJpbW1lZC5zdGFydHNXaXRoKFwiYmxvYjpcIikpIHJldHVybiB0cnVlO1xuXG4gICAgLy8gQWxsb3cgcmVsYXRpdmUgYW5kIHJvb3QtcmVsYXRpdmUgcGF0aHMgKHNhbWUtb3JpZ2luKS5cbiAgICBpZiAodHJpbW1lZC5zdGFydHNXaXRoKFwiL1wiKSB8fCB0cmltbWVkLnN0YXJ0c1dpdGgoXCIuL1wiKSB8fCB0cmltbWVkLnN0YXJ0c1dpdGgoXCIuLi9cIikpIHJldHVybiB0cnVlO1xuXG4gICAgLy8gRm9yIGFic29sdXRlIFVSTHMsIG9ubHkgYWxsb3cgc2FtZS1vcmlnaW4gdG8gYXZvaWQgQ1NTIGNyb3NzLW9yaWdpbiBmZXRjaCArIGNyZWRlbnRpYWxzIGlzc3Vlcy5cbiAgICBpZiAodHlwZW9mIFVSTCA9PT0gXCJmdW5jdGlvblwiKSB7XG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgICBjb25zdCBiYXNlID0gZ2xvYmFsU2NvcGUubG9jYXRpb24/Lm9yaWdpbiA/PyBERUZBVUxUX0JBU0VfVVJMO1xuICAgICAgICAgICAgY29uc3QgcGFyc2VkID0gbmV3IFVSTCh0cmltbWVkLCBiYXNlKTtcbiAgICAgICAgICAgIGNvbnN0IG9yaWdpbiA9IGdsb2JhbFNjb3BlLmxvY2F0aW9uPy5vcmlnaW47XG4gICAgICAgICAgICBpZiAob3JpZ2luICYmIHBhcnNlZC5vcmlnaW4gPT09IG9yaWdpbikgcmV0dXJuIHRydWU7XG4gICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgICAgcmV0dXJuIGZhbHNlO1xuICAgICAgICB9XG4gICAgfVxuXG4gICAgcmV0dXJuIGZhbHNlO1xufTtcblxuLyoqXG4gKiBHZW5lcmF0ZXMgY2FjaGUga2V5IGZvciBpY29uIGxvb2t1cFxuICovXG5jb25zdCBtYWtlQ2FjaGVLZXkgPSAoY2FjaGVLZXk6IHN0cmluZyB8IHVuZGVmaW5lZCwgbm9ybWFsaXplZFVybDogc3RyaW5nLCBidWNrZXQ6IG51bWJlcik6IHN0cmluZyA9PiB7XG4gICAgY29uc3Qgc2FuaXRpemVkS2V5ID0gKGNhY2hlS2V5ID8/IFwiXCIpLnRyaW0oKTtcbiAgICByZXR1cm4gc2FuaXRpemVkS2V5ID8gYCR7c2FuaXRpemVkS2V5fUAke2J1Y2tldH1gIDogYCR7bm9ybWFsaXplZFVybH1AJHtidWNrZXR9YDtcbn07XG5cbmV4cG9ydCBjb25zdCBxdWFudGl6ZVRvQnVja2V0ID0gKHZhbHVlOiBudW1iZXIpOiBudW1iZXIgPT4ge1xuICAgIGlmICghTnVtYmVyLmlzRmluaXRlKHZhbHVlKSB8fCB2YWx1ZSA8PSAwKSB7IHZhbHVlID0gTUlOX1JBU1RFUl9TSVpFOyB9XG4gICAgY29uc3Qgc2FmZSA9IE1hdGgubWF4KHZhbHVlLCBNSU5fUkFTVEVSX1NJWkUpO1xuICAgIGNvbnN0IGJ1Y2tldCA9IDIgKiogTWF0aC5jZWlsKE1hdGgubG9nMihzYWZlKSk7XG4gICAgcmV0dXJuIE1hdGgubWluKE1BWF9SQVNURVJfU0laRSwgYnVja2V0KTtcbn07XG5cbmV4cG9ydCBjb25zdCBsb2FkSW1hZ2VFbGVtZW50ID0gKHVybDogc3RyaW5nKTogUHJvbWlzZTxIVE1MSW1hZ2VFbGVtZW50PiA9PiB7XG4gICAgY29uc3QgcmVzb2x2ZWRVcmwgPSByZXNvbHZlQXNzZXRVcmwodXJsKTtcbiAgICBpZiAoIXJlc29sdmVkVXJsKSB7IHJldHVybiBQcm9taXNlLnJlamVjdChuZXcgRXJyb3IoXCJJbnZhbGlkIGljb24gVVJMXCIpKTsgfVxuICAgIGlmICghaW1hZ2VFbGVtZW50Q2FjaGUuaGFzKHJlc29sdmVkVXJsKSkge1xuICAgICAgICBjb25zdCBwcm9taXNlID0gKGFzeW5jICgpOiBQcm9taXNlPEhUTUxJbWFnZUVsZW1lbnQ+ID0+IHtcbiAgICAgICAgICAgIC8vIFRyeSBPUEZTIGNhY2hlIGZpcnN0IGZvciBibG9iIFVSTFxuICAgICAgICAgICAgbGV0IGVmZmVjdGl2ZVVybCA9IHJlc29sdmVkVXJsO1xuICAgICAgICAgICAgaWYgKGlzT1BGU1N1cHBvcnRlZCgpKSB7XG4gICAgICAgICAgICAgICAgdHJ5IHtcbiAgICAgICAgICAgICAgICAgICAgY29uc3QgY2FjaGVkVXJsID0gYXdhaXQgZ2V0Q2FjaGVkVmVjdG9ySWNvbihyZXNvbHZlZFVybCk7XG4gICAgICAgICAgICAgICAgICAgIGlmIChjYWNoZWRVcmwpIHtcbiAgICAgICAgICAgICAgICAgICAgICAgIGVmZmVjdGl2ZVVybCA9IGNhY2hlZFVybDtcbiAgICAgICAgICAgICAgICAgICAgfVxuICAgICAgICAgICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgICAgICAgICAgICAvKiBjYWNoZSBtaXNzICovXG4gICAgICAgICAgICAgICAgfVxuICAgICAgICAgICAgfVxuXG4gICAgICAgICAgICByZXR1cm4gbmV3IFByb21pc2U8SFRNTEltYWdlRWxlbWVudD4oKHJlc29sdmUsIHJlamVjdCkgPT4ge1xuICAgICAgICAgICAgICAgIGNvbnN0IGltZyA9IG5ldyBJbWFnZSgpO1xuICAgICAgICAgICAgICAgIGxldCBzZXR0bGVkID0gZmFsc2U7XG5cbiAgICAgICAgICAgICAgICAvLyBUaW1lb3V0IGZvciBpbWFnZSBsb2FkaW5nIHRvIHByZXZlbnQgc3R1Y2sgcHJlbG9hZGluZ1xuICAgICAgICAgICAgICAgIGNvbnN0IHRpbWVvdXRJZCA9IHNldFRpbWVvdXQoKCkgPT4ge1xuICAgICAgICAgICAgICAgICAgICBpZiAoIXNldHRsZWQpIHtcbiAgICAgICAgICAgICAgICAgICAgICAgIHNldHRsZWQgPSB0cnVlO1xuICAgICAgICAgICAgICAgICAgICAgICAgaW1nLm9ubG9hZCA9IGltZy5vbmVycm9yID0gbnVsbDtcbiAgICAgICAgICAgICAgICAgICAgICAgIHJlamVjdChuZXcgRXJyb3IoYFRpbWVvdXQgbG9hZGluZyBpY29uOiAke3VybH1gKSk7XG4gICAgICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgICAgICB9LCBGRVRDSF9USU1FT1VUX01TKTtcblxuICAgICAgICAgICAgICAgIC8vIENvbmZpZ3VyZSBpbWFnZSBwcm9wZXJ0aWVzXG4gICAgICAgICAgICAgICAgdHJ5IHsgaW1nLmRlY29kaW5nID0gXCJhc3luY1wiOyB9IGNhdGNoIChfKSB7IC8qIG5vb3AgKi8gfVxuICAgICAgICAgICAgICAgIHRyeSB7IGltZy5jcm9zc09yaWdpbiA9IFwiYW5vbnltb3VzXCI7IH0gY2F0Y2ggKF8pIHsgLyogbm9vcCAqLyB9XG5cbiAgICAgICAgICAgICAgICAvLyBQcmV2ZW50IGltYWdlIGZyb20gYmVpbmcgZGlzcGxheWVkIGlmIGl0IGFjY2lkZW50YWxseSBnZXRzIGFkZGVkIHRvIERPTVxuICAgICAgICAgICAgICAgIGltZy5zdHlsZS5kaXNwbGF5ID0gJ25vbmUnO1xuICAgICAgICAgICAgICAgIGltZy5zdHlsZS5wb3NpdGlvbiA9ICdhYnNvbHV0ZSc7XG4gICAgICAgICAgICAgICAgaW1nLnN0eWxlLnZpc2liaWxpdHkgPSAnaGlkZGVuJztcblxuICAgICAgICAgICAgICAgIGltZy5vbmxvYWQgPSAoKSA9PiB7XG4gICAgICAgICAgICAgICAgICAgIGlmIChzZXR0bGVkKSB7IHJldHVybjsgfVxuICAgICAgICAgICAgICAgICAgICBzZXR0bGVkID0gdHJ1ZTtcbiAgICAgICAgICAgICAgICAgICAgY2xlYXJUaW1lb3V0KHRpbWVvdXRJZCk7XG5cbiAgICAgICAgICAgICAgICAgICAgLy8gVmFsaWRhdGUgbG9hZGVkIGltYWdlXG4gICAgICAgICAgICAgICAgICAgIGlmIChpbWcubmF0dXJhbFdpZHRoID09PSAwIHx8IGltZy5uYXR1cmFsSGVpZ2h0ID09PSAwKSB7XG4gICAgICAgICAgICAgICAgICAgICAgICByZWplY3QobmV3IEVycm9yKGBJbnZhbGlkIGltYWdlIGRpbWVuc2lvbnMgZm9yOiAke3VybH1gKSk7XG4gICAgICAgICAgICAgICAgICAgICAgICByZXR1cm47XG4gICAgICAgICAgICAgICAgICAgIH1cblxuICAgICAgICAgICAgICAgICAgICByZXNvbHZlKGltZyk7XG4gICAgICAgICAgICAgICAgfTtcblxuICAgICAgICAgICAgICAgIGltZy5vbmVycm9yID0gKF9ldmVudCkgPT4ge1xuICAgICAgICAgICAgICAgICAgICBpZiAoc2V0dGxlZCkgeyByZXR1cm47IH1cbiAgICAgICAgICAgICAgICAgICAgc2V0dGxlZCA9IHRydWU7XG4gICAgICAgICAgICAgICAgICAgIGNsZWFyVGltZW91dCh0aW1lb3V0SWQpO1xuXG4gICAgICAgICAgICAgICAgICAgIC8vIElmIGNhY2hlZCBVUkwgZmFpbGVkLCB0cnkgb3JpZ2luYWwgVVJMXG4gICAgICAgICAgICAgICAgICAgIGlmIChlZmZlY3RpdmVVcmwgIT09IHJlc29sdmVkVXJsKSB7XG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zdCByZXRyeUltZyA9IG5ldyBJbWFnZSgpO1xuICAgICAgICAgICAgICAgICAgICAgICAgdHJ5IHsgcmV0cnlJbWcuZGVjb2RpbmcgPSBcImFzeW5jXCI7IH0gY2F0Y2ggKF8pIHsgLyogbm9vcCAqLyB9XG4gICAgICAgICAgICAgICAgICAgICAgICB0cnkgeyByZXRyeUltZy5jcm9zc09yaWdpbiA9IFwiYW5vbnltb3VzXCI7IH0gY2F0Y2ggKF8pIHsgLyogbm9vcCAqLyB9XG4gICAgICAgICAgICAgICAgICAgICAgICByZXRyeUltZy5zdHlsZS5kaXNwbGF5ID0gcmV0cnlJbWcuc3R5bGUucG9zaXRpb24gPSByZXRyeUltZy5zdHlsZS52aXNpYmlsaXR5ID0gJ25vbmUnO1xuXG4gICAgICAgICAgICAgICAgICAgICAgICByZXRyeUltZy5vbmxvYWQgPSAoKSA9PiB7XG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgaWYgKHJldHJ5SW1nLm5hdHVyYWxXaWR0aCA9PT0gMCB8fCByZXRyeUltZy5uYXR1cmFsSGVpZ2h0ID09PSAwKSB7XG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIHJlamVjdChuZXcgRXJyb3IoYEludmFsaWQgcmV0cnkgaW1hZ2UgZGltZW5zaW9ucyBmb3I6ICR7dXJsfWApKTtcbiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgcmV0dXJuO1xuICAgICAgICAgICAgICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgICAgICAgICAgICAgICAgICByZXNvbHZlKHJldHJ5SW1nKTtcbiAgICAgICAgICAgICAgICAgICAgICAgIH07XG4gICAgICAgICAgICAgICAgICAgICAgICByZXRyeUltZy5vbmVycm9yID0gKCkgPT4gcmVqZWN0KG5ldyBFcnJvcihgRmFpbGVkIHRvIGxvYWQgaWNvbjogJHt1cmx9YCkpO1xuICAgICAgICAgICAgICAgICAgICAgICAgcmV0cnlJbWcuc3JjID0gcmVzb2x2ZWRVcmw7XG4gICAgICAgICAgICAgICAgICAgICAgICByZXR1cm47XG4gICAgICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgICAgICAgICAgcmVqZWN0KG5ldyBFcnJvcihgRmFpbGVkIHRvIGxvYWQgaWNvbjogJHt1cmx9YCkpO1xuICAgICAgICAgICAgICAgIH07XG5cbiAgICAgICAgICAgICAgICBpbWcuc3JjID0gZWZmZWN0aXZlVXJsO1xuICAgICAgICAgICAgfSk7XG4gICAgICAgIH0pKCkudGhlbihhc3luYyAoaW1nKSA9PiB7XG4gICAgICAgICAgICBpZiAodHlwZW9mIGltZy5kZWNvZGUgPT09IFwiZnVuY3Rpb25cIikge1xuICAgICAgICAgICAgICAgIHRyeSB7IGF3YWl0IGltZy5kZWNvZGUoKTsgfSBjYXRjaCAoXykgeyAvKiBpZ25vcmUgZGVjb2RlIGVycm9ycyAqLyB9XG4gICAgICAgICAgICB9XG5cbiAgICAgICAgICAgIC8vIENhY2hlIFNWRyB0byBPUEZTIGlmIGxvYWRlZCBmcm9tIG5ldHdvcmtcbiAgICAgICAgICAgIGlmIChpc09QRlNTdXBwb3J0ZWQoKSAmJiBpbWcuc3JjID09PSByZXNvbHZlZFVybCkge1xuICAgICAgICAgICAgICAgIC8vIEZldGNoIGFuZCBjYWNoZSBpbiBiYWNrZ3JvdW5kXG4gICAgICAgICAgICAgICAgZmV0Y2gocmVzb2x2ZWRVcmwpXG4gICAgICAgICAgICAgICAgICAgIC50aGVuKHIgPT4gci5ibG9iKCkpXG4gICAgICAgICAgICAgICAgICAgIC50aGVuKGJsb2IgPT4gY2FjaGVWZWN0b3JJY29uKHJlc29sdmVkVXJsLCBibG9iKSlcbiAgICAgICAgICAgICAgICAgICAgLmNhdGNoKCgpID0+IHsgLyogc2lsZW50ICovIH0pO1xuICAgICAgICAgICAgfVxuXG4gICAgICAgICAgICByZXR1cm4gaW1nO1xuICAgICAgICB9KS5jYXRjaCgoZXJyb3IpID0+IHtcbiAgICAgICAgICAgIC8vIFJlbW92ZSBmcm9tIGNhY2hlIG9uIGZhaWx1cmUgdG8gYWxsb3cgcmV0cnlcbiAgICAgICAgICAgIGltYWdlRWxlbWVudENhY2hlLmRlbGV0ZShyZXNvbHZlZFVybCk7XG4gICAgICAgICAgICB0aHJvdyBlcnJvcjtcbiAgICAgICAgfSk7XG4gICAgICAgIGltYWdlRWxlbWVudENhY2hlLnNldChyZXNvbHZlZFVybCwgcHJvbWlzZSk7XG4gICAgfVxuICAgIHJldHVybiBpbWFnZUVsZW1lbnRDYWNoZS5nZXQocmVzb2x2ZWRVcmwpITtcbn07XG5cbmV4cG9ydCBjb25zdCBjcmVhdGVDYW52YXMgPSAoc2l6ZTogbnVtYmVyKTogT2Zmc2NyZWVuQ2FudmFzIHwgSFRNTENhbnZhc0VsZW1lbnQgPT4ge1xuICAgIGNvbnN0IGRpbWVuc2lvbiA9IE1hdGgubWF4KHNpemUsIE1JTl9SQVNURVJfU0laRSk7XG4gICAgaWYgKHR5cGVvZiBPZmZzY3JlZW5DYW52YXMgIT09IFwidW5kZWZpbmVkXCIpIHtcbiAgICAgICAgcmV0dXJuIG5ldyBPZmZzY3JlZW5DYW52YXMoZGltZW5zaW9uLCBkaW1lbnNpb24pO1xuICAgIH1cbiAgICBjb25zdCBjYW52YXMgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KFwiY2FudmFzXCIpO1xuICAgIGNhbnZhcy53aWR0aCA9IGRpbWVuc2lvbjtcbiAgICBjYW52YXMuaGVpZ2h0ID0gZGltZW5zaW9uO1xuICAgIHJldHVybiBjYW52YXM7XG59O1xuXG5leHBvcnQgY29uc3QgY2FudmFzVG9JbWFnZVVybCA9IGFzeW5jIChjYW52YXM6IE9mZnNjcmVlbkNhbnZhcyB8IEhUTUxDYW52YXNFbGVtZW50KTogUHJvbWlzZTxzdHJpbmc+ID0+IHtcbiAgICBpZiAoXCJjb252ZXJ0VG9CbG9iXCIgaW4gY2FudmFzKSB7XG4gICAgICAgIGNvbnN0IGJsb2IgPSBhd2FpdCAoY2FudmFzIGFzIE9mZnNjcmVlbkNhbnZhcykuY29udmVydFRvQmxvYih7IHR5cGU6IFwiaW1hZ2UvcG5nXCIgfSk7XG4gICAgICAgIHJldHVybiBVUkwuY3JlYXRlT2JqZWN0VVJMKGJsb2IpO1xuICAgIH1cbiAgICBjb25zdCBodG1sQ2FudmFzID0gY2FudmFzIGFzIEhUTUxDYW52YXNFbGVtZW50O1xuICAgIGlmICh0eXBlb2YgaHRtbENhbnZhcy50b0Jsb2IgPT09IFwiZnVuY3Rpb25cIikge1xuICAgICAgICBjb25zdCBibG9iID0gYXdhaXQgbmV3IFByb21pc2U8QmxvYj4oKHJlc29sdmUsIHJlamVjdCkgPT4ge1xuICAgICAgICAgICAgaHRtbENhbnZhcy50b0Jsb2IoKGJsb2JWYWx1ZSkgPT4ge1xuICAgICAgICAgICAgICAgIGlmIChibG9iVmFsdWUpIHsgcmVzb2x2ZShibG9iVmFsdWUpOyB9XG4gICAgICAgICAgICAgICAgZWxzZSB7IHJlamVjdChuZXcgRXJyb3IoXCJDYW52YXMgdG9CbG9iIHJldHVybmVkIG51bGxcIikpOyB9XG4gICAgICAgICAgICB9LCBcImltYWdlL3BuZ1wiKTtcbiAgICAgICAgfSk7XG4gICAgICAgIHJldHVybiBVUkwuY3JlYXRlT2JqZWN0VVJMKGJsb2IpO1xuICAgIH1cbiAgICByZXR1cm4gaHRtbENhbnZhcy50b0RhdGFVUkwoXCJpbWFnZS9wbmdcIik7XG59O1xuXG4vKipcbiAqIENvbnZlcnRzIGNhbnZhcyB0byBibG9iIGZvciBPUEZTIGNhY2hpbmdcbiAqL1xuY29uc3QgY2FudmFzVG9CbG9iID0gYXN5bmMgKGNhbnZhczogT2Zmc2NyZWVuQ2FudmFzIHwgSFRNTENhbnZhc0VsZW1lbnQpOiBQcm9taXNlPEJsb2IgfCBudWxsPiA9PiB7XG4gICAgdHJ5IHtcbiAgICAgICAgaWYgKFwiY29udmVydFRvQmxvYlwiIGluIGNhbnZhcykge1xuICAgICAgICAgICAgcmV0dXJuIGF3YWl0IChjYW52YXMgYXMgT2Zmc2NyZWVuQ2FudmFzKS5jb252ZXJ0VG9CbG9iKHsgdHlwZTogXCJpbWFnZS9wbmdcIiB9KTtcbiAgICAgICAgfVxuICAgICAgICBjb25zdCBodG1sQ2FudmFzID0gY2FudmFzIGFzIEhUTUxDYW52YXNFbGVtZW50O1xuICAgICAgICBpZiAodHlwZW9mIGh0bWxDYW52YXMudG9CbG9iID09PSBcImZ1bmN0aW9uXCIpIHtcbiAgICAgICAgICAgIHJldHVybiBhd2FpdCBuZXcgUHJvbWlzZTxCbG9iIHwgbnVsbD4oKHJlc29sdmUpID0+IHtcbiAgICAgICAgICAgICAgICBodG1sQ2FudmFzLnRvQmxvYigoYmxvYikgPT4gcmVzb2x2ZShibG9iKSwgXCJpbWFnZS9wbmdcIik7XG4gICAgICAgICAgICB9KTtcbiAgICAgICAgfVxuICAgIH0gY2F0Y2gge1xuICAgICAgICAvKiBub29wICovXG4gICAgfVxuICAgIHJldHVybiBudWxsO1xufTtcblxuZXhwb3J0IGNvbnN0IHJhc3Rlcml6ZVN2Z1RvTWFzayA9IGFzeW5jICh1cmw6IHN0cmluZywgYnVja2V0OiBudW1iZXIsIGNhY2hlS2V5Pzogc3RyaW5nKTogUHJvbWlzZTxzdHJpbmc+ID0+IHtcbiAgICBjb25zdCBzaXplID0gTWF0aC5tYXgoYnVja2V0LCBNSU5fUkFTVEVSX1NJWkUpO1xuICAgIGNvbnN0IG9wZnNDYWNoZUtleSA9IGNhY2hlS2V5IHx8IHVybDtcblxuICAgIC8vIENoZWNrIE9QRlMgY2FjaGUgZmlyc3QgZm9yIHJhc3RlciB2ZXJzaW9uXG4gICAgaWYgKGlzT1BGU1N1cHBvcnRlZCgpKSB7XG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgICBjb25zdCBjYWNoZWRSYXN0ZXIgPSBhd2FpdCBnZXRDYWNoZWRSYXN0ZXJJY29uKG9wZnNDYWNoZUtleSwgc2l6ZSk7XG4gICAgICAgICAgICBpZiAoY2FjaGVkUmFzdGVyKSB7XG4gICAgICAgICAgICAgICAgcmV0dXJuIGZhbGxiYWNrTWFza1ZhbHVlKGNhY2hlZFJhc3Rlcik7XG4gICAgICAgICAgICB9XG4gICAgICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICAgICAgICBjb25zb2xlLndhcm4oJ1t1aS1pY29uXSBPUEZTIGNhY2hlIHJlYWQgZmFpbGVkOicsIGVycm9yKTtcbiAgICAgICAgfVxuICAgIH1cblxuICAgIGNvbnN0IGltZyA9IGF3YWl0IGxvYWRJbWFnZUVsZW1lbnQodXJsKTtcbiAgICBjb25zdCBjYW52YXMgPSBjcmVhdGVDYW52YXMoc2l6ZSk7XG4gICAgY29uc3QgY29udGV4dCA9IGNhbnZhcy5nZXRDb250ZXh0KFwiMmRcIiwge1xuICAgICAgICBhbHBoYTogdHJ1ZSxcbiAgICAgICAgZGVzeW5jaHJvbml6ZWQ6IHRydWUsXG4gICAgICAgIHdpbGxSZWFkRnJlcXVlbnRseTogZmFsc2VcbiAgICB9KSBhcyBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQ7XG5cbiAgICBpZiAoIWNvbnRleHQpIHtcbiAgICAgICAgdGhyb3cgbmV3IEVycm9yKFwiVW5hYmxlIHRvIGFjcXVpcmUgMmQgY29udGV4dCBmb3IgcmFzdGVyaXphdGlvblwiKTtcbiAgICB9XG5cbiAgICAvLyBDb25maWd1cmUgY2FudmFzIGZvciBoaWdoLXF1YWxpdHkgcmVuZGVyaW5nXG4gICAgY29udGV4dC5jbGVhclJlY3QoMCwgMCwgc2l6ZSwgc2l6ZSk7XG4gICAgY29udGV4dC5pbWFnZVNtb290aGluZ0VuYWJsZWQgPSB0cnVlO1xuICAgIGNvbnRleHQuaW1hZ2VTbW9vdGhpbmdRdWFsaXR5ID0gJ2hpZ2gnO1xuICAgIGNvbnRleHQuZ2xvYmFsQ29tcG9zaXRlT3BlcmF0aW9uID0gJ3NvdXJjZS1vdmVyJztcblxuICAgIGNvbnN0IG5hdHVyYWxXaWR0aCA9IGltZy5uYXR1cmFsV2lkdGggfHwgaW1nLndpZHRoIHx8IHNpemU7XG4gICAgY29uc3QgbmF0dXJhbEhlaWdodCA9IGltZy5uYXR1cmFsSGVpZ2h0IHx8IGltZy5oZWlnaHQgfHwgc2l6ZTtcblxuICAgIC8vIEVuc3VyZSB3ZSBoYXZlIHZhbGlkIGRpbWVuc2lvbnNcbiAgICBjb25zdCBzYWZlV2lkdGggPSBNYXRoLm1heCgxLCBuYXR1cmFsV2lkdGgpO1xuICAgIGNvbnN0IHNhZmVIZWlnaHQgPSBNYXRoLm1heCgxLCBuYXR1cmFsSGVpZ2h0KTtcblxuICAgIC8vIENhbGN1bGF0ZSBzY2FsZSB0byBmaXQgd2l0aGluIGNhbnZhcyB3aGlsZSBtYWludGFpbmluZyBhc3BlY3QgcmF0aW9cbiAgICBjb25zdCBzY2FsZSA9IE1hdGgubWluKHNpemUgLyBzYWZlV2lkdGgsIHNpemUgLyBzYWZlSGVpZ2h0KTtcbiAgICBjb25zdCBkcmF3V2lkdGggPSBNYXRoLm1heCgxLCBNYXRoLmZsb29yKHNhZmVXaWR0aCAqIHNjYWxlKSk7XG4gICAgY29uc3QgZHJhd0hlaWdodCA9IE1hdGgubWF4KDEsIE1hdGguZmxvb3Ioc2FmZUhlaWdodCAqIHNjYWxlKSk7XG5cbiAgICAvLyBDZW50ZXIgdGhlIGltYWdlIG9uIHRoZSBjYW52YXNcbiAgICBjb25zdCBvZmZzZXRYID0gTWF0aC5mbG9vcigoc2l6ZSAtIGRyYXdXaWR0aCkgLyAyKTtcbiAgICBjb25zdCBvZmZzZXRZID0gTWF0aC5mbG9vcigoc2l6ZSAtIGRyYXdIZWlnaHQpIC8gMik7XG5cbiAgICAvLyBDbGVhciBjYW52YXMgd2l0aCB0cmFuc3BhcmVudCBiYWNrZ3JvdW5kXG4gICAgY29udGV4dC5jbGVhclJlY3QoMCwgMCwgc2l6ZSwgc2l6ZSk7XG5cbiAgICAvLyBEcmF3IHRoZSBpbWFnZSB3aXRoIHByb3BlciBzY2FsaW5nIGFuZCBlcnJvciBoYW5kbGluZ1xuICAgIHRyeSB7XG4gICAgICAgIGNvbnRleHQuZHJhd0ltYWdlKGltZywgb2Zmc2V0WCwgb2Zmc2V0WSwgZHJhd1dpZHRoLCBkcmF3SGVpZ2h0KTtcbiAgICB9IGNhdGNoIChlcnJvcikge1xuICAgICAgICBjb25zb2xlLndhcm4oJ1t1aS1pY29uXSBGYWlsZWQgdG8gZHJhdyBpbWFnZSBvbiBjYW52YXM6JywgZXJyb3IpO1xuICAgICAgICAvLyBGYWxsYmFjazogY3JlYXRlIGEgc2ltcGxlIGNvbG9yZWQgcmVjdGFuZ2xlIGFzIHBsYWNlaG9sZGVyXG4gICAgICAgIGNvbnRleHQuZmlsbFN0eWxlID0gJ3JnYmEoMTI4LCAxMjgsIDEyOCwgMC41KSc7XG4gICAgICAgIGNvbnRleHQuZmlsbFJlY3Qob2Zmc2V0WCwgb2Zmc2V0WSwgZHJhd1dpZHRoLCBkcmF3SGVpZ2h0KTtcbiAgICB9XG5cbiAgICAvLyBDYWNoZSByYXN0ZXIgdG8gT1BGUyBpbiBiYWNrZ3JvdW5kIHdpdGggZXJyb3IgaGFuZGxpbmdcbiAgICBpZiAoaXNPUEZTU3VwcG9ydGVkKCkpIHtcbiAgICAgICAgY2FudmFzVG9CbG9iKGNhbnZhcykudGhlbigoYmxvYikgPT4ge1xuICAgICAgICAgICAgaWYgKGJsb2IgJiYgYmxvYi5zaXplID4gMCkge1xuICAgICAgICAgICAgICAgIHJldHVybiBjYWNoZVJhc3Rlckljb24ob3Bmc0NhY2hlS2V5LCBzaXplLCBibG9iKTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgfSkuY2F0Y2goKGVycm9yKSA9PiB7XG4gICAgICAgICAgICBjb25zb2xlLndhcm4oJ1t1aS1pY29uXSBPUEZTIGNhY2hlIHdyaXRlIGZhaWxlZDonLCBlcnJvcik7XG4gICAgICAgIH0pO1xuICAgIH1cblxuICAgIGNvbnN0IHJhc3RlclVybCA9IGF3YWl0IGNhbnZhc1RvSW1hZ2VVcmwoY2FudmFzKTtcbiAgICByZXR1cm4gZmFsbGJhY2tNYXNrVmFsdWUocmFzdGVyVXJsKTtcbn07XG5cbi8qKlxuICogRW5zdXJlcyBhIG1hc2sgdmFsdWUgaXMgYXZhaWxhYmxlIGZvciBhbiBpY29uLlxuICogVXNlcyBDU1MgcmVnaXN0cnkgZm9yIGNhY2hpbmcgLSB0aGUgcmVzdWx0IGlzIHJlZ2lzdGVyZWQgYXMgYSBDU1MgcnVsZVxuICogd2l0aCBhdHRyaWJ1dGUgc2VsZWN0b3JzLCBzbyB0aGUgYnJvd3NlciBoYW5kbGVzIGNhY2hpbmcuXG4gKi9cbmV4cG9ydCBjb25zdCBlbnN1cmVNYXNrVmFsdWUgPSAodXJsOiBzdHJpbmcsIGNhY2hlS2V5OiBzdHJpbmcgfCB1bmRlZmluZWQsIGJ1Y2tldDogbnVtYmVyKTogUHJvbWlzZTxzdHJpbmc+ID0+IHtcbiAgICBjb25zdCBzYWZlVXJsID0gdHlwZW9mIHVybCA9PT0gXCJzdHJpbmdcIiA/IHVybCA6IFwiXCI7XG4gICAgY29uc3Qgbm9ybWFsaXplZFVybCA9IHJlc29sdmVBc3NldFVybChzYWZlVXJsKTtcbiAgICBjb25zdCBlZmZlY3RpdmVVcmwgPSBub3JtYWxpemVkVXJsIHx8IHNhZmVVcmw7XG4gICAgY29uc3Qga2V5ID0gbWFrZUNhY2hlS2V5KGNhY2hlS2V5LCBub3JtYWxpemVkVXJsLCBidWNrZXQpO1xuXG4gICAgaWYgKCFlZmZlY3RpdmVVcmwpIHtcbiAgICAgICAgcmV0dXJuIFByb21pc2UucmVzb2x2ZShmYWxsYmFja01hc2tWYWx1ZShcIlwiKSk7XG4gICAgfVxuXG4gICAgLy8gQ2hlY2sgaWYgYWxyZWFkeSBpbi1mbGlnaHRcbiAgICBjb25zdCBpbmZsaWdodCA9IGluZmxpZ2h0UHJvbWlzZXMuZ2V0KGtleSk7XG4gICAgaWYgKGluZmxpZ2h0KSB7IHJldHVybiBpbmZsaWdodDsgfVxuXG4gICAgY29uc3QgcHJvbWlzZSA9IGxvYWRBc0ltYWdlKGVmZmVjdGl2ZVVybCwgLypidWNrZXQsIGNhY2hlS2V5Ki8pXG4gICAgICAgIC5jYXRjaCgoZXJyb3IpID0+IHtcbiAgICAgICAgICAgIGlmIChlZmZlY3RpdmVVcmwgJiYgdHlwZW9mIGNvbnNvbGUgIT09IFwidW5kZWZpbmVkXCIpIHtcbiAgICAgICAgICAgICAgICBjb25zb2xlLndhcm4/LihcIlt1aS1pY29uXSBNYXNrIGdlbmVyYXRpb24gZmFpbGVkOyByZWZ1c2luZyB0byB1c2UgY3Jvc3Mtb3JpZ2luIENTUyB1cmwoKSBmYWxsYmFja1wiLCBlcnJvcik7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgICAvLyBJTVBPUlRBTlQ6XG4gICAgICAgICAgICAvLyBEbyBub3QgZmFsbCBiYWNrIHRvIGB1cmwoXCJodHRwczovLy4uLlwiKWAgZm9yIGNyb3NzLW9yaWdpbiBDRE5zLCBiZWNhdXNlIENTUyBmZXRjaGVzIHVzZVxuICAgICAgICAgICAgLy8gY3JlZGVudGlhbHM9aW5jbHVkZSBhbmQgbWFueSBDRE5zIHJlc3BvbmQgd2l0aCBBQ0FPPVwiKlwiLCB3aGljaCBpcyBibG9ja2VkIGluIHRoYXQgbW9kZS5cbiAgICAgICAgICAgIHJldHVybiBmYWxsYmFja01hc2tWYWx1ZShpc1NhZmVDc3NNYXNrVXJsKGVmZmVjdGl2ZVVybCkgPyBlZmZlY3RpdmVVcmwgOiBcIlwiKTtcbiAgICAgICAgfSlcbiAgICAgICAgLmZpbmFsbHkoKCkgPT4ge1xuICAgICAgICAgICAgaW5mbGlnaHRQcm9taXNlcy5kZWxldGUoa2V5KTtcbiAgICAgICAgfSk7XG5cbiAgICBpbmZsaWdodFByb21pc2VzLnNldChrZXksIHByb21pc2UpO1xuICAgIHJldHVybiBwcm9taXNlO1xufTtcblxuZXhwb3J0IGNvbnN0IGNhbWVsVG9LZWJhYiA9IChjYW1lbDogc3RyaW5nKSA9PiB7XG4gICAgaWYgKHR5cGVvZiBjYW1lbCAhPT0gXCJzdHJpbmdcIikgeyByZXR1cm4gXCJcIjsgfVxuICAgIHJldHVybiBjYW1lbFxuICAgICAgICAucmVwbGFjZSgvW19cXHNdKy9nLCBcIi1cIilcbiAgICAgICAgLnJlcGxhY2UoLyhbYS16MC05XSkoW0EtWl0pL2csIFwiJDEtJDJcIilcbiAgICAgICAgLnJlcGxhY2UoLyhbQS1aXSkoW0EtWl1bYS16XSkvZywgXCIkMS0kMlwiKVxuICAgICAgICAudG9Mb3dlckNhc2UoKTtcbn07XG5cbi8qKiBQaW4gdG8gcHVibGlzaGVkIG5wbSB0YWcgc28gQ0ROIGFzc2V0IHBhdGhzIHJlc29sdmUgKG1ham9yLW9ubHkgQDIgb2Z0ZW4gNDA0cykuICovXG5leHBvcnQgY29uc3QgUEhPU1BIT1JfQ09SRV9OUE1fVkVSU0lPTiA9IFwiMi4xLjFcIjtcblxuLyoqIFBob3NwaG9yIGZpbGUgc3RlbXMgZGlmZmVyIGZyb20gY29tbW9uIFVJIGxhYmVscyAoZS5nLiB0YWIg4oCcSGlzdG9yeeKAnSkuICovXG5jb25zdCBQSE9TUEhPUl9LRUJBQl9BTElBU0VTOiBSZWNvcmQ8c3RyaW5nLCBzdHJpbmc+ID0ge1xuICAgIGhpc3Rvcnk6IFwiY2xvY2stY291bnRlci1jbG9ja3dpc2VcIixcbn07XG5cbmV4cG9ydCBjb25zdCByZXNvbHZlUGhvc3Bob3JJY29uRmlsZUJhc2UgPSAoaWNvbk5hbWU6IHN0cmluZyk6IHN0cmluZyA9PiB7XG4gICAgY29uc3QgayA9IGNhbWVsVG9LZWJhYihpY29uTmFtZSk7XG4gICAgcmV0dXJuIFBIT1NQSE9SX0tFQkFCX0FMSUFTRVNba10gPz8gaztcbn07XG5cbi8qKiBUcnVlIHdoZW4gYGljb25gIG5hbWVzIGEgUGhvc3Bob3IgcmVnaXN0cnkgZ2x5cGggKG5vdCBhIFVSTCAvIHBhdGggLyBkYXRhIFVSTCkuICovXG5leHBvcnQgY29uc3QgaXNQaG9zcGhvckljb25OYW1lID0gKHZhbHVlOiB1bmtub3duKTogYm9vbGVhbiA9PiB7XG4gICAgaWYgKHR5cGVvZiB2YWx1ZSAhPT0gXCJzdHJpbmdcIikgcmV0dXJuIGZhbHNlO1xuICAgIGNvbnN0IHYgPSB2YWx1ZS50cmltKCk7XG4gICAgaWYgKCF2KSByZXR1cm4gZmFsc2U7XG4gICAgaWYgKHYuc3RhcnRzV2l0aChcImRhdGE6XCIpIHx8IHYuc3RhcnRzV2l0aChcImJsb2I6XCIpKSByZXR1cm4gZmFsc2U7XG4gICAgaWYgKC9eaHR0cHM/OlxcL1xcLy9pLnRlc3QodikpIHJldHVybiBmYWxzZTtcbiAgICBpZiAodi5zdGFydHNXaXRoKFwiL1wiKSB8fCB2LnN0YXJ0c1dpdGgoXCIuL1wiKSB8fCB2LnN0YXJ0c1dpdGgoXCIuLi9cIikpIHJldHVybiBmYWxzZTtcbiAgICBpZiAoL1xcLihzdmd8cG5nfGpwZT9nfHdlYnB8Z2lmfGF2aWZ8aWNvKShcXD98I3wkKS9pLnRlc3QodikpIHJldHVybiBmYWxzZTtcbiAgICBjb25zdCBrZWJhYiA9IHJlc29sdmVQaG9zcGhvckljb25GaWxlQmFzZSh2KTtcbiAgICByZXR1cm4gQm9vbGVhbihrZWJhYiAmJiAvXlthLXowLTktXSskL2kudGVzdChrZWJhYikpO1xufTtcblxuZXhwb3J0IGNvbnN0IHRvQ3NzSW1hZ2VVcmwgPSAodmFsdWU6IHN0cmluZyk6IHN0cmluZyA9PiB7XG4gICAgY29uc3QgdiA9IFN0cmluZyh2YWx1ZSB8fCBcIlwiKS50cmltKCk7XG4gICAgaWYgKCF2KSByZXR1cm4gXCJub25lXCI7XG4gICAgaWYgKHYuc3RhcnRzV2l0aChcInVybChcIikpIHJldHVybiB2O1xuICAgIGNvbnN0IHNhZmUgPSB2LnJlcGxhY2UoL1xcXFwvZywgXCJcXFxcXFxcXFwiKS5yZXBsYWNlKC9cIi9nLCAnXFxcXFwiJyk7XG4gICAgcmV0dXJuIGB1cmwoXCIke3NhZmV9XCIpYDtcbn07XG5cbi8qKlxuICogQ3JlYXRlcyBhbiBpbWFnZS1zZXQgQ1NTIHZhbHVlIGZvciByZXNvbHV0aW9uLWF3YXJlIGljb25zLlxuICogVXNlZCBieSB0aGUgQ1NTIHJlZ2lzdHJ5IGZvciBnZW5lcmF0aW5nIHJ1bGVzLlxuICovXG5leHBvcnQgY29uc3QgY3JlYXRlSW1hZ2VTZXRWYWx1ZSA9ICh1cmw6IHN0cmluZywgcmVzb2x1dGlvbnM6IEFycmF5PHsgc2NhbGU6IG51bWJlcjsgc2l6ZTogbnVtYmVyIH0+ID0gW10pOiBzdHJpbmcgPT4ge1xuICAgIGlmICghdXJsKSB7IHJldHVybiBcImxpbmVhci1ncmFkaWVudCgjMDAwMCwgIzAwMDApXCI7IH1cblxuICAgIGNvbnN0IGJhc2VTZXQgPSBbYHVybChcIiR7dXJsfVwiKSAxeGBdO1xuXG4gICAgZm9yIChjb25zdCB7IHNjYWxlIH0gb2YgcmVzb2x1dGlvbnMpIHtcbiAgICAgICAgaWYgKHNjYWxlID4gMSkge1xuICAgICAgICAgICAgYmFzZVNldC5wdXNoKGB1cmwoXCIke3VybH1cIikgJHtzY2FsZX14YCk7XG4gICAgICAgIH1cbiAgICB9XG5cbiAgICByZXR1cm4gYGltYWdlLXNldCgke2Jhc2VTZXQuam9pbihcIiwgXCIpfSlgO1xufTtcblxuLyoqXG4gKiBSZWdpc3RlcnMgYW4gaWNvbiBpbiB0aGUgQ1NTIHJlZ2lzdHJ5LlxuICogVGhpcyBnZW5lcmF0ZXMgYSBDU1MgcnVsZSB3aXRoIGF0dHJpYnV0ZSBzZWxlY3RvcnMgYW5kIGltYWdlLXNldC5cbiAqXG4gKiBAcGFyYW0gaWNvbk5hbWUgLSBUaGUgaWNvbiBuYW1lIChlLmcuLCBcImhvdXNlXCIsIFwiYXJyb3ctcmlnaHRcIilcbiAqIEBwYXJhbSBpY29uU3R5bGUgLSBUaGUgaWNvbiBzdHlsZSAoZS5nLiwgXCJkdW90b25lXCIsIFwiZmlsbFwiKVxuICogQHBhcmFtIHVybCAtIFRoZSByZXNvbHZlZCBpY29uIFVSTFxuICogQHBhcmFtIGJ1Y2tldCAtIFRoZSBzaXplIGJ1Y2tldCBmb3IgdGhlIGljb25cbiAqL1xuZXhwb3J0IGNvbnN0IGdlbmVyYXRlSWNvbkltYWdlVmFyaWFibGUgPSAoXG4gICAgaWNvbk5hbWU6IHN0cmluZyxcbiAgICB1cmw6IHN0cmluZyxcbiAgICBidWNrZXQ6IG51bWJlclxuKTogdm9pZCA9PiB7XG4gICAgLy8gUGFyc2UgaWNvbk5hbWUgdG8gZXh0cmFjdCB0aGUgc3R5bGUgaWYgaXQncyBpbiBcInN0eWxlOm5hbWVcIiBmb3JtYXRcbiAgICBjb25zdCBwYXJ0cyA9IGljb25OYW1lLnNwbGl0KFwiOlwiKTtcbiAgICBjb25zdCBbaWNvblN0eWxlLCBuYW1lXSA9IHBhcnRzLmxlbmd0aCA9PT0gMiA/IHBhcnRzIDogW1wiZHVvdG9uZVwiLCBpY29uTmFtZV07XG5cbiAgICAvLyBSZWdpc3RlciBpbiB0aGUgQ1NTIHN0eWxlc2hlZXQgdmlhIHJlZ2lzdHJ5XG4gICAgcmVnaXN0ZXJJY29uUnVsZShuYW1lLCBpY29uU3R5bGUsIHVybCwgYnVja2V0KTtcbn07XG5cbmV4cG9ydCBjb25zdCBpc1BhdGhVUkwgPSAodXJsOiB1bmtub3duKTogdXJsIGlzIHN0cmluZyA9PiB7XG4gICAgaWYgKHR5cGVvZiB1cmwgIT09IFwic3RyaW5nXCIgfHwgIXVybCkgeyByZXR1cm4gZmFsc2U7IH1cbiAgICBpZiAodHlwZW9mIFVSTCA9PT0gXCJ1bmRlZmluZWRcIikge1xuICAgICAgICByZXR1cm4gL14oW2Etel0rOik/XFwvXFwvL2kudGVzdCh1cmwpIHx8IHVybC5zdGFydHNXaXRoKFwiL1wiKSB8fCB1cmwuc3RhcnRzV2l0aChcIi4vXCIpIHx8IHVybC5zdGFydHNXaXRoKFwiLi4vXCIpO1xuICAgIH1cblxuICAgIGlmICh0eXBlb2YgVVJMLmNhblBhcnNlID09PSBcImZ1bmN0aW9uXCIpIHtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICAgIGlmIChVUkwuY2FuUGFyc2UodXJsLCBERUZBVUxUX0JBU0VfVVJMKSkgeyByZXR1cm4gdHJ1ZTsgfVxuICAgICAgICAgICAgaWYgKGdsb2JhbFNjb3BlLmxvY2F0aW9uPy5vcmlnaW4gJiYgVVJMLmNhblBhcnNlKHVybCwgZ2xvYmFsU2NvcGUubG9jYXRpb24ub3JpZ2luKSkgeyByZXR1cm4gdHJ1ZTsgfVxuICAgICAgICB9IGNhdGNoIHtcbiAgICAgICAgICAgIC8qIG5vb3AgKi9cbiAgICAgICAgfVxuICAgIH1cblxuICAgIHRyeSB7XG4gICAgICAgIG5ldyBVUkwodXJsLCBERUZBVUxUX0JBU0VfVVJMID8/IGdsb2JhbFNjb3BlLmxvY2F0aW9uPy5vcmlnaW4gPz8gdW5kZWZpbmVkKTtcbiAgICAgICAgcmV0dXJuIHRydWU7XG4gICAgfSBjYXRjaCB7XG4gICAgICAgIHJldHVybiBmYWxzZTtcbiAgICB9XG59O1xuZXhwb3J0IGNvbnN0IHJhc3Rlcml6ZVNWRyA9IChibG9iOiBCbG9iIHwgc3RyaW5nKT0+eyByZXR1cm4gaXNQYXRoVVJMKGJsb2IpID8gcmVzb2x2ZUFzc2V0VXJsKGJsb2IpIDogVVJMLmNyZWF0ZU9iamVjdFVSTChibG9iKTsgfVxuXG4vKipcbiAqIEZldGNoZXMgU1ZHIGNvbnRlbnQgd2l0aCBhIGhhcmQgdGltZW91dCBhbmQgYWJvcnQgc3VwcG9ydC5cbiAqIFRoaXMgcHJldmVudHMg4oCcZmV0Y2ggc3Rvcm1z4oCdIGZyb20gcGlsaW5nIHVwIGFuZCB0aW1pbmcgb3V0IGxhdGVyLlxuICovXG5jb25zdCBmZXRjaFN2Z0Jsb2IgPSBhc3luYyAodXJsOiBzdHJpbmcsIHRpbWVvdXRNczogbnVtYmVyLCBvcHRzPzogSWNvbkxvYWRPcHRpb25zKTogUHJvbWlzZTxCbG9iPiA9PiB7XG4gICAgY29uc3QgY29udHJvbGxlciA9IHR5cGVvZiBBYm9ydENvbnRyb2xsZXIgIT09IFwidW5kZWZpbmVkXCIgPyBuZXcgQWJvcnRDb250cm9sbGVyKCkgOiBudWxsO1xuICAgIGNvbnN0IHRpbWVvdXRJZCA9IGNvbnRyb2xsZXIgPyBzZXRUaW1lb3V0KCgpID0+IGNvbnRyb2xsZXIuYWJvcnQoKSwgdGltZW91dE1zKSA6IG51bGw7XG5cbiAgICB0cnkge1xuICAgICAgICBjb25zdCBpbml0OiBSZXF1ZXN0SW5pdCAmIHsgcHJpb3JpdHk/OiBzdHJpbmcgfSA9IHtcbiAgICAgICAgICAgIGNyZWRlbnRpYWxzOiBcIm9taXRcIixcbiAgICAgICAgICAgIG1vZGU6IFwiY29yc1wiLFxuICAgICAgICAgICAgc2lnbmFsOiBjb250cm9sbGVyPy5zaWduYWwsXG4gICAgICAgIH07XG4gICAgICAgIGlmIChvcHRzPy5mZXRjaFByaW9yaXR5ID09PSBcImxvd1wiKSB7XG4gICAgICAgICAgICBpbml0LnByaW9yaXR5ID0gXCJsb3dcIjtcbiAgICAgICAgfSBlbHNlIGlmIChvcHRzPy5mZXRjaFByaW9yaXR5ID09PSBcImhpZ2hcIikge1xuICAgICAgICAgICAgaW5pdC5wcmlvcml0eSA9IFwiaGlnaFwiO1xuICAgICAgICB9XG4gICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgZmV0Y2godXJsLCBpbml0KTtcblxuICAgICAgICBpZiAoIXJlc3BvbnNlLm9rKSB7XG4gICAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoYEhUVFAgJHtyZXNwb25zZS5zdGF0dXN9ICR7cmVzcG9uc2Uuc3RhdHVzVGV4dH1gKTtcbiAgICAgICAgfVxuXG4gICAgICAgIGNvbnN0IGJsb2IgPSBhd2FpdCByZXNwb25zZS5ibG9iKCk7XG4gICAgICAgIGlmICghYmxvYiB8fCBibG9iLnNpemUgPT09IDApIHtcbiAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcihcIkVtcHR5IFNWRyByZXNwb25zZVwiKTtcbiAgICAgICAgfVxuICAgICAgICByZXR1cm4gYmxvYjtcbiAgICB9IGNhdGNoIChlKSB7XG4gICAgICAgIGlmIChlIGluc3RhbmNlb2YgRE9NRXhjZXB0aW9uICYmIGUubmFtZSA9PT0gXCJBYm9ydEVycm9yXCIpIHtcbiAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcihcIlRpbWVvdXRcIik7XG4gICAgICAgIH1cbiAgICAgICAgdGhyb3cgZTtcbiAgICB9IGZpbmFsbHkge1xuICAgICAgICBpZiAodGltZW91dElkKSB7IGNsZWFyVGltZW91dCh0aW1lb3V0SWQpOyB9XG4gICAgfVxufTtcblxuY29uc3QgcmVtZW1iZXJWZWN0b3JEYXRhVXJsID0gKGtleTogc3RyaW5nLCBkYXRhVXJsOiBzdHJpbmcpOiBzdHJpbmcgPT4ge1xuICAgIGlmIChrZXkgJiYgZGF0YVVybCAmJiBkYXRhVXJsICE9PSBGQUxMQkFDS19JQ09OX0RBVEFfVVJMKSB7XG4gICAgICAgIHZlY3RvckRhdGFVcmxDYWNoZS5zZXQoa2V5LCBkYXRhVXJsKTtcbiAgICB9XG4gICAgcmV0dXJuIGRhdGFVcmw7XG59O1xuXG5jb25zdCB0cnlMb2FkRnJvbVZlY3RvckNhY2hlID0gYXN5bmMgKGNhbm9uaWNhbFVybDogc3RyaW5nKTogUHJvbWlzZTxzdHJpbmcgfCBudWxsPiA9PiB7XG4gICAgaWYgKCFjYW5vbmljYWxVcmwpIHJldHVybiBudWxsO1xuICAgIGNvbnN0IG1lbW9yaXplZCA9IHZlY3RvckRhdGFVcmxDYWNoZS5nZXQoY2Fub25pY2FsVXJsKTtcbiAgICBpZiAobWVtb3JpemVkKSByZXR1cm4gbWVtb3JpemVkO1xuICAgIGlmICghaXNPUEZTU3VwcG9ydGVkKCkpIHJldHVybiBudWxsO1xuICAgIHRyeSB7XG4gICAgICAgIGNvbnN0IHN2Z1RleHQgPSBhd2FpdCByZWFkQ2FjaGVkVmVjdG9yU3ZnKGNhbm9uaWNhbFVybCk7XG4gICAgICAgIGlmICghc3ZnVGV4dCkgcmV0dXJuIG51bGw7XG4gICAgICAgIHJldHVybiByZW1lbWJlclZlY3RvckRhdGFVcmwoY2Fub25pY2FsVXJsLCB0b1N2Z0RhdGFVcmwoc3ZnVGV4dCkpO1xuICAgIH0gY2F0Y2gge1xuICAgICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG59O1xuXG4vKipcbiAqIFZhbGlkYXRlcyBhbmQgY29udmVydHMgU1ZHIHRleHQgdG8gZGF0YSBVUkxcbiAqL1xuY29uc3QgdG9TdmdEYXRhVXJsID0gKHN2Z1RleHQ6IHN0cmluZyk6IHN0cmluZyA9PiB7XG4gICAgaWYgKCFzdmdUZXh0IHx8IHR5cGVvZiBzdmdUZXh0ICE9PSAnc3RyaW5nJykge1xuICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ0ludmFsaWQgU1ZHIHRleHQ6IGVtcHR5IG9yIG5vdCBhIHN0cmluZycpO1xuICAgIH1cblxuICAgIC8vIEJhc2ljIHZhbGlkYXRpb24gLSBjaGVjayBmb3IgU1ZHIHRhZ1xuICAgIGNvbnN0IHRyaW1tZWQgPSBzdmdUZXh0LnRyaW0oKTtcbiAgICBpZiAoIXRyaW1tZWQuaW5jbHVkZXMoJzxzdmcnKSB8fCAhdHJpbW1lZC5pbmNsdWRlcygnPC9zdmc+JykpIHtcbiAgICAgICAgdGhyb3cgbmV3IEVycm9yKCdJbnZhbGlkIFNWRzogbWlzc2luZyBzdmcgdGFncycpO1xuICAgIH1cblxuICAgIC8vIENoZWNrIGZvciByZWFzb25hYmxlIHNpemUgKG5vdCBlbXB0eSwgbm90IHRvbyBsYXJnZSlcbiAgICBpZiAodHJpbW1lZC5sZW5ndGggPCA1MCkge1xuICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ0ludmFsaWQgU1ZHOiBjb250ZW50IHRvbyBzbWFsbCcpO1xuICAgIH1cblxuICAgIGlmICh0cmltbWVkLmxlbmd0aCA+IDEwMjQgKiAxMDI0KSB7IC8vIDFNQiBsaW1pdFxuICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ0ludmFsaWQgU1ZHOiBjb250ZW50IHRvbyBsYXJnZScpO1xuICAgIH1cblxuICAgIC8vIEJhc2ljIFhNTCBzdHJ1Y3R1cmUgY2hlY2tcbiAgICBjb25zdCBvcGVuVGFncyA9IHRyaW1tZWQubWF0Y2goLzxbXi8/XVtePl0qPi9nKSB8fCBbXTtcbiAgICBjb25zdCBjbG9zZVRhZ3MgPSB0cmltbWVkLm1hdGNoKC88XFwvW14+XSs+L2cpIHx8IFtdO1xuICAgIGNvbnN0IHNlbGZDbG9zaW5nVGFncyA9IHRyaW1tZWQubWF0Y2goLzxbXj5dK1xcLz4vZykgfHwgW107XG5cbiAgICAvLyBSb3VnaCBjaGVjayB0aGF0IHdlIGhhdmUgYmFsYW5jZWQgdGFnc1xuICAgIGlmIChvcGVuVGFncy5sZW5ndGggKyBzZWxmQ2xvc2luZ1RhZ3MubGVuZ3RoIDwgY2xvc2VUYWdzLmxlbmd0aCkge1xuICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ0ludmFsaWQgU1ZHOiB1bmJhbGFuY2VkIHRhZ3MnKTtcbiAgICB9XG5cbiAgICAvLyBFbnN1cmUgcHJvcGVyIFVURi04IGVuY29kaW5nIGZvciBTVkcgZGF0YSBVUkxzXG4gICAgdHJ5IHtcbiAgICAgICAgLy8gVXNlIFRleHRFbmNvZGVyIGZvciBwcm9wZXIgVVRGLTggaGFuZGxpbmdcbiAgICAgICAgY29uc3QgZW5jb2RlciA9IG5ldyBUZXh0RW5jb2RlcigpO1xuICAgICAgICBjb25zdCB1dGY4Qnl0ZXMgPSBlbmNvZGVyLmVuY29kZShzdmdUZXh0KTtcbiAgICAgICAgY29uc3QgYmluYXJ5U3RyaW5nID0gQXJyYXkuZnJvbSh1dGY4Qnl0ZXMsIGJ5dGUgPT4gU3RyaW5nLmZyb21DaGFyQ29kZShieXRlKSkuam9pbignJyk7XG4gICAgICAgIHJldHVybiBgZGF0YTppbWFnZS9zdmcreG1sO2Jhc2U2NCwke2J0b2EoYmluYXJ5U3RyaW5nKX1gO1xuICAgIH0gY2F0Y2gge1xuICAgICAgICAvLyBGYWxsYmFjayB0byB0aGUgb3JpZ2luYWwgbWV0aG9kIGlmIFRleHRFbmNvZGVyIGZhaWxzXG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgICByZXR1cm4gYGRhdGE6aW1hZ2Uvc3ZnK3htbDtiYXNlNjQsJHtidG9hKHVuZXNjYXBlKGVuY29kZVVSSUNvbXBvbmVudChzdmdUZXh0KSkpfWA7XG4gICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgICAgLy8gRmluYWwgZmFsbGJhY2s6IHJldHVybiBTVkcgYXMtaXMgd2l0aG91dCBiYXNlNjQgZW5jb2RpbmdcbiAgICAgICAgICAgIHJldHVybiBgZGF0YTppbWFnZS9zdmcreG1sO2NoYXJzZXQ9dXRmLTgsJHtlbmNvZGVVUklDb21wb25lbnQoc3ZnVGV4dCl9YDtcbiAgICAgICAgfVxuICAgIH1cbn07XG5cbmNvbnN0IHJld3JpdGVQaG9zcGhvclVybCA9ICh1cmw6IHN0cmluZyk6IHN0cmluZyA9PiB7XG4gICAgLy8gTGVnYWN5IChicm9rZW4pIGZvcm1hdCB1c2VkIHByZXZpb3VzbHk6XG4gICAgLy8gLSBodHRwczovL2Nkbi5qc2RlbGl2ci5uZXQvZ2gvcGhvc3Bob3ItaWNvbnMvcGhvc3Bob3ItaWNvbnMvc3JjL3tzdHlsZX0ve25hbWV9LnN2Z1xuICAgIC8vXG4gICAgLy8gQ29ycmVjdC9zdGFibGUgZm9ybWF0IChucG0gcGFja2FnZSBhc3NldHMpOlxuICAgIC8vIC0gaHR0cHM6Ly9jZG4uanNkZWxpdnIubmV0L25wbS9AcGhvc3Bob3ItaWNvbnMvY29yZUA8dmVyc2lvbj4vYXNzZXRzL3tzdHlsZX0ve25hbWV9LnN2Z1xuICAgIC8vXG4gICAgLy8gS2VlcCB0aGlzIHJld3JpdGUgY29uc2VydmF0aXZlOiBvbmx5IHJld3JpdGUga25vd24gcGhvc3Bob3IgcGF0dGVybnMuXG4gICAgaWYgKCF1cmwgfHwgdHlwZW9mIHVybCAhPT0gJ3N0cmluZycpIHJldHVybiB1cmw7XG5cbiAgICB0cnkge1xuICAgICAgICBjb25zdCBpc0h0dHBPcmlnaW4gPSAoKCkgPT4ge1xuICAgICAgICAgICAgY29uc3QgcHJvdG8gPSAoZ2xvYmFsU2NvcGUubG9jYXRpb24gYXMgYW55KT8ucHJvdG9jb2wgfHwgXCJcIjtcbiAgICAgICAgICAgIHJldHVybiBwcm90byA9PT0gXCJodHRwOlwiIHx8IHByb3RvID09PSBcImh0dHBzOlwiO1xuICAgICAgICB9KSgpO1xuICAgICAgICBjb25zdCBpc0V4dGVuc2lvblJ1bnRpbWUgPSBoYXNDaHJvbWVSdW50aW1lKCk7XG5cbiAgICAgICAgY29uc3QgdG9OcG1Bc3NldFVybCA9IChzdHlsZTogc3RyaW5nLCBiYXNlTmFtZTogc3RyaW5nKSA9PiB7XG4gICAgICAgICAgICBjb25zdCByZXNvbHZlZEJhc2UgPSByZXNvbHZlUGhvc3Bob3JJY29uRmlsZUJhc2UoYmFzZU5hbWUpO1xuICAgICAgICAgICAgLy8gRm9yIGR1b3RvbmUgaWNvbnMsIGFwcGVuZCAnLWR1b3RvbmUnIHRvIHRoZSBmaWxlbmFtZVxuICAgICAgICAgICAgLy8gRm9yIG90aGVyIHN0eWxlcyBsaWtlICdmaWxsJywgJ2JvbGQnLCBldGMuLCBhcHBlbmQgJy17c3R5bGV9J1xuICAgICAgICAgICAgY29uc3QgaWNvbkZpbGVOYW1lID0gc3R5bGUgPT09IFwiZHVvdG9uZVwiXG4gICAgICAgICAgICAgICAgPyBgJHtyZXNvbHZlZEJhc2V9LWR1b3RvbmVgXG4gICAgICAgICAgICAgICAgOiBzdHlsZSAhPT0gXCJyZWd1bGFyXCJcbiAgICAgICAgICAgICAgICAgICAgPyBgJHtyZXNvbHZlZEJhc2V9LSR7c3R5bGV9YFxuICAgICAgICAgICAgICAgICAgICA6IHJlc29sdmVkQmFzZTtcbiAgICAgICAgICAgIHJldHVybiBgaHR0cHM6Ly9jZG4uanNkZWxpdnIubmV0L25wbS9AcGhvc3Bob3ItaWNvbnMvY29yZUAke1BIT1NQSE9SX0NPUkVfTlBNX1ZFUlNJT059L2Fzc2V0cy8ke3N0eWxlfS8ke2ljb25GaWxlTmFtZX0uc3ZnYDtcbiAgICAgICAgfTtcblxuICAgICAgICBjb25zdCB1cmxPYmogPSBuZXcgVVJMKHVybCk7XG5cbiAgICAgICAgLy8gSW4gZXh0ZW5zaW9uIHJ1bnRpbWVzIChpbmNsdWRpbmcgY29udGVudCBzY3JpcHRzIG9uIGh0dHAocykgcGFnZXMpLFxuICAgICAgICAvLyBgL2Fzc2V0cy9pY29ucy8qYCBhbGlhc2VzIG1heSBub3QgZXhpc3QuIFJld3JpdGUgdG8gc3RhYmxlIENETiBVUkwuXG4gICAgICAgIGlmICgoaXNFeHRlbnNpb25SdW50aW1lIHx8ICFpc0h0dHBPcmlnaW4pICYmIHVybE9iai5wYXRobmFtZS5zdGFydHNXaXRoKFwiL2Fzc2V0cy9pY29ucy9cIikpIHtcbiAgICAgICAgICAgIGNvbnN0IHBhcnRzID0gdXJsT2JqLnBhdGhuYW1lLnNwbGl0KFwiL1wiKS5maWx0ZXIoQm9vbGVhbik7XG4gICAgICAgICAgICBjb25zdCB2YWxpZFN0eWxlcyA9IFtcInRoaW5cIiwgXCJsaWdodFwiLCBcInJlZ3VsYXJcIiwgXCJib2xkXCIsIFwiZmlsbFwiLCBcImR1b3RvbmVcIl07XG5cbiAgICAgICAgICAgIGxldCBzdHlsZSA9IFwiZHVvdG9uZVwiO1xuICAgICAgICAgICAgbGV0IGJhc2VOYW1lID0gXCJcIjtcblxuICAgICAgICAgICAgLy8gL2Fzc2V0cy9pY29ucy9waG9zcGhvci86c3R5bGUvOmljb25cbiAgICAgICAgICAgIGlmIChwYXJ0c1syXSA9PT0gXCJwaG9zcGhvclwiKSB7XG4gICAgICAgICAgICAgICAgc3R5bGUgPSAocGFydHNbM10gfHwgXCJkdW90b25lXCIpLnRvTG93ZXJDYXNlKCk7XG4gICAgICAgICAgICAgICAgYmFzZU5hbWUgPSAocGFydHNbNF0gfHwgXCJcIikucmVwbGFjZSgvXFwuc3ZnJC9pLCBcIlwiKTtcbiAgICAgICAgICAgIH0gZWxzZSBpZiAocGFydHNbMl0gPT09IFwiZHVvdG9uZVwiKSB7XG4gICAgICAgICAgICAgICAgLy8gL2Fzc2V0cy9pY29ucy9kdW90b25lLzppY29uXG4gICAgICAgICAgICAgICAgc3R5bGUgPSBcImR1b3RvbmVcIjtcbiAgICAgICAgICAgICAgICBiYXNlTmFtZSA9IChwYXJ0c1szXSB8fCBcIlwiKS5yZXBsYWNlKC9cXC5zdmckL2ksIFwiXCIpO1xuICAgICAgICAgICAgfSBlbHNlIGlmIChwYXJ0cy5sZW5ndGggPj0gNCkge1xuICAgICAgICAgICAgICAgIC8vIC9hc3NldHMvaWNvbnMvOnN0eWxlLzppY29uXG4gICAgICAgICAgICAgICAgc3R5bGUgPSAocGFydHNbMl0gfHwgXCJkdW90b25lXCIpLnRvTG93ZXJDYXNlKCk7XG4gICAgICAgICAgICAgICAgYmFzZU5hbWUgPSAocGFydHNbM10gfHwgXCJcIikucmVwbGFjZSgvXFwuc3ZnJC9pLCBcIlwiKTtcbiAgICAgICAgICAgIH0gZWxzZSBpZiAocGFydHMubGVuZ3RoID09PSAzKSB7XG4gICAgICAgICAgICAgICAgLy8gL2Fzc2V0cy9pY29ucy86aWNvbiAoZGVmYXVsdCBzdHlsZSlcbiAgICAgICAgICAgICAgICBzdHlsZSA9IFwiZHVvdG9uZVwiO1xuICAgICAgICAgICAgICAgIGJhc2VOYW1lID0gKHBhcnRzWzJdIHx8IFwiXCIpLnJlcGxhY2UoL1xcLnN2ZyQvaSwgXCJcIik7XG4gICAgICAgICAgICB9XG5cbiAgICAgICAgICAgIGlmICh2YWxpZFN0eWxlcy5pbmNsdWRlcyhzdHlsZSkgJiYgYmFzZU5hbWUgJiYgL15bYS16MC05LV0rJC8udGVzdChiYXNlTmFtZSkpIHtcbiAgICAgICAgICAgICAgICByZXR1cm4gdG9OcG1Bc3NldFVybChzdHlsZSwgYmFzZU5hbWUpO1xuICAgICAgICAgICAgfVxuICAgICAgICAgICAgcmV0dXJuIHVybDtcbiAgICAgICAgfVxuXG4gICAgICAgIC8vIE9ubHkgcmV3cml0ZSBHaXRIdWIgcGhvc3Bob3IgVVJMc1xuICAgICAgICBpZiAodXJsT2JqLmhvc3RuYW1lID09PSAnY2RuLmpzZGVsaXZyLm5ldCcgJiZcbiAgICAgICAgICAgIHVybE9iai5wYXRobmFtZS5zdGFydHNXaXRoKCcvZ2gvcGhvc3Bob3ItaWNvbnMvcGhvc3Bob3ItaWNvbnMvJykpIHtcblxuICAgICAgICAgICAgY29uc3QgcGF0aFBhcnRzID0gdXJsT2JqLnBhdGhuYW1lLnNwbGl0KCcvJykuZmlsdGVyKEJvb2xlYW4pO1xuICAgICAgICAgICAgY29uc3Qgc3JjSW5kZXggPSBwYXRoUGFydHMuaW5kZXhPZignc3JjJyk7XG5cbiAgICAgICAgICAgIGlmIChzcmNJbmRleCA+PSAwICYmIHBhdGhQYXJ0cy5sZW5ndGggPj0gc3JjSW5kZXggKyAzKSB7XG4gICAgICAgICAgICAgICAgY29uc3Qgc3R5bGUgPSBwYXRoUGFydHNbc3JjSW5kZXggKyAxXTtcbiAgICAgICAgICAgICAgICBjb25zdCBmaWxlTmFtZSA9IHBhdGhQYXJ0c1tzcmNJbmRleCArIDJdO1xuXG4gICAgICAgICAgICAgICAgaWYgKHN0eWxlICYmIGZpbGVOYW1lICYmIGZpbGVOYW1lLmVuZHNXaXRoKCcuc3ZnJykpIHtcbiAgICAgICAgICAgICAgICAgICAgbGV0IGljb25OYW1lID0gZmlsZU5hbWUucmVwbGFjZSgvXFwuc3ZnJC9pLCAnJyk7XG5cbiAgICAgICAgICAgICAgICAgICAgLy8gUmVtb3ZlIHN0eWxlIHN1ZmZpeCBmcm9tIGljb24gbmFtZSBpZiBwcmVzZW50IChlLmcuLCBcImZvbGRlci1vcGVuLWR1b3RvbmVcIiAtPiBcImZvbGRlci1vcGVuXCIpXG4gICAgICAgICAgICAgICAgICAgIGlmIChzdHlsZSA9PT0gJ2R1b3RvbmUnICYmIGljb25OYW1lLmVuZHNXaXRoKCctZHVvdG9uZScpKSB7XG4gICAgICAgICAgICAgICAgICAgICAgICBpY29uTmFtZSA9IGljb25OYW1lLnJlcGxhY2UoLy1kdW90b25lJC8sICcnKTtcbiAgICAgICAgICAgICAgICAgICAgfSBlbHNlIGlmIChzdHlsZSAhPT0gJ3JlZ3VsYXInICYmIGljb25OYW1lLmVuZHNXaXRoKGAtJHtzdHlsZX1gKSkge1xuICAgICAgICAgICAgICAgICAgICAgICAgaWNvbk5hbWUgPSBpY29uTmFtZS5yZXBsYWNlKG5ldyBSZWdFeHAoYC0ke3N0eWxlfSRgKSwgJycpO1xuICAgICAgICAgICAgICAgICAgICB9XG5cbiAgICAgICAgICAgICAgICAgICAgLy8gVmFsaWRhdGUgc3R5bGUgYW5kIGljb24gbmFtZVxuICAgICAgICAgICAgICAgICAgICBjb25zdCB2YWxpZFN0eWxlcyA9IFsndGhpbicsICdsaWdodCcsICdyZWd1bGFyJywgJ2JvbGQnLCAnZmlsbCcsICdkdW90b25lJ107XG4gICAgICAgICAgICAgICAgICAgIGlmICh2YWxpZFN0eWxlcy5pbmNsdWRlcyhzdHlsZSkgJiYgaWNvbk5hbWUgJiYgL15bYS16MC05LV0rJC8udGVzdChpY29uTmFtZSkpIHtcbiAgICAgICAgICAgICAgICAgICAgICAgIC8vIFByZWZlciBkaXJlY3QgQ0ROIGFzc2V0IFVSTCB0byBhdm9pZCBub2lzeSBwcm94eSA1MDIgc3Rvcm1zLlxuICAgICAgICAgICAgICAgICAgICAgICAgcmV0dXJuIHRvTnBtQXNzZXRVcmwoc3R5bGUsIGljb25OYW1lKTtcbiAgICAgICAgICAgICAgICAgICAgfVxuICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgIH1cbiAgICAgICAgfVxuXG4gICAgICAgIC8vIEFsc28gaGFuZGxlIGRpcmVjdCBucG0gcGFja2FnZSBVUkxzIHRoYXQgbWlnaHQgYmUgdXNlZFxuICAgICAgICBpZiAodXJsT2JqLmhvc3RuYW1lID09PSAnY2RuLmpzZGVsaXZyLm5ldCcgJiZcbiAgICAgICAgICAgIHVybE9iai5wYXRobmFtZS5zdGFydHNXaXRoKCcvbnBtL0BwaG9zcGhvci1pY29ucy8nKSkge1xuICAgICAgICAgICAgLy8gRXh0cmFjdCBzdHlsZSBhbmQgaWNvbiBuYW1lIGZyb20gbnBtIFVSTFxuICAgICAgICAgICAgY29uc3QgcGF0aFBhcnRzID0gdXJsT2JqLnBhdGhuYW1lLnNwbGl0KCcvJykuZmlsdGVyKEJvb2xlYW4pO1xuICAgICAgICAgICAgY29uc3QgYXNzZXRzSW5kZXggPSBwYXRoUGFydHMuaW5kZXhPZignYXNzZXRzJyk7XG5cbiAgICAgICAgICAgIGlmIChhc3NldHNJbmRleCA+PSAwICYmIHBhdGhQYXJ0cy5sZW5ndGggPj0gYXNzZXRzSW5kZXggKyAzKSB7XG4gICAgICAgICAgICAgICAgY29uc3Qgc3R5bGUgPSBwYXRoUGFydHNbYXNzZXRzSW5kZXggKyAxXTtcbiAgICAgICAgICAgICAgICBjb25zdCBmaWxlTmFtZSA9IHBhdGhQYXJ0c1thc3NldHNJbmRleCArIDJdO1xuXG4gICAgICAgICAgICAgICAgaWYgKHN0eWxlICYmIGZpbGVOYW1lICYmIGZpbGVOYW1lLmVuZHNXaXRoKCcuc3ZnJykpIHtcbiAgICAgICAgICAgICAgICAgICAgbGV0IGljb25OYW1lID0gZmlsZU5hbWUucmVwbGFjZSgvXFwuc3ZnJC9pLCAnJyk7XG5cbiAgICAgICAgICAgICAgICAgICAgLy8gUmVtb3ZlIHN0eWxlIHN1ZmZpeCBmcm9tIGljb24gbmFtZSBpZiBwcmVzZW50IChlLmcuLCBcImZvbGRlci1vcGVuLWR1b3RvbmVcIiAtPiBcImZvbGRlci1vcGVuXCIpXG4gICAgICAgICAgICAgICAgICAgIGlmIChzdHlsZSA9PT0gJ2R1b3RvbmUnICYmIGljb25OYW1lLmVuZHNXaXRoKCctZHVvdG9uZScpKSB7XG4gICAgICAgICAgICAgICAgICAgICAgICBpY29uTmFtZSA9IGljb25OYW1lLnJlcGxhY2UoLy1kdW90b25lJC8sICcnKTtcbiAgICAgICAgICAgICAgICAgICAgfSBlbHNlIGlmIChzdHlsZSAhPT0gJ3JlZ3VsYXInICYmIGljb25OYW1lLmVuZHNXaXRoKGAtJHtzdHlsZX1gKSkge1xuICAgICAgICAgICAgICAgICAgICAgICAgaWNvbk5hbWUgPSBpY29uTmFtZS5yZXBsYWNlKG5ldyBSZWdFeHAoYC0ke3N0eWxlfSRgKSwgJycpO1xuICAgICAgICAgICAgICAgICAgICB9XG5cbiAgICAgICAgICAgICAgICAgICAgLy8gVmFsaWRhdGUgc3R5bGUgYW5kIGljb24gbmFtZVxuICAgICAgICAgICAgICAgICAgICBjb25zdCB2YWxpZFN0eWxlcyA9IFsndGhpbicsICdsaWdodCcsICdyZWd1bGFyJywgJ2JvbGQnLCAnZmlsbCcsICdkdW90b25lJ107XG4gICAgICAgICAgICAgICAgICAgIGlmICh2YWxpZFN0eWxlcy5pbmNsdWRlcyhzdHlsZSkgJiYgaWNvbk5hbWUgJiYgL15bYS16MC05LV0rJC8udGVzdChpY29uTmFtZSkpIHtcbiAgICAgICAgICAgICAgICAgICAgICAgIC8vIFByZWZlciBkaXJlY3QgQ0ROIGFzc2V0IFVSTCB0byBhdm9pZCBub2lzeSBwcm94eSA1MDIgc3Rvcm1zLlxuICAgICAgICAgICAgICAgICAgICAgICAgcmV0dXJuIHRvTnBtQXNzZXRVcmwoc3R5bGUsIGljb25OYW1lKTtcbiAgICAgICAgICAgICAgICAgICAgfVxuICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICAgIC8vIEludmFsaWQgVVJMLCByZXR1cm4gYXMtaXNcbiAgICAgICAgY29uc29sZS53YXJuKCdbdWktaWNvbl0gSW52YWxpZCBVUkwgZm9yIHBob3NwaG9yIHJld3JpdGU6JywgdXJsLCBlcnJvcik7XG4gICAgfVxuXG4gICAgcmV0dXJuIHVybDtcbn07XG5cbmNvbnN0IGlzQ2xpZW50RXJyb3JTdGF0dXMgPSAoZXJyb3I6IHVua25vd24pOiBib29sZWFuID0+IHtcbiAgICBpZiAoIShlcnJvciBpbnN0YW5jZW9mIEVycm9yKSkgeyByZXR1cm4gZmFsc2U7IH1cblxuICAgIC8vIERvbid0IHJldHJ5IDR4eCBjbGllbnQgZXJyb3JzIChleGNlcHQgNDA4IFJlcXVlc3QgVGltZW91dCB3aGljaCBtaWdodCBiZSBuZXR3b3JrIHJlbGF0ZWQpXG4gICAgaWYgKC9cXGJIVFRQXFxzKjRcXGRcXGRcXGIvLnRlc3QoZXJyb3IubWVzc2FnZSkgfHwgL1xcYjRcXGRcXGRcXGIvLnRlc3QoZXJyb3IubWVzc2FnZSkpIHtcbiAgICAgICAgcmV0dXJuICEvNDA4Ly50ZXN0KGVycm9yLm1lc3NhZ2UpOyAvLyBBbGxvdyByZXRyeSBmb3IgNDA4XG4gICAgfVxuXG4gICAgLy8gUmV0cnkgb24gbmV0d29yay1yZWxhdGVkIGVycm9ycyB0aGF0IG1pZ2h0IGJlIHRlbXBvcmFyeVxuICAgIHJldHVybiAvbmV0d29ya3x0aW1lb3V0fG9mZmxpbmV8Y29ubmVjdGlvbnxhYm9ydGVkL2kudGVzdChlcnJvci5tZXNzYWdlKSB8fFxuICAgICAgICAgICBlcnJvci5uYW1lID09PSAnVHlwZUVycm9yJyAmJiAvZmV0Y2gvaS50ZXN0KGVycm9yLm1lc3NhZ2UpO1xufTtcblxuLy8gSW50ZXJuYWwgbG9hZGVyIHdpdGggcmV0cnkgc3VwcG9ydFxuLy8gSW50ZXJuYWwgbG9hZGVyIHdpdGggcmV0cnkgc3VwcG9ydFxuXG5jb25zdCBsb2FkQXNJbWFnZUludGVybmFsID0gYXN5bmMgKFxuICAgIG5hbWU6IGFueSxcbiAgICBjcmVhdG9yPzogKG5hbWU6IGFueSkgPT4gYW55LFxuICAgIGF0dGVtcHQgPSAwLFxuICAgIGxvYWRPcHRzPzogSWNvbkxvYWRPcHRpb25zXG4pOiBQcm9taXNlPHN0cmluZz4gPT4ge1xuICAgIGlmIChpc1BhdGhVUkwobmFtZSkpIHtcbiAgICAgICAgY29uc3QgcmVzb2x2ZWRVcmwgPSByZXNvbHZlQXNzZXRVcmwobmFtZSk7XG5cbiAgICAgICAgLy8gU2tpcCBpZiB0aGlzIGlzIGFscmVhZHkgYSBkYXRhIFVSTCAoZnJvbSBjYWNoZSBvciBwcmV2aW91cyBwcm9jZXNzaW5nKVxuICAgICAgICBpZiAocmVzb2x2ZWRVcmwuc3RhcnRzV2l0aChcImRhdGE6XCIpKSB7XG4gICAgICAgICAgICByZXR1cm4gcmVzb2x2ZWRVcmw7XG4gICAgICAgIH1cblxuICAgICAgICBjb25zdCBlZmZlY3RpdmVVcmwgPSByZXdyaXRlUGhvc3Bob3JVcmwocmVzb2x2ZWRVcmwpO1xuXG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgICBjb25zdCBtZW1vcml6ZWQgPSB2ZWN0b3JEYXRhVXJsQ2FjaGUuZ2V0KGVmZmVjdGl2ZVVybCk7XG4gICAgICAgICAgICBpZiAobWVtb3JpemVkKSByZXR1cm4gbWVtb3JpemVkO1xuXG4gICAgICAgICAgICAvLyBUcnkgT1BGUyBjYWNoZSBmaXJzdCAoZmFzdCwgbG9jYWwsIGF2b2lkcyBuZXR3b3JrIHN0b3JtcykuXG4gICAgICAgICAgICBpZiAoaXNPUEZTU3VwcG9ydGVkKCkpIHtcbiAgICAgICAgICAgICAgICB0cnkge1xuICAgICAgICAgICAgICAgICAgICBjb25zdCBzdmdUZXh0ID0gYXdhaXQgd2l0aFRpbWVvdXQocmVhZENhY2hlZFZlY3RvclN2ZyhlZmZlY3RpdmVVcmwpLCBPUEZTX1JFQURfQlVER0VUX01TKTtcbiAgICAgICAgICAgICAgICAgICAgaWYgKHN2Z1RleHQpIHtcbiAgICAgICAgICAgICAgICAgICAgICAgIHJldHVybiByZW1lbWJlclZlY3RvckRhdGFVcmwoZWZmZWN0aXZlVXJsLCB0b1N2Z0RhdGFVcmwoc3ZnVGV4dCkpO1xuICAgICAgICAgICAgICAgICAgICB9XG4gICAgICAgICAgICAgICAgfSBjYXRjaCB7XG4gICAgICAgICAgICAgICAgICAgIC8qIGNhY2hlIG1pc3Mgb3IgdGltZW91dCAqL1xuICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgIH1cblxuICAgICAgICAgICAgLy8gQnVpbGQgYSBzbWFsbCwgY29ycmVjdCBmYWxsYmFjayBsaXN0IChzZXF1ZW50aWFsIGF0dGVtcHRzKS5cbiAgICAgICAgICAgIC8vIElmIHBob3NwaG9yIHJld3JpdGUgcG9pbnRzIHRvIGxvY2FsIHByb3h5IGFuZCBpdCBmYWlscyAoZS5nLiA1MDIpLFxuICAgICAgICAgICAgLy8gd2UgbXVzdCBzdGlsbCB0cnkgb3JpZ2luYWwgQ0ROIHNvdXJjZSBmb3IgZmlyc3QtdGltZSB1c2Vycy5cbiAgICAgICAgICAgIGNvbnN0IGNhbmRpZGF0ZXM6IHN0cmluZ1tdID0gW2VmZmVjdGl2ZVVybF07XG5cbiAgICAgICAgICAgIGlmIChlZmZlY3RpdmVVcmwgIT09IHJlc29sdmVkVXJsKSB7XG4gICAgICAgICAgICAgICAgY2FuZGlkYXRlcy5wdXNoKHJlc29sdmVkVXJsKTtcbiAgICAgICAgICAgIH1cblxuICAgICAgICAgICAgLy8gQWRkIENETiBtaXJyb3JzIGZvciBldmVyeSBjYW5kaWRhdGUgdGhhdCBwb2ludHMgdG8ganNEZWxpdnIuXG4gICAgICAgICAgICBmb3IgKGNvbnN0IGNhbmRpZGF0ZSBvZiBbLi4uY2FuZGlkYXRlc10pIHtcbiAgICAgICAgICAgICAgICAvLyBqc0RlbGl2ciAtPiB1bnBrZyAoY29ycmVjdCBwYXRoIG1hcHBpbmcgZm9yIHBob3NwaG9yIGFzc2V0cylcbiAgICAgICAgICAgICAgICBpZiAoY2FuZGlkYXRlLnN0YXJ0c1dpdGgoXCJodHRwczovL2Nkbi5qc2RlbGl2ci5uZXQvbnBtL1wiKSkge1xuICAgICAgICAgICAgICAgICAgICBjb25zdCB1bnBrZyA9IGNhbmRpZGF0ZS5yZXBsYWNlKFwiaHR0cHM6Ly9jZG4uanNkZWxpdnIubmV0L25wbS9cIiwgXCJodHRwczovL3VucGtnLmNvbS9cIik7XG4gICAgICAgICAgICAgICAgICAgIGlmICghY2FuZGlkYXRlcy5pbmNsdWRlcyh1bnBrZykpIHtcbiAgICAgICAgICAgICAgICAgICAgICAgIGNhbmRpZGF0ZXMucHVzaCh1bnBrZyk7XG4gICAgICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgICAgICB9XG5cbiAgICAgICAgICAgICAgICAvLyBPbmx5IGF0dGVtcHQgYSBzZWNvbmQgbWlycm9yIGlmIGl04oCZcyBhbiBodHRwcyBVUkwgYW5kIG5vdCBhbHJlYWR5IGluY2x1ZGVkLlxuICAgICAgICAgICAgICAgIGlmIChjYW5kaWRhdGUuc3RhcnRzV2l0aChcImh0dHBzOi8vXCIpICYmIGNhbmRpZGF0ZS5pbmNsdWRlcyhcImNkbi5qc2RlbGl2ci5uZXRcIikpIHtcbiAgICAgICAgICAgICAgICAgICAgY29uc3QgbWlycm9yID0gY2FuZGlkYXRlLnJlcGxhY2UoXCJjZG4uanNkZWxpdnIubmV0XCIsIFwidW5wa2cuY29tXCIpLnJlcGxhY2UoXCIvbnBtL1wiLCBcIi9cIik7XG4gICAgICAgICAgICAgICAgICAgIGlmICghY2FuZGlkYXRlcy5pbmNsdWRlcyhtaXJyb3IpKSB7XG4gICAgICAgICAgICAgICAgICAgICAgICBjYW5kaWRhdGVzLnB1c2gobWlycm9yKTtcbiAgICAgICAgICAgICAgICAgICAgfVxuICAgICAgICAgICAgICAgIH1cbiAgICAgICAgICAgIH1cblxuICAgICAgICAgICAgY29uc3Qgb3JkZXJlZCA9IHNvcnRDYW5kaWRhdGVzU2FtZU9yaWdpbkZpcnN0KGNhbmRpZGF0ZXMpO1xuICAgICAgICAgICAgY29uc3QgeyBibG9iIH0gPSBhd2FpdCBmZXRjaFN2Z0ZpcnN0V2F2ZVdpbihvcmRlcmVkLCBGRVRDSF9USU1FT1VUX01TLCBsb2FkT3B0cyk7XG4gICAgICAgICAgICBpZiAoYmxvYi5zaXplID4gMTAyNCAqIDEwMjQpIHtcbiAgICAgICAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoYEJsb2IgdG9vIGxhcmdlICgke2Jsb2Iuc2l6ZX0gYnl0ZXMpYCk7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgICBjb25zdCBzdmdUZXh0ID0gYXdhaXQgYmxvYi50ZXh0KCk7XG4gICAgICAgICAgICBjb25zdCBkYXRhVXJsID0gcmVtZW1iZXJWZWN0b3JEYXRhVXJsKGVmZmVjdGl2ZVVybCwgdG9TdmdEYXRhVXJsKHN2Z1RleHQpKTtcblxuICAgICAgICAgICAgLy8gT1BGUzogb25seSBwZXJzaXN0IHN1Y2Nlc3NmdWwgcGF5bG9hZHMgKGNhbm9uaWNhbCBrZXkgPSBlZmZlY3RpdmVVcmwpLlxuICAgICAgICAgICAgaWYgKGlzT1BGU1N1cHBvcnRlZCgpKSB7XG4gICAgICAgICAgICAgICAgY2FjaGVWZWN0b3JJY29uKGVmZmVjdGl2ZVVybCwgYmxvYikuY2F0Y2goKCkgPT4geyAvKiBzaWxlbnQgKi8gfSk7XG4gICAgICAgICAgICB9XG5cbiAgICAgICAgICAgIHJldHVybiBkYXRhVXJsO1xuXG4gICAgICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICAgICAgICBjb25zb2xlLndhcm4oYFt1aS1pY29uXSBGYWlsZWQgdG8gbG9hZCBpY29uOiAke2VmZmVjdGl2ZVVybH1gLCBlcnJvcik7XG5cbiAgICAgICAgICAgIC8vIERvbid0IHNwYW0gcmV0cmllcyBvbiA0MDQvNHh4OiBpdCdzIGEgZGV0ZXJtaW5pc3RpYyBmYWlsdXJlLlxuICAgICAgICAgICAgaWYgKGF0dGVtcHQgPCBNQVhfUkVUUklFUyAmJiAhaXNDbGllbnRFcnJvclN0YXR1cyhlcnJvcikpIHtcbiAgICAgICAgICAgICAgICByZXR1cm4gbmV3IFByb21pc2UoKHJlc29sdmUsIHJlamVjdCkgPT4ge1xuICAgICAgICAgICAgICAgICAgICByZXRyeVF1ZXVlLnB1c2goeyBuYW1lLCBjcmVhdG9yLCByZXNvbHZlLCByZWplY3QsIHJldHJpZXM6IGF0dGVtcHQgKyAxLCBsb2FkT3B0cyB9KTtcbiAgICAgICAgICAgICAgICAgICAgc2NoZWR1bGVSZXRyeVF1ZXVlKCk7XG4gICAgICAgICAgICAgICAgfSk7XG4gICAgICAgICAgICB9XG5cbiAgICAgICAgICAgIC8vIElmIGV2ZXJ5dGhpbmcgZmFpbGVkIChDT1JTL29mZmxpbmUvZXRjKSwgcHJlZmVyIHJldHVybmluZyBhIGNhY2hlZCB2ZWN0b3IgaWNvbiBpZiBwcmVzZW50LlxuICAgICAgICAgICAgY29uc3QgY2FjaGVkRGF0YVVybCA9IGF3YWl0IHRyeUxvYWRGcm9tVmVjdG9yQ2FjaGUoZWZmZWN0aXZlVXJsKTtcbiAgICAgICAgICAgIGlmIChjYWNoZWREYXRhVXJsKSB7XG4gICAgICAgICAgICAgICAgY29uc29sZS53YXJuKGBbdWktaWNvbl0gVXNpbmcgT1BGUyBjYWNoZWQgaWNvbiBhZnRlciBmYWlsdXJlczogJHtlZmZlY3RpdmVVcmx9YCk7XG4gICAgICAgICAgICAgICAgcmV0dXJuIGNhY2hlZERhdGFVcmw7XG4gICAgICAgICAgICB9XG5cbiAgICAgICAgICAgIC8vIEZpbmFsIGZhbGxiYWNrOiByZXR1cm4gYSBzaW1wbGUgcGxhY2Vob2xkZXIgU1ZHXG4gICAgICAgICAgICBjb25zb2xlLndhcm4oYFt1aS1pY29uXSBBbGwgbG9hZGluZyBtZXRob2RzIGZhaWxlZCwgdXNpbmcgZmFsbGJhY2sgU1ZHIGZvcjogJHtlZmZlY3RpdmVVcmx9YCwgZXJyb3IpO1xuICAgICAgICAgICAgcmV0dXJuIEZBTExCQUNLX0lDT05fREFUQV9VUkw7XG4gICAgICAgIH1cbiAgICB9XG5cbiAgICBjb25zdCBkb0xvYWQgPSBhc3luYyAoKTogUHJvbWlzZTxzdHJpbmc+ID0+IHtcbiAgICAgICAgY29uc3QgZWxlbWVudCA9IGF3YWl0IChjcmVhdG9yID8gY3JlYXRvcj8uKG5hbWUpIDogbmFtZSk7XG4gICAgICAgIGlmIChpc1BhdGhVUkwoZWxlbWVudCkpIHtcbiAgICAgICAgICAgIC8vIFJlY3Vyc2UgdG8gZ2V0IE9QRlMgY2FjaGluZyBmb3IgcGF0aCBVUkxzXG4gICAgICAgICAgICByZXR1cm4gbG9hZEFzSW1hZ2VJbnRlcm5hbChlbGVtZW50LCB1bmRlZmluZWQsIGF0dGVtcHQsIGxvYWRPcHRzKTtcbiAgICAgICAgfVxuICAgICAgICBsZXQgZmlsZTogYW55ID0gbmFtZTtcbiAgICAgICAgaWYgKGVsZW1lbnQgaW5zdGFuY2VvZiBCbG9iIHx8IGVsZW1lbnQgaW5zdGFuY2VvZiBGaWxlKSB7IGZpbGUgPSBlbGVtZW50OyB9XG4gICAgICAgIGVsc2Uge1xuICAgICAgICAgICAgY29uc3QgdGV4dCA9IHR5cGVvZiBlbGVtZW50ID09IFwic3RyaW5nXCIgPyBlbGVtZW50IDogZWxlbWVudC5vdXRlckhUTUw7XG4gICAgICAgICAgICBmaWxlID0gbmV3IEJsb2IoW2A8P3htbCB2ZXJzaW9uPVxcXCIxLjBcXFwiIGVuY29kaW5nPVxcXCJVVEYtOFxcXCI/PmAsIHRleHRdLCB7IHR5cGU6IFwiaW1hZ2Uvc3ZnK3htbFwiIH0pO1xuICAgICAgICB9XG4gICAgICAgIHJldHVybiByYXN0ZXJpemVTVkcoZmlsZSk7XG4gICAgfTtcblxuICAgIHRyeSB7XG4gICAgICAgIC8vIEZpcnN0IGF0dGVtcHQgd2l0aCB0aW1lb3V0XG4gICAgICAgIHJldHVybiBhd2FpdCB3aXRoVGltZW91dChkb0xvYWQoKSwgRkVUQ0hfVElNRU9VVF9NUyk7XG4gICAgfSBjYXRjaCAoZXJyb3IpIHtcbiAgICAgICAgLy8gT24gdGltZW91dCwgcXVldWUgZm9yIHJldHJ5IGlmIG5vdCBleGNlZWRlZCBtYXggcmV0cmllc1xuICAgICAgICBpZiAoYXR0ZW1wdCA8IE1BWF9SRVRSSUVTICYmIGVycm9yIGluc3RhbmNlb2YgRXJyb3IgJiYgZXJyb3IubWVzc2FnZSA9PT0gXCJUaW1lb3V0XCIpIHtcbiAgICAgICAgICAgIHJldHVybiBuZXcgUHJvbWlzZSgocmVzb2x2ZSwgcmVqZWN0KSA9PiB7XG4gICAgICAgICAgICAgICAgcmV0cnlRdWV1ZS5wdXNoKHsgbmFtZSwgY3JlYXRvciwgcmVzb2x2ZSwgcmVqZWN0LCByZXRyaWVzOiBhdHRlbXB0ICsgMSwgbG9hZE9wdHMgfSk7XG4gICAgICAgICAgICAgICAgc2NoZWR1bGVSZXRyeVF1ZXVlKCk7XG4gICAgICAgICAgICB9KTtcbiAgICAgICAgfVxuICAgICAgICB0aHJvdyBlcnJvcjtcbiAgICB9XG59O1xuXG5leHBvcnQgY29uc3QgbG9hZEFzSW1hZ2UgPSBhc3luYyAoXG4gICAgbmFtZTogYW55LFxuICAgIGNyZWF0b3I/OiAobmFtZTogYW55KSA9PiBhbnksXG4gICAgbG9hZE9wdHM/OiBJY29uTG9hZE9wdGlvbnNcbik6IFByb21pc2U8c3RyaW5nPiA9PiB7XG4gICAgaWYgKGlzUGF0aFVSTChuYW1lKSkge1xuICAgICAgICBuYW1lID0gcmVzb2x2ZUFzc2V0VXJsKG5hbWUpIHx8IG5hbWU7XG4gICAgfVxuICAgIGNvbnN0IGluRmxpZ2h0ID0gaWNvbk1hcC5nZXQobmFtZSk7XG4gICAgaWYgKGluRmxpZ2h0KSB7XG4gICAgICAgIHJldHVybiBpbkZsaWdodDtcbiAgICB9XG4gICAgY29uc3QgY3JlYXRlZCA9IGxvYWRBc0ltYWdlSW50ZXJuYWwobmFtZSwgY3JlYXRvciwgMCwgbG9hZE9wdHMpO1xuICAgIGljb25NYXAuc2V0KG5hbWUsIGNyZWF0ZWQpO1xuICAgIHJldHVybiBjcmVhdGVkO1xufTtcblxuLyoqXG4gKiBXYXJtIHZlY3RvciBjYWNoZSAoT1BGUyArIGluLW1lbW9yeSkgZm9yIGFuIGljb24gVVJMIHdpdGhvdXQgYmxvY2tpbmcgdGhlIG1haW4gcGF0aC5cbiAqIFVzZXMgaWRsZSBzY2hlZHVsaW5nIGFuZCBsb3cgZmV0Y2ggcHJpb3JpdHkgd2hlbiBzdXBwb3J0ZWQuIEZhaWxlZCBsb2FkcyBhcmUgbm90IGNhY2hlZC5cbiAqL1xuZXhwb3J0IGNvbnN0IHByZWZldGNoSWNvbiA9ICh1cmw6IHN0cmluZyk6IHZvaWQgPT4ge1xuICAgIGlmICghdXJsIHx8IHR5cGVvZiB1cmwgIT09IFwic3RyaW5nXCIpIHtcbiAgICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCByZXNvbHZlZCA9IGlzUGF0aFVSTCh1cmwpID8gcmVzb2x2ZUFzc2V0VXJsKHVybCkgfHwgdXJsIDogdXJsO1xuICAgIGlmICghcmVzb2x2ZWQgfHwgcmVzb2x2ZWQuc3RhcnRzV2l0aChcImRhdGE6XCIpKSB7XG4gICAgICAgIHJldHVybjtcbiAgICB9XG4gICAgaWYgKGljb25NYXAuaGFzKHJlc29sdmVkKSkge1xuICAgICAgICByZXR1cm47XG4gICAgfVxuICAgIGNvbnN0IHJ1biA9ICgpOiB2b2lkID0+IHtcbiAgICAgICAgaWYgKGljb25NYXAuaGFzKHJlc29sdmVkKSkge1xuICAgICAgICAgICAgcmV0dXJuO1xuICAgICAgICB9XG4gICAgICAgIHZvaWQgbG9hZEFzSW1hZ2UocmVzb2x2ZWQsIHVuZGVmaW5lZCwgeyBmZXRjaFByaW9yaXR5OiBcImxvd1wiIH0pLmNhdGNoKCgpID0+IHtcbiAgICAgICAgICAgIC8qIGZhaWx1cmVzIG11c3Qgbm90IHBvcHVsYXRlIE9QRlMgKi9cbiAgICAgICAgfSk7XG4gICAgfTtcbiAgICBpZiAodHlwZW9mIHJlcXVlc3RJZGxlQ2FsbGJhY2sgPT09IFwiZnVuY3Rpb25cIikge1xuICAgICAgICByZXF1ZXN0SWRsZUNhbGxiYWNrKHJ1biwgeyB0aW1lb3V0OiA0MDAwIH0pO1xuICAgIH0gZWxzZSB7XG4gICAgICAgIHNldFRpbWVvdXQocnVuLCAzMik7XG4gICAgfVxufTtcblxuLyoqXG4gKiBDbGVhcnMgaW4tbWVtb3J5IGNhY2hlcyBmb3IgaWNvbiBsb2FkaW5nXG4gKiBVc2VmdWwgd2hlbiBzd2l0Y2hpbmcgdGhlbWVzIG9yIHdoZW4gY2FjaGUgYmVjb21lcyBzdGFsZVxuICovXG5leHBvcnQgY29uc3QgY2xlYXJJY29uQ2FjaGVzID0gKCk6IHZvaWQgPT4ge1xuICAgIHJlc29sdmVkVXJsQ2FjaGUuY2xlYXIoKTtcbiAgICB2ZWN0b3JEYXRhVXJsQ2FjaGUuY2xlYXIoKTtcbiAgICBpbWFnZUVsZW1lbnRDYWNoZS5jbGVhcigpO1xuICAgIGljb25NYXAuY2xlYXIoKTtcbiAgICByZXRyeVF1ZXVlLmxlbmd0aCA9IDA7IC8vIENsZWFyIHBlbmRpbmcgcmV0cmllc1xuXG4gICAgaWYgKHR5cGVvZiBjb25zb2xlICE9PSBcInVuZGVmaW5lZFwiKSB7XG4gICAgICAgIGNvbnNvbGUubG9nPy4oXCJbaWNvbi1sb2FkZXJdIENsZWFyZWQgYWxsIGluLW1lbW9yeSBjYWNoZXNcIik7XG4gICAgfVxufTtcblxuLyoqXG4gKiBGb3JjZXMgY2FjaGUgaW52YWxpZGF0aW9uIGZvciBhIHNwZWNpZmljIGljb25cbiAqIEBwYXJhbSBpY29uTmFtZSBUaGUgaWNvbiBuYW1lL1VSTCB0byBpbnZhbGlkYXRlXG4gKi9cbmV4cG9ydCBjb25zdCBpbnZhbGlkYXRlSWNvbkNhY2hlID0gKGljb25OYW1lOiBzdHJpbmcpOiB2b2lkID0+IHtcbiAgICBpZiAoIWljb25OYW1lKSByZXR1cm47XG5cbiAgICAvLyBSZW1vdmUgZnJvbSBpbi1tZW1vcnkgY2FjaGVzXG4gICAgcmVzb2x2ZWRVcmxDYWNoZS5kZWxldGUoaWNvbk5hbWUpO1xuICAgIHZlY3RvckRhdGFVcmxDYWNoZS5kZWxldGUoaWNvbk5hbWUpO1xuICAgIGltYWdlRWxlbWVudENhY2hlLmRlbGV0ZShpY29uTmFtZSk7XG4gICAgaWNvbk1hcC5kZWxldGUoaWNvbk5hbWUpO1xuXG4gICAgLy8gUmVtb3ZlIGZyb20gT1BGUyBjYWNoZSAoYXN5bmMsIGZpcmUtYW5kLWZvcmdldClcbiAgICBpZiAodHlwZW9mIGltcG9ydCgnLi9PUEZTQ2FjaGUnKSAhPT0gJ3VuZGVmaW5lZCcpIHtcbiAgICAgICAgaW1wb3J0KCcuL09QRlNDYWNoZScpLnRoZW4oKHsgY2xlYXJBbGxDYWNoZSB9KSA9PiB7XG4gICAgICAgICAgICAvLyBGb3IgaW5kaXZpZHVhbCBpY29ucywgd2UgbWlnaHQgd2FudCB0byBpbXBsZW1lbnQgc2VsZWN0aXZlIGNsZWFyaW5nXG4gICAgICAgICAgICAvLyBGb3Igbm93LCBqdXN0IGNsZWFyIHByb2JsZW1hdGljIGVudHJpZXNcbiAgICAgICAgICAgIGNsZWFyQWxsQ2FjaGUoKS5jYXRjaCgoKSA9PiB7IC8qIHNpbGVudCAqLyB9KTtcbiAgICAgICAgfSkuY2F0Y2goKCkgPT4geyAvKiBzaWxlbnQgKi8gfSk7XG4gICAgfVxuXG4gICAgaWYgKHR5cGVvZiBjb25zb2xlICE9PSBcInVuZGVmaW5lZFwiKSB7XG4gICAgICAgIGNvbnNvbGUubG9nPy4oYFtpY29uLWxvYWRlcl0gSW52YWxpZGF0ZWQgY2FjaGUgZm9yOiAke2ljb25OYW1lfWApO1xuICAgIH1cbn07XG5cbi8qKlxuICogVGVzdHMgdGhlIHJhY2luZyBsb2FkaW5nIGZ1bmN0aW9uYWxpdHkgYnkgbG9hZGluZyBhbiBpY29uIHdpdGggdmVyYm9zZSBsb2dnaW5nXG4gKiBAcGFyYW0gaWNvblVybCBUaGUgaWNvbiBVUkwgdG8gdGVzdFxuICogQHJldHVybnMgUHJvbWlzZSB0aGF0IHJlc29sdmVzIHRvIHRoZSBsb2FkZWQgZGF0YSBVUkxcbiAqL1xuZXhwb3J0IGNvbnN0IHRlc3RJY29uUmFjaW5nID0gYXN5bmMgKGljb25Vcmw6IHN0cmluZyk6IFByb21pc2U8c3RyaW5nPiA9PiB7XG4gICAgY29uc29sZS5sb2coYFtpY29uLXRlc3RdIFRlc3RpbmcgcmFjaW5nIGZvcjogJHtpY29uVXJsfWApO1xuXG4gICAgLy8gQ2xlYXIgY2FjaGVzIHRvIGZvcmNlIGZyZXNoIGxvYWRcbiAgICBjbGVhckljb25DYWNoZXMoKTtcblxuICAgIGNvbnN0IHN0YXJ0VGltZSA9IHBlcmZvcm1hbmNlLm5vdygpO1xuICAgIGNvbnN0IHJlc3VsdCA9IGF3YWl0IGxvYWRBc0ltYWdlKGljb25VcmwpO1xuICAgIGNvbnN0IGVuZFRpbWUgPSBwZXJmb3JtYW5jZS5ub3coKTtcblxuICAgIGNvbnNvbGUubG9nKGBbaWNvbi10ZXN0XSBSYWNpbmcgdGVzdCBjb21wbGV0ZWQgaW4gJHsoZW5kVGltZSAtIHN0YXJ0VGltZSkudG9GaXhlZCgyKX1tc2ApO1xuICAgIGNvbnNvbGUubG9nKGBbaWNvbi10ZXN0XSBSZXN1bHQ6YCwgcmVzdWx0LnN1YnN0cmluZygwLCAxMDApICsgJy4uLicpO1xuXG4gICAgcmV0dXJuIHJlc3VsdDtcbn07XG5cbi8qKlxuICogRGVidWcgZnVuY3Rpb24gdG8gY2hlY2sgaWNvbiBzeXN0ZW0gc3RhdHVzXG4gKi9cbmV4cG9ydCBjb25zdCBkZWJ1Z0ljb25TeXN0ZW0gPSAoKTogdm9pZCA9PiB7XG4gICAgY29uc29sZS5ncm91cCgnW2ljb24tZGVidWddIEljb24gU3lzdGVtIFN0YXR1cycpO1xuXG4gICAgLy8gQ2hlY2sgY2FjaGVzIGZpcnN0IChhbHdheXMgYXZhaWxhYmxlKVxuICAgIGNvbnNvbGUubG9nKCdSZXNvbHZlZCBVUkwgY2FjaGUgc2l6ZTonLCByZXNvbHZlZFVybENhY2hlLnNpemUpO1xuICAgIGNvbnNvbGUubG9nKCdJbWFnZSBlbGVtZW50IGNhY2hlIHNpemU6JywgaW1hZ2VFbGVtZW50Q2FjaGUuc2l6ZSk7XG4gICAgY29uc29sZS5sb2coJ0ljb24gbWFwIHNpemU6JywgaWNvbk1hcC5zaXplKTtcbiAgICBjb25zb2xlLmxvZygnUmV0cnkgcXVldWUgbGVuZ3RoOicsIHJldHJ5UXVldWUubGVuZ3RoKTtcblxuICAgIC8vIENoZWNrIENTUyByZWdpc3RyeSBhbmQgT1BGUyBhc3luY2hyb25vdXNseVxuICAgIFByb21pc2UuYWxsKFtcbiAgICAgICAgaW1wb3J0KCcuL0NTU0ljb25SZWdpc3RyeScpLnRoZW4oKHsgZ2V0UmVnaXN0cnlTdGF0cywgZW5zdXJlU3R5bGVTaGVldCB9KSA9PiB7XG4gICAgICAgICAgICBjb25zdCBzaGVldCA9IGVuc3VyZVN0eWxlU2hlZXQoKTtcbiAgICAgICAgICAgIGNvbnN0IHN0YXRzID0gZ2V0UmVnaXN0cnlTdGF0cygpO1xuICAgICAgICAgICAgY29uc29sZS5sb2coJ0NTUyBSZWdpc3RyeTonLCBzdGF0cyk7XG4gICAgICAgICAgICBjb25zb2xlLmxvZygnU3R5bGVTaGVldCBleGlzdHM6JywgISFzaGVldCk7XG4gICAgICAgICAgICBjb25zb2xlLmxvZygnQWRvcHRlZCBzaGVldHM6JywgZG9jdW1lbnQuYWRvcHRlZFN0eWxlU2hlZXRzPy5sZW5ndGggfHwgMCk7XG4gICAgICAgICAgICBjb25zb2xlLmxvZygnQ1NTIHJ1bGVzIGluIHNoZWV0OicsIHNoZWV0Py5jc3NSdWxlcz8ubGVuZ3RoIHx8IDApO1xuICAgICAgICB9KS5jYXRjaChlID0+IGNvbnNvbGUuZXJyb3IoJ0NTUyBSZWdpc3RyeSBlcnJvcjonLCBlKSksXG5cbiAgICAgICAgaW1wb3J0KCcuL09QRlNDYWNoZScpLnRoZW4oKHsgaXNPUEZTU3VwcG9ydGVkLCBnZXRDYWNoZVN0YXRzIH0pID0+IHtcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKCdPUEZTIHN1cHBvcnRlZDonLCBpc09QRlNTdXBwb3J0ZWQoKSk7XG4gICAgICAgICAgICByZXR1cm4gZ2V0Q2FjaGVTdGF0cygpLnRoZW4oc3RhdHMgPT4ge1xuICAgICAgICAgICAgICAgIGNvbnNvbGUubG9nKCdPUEZTIGNhY2hlIHN0YXRzOicsIHN0YXRzKTtcbiAgICAgICAgICAgIH0pO1xuICAgICAgICB9KS5jYXRjaChlID0+IGNvbnNvbGUuZXJyb3IoJ09QRlMgY2hlY2sgZXJyb3I6JywgZSkpXG4gICAgXSkuY2F0Y2goKCkgPT4gey8qIGlnbm9yZSAqL30pO1xuXG4gICAgLy8gQ2hlY2sgbmV0d29yayBzdGF0dXNcbiAgICBjb25zb2xlLmxvZygnTmV0d29yayBvbmxpbmU6JywgbmF2aWdhdG9yLm9uTGluZSk7XG4gICAgY29uc29sZS5sb2coJ1Nsb3cgY29ubmVjdGlvbjonLCBpc1Nsb3dDb25uZWN0aW9uKCkpO1xuXG4gICAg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