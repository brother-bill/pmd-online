import { BALANCE } from './balance.config';
import { DUNGEON_REGISTRY, dungeonNameKey } from './dungeon-registry';
import { THEME_BGM } from './music-registry';
import type { RoomEffects } from './room-effects.config';

/**
 * Wallpapers and floors (design doc 22 §5.3, extended by doc 31 §2.2).
 *
 * Every one of the 104 dungeon atlases carries a complete `wall` and
 * `floor` autotile set, so a wallpaper is nothing but `{ tileset, variant }`
 * for the `wall` section and a floor the same for `floor` — the interior
 * re-skins through the 47-rule autotiler at load. **Two themes per atlas at
 * zero art cost**, sold at the Wares counter as swatches.
 *
 * The gate is the fiction doing the work for free: a theme unlocks when you
 * have CLEARED the dungeon it comes from — "you can only decorate with a
 * place you remember" — so the catalogue grows with the map instead of
 * dumping 208 rows on a player who has seen one forest.
 *
 * Swatches are NOT part of the daily rotation. Like the mega counter, the
 * whole owned catalogue is always available: a decorating decision should
 * never be a week's wait on a dice roll.
 *
 * ## D3: a second shape, and what a room now stores
 *
 * A swatch's ART is one of two shapes (doc 31 §2.2). The `atlas` shape is
 * the original: one static "solid middle" tile out of a dungeon atlas. The
 * `sheet` shape is an ANIMATED `objects/` strip drawn once per cell, at the
 * rate the row states — the row states it rather than `ANIMATED_OBJECTS`
 * because these strips are wall and floor FILLS, not props, and a fill has
 * no furniture row to hang a rate off.
 *
 * A sheet row may also carry the atlas pair of the dungeon it came from. It
 * is not a second art choice and the player never sees it as one: it is what
 * the room draws until the strip lands on the CDN, so a swatch whose sheet
 * the pipeline has not exported yet looks exactly like its static twin and
 * starts moving the day the upload happens, with no deploy. `SHADOW_SHEET`
 * in `placed-props.ts` is the same pattern.
 */

export type SwatchSection = 'wall' | 'floor';

/** One static tile out of a dungeon atlas — the original shape (doc 22 §5.3). */
export interface AtlasSwatchRef {
    tileset: string;
    variant: string;
}

/**
 * An animated `objects/` strip, drawn per cell (doc 31 §2.2, D3).
 *
 * `tileset`/`variant` are the STILL FALLBACK described in the file header,
 * not a second choice: `skinFor()` prefers the strip and falls back to them.
 */
export interface SheetSwatchRef {
    /** `objects/manifest.json` key. */
    sheet: string;
    fps: number;
    tileset?: string;
    variant?: string;
}

/**
 * What a room stores for its wallpaper/floor choice (doc 22 §4).
 *
 * Discriminated STRUCTURALLY, on the presence of `sheet`, rather than by a
 * `kind` tag: every room already saved on every device carries the bare
 * `{ tileset, variant }` pair, and a tag would mean either a save migration
 * or a `kind` that is absent exactly where it is needed. `isSheetSwatch` is
 * the one test.
 */
export type SwatchRef = AtlasSwatchRef | SheetSwatchRef;

/** What the registry row declares — the ref, plus which shape it is. */
export type SwatchArt =
    | ({ kind: 'atlas' } & AtlasSwatchRef)
    | ({ kind: 'sheet' } & SheetSwatchRef);

export interface SwatchDef {
    /** ItemDef id: `swatch_<wall|floor>_<tileset lowercased>`. */
    id: string;
    section: SwatchSection;
    /** Where the cells are drawn from (doc 31 §2.2). */
    art: SwatchArt;
    /** Dungeon whose clear unlocks this theme for purchase. */
    dungeonId: string;
    /**
     * The name in English — a static theme's name is the place's name. The
     * fallback and the bag item's name; a player-facing reader shows
     * `themeKey`.
     */
    themeName: string;
    /**
     * The pack key of the name: the dungeon's `dungeon.name.<id>` for a
     * static theme, the row's own `story.home.swatch.<slug>` for a
     * sheet-shaped one.
     */
    themeKey: string;
    /** Room-scoped effects this surface carries (doc 31 §2.2). */
    effects?: RoomEffects;
    /**
     * Never offered again (owner 2026-12-21, #7148 item 5): off the Wares
     * shelf and out of the editor's list, through `swatchOffered`. The row
     * stays so a room already wearing it keeps drawing it and keeps its
     * effects, and an owned copy still sells back. See
     * `RETIRED_SHEET_SWATCH_ROWS`.
     */
    retired?: true;
    /**
     * A named dungeon floor: its `sheet` key is only the name saves carry,
     * no strip is coming, and it draws its dungeon's still floor tile, which
     * IS its art. Offered like any swatch. See `STILL_FLOOR_SWATCH_ROWS`.
     */
    stillTile?: true;
}

/** Variant '0' is every atlas's authored default (DungeonDataManager). */
const DEFAULT_VARIANT = '0';

const SECTION_TEXTURE: Record<SwatchSection, string> = {
    wall: 'Bow_Pink.None',
    floor: 'Bow_Silver.None',
};

/** Bag icon for a swatch — one existing CDN item sprite per section. */
export function swatchTexture(section: SwatchSection): string {
    return SECTION_TEXTURE[section];
}

/** True for the animated shape — the one test, see `SwatchRef`. */
export function isSheetSwatch(ref: SwatchRef | undefined): ref is SheetSwatchRef {
    return !!ref && typeof (ref as SheetSwatchRef).sheet === 'string' && !!(ref as SheetSwatchRef).sheet;
}

/**
 * A sheet row still waiting on its strip: what doc 31 §7's art ledger lists.
 * Neither a retired wall nor a named still floor is (#7148 item 5).
 */
export function awaitsStrip(def: SwatchDef): boolean {
    return def.art.kind === 'sheet' && !def.retired && !def.stillTile;
}

/** The atlas pair a ref draws from, which for a sheet ref is its fallback. */
export function atlasSwatch(ref: SwatchRef | undefined): AtlasSwatchRef | undefined {
    if (!ref) return undefined;
    const { tileset, variant } = ref as AtlasSwatchRef;
    return tileset && variant ? { tileset, variant } : undefined;
}

// ─── the animated rows (doc 31 §2.2, D3) ───

/**
 * Rate bounds for a sheet swatch, shared with the sanitiser.
 *
 * The upper bound is `animated-objects.config.spec.ts`'s: 24 fps is already
 * past what a 4-frame fill strip reads as, and a peer that sends 10,000 would
 * otherwise have us register an animation nothing can see.
 */
export const MIN_SWATCH_FPS = 1;
export const MAX_SWATCH_FPS = 24;

/** The rate a sheet swatch plays at when a save carries none. */
export const DEFAULT_SWATCH_FPS = 6;

interface SheetSwatchRow {
    /** Id tail: the row is `swatch_<section>_<slug>`. */
    slug: string;
    section: SwatchSection;
    /** `objects/manifest.json` key. */
    sheet: string;
    fps: number;
    /** Dungeon whose clear unlocks it; its atlas is the still fallback. */
    dungeonId: string;
    /** Display name — an animated theme says what it does, not just where. */
    themeName: string;
    /** Its pack key, spelled out (never built from `slug`). */
    themeKey: string;
    effects?: RoomEffects;
}

/**
 * The sheet-backed swatches offered today: three strips the dump already
 * ships under `objects/` and the game already loads (they are in
 * `ANIMATED_OBJECTS` for their prop use). Tiled one frame per cell they read
 * as a moving fill.
 *
 * There used to be a second batch here, written against D5's naming rule for
 * fill strips the exporter never produced; those rows are
 * `RETIRED_SHEET_SWATCH_ROWS` (the walls) and `STILL_FLOOR_SWATCH_ROWS` (the
 * floors) now. A strip that lands one day gets a new row here, and nothing
 * else in the app knows the key.
 */
const SHEET_SWATCH_ROWS: readonly SheetSwatchRow[] = [
    {
        slug: 'tidepool',
        section: 'floor',
        sheet: 'Sea_Cradle.None',
        fps: 6,
        dungeonId: 'stormy-sea',
        themeName: 'Stormy Sea Tidepool',
        themeKey: 'story.home.swatch.tidepool',
        effects: { mood: 'restful', light: 'moonlit', bgm: THEME_BGM.water },
    },
    {
        slug: 'updraft',
        section: 'wall',
        sheet: 'Updraft.None',
        fps: 15,
        dungeonId: 'sky-tower',
        themeName: 'Sky Tower Updraft',
        themeKey: 'story.home.swatch.updraft',
        effects: { mood: 'lively', light: 'dawn' },
    },
    {
        slug: 'signal',
        section: 'floor',
        sheet: 'Tile_Signal.None',
        fps: 8,
        dungeonId: 'electric-maze',
        themeName: 'Electric Maze Signal',
        themeKey: 'story.home.swatch.signal',
        effects: { ambience: 'sparkles', mood: 'lively' },
    },
];

/**
 * The two animated walls whose strip never reached the CDN, retired by the
 * owner (2026-12-19 decision page, narrowed to the walls on 2026-12-21:
 * "We don't need these walls anymore since we have new textures coming from
 * an asset pack"; #7148 item 5; the before shots are in
 * `docs/art/home-surfaces/dropped/`). Each was written against D5's naming
 * rule for a fill strip the exporter never produced, so it only ever drew
 * its dungeon's still wall tile.
 *
 * Retired, not deleted: a room saves the ref, not the id (doc 22 §4), so a
 * room already wearing one draws that still tile exactly as before, and its
 * effects still resolve through `swatchForRef`, which needs the row. An owned
 * copy stays an item and sells back at the Wares counter. What changes is
 * that `swatchOffered` refuses it: off the shelf, out of the editor's list.
 * They are a separate list so doc 31 §7's ledger
 * (`scripts/audit-placeholder-art.ts`) no longer asks for their art.
 */
const RETIRED_SHEET_SWATCH_ROWS: readonly SheetSwatchRow[] = [
    {
        slug: 'crystalglow',
        section: 'wall',
        sheet: 'Wall_CrystalCave1.None',
        fps: 6,
        dungeonId: 'crystal-cave',
        themeName: 'Crystal Cave Glow',
        themeKey: 'story.home.swatch.crystalglow',
        effects: { ambience: 'sparkles', light: 'moonlit' },
    },
    {
        slug: 'steam',
        section: 'wall',
        sheet: 'Wall_SteamCave.None',
        fps: 8,
        dungeonId: 'steam-cave',
        themeName: 'Steam Cave Vents',
        themeKey: 'story.home.swatch.steam',
        effects: { light: 'gloom', mood: 'solemn' },
    },
];

/**
 * Three named dungeon floors (owner 2026-12-21, #7148 item 5: "The floors can
 * stay as 2d options using those dungeon tiles"). Each draws its dungeon's
 * still floor tile, under its own name and with its own effects, and is
 * offered like any swatch. Miracle Sea's and Waterfall Pond's plain floors
 * are graded unsuited, so these rows are the only way to lay those tiles.
 *
 * They were written as animated strips against D5's naming rule, and no
 * strip was ever exported or is coming. The `sheet` key stays only because
 * it is the identity every room already wearing one saved (`refKey`): written
 * as a plain atlas ref, a row would collide with the plain floor swatch of
 * the same tileset and lend that swatch its effects. So the key names
 * nothing on the CDN, the renderer finds no strip for it and draws the still
 * tile, and doc 31 §7's ledger does not list them.
 */
const STILL_FLOOR_SWATCH_ROWS: readonly SheetSwatchRow[] = [
    {
        slug: 'lavaflow',
        section: 'floor',
        sheet: 'Floor_MagmaCavern2.None',
        fps: 8,
        dungeonId: 'magma-cavern',
        themeName: 'Magma Cavern Lavaflow',
        themeKey: 'story.home.swatch.lavaflow',
        effects: { light: 'candle', mood: 'solemn' },
    },
    {
        slug: 'tide',
        section: 'floor',
        sheet: 'Floor_MiracleSea.None',
        fps: 6,
        dungeonId: 'miracle-sea',
        themeName: 'Miracle Sea Tide',
        themeKey: 'story.home.swatch.tide',
        effects: { mood: 'restful' },
    },
    {
        slug: 'shallows',
        section: 'floor',
        sheet: 'Floor_WaterfallPond.None',
        fps: 6,
        dungeonId: 'waterfall-pond',
        themeName: 'Waterfall Pond Shallows',
        themeKey: 'story.home.swatch.shallows',
    },
];

function buildAtlasSwatches(): SwatchDef[] {
    const out: SwatchDef[] = [];
    const seen = new Set<string>();
    // Several dungeons share an atlas; the EARLIEST one owns the unlock, so
    // a theme is never gated behind a later clear than it needs to be.
    for (const dungeon of DUNGEON_REGISTRY) {
        if (seen.has(dungeon.tileset)) continue;
        seen.add(dungeon.tileset);
        for (const section of ['wall', 'floor'] as const) {
            out.push({
                id: `swatch_${section}_${dungeon.tileset.toLowerCase()}`,
                section,
                art: { kind: 'atlas', tileset: dungeon.tileset, variant: DEFAULT_VARIANT },
                dungeonId: dungeon.id,
                themeName: dungeon.displayName,
                themeKey: dungeonNameKey(dungeon.id),
            });
        }
    }
    return out;
}

type SheetRowStatus = 'offered' | 'retired' | 'stillTile';

function buildSheetSwatches(rows: readonly SheetSwatchRow[], status: SheetRowStatus): SwatchDef[] {
    return rows.map(row => {
        // The still fallback is DERIVED from the unlock, never typed twice: a
        // row cannot name one dungeon and fall back to another's walls.
        const dungeon = DUNGEON_REGISTRY.find(d => d.id === row.dungeonId);
        return {
            id: `swatch_${row.section}_${row.slug}`,
            section: row.section,
            art: {
                kind: 'sheet' as const,
                sheet: row.sheet,
                fps: row.fps,
                ...(dungeon ? { tileset: dungeon.tileset, variant: DEFAULT_VARIANT } : {}),
            },
            dungeonId: row.dungeonId,
            themeName: row.themeName,
            themeKey: row.themeKey,
            ...(row.effects ? { effects: row.effects } : {}),
            ...(status === 'retired' ? { retired: true as const } : {}),
            ...(status === 'stillTile' ? { stillTile: true as const } : {}),
        };
    });
}

export const SWATCH_REGISTRY: Record<string, SwatchDef> = Object.fromEntries(
    [
        ...buildAtlasSwatches(),
        ...buildSheetSwatches(SHEET_SWATCH_ROWS, 'offered'),
        ...buildSheetSwatches(RETIRED_SHEET_SWATCH_ROWS, 'retired'),
        ...buildSheetSwatches(STILL_FLOOR_SWATCH_ROWS, 'stillTile'),
    ].map(s => [s.id, s]),
);

export const SWATCH_LIST: readonly SwatchDef[] = Object.values(SWATCH_REGISTRY);

export function getSwatchDef(id: string): SwatchDef | undefined {
    return SWATCH_REGISTRY[id];
}

/** Price is flat per swatch — a wallpaper and a floor cost the same. */
export function swatchPrice(): { buy: number; sell: number } {
    return { buy: BALANCE.wallpaperPrice, sell: BALANCE.swatchSellPrice };
}

/**
 * The swatches a save may buy: those whose dungeon has been cleared
 * (doc 22 §5.3). Pure over the cleared set, so two players who cleared the
 * same dungeons see the same catalogue.
 */
export function unlockedSwatches(cleared: ReadonlySet<string>): SwatchDef[] {
    return SWATCH_LIST.filter(s => cleared.has(s.dungeonId));
}

/** The ref a swatch writes onto a room — the art, without the shape tag. */
export function swatchRef(def: SwatchDef): SwatchRef {
    if (def.art.kind === 'sheet') {
        const { sheet, fps, tileset, variant } = def.art;
        return { sheet, fps, ...(tileset && variant ? { tileset, variant } : {}) };
    }
    return { tileset: def.art.tileset, variant: def.art.variant };
}

// ─── ref → row, for the effects resolver ───

/**
 * Index key for a ref. The SHEET alone identifies a sheet row — the still
 * fallback is not part of the identity, so a save written before a row grew
 * (or lost) its fallback still resolves to the same swatch.
 */
function refKey(section: SwatchSection, ref: SwatchRef): string {
    if (isSheetSwatch(ref)) return `${section}|sheet|${ref.sheet}`;
    const atlas = ref as AtlasSwatchRef;
    return `${section}|atlas|${atlas.tileset}|${atlas.variant}`;
}

const BY_REF = new Map<string, SwatchDef>(
    SWATCH_LIST.map(def => [refKey(def.section, swatchRef(def)), def]),
);

/**
 * The row a room's stored ref came from, or undefined for a ref this build
 * does not know (a save from a later build, a peer's snapshot).
 *
 * This is how a wallpaper's EFFECTS are found again: the room stores the art,
 * not the swatch id — doc 22 §4's shape, and the reason a visitor computing
 * effects from a snapshot gets the same answer as the owner computing them
 * from the save.
 */
export function swatchForRef(
    section: SwatchSection,
    ref: SwatchRef | undefined,
): SwatchDef | undefined {
    return ref ? BY_REF.get(refKey(section, ref)) : undefined;
}

/** Effects carried by whatever row this ref came from (none if unknown). */
export function swatchEffects(
    section: SwatchSection,
    ref: SwatchRef | undefined,
): RoomEffects | undefined {
    return swatchForRef(section, ref)?.effects;
}

// ─── sanitising ───

const clampFps = (value: unknown): number => {
    const n = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : NaN;
    if (!Number.isFinite(n)) return DEFAULT_SWATCH_FPS;
    return Math.max(MIN_SWATCH_FPS, Math.min(MAX_SWATCH_FPS, n));
};

/**
 * Read a swatch ref out of anything at all — a save row, a peer's snapshot,
 * an api-time response body — or `undefined`.
 *
 * Shared by `home-snapshot.ts` (MP-1's gate) and the editor store's
 * hydration, because "what is a legal swatch" is one question and having two
 * answers is how a shape gets dropped on one path and trusted on the other.
 *
 * Never throws, never trusts: strings are truncated, the rate is clamped into
 * the band an animation can actually play at, and a sheet key that is not in
 * the live `objects/` manifest simply never loads (the loader only requests
 * keys it has an entry for), so a hostile `sheet` cannot name a URL.
 */
export function sanitizeSwatchRef(value: unknown, maxLength = 32): SwatchRef | undefined {
    if (typeof value !== 'object' || value === null) return undefined;
    const raw = value as Record<string, unknown>;
    const str = (key: string): string =>
        typeof raw[key] === 'string' ? (raw[key] as string).slice(0, maxLength) : '';

    const sheet = str('sheet');
    const tileset = str('tileset');
    const variant = str('variant');
    if (sheet) {
        return {
            sheet,
            fps: clampFps(raw['fps']),
            ...(tileset && variant ? { tileset, variant } : {}),
        };
    }
    // A swatch that names no atlas is not an error — the room just draws in
    // flat colour, which `buildInteriorSet` already handles.
    return tileset && variant ? { tileset, variant } : undefined;
}
