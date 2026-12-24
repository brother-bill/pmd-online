import type { PokemonManifest } from '../../../../shared/types/sprite-manifest';
import { isLoopingAnimation } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { variantTraits } from '../../../../shared/lib/sprites/sprite-variant';
import type { SpriteVariantTraits } from '../../../../shared/lib/sprites/sprite-variant';
import type { Direction8 } from '../../../../shared/types/grid';
import { sheetDirections } from '../../../../shared/lib/pokemon-sprite/sheet-directions';
import { hasSprite } from '../../../../shared/config/sprite-coverage';
import { SPOT_SEED_MAX, isSpotSeed } from '../../../../shared/lib/sprites/spot-seed';
import type { SpottedStill } from '../../../../shared/lib/pokemon-sprite/spotted-atlas';

/**
 * The sprite viewer's model (owner request 2026-11-14: "select any pokemon
 * so i can test out their animations"). Pure: what a manifest says, what a
 * loaded sheet should measure, which species a search finds. The Phaser half
 * is `sprite-viewer-stage.ts`, behind {@link SpriteViewerStage}, so the
 * dialog never imports Phaser and its spec never boots it.
 */

/** One species the viewer can pick: every dex number the game names, plus the test doll. */
export interface SpriteViewerSpecies {
    /** The padded sprite id, `sprites/<id>/` on the CDN. */
    readonly id: string;
    readonly dex: number;
    readonly name: string;
    /**
     * The last CDN audit found a sprite folder for it (`sprite-coverage.ts`).
     * A species without one stays pickable, so its 404 can be seen.
     */
    readonly spriteFolder: boolean;
}

/** The species list, from the game's own dex list (`allPokemonList`). */
export function spriteViewerSpecies(
    list: readonly { id: string; name: string }[],
): SpriteViewerSpecies[] {
    return list.map(entry => {
        const dex = Number.parseInt(entry.id, 10);
        return {
            id: entry.id.padStart(4, '0'),
            dex,
            name: entry.name,
            spriteFolder: dex === 0 || hasSprite(dex),
        };
    });
}

/** Lower-case letters and digits only, so "Mr. Mime" finds "mr mime" and "mrmime". */
function fold(text: string): string {
    return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * The species a search finds, by name or dex number. A query of digits
 * (`25`, `#025`, `0025`) puts that exact dex number first, then every id
 * containing the digits; anything else matches the folded name, names that
 * START with the query first.
 */
export function filterSpecies(
    list: readonly SpriteViewerSpecies[],
    query: string,
): SpriteViewerSpecies[] {
    const trimmed = query.trim().replace(/^#/, '');
    if (trimmed === '') return [...list];
    if (/^\d+$/.test(trimmed)) {
        const dex = Number.parseInt(trimmed, 10);
        const exact = list.filter(s => s.dex === dex);
        const rest = list.filter(s => s.dex !== dex && s.id.includes(trimmed));
        return [...exact, ...rest];
    }
    const q = fold(trimmed);
    if (q === '') return [];
    const named = list.filter(s => fold(s.name).includes(q));
    return [
        ...named.filter(s => fold(s.name).startsWith(q)),
        ...named.filter(s => !fold(s.name).startsWith(q)),
    ];
}

/** One animation as the manifest declares it, with the numbers the viewer shows. */
export interface SpriteViewerAnimation {
    readonly name: string;
    readonly frameWidth: number;
    readonly frameHeight: number;
    /** `frame_count` as the manifest writes it. */
    readonly frameCount: number;
    /** Per-frame hold, in game ticks (1/60 s), as the manifest writes it. */
    readonly durations: readonly number[];
    readonly totalTicks: number;
    /** `totalTicks` in ms, the way the sprite manager builds the animation (tick = 1000/60 ms). */
    readonly totalMs: number;
    /** The facings the art has, in sheet-row order. */
    readonly directions: readonly Direction8[];
    /** It loops on its own in the game (`isLoopingAnimation`). */
    readonly loops: boolean;
    readonly hasShadow: boolean;
    /** It has offset data: the O overlay's head, body and hand points. */
    readonly hasOffsets: boolean;
    /** The sheet's file name, relative to the variant folder. */
    readonly sheetFile: string | null;
    /** The manifest's durations disagree with its own frame count. */
    readonly durationMismatch: boolean;
}

const TICK_MS = 1000 / 60;

/**
 * Every animation a variant's manifest declares, in the manifest's order.
 * Empty when the variant is not in the manifest. `drawn` answers the facings
 * of a sheet that is in (`SpriteViewerStage.sheetDirections`); before that
 * they are the manifest's word for it, which can leave some out.
 */
export function spriteViewerAnimations(
    manifest: PokemonManifest,
    variantId: string,
    drawn: (animation: string) => readonly Direction8[] | null | undefined = () => null,
): SpriteViewerAnimation[] {
    const animations = manifest.variants[variantId]?.animations ?? {};
    return Object.entries(animations).map(([name, meta]) => {
        const durations = Array.isArray(meta.durations) ? meta.durations : [];
        const totalTicks = durations.reduce((sum, d) => sum + d, 0);
        return {
            name,
            frameWidth: meta.frame_width,
            frameHeight: meta.frame_height,
            frameCount: meta.frame_count,
            durations,
            totalTicks,
            totalMs: Math.round(totalTicks * TICK_MS),
            directions: drawn(name) ?? sheetDirections(`${name}-Anim`, null, meta.available_directions),
            loops: isLoopingAnimation(name),
            hasShadow: !!meta.files?.Shadow,
            hasOffsets: !!meta.files?.offset_data,
            sheetFile: meta.files?.Anim?.image ?? null,
            durationMismatch: durations.length !== meta.frame_count,
        };
    });
}

export interface SheetSize {
    readonly width: number;
    readonly height: number;
}

export interface SheetSizeCheck {
    /** Frame width x frame count, by frame height x direction count. */
    readonly expected: SheetSize;
    readonly actual: SheetSize;
    readonly ok: boolean;
}

/**
 * Does a loaded sheet measure what its manifest row says? A SpriteCollab
 * sheet is one untrimmed grid: a column per frame, a row per facing. A sheet
 * of any other size still loads, and every frame the atlas cuts from it is
 * then off by the difference, which is the bug this flags.
 */
export function checkSheetSize(
    animation: Pick<SpriteViewerAnimation, 'frameWidth' | 'frameHeight' | 'frameCount' | 'directions'>,
    actual: SheetSize,
): SheetSizeCheck {
    const expected = {
        width: animation.frameWidth * animation.frameCount,
        height: animation.frameHeight * animation.directions.length,
    };
    return {
        expected,
        actual,
        ok: expected.width === actual.width && expected.height === actual.height,
    };
}

/** One coat or form a species' manifest has. */
export interface SpriteViewerVariant {
    /** The manifest KEY (`0000`, `0000/0001`), what the sprite manager switches on. */
    readonly id: string;
    /** The manifest's own name for it (`Shiny`, `Mega_X`), underscores as spaces; null for the base. */
    readonly label: string | null;
    readonly traits: SpriteVariantTraits;
    readonly isDefault: boolean;
}

/** Every variant of a manifest, the default first, then in the manifest's order. */
export function spriteViewerVariants(manifest: PokemonManifest): SpriteViewerVariant[] {
    const rows = Object.entries(manifest.variants).map(([id, entry]) => {
        const name = entry.metadata?.name ?? id;
        const traits = variantTraits({ name });
        const plain = !traits.shiny && !traits.mega && !traits.female && !traits.otherForm;
        return {
            id,
            label: plain ? null : name.replace(/_/g, ' '),
            traits,
            isDefault: id === manifest.default_variant,
        };
    });
    return [...rows.filter(v => v.isDefault), ...rows.filter(v => !v.isDefault)];
}

/** A file the viewer asked for and did not get: the dialog names it. */
export interface SpriteViewerMissingFile {
    readonly url: string;
    /** The HTTP status, when the request got that far (404); 0 when it did not. */
    readonly status: number;
}

/** What the stage reports each time the drawn frame changes. */
export interface SpriteViewerFrameState {
    readonly animation: string | null;
    readonly direction: Direction8;
    /** Zero-based index of the frame on screen, or -1 when nothing is drawn. */
    readonly index: number;
    readonly count: number;
    readonly playing: boolean;
}

/** The outcome of loading a species. */
export type SpriteViewerLoadResult =
    | { readonly ok: true; readonly manifest: PokemonManifest; readonly variantId: string }
    | { readonly ok: false; readonly missing: readonly SpriteViewerMissingFile[] };

/**
 * The Phaser half, as the dialog drives it (`sprite-viewer-stage.ts`). Every
 * call is safe before a load has landed and after `destroy`.
 */
export interface SpriteViewerStage {
    /** Load a species' manifest and one variant's first animation through `PokemonSpriteManager`. */
    loadSpecies(id: string, variantId?: string): Promise<SpriteViewerLoadResult>;
    /** Switch the loaded species to another manifest variant. */
    switchVariant(variantId: string): Promise<boolean>;
    /**
     * Paint the loaded species from a spot seed, or go back to the stock
     * spots (null): the same species, coat, animation and frame, on a
     * manager of its own, as the game gives each Spinda. The last seed's
     * painted textures are freed once the new ones are drawn. False when it
     * did not land (a newer pick overtook it, or nothing is loaded).
     */
    setSpots(seed: number | null): Promise<boolean>;
    /** The loaded coat's first standing frame, facing down, painted once per seed (the gallery). */
    spotStills(seeds: readonly number[]): readonly SpottedStill[];
    /** Load (on demand) and play one animation through `PMDAnimationDriver`. */
    play(animation: string, direction: Direction8): Promise<boolean>;
    /** Load every animation of the current variant, for the sheet sweep. */
    loadAll(): Promise<void>;
    setDirection(direction: Direction8): void;
    setLoop(loop: boolean): void;
    /** Playback rate, 1 = the game's own. */
    setSpeed(speed: number): void;
    setShadow(visible: boolean): void;
    setOverlay(visible: boolean): void;
    pause(): void;
    resume(): void;
    /** Pause and move one frame forward (1) or back (-1), wrapping. */
    step(delta: 1 | -1): void;
    /** The loaded sheet's pixel size, or null before it has loaded. */
    sheetSize(animation: string): SheetSize | null;
    /** The facings the loaded sheet draws, in sheet-row order, or null before it has loaded. */
    sheetDirections(animation: string): readonly Direction8[] | null;
    /** Files that failed since the last `loadSpecies`. */
    missingFiles(): readonly SpriteViewerMissingFile[];
    destroy(): void;
}

export interface SpriteViewerStageOptions {
    /** The element the stage's canvas goes in. */
    readonly parent: HTMLElement;
    /** Asset path to URL (`AssetService.getAssetUrl`): the CDN every other sprite load uses. */
    readonly resolveUrl: (rel: string) => string;
    /** Called whenever the drawn frame, animation or play state changes. */
    readonly onFrame: (state: SpriteViewerFrameState) => void;
}

export type SpriteViewerStageFactory = (options: SpriteViewerStageOptions) => Promise<SpriteViewerStage>;

/** How many random seeds the spot gallery shows at once. */
export const SPOT_GALLERY_SIZE = 24;

/**
 * A typed spot seed: decimal digits, or hex after `0x`. Null for anything
 * else, and for a number outside 1 to `SPOT_SEED_MAX`.
 */
export function parseSpotSeed(text: string): number | null {
    const trimmed = text.trim();
    if (!/^(?:\d+|0x[0-9a-f]+)$/i.test(trimmed)) return null;
    const seed = Number(trimmed);
    return isSpotSeed(seed) ? seed : null;
}

/** A seed in hex, eight digits: each pair places one of the four face spots. */
export function spotSeedHex(seed: number): string {
    return `0x${seed.toString(16).toUpperCase().padStart(8, '0')}`;
}

/**
 * The seed `delta` away, wrapping from one end of the range to the other.
 * The stock spots (null) sit between the two ends: next is 1, previous is
 * `SPOT_SEED_MAX`.
 */
export function stepSpotSeed(seed: number | null, delta: 1 | -1): number {
    const next = (seed ?? 0) + delta;
    if (next < 1) return SPOT_SEED_MAX;
    return next > SPOT_SEED_MAX ? 1 : next;
}

/** Playback rates the viewer offers. */
export const SPRITE_VIEWER_SPEEDS: readonly number[] = [0.25, 0.5, 1, 2];

/** How many search results one page of the species list shows. */
export const SPRITE_VIEWER_PAGE_SIZE = 24;

/** The file part of a URL (`.../sprites/0025/0000/Walk-Anim.png` keeps `sprites/0025/0000/Walk-Anim.png`). */
export function missingFileLabel(url: string): string {
    const at = url.indexOf('sprites/');
    if (at !== -1) return url.slice(at).replace(/\?.*$/, '');
    return url.replace(/\?.*$/, '');
}
