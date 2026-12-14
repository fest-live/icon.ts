/** CSS `data-icon-bitmap-mode` values (glyph is Phosphor name — no bitmap). */
type BitmapPresentationMode = "colored" | "masked" | "masked-inverse";
declare const HTMLElementBase: typeof HTMLElement;
export declare class UIPhosphorIcon extends HTMLElementBase {
    #private;
    static get observedAttributes(): string[];
    constructor(options?: Partial<{
        icon: string;
        iconStyle: string;
        padding: number | string;
    }>);
    get icon(): string;
    set icon(value: string);
    get iconStyle(): string;
    set iconStyle(value: string);
    get resource(): string;
    set resource(value: string);
    get size(): string | null;
    set size(value: string | null);
    get width(): string | null;
    set width(value: string | number | null);
    /**
     * Optional base URL for same-origin icon hosting.
     * Example: icon-base="/assets/phosphor"
     * Will be tried before CDNs.
     */
    get iconBase(): string;
    set iconBase(value: string);
    connectedCallback(): void;
    disconnectedCallback(): void;
    attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void;
    /** Set a bitmap/SVG URL without stuffing data: URLs into the `icon` attribute. */
    setResourceIcon(url: string, mode?: BitmapPresentationMode | "auto"): this;
    /** Explicit presentation mode for a resource icon (`colored` / `masked` / `masked-inverse`). */
    setBitmapPresentationMode(mode: BitmapPresentationMode | string, locked?: boolean): this;
    updateIcon(icon?: string): this;
}
declare global {
    interface HTMLElementTagNameMap {
        "ui-icon": UIPhosphorIcon;
    }
}
export {};
//# sourceMappingURL=Phosphor.d.ts.map