import { ensureAdoptedSheetContent, loadAsAdopted, loadInlineStyle } from "@fest-lib/style-lib";
import { FALLBACK_ICON_DATA_URL } from "./fallback-icon-data-url";
import {
    ensureMaskValue,
    loadAsImage,
    prefetchIcon,
    MIN_RASTER_SIZE,
    quantizeToBucket,
    camelToKebab,
    PHOSPHOR_CORE_NPM_VERSION,
    resolvePhosphorIconFileBase,
    registerIconRule,
    hasIconRule,
    isPhosphorIconName,
    isPathURL,
    toCssImageUrl,
    type DevicePixelSize,
} from "./Loader";
import { PHOSPHOR_DUOTONE_STATIC } from "./generated/phosphor-duotone-known";

// @ts-ignore – Vite inline import
import styles from "./Phosphor.scss?inline";

let phosphorHostSheet: CSSStyleSheet | null | undefined;

/**
 * WHY: Phosphor host CSS is ~1.4 MB. Cloning it into every icon shadow root
 * (hundreds in long Explorer lists) blocked the WebView for seconds. Share one
 * constructable sheet via adoptedStyleSheets and keep inline only as fallback.
 */
const getPhosphorHostSheet = (): CSSStyleSheet | null => {
    if (phosphorHostSheet !== undefined) return phosphorHostSheet;
    phosphorHostSheet = null;
    try {
        const sheet = loadAsAdopted(styles, "") as CSSStyleSheet | null;
        if (sheet && typeof sheet.replaceSync === "function") {
            ensureAdoptedSheetContent(sheet, styles);
            try {
                if (sheet.cssRules?.length) phosphorHostSheet = sheet;
            } catch {
                /* treat as unavailable */
            }
        }
    } catch {
        phosphorHostSheet = null;
    }
    return phosphorHostSheet;
};

const attachPhosphorHostStyle = (root: ShadowRoot | null | undefined): void => {
    if (!root) return;
    const sheet = getPhosphorHostSheet();
    if (sheet) {
        const host = root as ShadowRoot & { adoptedStyleSheets?: CSSStyleSheet[] };
        try {
            const current = Array.from(host.adoptedStyleSheets || []);
            if (!current.includes(sheet)) {
                host.adoptedStyleSheets = [...current, sheet];
            }
            root.querySelector("style[data-ui-phosphor-icon]")?.remove();
            return;
        } catch {
            /* fall through to inline style */
        }
    }
    if (root.querySelector("style[data-ui-phosphor-icon]")) return;
    const node = loadInlineStyle(styles, root, "") as HTMLStyleElement | null;
    node?.setAttribute?.("data-ui-phosphor-icon", "true");
};

//
/** CSS `data-icon-bitmap-mode` values (glyph is Phosphor name — no bitmap). */
type BitmapPresentationMode = "colored" | "masked" | "masked-inverse";

const normalizeBitmapPresentationMode = (raw: unknown): BitmapPresentationMode | "" => {
    const v = String(raw || "").trim().toLowerCase();
    if (v === "colored" || v === "color") return "colored";
    if (v === "masked") return "masked";
    if (v === "masked-inverse" || v === "mask-invert" || v === "invert") return "masked-inverse";
    return "";
};

/** Pick CSS bitmap pipeline: full-color PNG vs luminance mask (+ optional invert). */
const detectBitmapPresentationMode = (url: string): Promise<BitmapPresentationMode> => {
    if (typeof document === "undefined") return Promise.resolve("colored");

    return new Promise((resolve) => {
        const img = new Image();
        img.decoding = "async";
        if (/^https?:/i.test(url)) img.crossOrigin = "anonymous";
        img.onload = () => {
            try {
                const sample = 32;
                const canvas = document.createElement("canvas");
                canvas.width = sample;
                canvas.height = sample;
                const ctx =
                    canvas.getContext("2d", { willReadFrequently: true }) ||
                    canvas.getContext("2d");
                if (!ctx) {
                    resolve("colored");
                    return;
                }
                ctx.clearRect(0, 0, sample, sample);
                ctx.drawImage(img, 0, 0, sample, sample);
                const pixels = ctx.getImageData(0, 0, sample, sample).data;

                let opaque = 0;
                let white = 0;
                let dark = 0;
                let chroma = 0;
                let monochrome = 0;
                for (let i = 0; i < pixels.length; i += 4) {
                    const alpha = pixels[i + 3];
                    if (alpha < 96) continue;
                    opaque++;
                    const r = pixels[i];
                    const g = pixels[i + 1];
                    const b = pixels[i + 2];
                    const lum = (0.2126*r + 0.7152*g + 0.0722*b);
                    const spread = Math.max(r, g, b) - Math.min(r, g, b);
                    if (spread <= 40) {
                        if (lum >= 80) {
                            white++;
                            monochrome++;
                        } else {
                            dark++;
                            monochrome++;
                        }
                    } else {
                        chroma++;
                    }
                }

                if (opaque < 8) {
                    resolve("masked-inverse");
                    return;
                }

                const whiteRatio = monochrome > 0 ? white / monochrome : 0;
                const darkRatio = monochrome > 0 ? dark / monochrome : 0;
                const chromaRatio = chroma / opaque;

                /* Light-majority glyph / plate — invert so it reads on a dark tile. */
                if (whiteRatio > 0.3) {
                    resolve("masked-inverse");
                    return;
                }

                /* Saturated / mixed app art — keep original colors. */
                if (chromaRatio > 0.4 || darkRatio > 0.2) {
                    resolve("colored");
                    return;
                }

                resolve("masked");
            } catch {
                resolve("colored");
            }
        };
        img.onerror = () => resolve("colored");
        img.src = url;
    });
};

const iconUrlMetaForLog = (value: unknown): Record<string, unknown> => {
    if (typeof value !== "string") {
        return { kind: typeof value, valid: false };
    }

    const isDataUrl = value.startsWith("data:");
    const mimeMatch = isDataUrl ? /^data:([^;,]+)[;,]/.exec(value) : null;
    return {
        valid: true,
        type: isDataUrl ? "data-url" : "url",
        mimeType: mimeMatch?.[1] || undefined,
        length: value.length
    };
};

const HTMLElementBase = ((globalThis as unknown as { HTMLElement?: typeof HTMLElement }).HTMLElement ?? class { }) as typeof HTMLElement;

// @ts-ignore
export class UIPhosphorIcon extends HTMLElementBase {
    static get observedAttributes() {
        return ["icon", "icon-style", "icon-source", "icon-padding", "size", "width", "icon-base", "resource"];
    }

    #options: { padding?: number | string; icon?: string; iconStyle?: string } = {
        padding: 0,
        icon: "",
        iconStyle: "duotone",
    };
    #resizeObserver?: ResizeObserver;
    #devicePixelSize: DevicePixelSize = {
        inline: MIN_RASTER_SIZE,
        block: MIN_RASTER_SIZE,
    };
    #queuedMaskUpdate: Promise<void> | null = null;
    #currentIconUrl = "";
    #maskKeyBase = "";
    #maskRef = { value: "" };
    #styleAttached = false;
    #pendingIconName: string | null = null;
    #resourceImageUrl = "";
    #bitmapAnalyzeGen = 0;
    #intersectionObserver?: IntersectionObserver;
    #isIntersecting = false;
    #intersectionStateKnown = false;

    constructor(
        options: Partial<{ icon: string; iconStyle: string; padding: number | string }> = {},
    ) {
        super();
        Object.assign(this.#options, options);

        if (typeof options.icon === "string" && options.icon.length > 0) {
            this.setAttribute("icon", options.icon);
        }

        if (typeof options.iconStyle === "string" && options.iconStyle.length > 0) {
            this.setAttribute("icon-style", options.iconStyle.toLowerCase());
        }

        this.#ensureShadowRoot();
    }

    get icon(): string {
        return this.getAttribute("icon") ?? "";
    }

    set icon(value: string) {
        if (value == null || value === "") {
            this.removeAttribute("icon");
            return;
        }
        const normalized = String(value);
        if (this.getAttribute("icon") !== normalized) {
            this.setAttribute("icon", normalized);
        }
    }

    get iconStyle(): string {
        return this.getAttribute("icon-style") ?? this.#options.iconStyle ?? "duotone";
    }

    set iconStyle(value: string) {
        const normalized = (value ?? "")?.trim?.()?.toLowerCase?.();
        if (!normalized) {
            this.removeAttribute("icon-style");
            return;
        }
        if (this.getAttribute("icon-style") !== normalized) {
            this.setAttribute("icon-style", normalized);
        }
    }

    get resource(): string {
        return this.getAttribute("resource") ?? "";
    }

    set resource(value: string) {
        const next = String(value ?? "").trim();
        if (!next) {
            this.removeAttribute("resource");
            return;
        }
        if (this.getAttribute("resource") !== next) {
            this.setAttribute("resource", next);
        }
    }

    get size(): string | null {
        return this.getAttribute("size");
    }

    set size(value: string | null) {
        if (value == null || value === "") {
            this.removeAttribute("size");
            return;
        }
        const normalized = String(value);
        if (this.getAttribute("size") !== normalized) {
            this.setAttribute("size", normalized);
        }
    }

    get width(): string | null {
        return this.getAttribute("width");
    }

    set width(value: string | number | null) {
        if (value == null || value === "") {
            this.removeAttribute("width");
            return;
        }
        const normalized = typeof value === "number" ? String(value) : value;
        if (this.getAttribute("width") !== normalized) {
            this.setAttribute("width", normalized);
        }
    }

    /**
     * Optional base URL for same-origin icon hosting.
     * Example: icon-base="/assets/phosphor"
     * Will be tried before CDNs.
     */
    get iconBase(): string {
        return this.getAttribute("icon-base") ?? "";
    }

    set iconBase(value: string) {
        const normalized = (value ?? "").trim();
        if (!normalized) {
            this.removeAttribute("icon-base");
            return;
        }
        if (this.getAttribute("icon-base") !== normalized) {
            this.setAttribute("icon-base", normalized);
        }
    }

    connectedCallback(): void {
        this.#applyHostDefaults();
        this.#setupResizeObserver(this);
        this.#setupVisibilityObserver();

        if (!this.#styleAttached) {
            attachPhosphorHostStyle(this.shadowRoot);
            this.#styleAttached = true;
        }

        if (!this.hasAttribute("icon") && this.#options.icon) {
            this.setAttribute("icon", this.#options.icon);
        }
        if (!this.hasAttribute("icon-style") && this.#options.iconStyle) {
            this.setAttribute("icon-style", this.#options.iconStyle);
        }

        const resourceAttr = (this.getAttribute("resource") ?? "").trim();
        if (resourceAttr && !this.#resourceImageUrl) {
            this.setResourceIcon(
                resourceAttr,
                normalizeBitmapPresentationMode(this.getAttribute("data-icon-bitmap-mode")) || "auto"
            );
        }

        const pendingIcon = this.#pendingIconName ?? this.icon;
        if (this.#isResourceIconLocked()) {
            if (this.#resourceImageUrl) {
                this.#applyResourceImage(this.#resourceImageUrl);
            } else if (this.#pendingIconName) {
                this.#updateResourceIcon(
                    this.#pendingIconName,
                    normalizeBitmapPresentationMode(this.getAttribute("data-icon-bitmap-mode")) || "auto"
                );
            }
            return;
        }
        if (pendingIcon) {
            this.updateIcon(pendingIcon);
        } else if (this.icon) {
            this.updateIcon(this.icon);
        }
    }

    disconnectedCallback(): void {
        this.#resizeObserver?.disconnect();
        this.#resizeObserver = undefined;
        this.#teardownVisibilityObserver();
        this.#queuedMaskUpdate = null;
        this.#retryAttempt = 0;
        this.#intersectionStateKnown = false;
    }

    attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null) {
        if (oldValue === newValue) { return; }

        switch (name) {
            case "icon": {
                if (this.#isResourceIconLocked()) {
                    return;
                }
                if (!this.isConnected) {
                    this.#pendingIconName = newValue ?? "";
                    return;
                }
                this.updateIcon(newValue ?? "");
                break;
            }
            case "icon-style": {
                if (newValue) {
                    const normalized = newValue?.trim?.()?.toLowerCase?.();
                    if (normalized !== newValue) {
                        this.setAttribute("icon-style", normalized);
                        return;
                    }
                }
                this.#maskKeyBase = "";
                if (!this.isConnected) {
                    this.#pendingIconName = this.icon;
                    return;
                }
                this.updateIcon();
                break;
            }
            case "size": {
                if (newValue) {
                    this.style.setProperty("--icon-size", (typeof newValue === "number" || /^\d+$/.test(newValue)) ? `${newValue}px` : newValue);
                } else {
                    this.style.removeProperty("--icon-size");
                }
                if (this.isConnected) {
                    this.#queueMaskUpdate();
                }
                break;
            }
            case "width": {
                if (newValue == null || newValue === "") {
                    this.style.removeProperty("width");
                } else {
                    const value = (typeof newValue === "number" || /^\d+$/.test(newValue)) ? `${newValue}px` : newValue;
                    this.style.width = value;
                }
                if (this.isConnected) {
                    this.#queueMaskUpdate();
                }
                break;
            }
            case "icon-base": {
                // Changing base affects load source; force reload.
                this.#currentIconUrl = "";
                this.#maskKeyBase = "";
                if (this.isConnected) {
                    this.updateIcon(this.icon);
                }
                break;
            }
            case "icon-source":
            case "icon-padding": {
                this.#syncIconSourceFlags();
                this.#applyIconPaddingAttr();
                break;
            }
            case "resource": {
                const url = (newValue ?? "").trim();
                if (!url) {
                    if ((this.getAttribute("icon-source") ?? "").trim().toLowerCase() === "resource") {
                        this.#clearResourceIconPresentation();
                    }
                    break;
                }
                this.setResourceIcon(
                    url,
                    normalizeBitmapPresentationMode(this.getAttribute("data-icon-bitmap-mode")) || "auto"
                );
                break;
            }
        }
    }

    #syncIconSourceFlags(): void {
        const explicit = (this.getAttribute("icon-source") ?? "").trim().toLowerCase();
        const iconValue = this.icon.trim();
        const isResource =
            explicit === "resource" ||
            (explicit !== "phosphor" && iconValue.length > 0 && !isPhosphorIconName(iconValue));
        this.toggleAttribute("data-icon-source", isResource ? true : false);
        if (isResource) {
            if (explicit !== "resource") {
                this.setAttribute("icon-source", "resource");
            }
        } else if (explicit === "phosphor") {
            this.removeAttribute("icon-source");
        }
    }

    #applyIconPaddingAttr(): void {
        const raw = this.getAttribute("icon-padding");
        if (raw == null || raw === "") {
            if (!this.#options.padding) {
                this.style.removeProperty("--icon-padding");
            }
            return;
        }
        const normalized =
            /^\d+$/.test(raw.trim()) ? `${raw.trim()}px` : raw.trim();
        this.style.setProperty("--icon-padding", normalized);
    }

    #isResourceIconLocked(): boolean {
        return (
            this.hasAttribute("data-launcher-icon") ||
            this.hasAttribute("data-icon-bitmap") ||
            Boolean(this.#resourceImageUrl)
        );
    }

    #clearResourceIconPresentation(): void {
        this.querySelector('img.ui-icon-bitmap[slot="resource"]')?.remove();
        this.shadowRoot?.querySelector("img.ui-icon-bitmap")?.remove();
        this.removeAttribute("data-icon-bitmap");
        this.removeAttribute("data-icon-bitmap-mode");
        this.removeAttribute("data-icon-bitmap-locked");
        this.#bitmapAnalyzeGen++;
        this.#resourceImageUrl = "";
        this.style.removeProperty("--icon-resource-image");
        this.style.setProperty("--icon-image", "");
        this.removeAttribute("data-icon-source");
    }

    #applyBitmapPresentationMode(url: string, forced?: BitmapPresentationMode | "auto"): void {
        const locked = this.hasAttribute("data-icon-bitmap-locked");
        const fromAttr = normalizeBitmapPresentationMode(this.getAttribute("data-icon-bitmap-mode"));
        const forcedMode = forced && forced !== "auto" ? normalizeBitmapPresentationMode(forced) : "";
        if (forcedMode) {
            this.setAttribute("data-icon-bitmap-mode", forcedMode);
            if (forced !== "auto") this.toggleAttribute("data-icon-bitmap-locked", true);
            return;
        }
        if (locked && fromAttr) {
            this.setAttribute("data-icon-bitmap-mode", fromAttr);
            return;
        }
        if (fromAttr) {
            this.setAttribute("data-icon-bitmap-mode", fromAttr);
            void this.#refineBitmapPresentationMode(url);
            return;
        }
        this.setAttribute("data-icon-bitmap-mode", "colored");
        void this.#refineBitmapPresentationMode(url);
    }

    async #refineBitmapPresentationMode(url: string): Promise<void> {
        if (this.hasAttribute("data-icon-bitmap-locked")) return;

        const gen = ++this.#bitmapAnalyzeGen;
        const mode = await detectBitmapPresentationMode(url);
        if (gen !== this.#bitmapAnalyzeGen) return;
        if (!this.isConnected || this.#resourceImageUrl !== url) return;
        if (this.hasAttribute("data-icon-bitmap-locked")) return;

        const prev = normalizeBitmapPresentationMode(this.getAttribute("data-icon-bitmap-mode"));
        this.setAttribute("data-icon-bitmap-mode", mode);
        if (prev !== mode) {
            this.#syncColoredBitmapElement(url);
        }
    }

    #syncColoredBitmapElement(url: string): void {
        this.shadowRoot?.querySelector("img.ui-icon-bitmap")?.remove();
        this.querySelector('img.ui-icon-bitmap[slot="resource"]')?.remove();
        const resolved =
            normalizeBitmapPresentationMode(this.getAttribute("data-icon-bitmap-mode")) || "colored";
        if (resolved !== "colored" || !url || !this.shadowRoot) return;
        const img = document.createElement("img");
        img.className = "ui-icon-bitmap";
        img.alt = "";
        img.decoding = "async";
        img.draggable = false;
        img.src = url;
        this.shadowRoot.appendChild(img);
    }

    /**
     * Paint a PNG/SVG/WebP resource.
     * WHY: Capacitor/Android WebView often fails to paint `background-image: var(--icon-resource-image)`
     * for blob:/data: URLs — use a real <img> for colored; keep CSS mask vars for masked modes.
     */
    #applyResourceImage(url: string, mode?: BitmapPresentationMode | "auto"): void {
        this.#ensureShadowRoot();
        if (!this.#styleAttached) {
            attachPhosphorHostStyle(this.shadowRoot);
            this.#styleAttached = true;
        }
        const imageValue = toCssImageUrl(url);
        this.#resourceImageUrl = url;
        this.style.setProperty("--icon-resource-image", imageValue);
        this.toggleAttribute("data-icon-bitmap", true);
        this.#applyBitmapPresentationMode(url, mode);
        this.#syncColoredBitmapElement(url);
    }

    /** Set a bitmap/SVG URL without stuffing data: URLs into the `icon` attribute. */
    public setResourceIcon(url: string, mode: BitmapPresentationMode | "auto" = "auto"): this {
        const next = String(url || "").trim();
        if (!next) {
            this.#clearResourceIconPresentation();
            return this;
        }
        this.setAttribute("icon-source", "resource");
        this.#syncIconSourceFlags();
        this.#updateResourceIcon(next, mode);
        return this;
    }

    /** Explicit presentation mode for a resource icon (`colored` / `masked` / `masked-inverse`). */
    public setBitmapPresentationMode(mode: BitmapPresentationMode | string, locked = true): this {
        const normalized = normalizeBitmapPresentationMode(mode) || "colored";
        this.setAttribute("data-icon-bitmap-mode", normalized);
        this.toggleAttribute("data-icon-bitmap-locked", Boolean(locked));
        if (this.#resourceImageUrl) {
            this.#syncColoredBitmapElement(this.#resourceImageUrl);
        }
        return this;
    }

    #updateResourceIcon(nextIcon: string, mode: BitmapPresentationMode | "auto" = "auto"): void {
        this.#syncIconSourceFlags();
        this.#maskKeyBase = `resource:${nextIcon.slice(0, 96)}`;
        this.#pendingIconName = null;

        const finish = (url: string): void => {
            this.#currentIconUrl = url;
            this.#applyResourceImage(url, mode);
        };

        /*
         * WHY: Capacitor/Android WebView — `loadAsImage` uses fetch() and dies on CORS for
         * https icon URLs. Colored/masked tiles only need the URL in <img>/CSS mask; the
         * browser loads it without a CORS fetch. Always direct-paint URL-like resources.
         */
        const looksLikeUrl =
            nextIcon.startsWith("data:") ||
            nextIcon.startsWith("blob:") ||
            /^https?:\/\//i.test(nextIcon) ||
            nextIcon.startsWith("/") ||
            nextIcon.startsWith("./") ||
            nextIcon.startsWith("../");
        const locked = this.hasAttribute("data-icon-bitmap-locked");
        if (looksLikeUrl || locked) {
            finish(nextIcon);
            return;
        }

        if (
            typeof IntersectionObserver !== "undefined" &&
            this.#intersectionStateKnown &&
            !this.#isIntersecting
        ) {
            this.#pendingIconName = nextIcon;
            if (isPathURL(nextIcon)) {
                prefetchIcon(nextIcon);
            }
            return;
        }

        this.#pendingIconName = nextIcon;
        const requestKey = this.#maskKeyBase;
        const load = async (): Promise<void> => {
            try {
                const url = await loadAsImage(nextIcon, undefined, { fetchPriority: "high" });
                if (!url || typeof url !== "string") return;
                if (this.#maskKeyBase !== requestKey) return;
                finish(url);
                this.#pendingIconName = null;
                this.#retryAttempt = 0;
            } catch (error) {
                if (typeof console !== "undefined") {
                    console.warn?.("[ui-icon] Failed to load resource icon", { nextIcon }, error);
                }
            }
        };

        if (!this.isConnected) {
            void load();
            return;
        }

        requestAnimationFrame(() => {
            const shouldLoad =
                !this.#currentIconUrl ||
                this.#isIntersecting ||
                (this?.checkVisibility?.({
                    contentVisibilityAuto: true,
                    opacityProperty: true,
                    visibilityProperty: true,
                }) ??
                    true);
            if (!shouldLoad) return;
            void load();
        });
    }

    #retryAttempt = 0;
    static readonly #MAX_ICON_RETRIES = 3;
    static readonly #RETRY_DELAY_MS = 500;

    /** Same-origin paths first, then CDN (Loader races mirrors with concurrency 2). */
    #phosphorSourcesForIcon(nextIcon: string): { sources: string[]; requestKey: string } | null {
        let iconStyle = (this.iconStyle ?? "duotone")?.trim?.()?.toLowerCase?.();
        const ICON = resolvePhosphorIconFileBase(nextIcon);
        if (!ICON || !/^[a-z0-9-]+$/.test(ICON)) {
            console.warn(`[ui-icon] Invalid icon name: ${ICON}`);
            return null;
        }
        const validStyles = ["thin", "light", "regular", "bold", "fill", "duotone"];
        if (!validStyles.includes(iconStyle)) {
            console.warn(`[ui-icon] Invalid icon style: ${iconStyle}, defaulting to 'duotone'`);
            iconStyle = "duotone";
        }
        const iconFileName =
            iconStyle === "duotone" ? `${ICON}-duotone` : iconStyle !== "regular" ? `${ICON}-${iconStyle}` : ICON;
        const directCdnPath = `https://cdn.jsdelivr.net/npm/@phosphor-icons/core@${PHOSPHOR_CORE_NPM_VERSION}/assets/${iconStyle}/${iconFileName}.svg`;
        const base = (this.iconBase ?? "").trim().replace(/\/+$/, "");
        const localPath = base ? `${base}/${iconStyle}/${iconFileName}.svg` : "";
        const sources = localPath ? [localPath, directCdnPath] : [directCdnPath];
        return { sources, requestKey: `${iconStyle}:${ICON}` };
    }

    public updateIcon(icon?: string) {
        const candidate = typeof icon === "string" && icon.length > 0 ? icon : this.icon;
        const nextIcon = candidate?.trim?.() ?? "";

        if (!this.isConnected) {
            this.#pendingIconName = nextIcon;
            return this;
        }

        if (!nextIcon) {
            if (this.#isResourceIconLocked()) {
                return this;
            }
            this.#pendingIconName = null;
            this.#currentIconUrl = "";
            this.#maskKeyBase = "";
            this.#clearResourceIconPresentation();
            return this;
        }

        const explicitSource = (this.getAttribute("icon-source") ?? "").trim().toLowerCase();
        const treatAsResource =
            explicitSource === "resource" ||
            (explicitSource !== "phosphor" && !isPhosphorIconName(nextIcon));

        if (treatAsResource) {
            this.#updateResourceIcon(nextIcon);
            return this;
        }

        this.#clearResourceIconPresentation();

        const kebab = resolvePhosphorIconFileBase(nextIcon);
        const styleKey = (this.iconStyle ?? "duotone").trim().toLowerCase();
        if (
            kebab &&
            /^[a-z0-9-]+$/i.test(kebab) &&
            styleKey === "duotone" &&
            PHOSPHOR_DUOTONE_STATIC.has(kebab)
        ) {
            this.#pendingIconName = null;
            this.#currentIconUrl = "";
            this.#maskKeyBase = "";
            return this;
        }

        if (
            typeof IntersectionObserver !== "undefined" &&
            this.#intersectionStateKnown &&
            !this.#isIntersecting
        ) {
            this.#pendingIconName = nextIcon;
            const prePack = this.#phosphorSourcesForIcon(nextIcon);
            if (prePack) {
                for (const src of prePack.sources) {
                    prefetchIcon(src);
                }
            }
            return this;
        }

        this.#pendingIconName = null;

        const pack = this.#phosphorSourcesForIcon(nextIcon);
        if (!pack) {
            return this;
        }

        const { sources, requestKey } = pack;
        this.#maskKeyBase = requestKey;

        requestAnimationFrame(() => {
            const shouldLoad =
                !this.#currentIconUrl ||
                this.#isIntersecting ||
                (this?.checkVisibility?.({
                    contentVisibilityAuto: true,
                    opacityProperty: true,
                    visibilityProperty: true,
                }) ??
                    true);

            if (!shouldLoad) {
                return;
            }

            (async () => {
                let lastUrl: string | null = null;
                let lastError: unknown = null;
                const localPath = sources.length > 1 ? sources[0] : "";

                for (const src of sources) {
                    try {
                        const url = await loadAsImage(src, undefined, { fetchPriority: "high" });
                        lastUrl = url;
                        if (src === localPath && url === FALLBACK_ICON_DATA_URL) {
                            continue;
                        }
                        break;
                    } catch (e) {
                        lastError = e;
                    }
                }

                const url = lastUrl;
                if (!url || typeof url !== "string") {
                    console.warn(`[ui-icon] Invalid URL returned for ${requestKey}:`, iconUrlMetaForLog(url));
                    return;
                }
                if (this.#maskKeyBase !== requestKey) {
                    return;
                }
                this.#currentIconUrl = url;
                this.#retryAttempt = 0;
                this.#queueMaskUpdate();

                if (url === FALLBACK_ICON_DATA_URL && lastError instanceof Error) {
                    const isTimeout = lastError.message.includes("Timeout");
                    if (isTimeout && this.#retryAttempt < UIPhosphorIcon.#MAX_ICON_RETRIES && this.isConnected) {
                        this.#retryAttempt++;
                        setTimeout(() => {
                            if (this.isConnected && this.#maskKeyBase === requestKey) {
                                this.updateIcon(nextIcon);
                            }
                        }, UIPhosphorIcon.#RETRY_DELAY_MS * this.#retryAttempt);
                    }
                }
            })().catch((error) => {
                if (typeof console !== "undefined") {
                    console.error?.("[ui-icon] Failed to load icon sources", { sources }, error);
                }
            });
        });

        return this;
    }

    #setupVisibilityObserver() {
        if (typeof IntersectionObserver === "undefined") {
            this.#isIntersecting = true;
            this.#intersectionStateKnown = true;
            return;
        }

        if (this.#intersectionObserver) {
            return;
        }

        this.#intersectionObserver = new IntersectionObserver((entries) => {
            const isIntersecting = entries.some((entry) => entry.isIntersecting);
            this.#intersectionStateKnown = true;

            if (isIntersecting !== this.#isIntersecting) {
                this.#isIntersecting = isIntersecting;
                if (isIntersecting && !this.#isResourceIconLocked()) {
                    this.updateIcon(this.#pendingIconName ?? this.icon);
                }
            }
        }, { rootMargin: "200px" });

        this.#intersectionObserver.observe(this);

        // Handle content-visibility
        // @ts-ignore
        this.addEventListener("contentvisibilityautostatechange", this.#handleContentVisibility);
    }

    #teardownVisibilityObserver() {
        this.#intersectionObserver?.disconnect();
        this.#intersectionObserver = undefined;
        // @ts-ignore
        this.removeEventListener("contentvisibilityautostatechange", this.#handleContentVisibility);
    }

    #handleContentVisibility = (e: Event) => {
        // @ts-ignore
        if (e.skipped === false && !this.#isResourceIconLocked()) {
            this.updateIcon(this.#pendingIconName ?? this.icon);
        }
    }

    #ensureShadowRoot() {
        if (!this.shadowRoot) {
            this.attachShadow({ mode: "open" });
        }
    }

    #applyHostDefaults() {
        this.classList.add("ui-icon", "u2-icon");

        try {
            (this as unknown as { inert: boolean }).inert = true;
        } catch {
            this.setAttribute("inert", "");
        }

        /*if (!this.hasAttribute("aria-hidden")) {
            this.setAttribute("aria-hidden", "true");
        }*/

        const paddingOption = this.#options.padding;
        if (
            !this.style.getPropertyValue("--icon-padding") &&
            paddingOption !== undefined &&
            paddingOption !== null &&
            paddingOption !== ""
        ) {
            const paddingValue =
                typeof paddingOption === "number" ? `${paddingOption}rem` : String(paddingOption);
            this.style.setProperty("--icon-padding", paddingValue);
        }
        this.#applyIconPaddingAttr();
        this.#syncIconSourceFlags();

        const sizeAttr = this.getAttribute("size");
        if (sizeAttr) {
            this.style.setProperty("--icon-size", (typeof sizeAttr === "number" || /^\d+$/.test(sizeAttr)) ? `${sizeAttr}px` : sizeAttr);
        }

        /* Duotone icons: static --icon-image from Phosphor.scss generated map; other styles via Loader + CSSIconRegistry. */
    }

    #setupResizeObserver(element: HTMLElement) {
        if (typeof ResizeObserver === "undefined" || this.#resizeObserver) { return; }
        this.#resizeObserver = new ResizeObserver((entries) => {
            for (const entry of entries) {
                if (entry.target !== element) { continue; }

                const deviceSize = entry.devicePixelContentBoxSize?.[0];
                const contentSize = Array.isArray(entry.contentBoxSize)
                    ? entry.contentBoxSize[0]
                    : (entry.contentBoxSize as unknown as ResizeObserverSize | undefined);

                const ratio =
                    typeof devicePixelRatio === "number" && isFinite(devicePixelRatio)
                        ? devicePixelRatio
                        : 1;

                const inline =
                    deviceSize?.inlineSize ??
                    (contentSize?.inlineSize ?? entry.contentRect?.width ?? element.clientWidth ?? MIN_RASTER_SIZE) *
                        ratio;
                const block =
                    deviceSize?.blockSize ??
                    (contentSize?.blockSize ?? entry.contentRect?.height ?? element.clientHeight ?? MIN_RASTER_SIZE) *
                        ratio;

                this.#devicePixelSize = {
                    inline: inline || MIN_RASTER_SIZE,
                    block: block || MIN_RASTER_SIZE,
                };
                this.#queueMaskUpdate();
            }
        });

        try {
            this.#resizeObserver.observe(element, { box: "device-pixel-content-box" as const });
        } catch {
            this.#resizeObserver.observe(element);
        }
    }

    #queueMaskUpdate() {
        if (!this.#currentIconUrl || !this.isConnected) { return; }
        if (
            this.hasAttribute("data-icon-bitmap") ||
            this.hasAttribute("data-launcher-icon") ||
            this.#resourceImageUrl
        ) {
            return;
        }
        if (this.#queuedMaskUpdate) { return; }

        const forResolve = Promise.withResolvers<void>();
        this.#queuedMaskUpdate = forResolve?.promise;
        requestAnimationFrame(() => {
            this.#queuedMaskUpdate = null;
            forResolve?.resolve();
            const url = this.#currentIconUrl;
            if (!url || !this.isConnected) { return; }

            const bucket = this.#getRasterBucket();
            const iconName = camelToKebab(this.icon);
            const iconStyle = this.iconStyle;

            // Check if CSS rule already exists for this icon combination
            if (hasIconRule(iconName, iconStyle, bucket)) {
                // Rule exists, CSS handles the styling via attribute selectors
                return;
            }

            // Generate mask value and register CSS rule
            ensureMaskValue(url, this.#maskKeyBase, bucket)
                .then((maskValue) => {
                    registerIconRule(iconName, iconStyle, maskValue, bucket);

                    if (this.#maskRef.value !== maskValue) {
                        this.#maskRef.value = maskValue;
                    }
                })
                .catch((error) => {
                    if (typeof console !== "undefined") {
                        console.warn?.("[ui-icon] Mask update failed", error);
                    }
                });
        });
    }

    #getRasterBucket(): number {
        const self = this as unknown as HTMLElement;
        const inline = Math.ceil(this.#devicePixelSize?.inline || 0);
        const block = Math.ceil(this.#devicePixelSize?.block || 0);
        const candidate = Math.max(inline, block);
        if (candidate > 0) {
            return quantizeToBucket(candidate);
        }

        let fallback = MIN_RASTER_SIZE;
        const ratio =
            typeof devicePixelRatio === "number" && isFinite(devicePixelRatio)
                ? devicePixelRatio
                : 1;

        if (typeof self.getBoundingClientRect === "function") {
            const rect = self.getBoundingClientRect();
            const maximum = Math.max(rect.width, rect.height) * ratio;
            if (maximum > 0) {
                fallback = maximum;
            }
        }

        return quantizeToBucket(fallback);
    }
}

declare global {
    interface HTMLElementTagNameMap {
        "ui-icon": UIPhosphorIcon;
    }
}

const customElementsRegistry = (globalThis as unknown as { customElements?: CustomElementRegistry | null })?.customElements;
if (
    typeof window !== "undefined" &&
    customElementsRegistry &&
    typeof customElementsRegistry?.get === "function" &&
    typeof customElementsRegistry?.define === "function" &&
    !customElementsRegistry?.get?.("ui-icon")
) {
    customElementsRegistry?.define?.("ui-icon", UIPhosphorIcon);
}
