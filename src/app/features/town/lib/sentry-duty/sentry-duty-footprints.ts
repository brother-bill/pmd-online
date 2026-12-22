/**
 * The visitor's footprint card in Sentry Duty (doc 87 §5.3, owner
 * 2026-12-20): shown beside the silhouette, on the same first text clue.
 * The silhouette stays the primary clue, and the footprint, like it, never
 * scores on its own (§5.4), so it carries no text of its own.
 *
 * The prints are the main series' footprint art (Game Freak, through the
 * Bulbagarden Archives), recolored to one brown on a transparent 32×32 PNG
 * and served from our CDN with credits (`public/asset-attribution/
 * manual.json`, `THIRD_PARTY_NOTICES.md`). The sand they sit on is drawn by
 * the dialog, not the art.
 *
 * Three kinds of species, and each shows differently:
 *
 * - a PRINT (`SENTRY_DUTY_FOOTPRINT_PRINTS`): the card, sand and print;
 * - a BLANK (`SENTRY_DUTY_FOOTPRINT_BLANKS`): a species that floats or flies
 *   and leaves no footprint (owner: "floating pokemon have no foot prints,
 *   so it makes sense that its blank"). The empty card IS the clue, so it is
 *   drawn as a card with nothing pressed in it, never as missing art;
 * - neither: no card at all, and no empty slot. Footprint art stops at
 *   Generation V (Klefki, Fomantis, Cutiefly, Wooloo, Applin, Chespin, Snom,
 *   Binacle and Sandygast have none), and Dwebble's print was a 3×3 dot, so
 *   it was dropped.
 *
 * A name here is a `@pkmn/data` species name ('Pikachu'), the same string
 * the visitor pool carries. Each key is written out in full so the asset
 * check (`scripts/assets/asset-refs.ts`) holds every one to the CDN.
 */

/** Species → its print card on the CDN (`<dex4>.png`, dex in four digits). */
export const SENTRY_DUTY_FOOTPRINT_PRINTS: Readonly<Record<string, string>> = {
    Bulbasaur: 'feature/sentry-duty/footprints/0001.png',
    Charmander: 'feature/sentry-duty/footprints/0004.png',
    Squirtle: 'feature/sentry-duty/footprints/0007.png',
    Pikachu: 'feature/sentry-duty/footprints/0025.png',
    Vulpix: 'feature/sentry-duty/footprints/0037.png',
    Psyduck: 'feature/sentry-duty/footprints/0054.png',
    Machop: 'feature/sentry-duty/footprints/0066.png',
    Slowpoke: 'feature/sentry-duty/footprints/0079.png',
    Eevee: 'feature/sentry-duty/footprints/0133.png',
    Chikorita: 'feature/sentry-duty/footprints/0152.png',
    Cyndaquil: 'feature/sentry-duty/footprints/0155.png',
    Totodile: 'feature/sentry-duty/footprints/0158.png',
    Hoothoot: 'feature/sentry-duty/footprints/0163.png',
    Wooper: 'feature/sentry-duty/footprints/0194.png',
    Murkrow: 'feature/sentry-duty/footprints/0198.png',
    Phanpy: 'feature/sentry-duty/footprints/0231.png',
    Smeargle: 'feature/sentry-duty/footprints/0235.png',
    Treecko: 'feature/sentry-duty/footprints/0252.png',
    Torchic: 'feature/sentry-duty/footprints/0255.png',
    Mudkip: 'feature/sentry-duty/footprints/0258.png',
    Wurmple: 'feature/sentry-duty/footprints/0265.png',
    Wingull: 'feature/sentry-duty/footprints/0278.png',
    Whismur: 'feature/sentry-duty/footprints/0293.png',
    Skitty: 'feature/sentry-duty/footprints/0300.png',
    Meditite: 'feature/sentry-duty/footprints/0307.png',
    Numel: 'feature/sentry-duty/footprints/0322.png',
    Vibrava: 'feature/sentry-duty/footprints/0329.png',
    Lileep: 'feature/sentry-duty/footprints/0345.png',
    Turtwig: 'feature/sentry-duty/footprints/0387.png',
    Chimchar: 'feature/sentry-duty/footprints/0390.png',
    Piplup: 'feature/sentry-duty/footprints/0393.png',
    Starly: 'feature/sentry-duty/footprints/0396.png',
    Bidoof: 'feature/sentry-duty/footprints/0399.png',
    Shinx: 'feature/sentry-duty/footprints/0403.png',
    Pachirisu: 'feature/sentry-duty/footprints/0417.png',
    Riolu: 'feature/sentry-duty/footprints/0447.png',
    Purrloin: 'feature/sentry-duty/footprints/0509.png',
    Pansage: 'feature/sentry-duty/footprints/0511.png',
    Timburr: 'feature/sentry-duty/footprints/0532.png',
    Archen: 'feature/sentry-duty/footprints/0566.png',
    Deerling: 'feature/sentry-duty/footprints/0585.png',
    Golett: 'feature/sentry-duty/footprints/0622.png',
};

/**
 * Species that leave no footprint: their card is the bare sand. Their blank
 * PNGs are on the CDN too, but a transparent file adds nothing to the sand
 * the dialog draws, so it is never fetched.
 */
export const SENTRY_DUTY_FOOTPRINT_BLANKS: ReadonlySet<string> = new Set([
    'Zubat',
    'Geodude',
    'Gastly',
    'Misdreavus',
    'Slugma',
    'Barboach',
    'Woobat',
]);

/** A visitor's footprint card: a print to fetch, or the bare sand. */
export type SentryDutyFootprint = { readonly kind: 'print'; readonly key: string } | { readonly kind: 'blank' };

/** The card a species shows beside its silhouette, or null for none at all. */
export function sentryDutyFootprint(species: string): SentryDutyFootprint | null {
    const key = SENTRY_DUTY_FOOTPRINT_PRINTS[species];
    if (key) return { kind: 'print', key };
    return SENTRY_DUTY_FOOTPRINT_BLANKS.has(species) ? { kind: 'blank' } : null;
}

/** The canvas surface the repaint needs; a spec hands in a fake one. */
export interface FootprintCanvas {
    width: number;
    height: number;
    getContext(kind: '2d'): { drawImage(image: unknown, dx: number, dy: number): void } | null;
    toDataURL(type: string): string;
}

export interface FootprintOptions {
    /** The CDN key → a URL the browser can fetch (`AssetService.getAssetUrl`). */
    readonly resolveUrl: (key: string) => string;
    /** Seam for specs; the default loads the card as a CORS image a canvas may read back. */
    readonly loadImage?: (url: string) => Promise<{ readonly width: number; readonly height: number }>;
    /** Seam for specs; the default is a `<canvas>` element. */
    readonly createCanvas?: (width: number, height: number) => FootprintCanvas;
}

/**
 * A print card as a PNG data URL, or null when it cannot be had (not on the
 * CDN yet, a failed fetch, a canvas that will not read back).
 *
 * The print is repainted rather than shown by its CDN URL for the same
 * reason the silhouette is (`sentry-duty-silhouette.ts`): the URL names the
 * dex number, so "open image in new tab" or a drag would give the answer
 * away. A miss shows NO card, never the blank one: a bare card means "this
 * visitor leaves no footprint", and saying that of a walker is a wrong clue.
 */
export async function loadSentryFootprint(options: FootprintOptions, key: string): Promise<string | null> {
    try {
        const image = await (options.loadImage ?? loadCorsImage)(options.resolveUrl(key));
        if (image.width <= 0 || image.height <= 0) return null;
        const canvas = (options.createCanvas ?? createDomCanvas)(image.width, image.height);
        const context = canvas.getContext('2d');
        if (!context) return null;
        context.drawImage(image, 0, 0);
        return canvas.toDataURL('image/png');
    } catch {
        return null;
    }
}

function loadCorsImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(`footprint card failed: ${url}`));
        image.src = url;
    });
}

function createDomCanvas(width: number, height: number): FootprintCanvas {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas as unknown as FootprintCanvas;
}
