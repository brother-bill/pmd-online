import type Phaser from 'phaser';
import { BALANCE } from '../../config/balance.config';
import { UI_PHONE_LAYOUT_QUERY } from '../../config/ui-scale.config';
import { detectGraphicsDevice, type GraphicsNavigator } from '../graphics/graphics-settings';
import { removeAnimation } from './remove-animation';

/**
 * A texture budget for town-map art, with least-recently-used eviction
 * (#3298, from the 2026-11-01 consolidation audit).
 *
 * Every town map leaves its art in the game when it is left: its painting,
 * the sheets it loaded or baked under its own name, the square's v5 atlas,
 * the plot's furniture. Pokémon sheets were already evicted on every entry
 * (`PokemonLoaderService.unloadAllExcept`); nothing else was, so a session
 * that walks the town keeps every map it ever saw. This holds that art to a
 * budget (`BALANCE.districtTextureBudget`, lower on a phone) and, past it,
 * drops the map visited longest ago first.
 *
 * The rules, which `district-texture-budget.spec.ts` pins:
 *  - The sweep runs on scene ENTRY, once the entering map is revealed, never
 *    on shutdown (the sprite rule in CLAUDE.md: a transition starts the next
 *    scene first). By the reveal the scene that was left has shut down,
 *    which is what makes its art a candidate at all.
 *  - A texture is a candidate only when every scene that claims it is shut
 *    down (or never started). The entering scene's claims, and those of any
 *    scene still running, paused or asleep, are never touched.
 *  - Nor is anything a live scene displays, whoever claimed it: the display
 *    lists of every live scene are read first, so a cutscene's or another
 *    map's image of a texture vetoes it.
 *  - Oldest visit first; within one visit, the largest texture first.
 *  - Evicting a texture also removes the global animations cut from it,
 *    because `scene.anims.exists(key)` would otherwise hand the next visit an
 *    animation over a destroyed texture. Every loader of this art asks
 *    `textures.exists` before it loads or bakes, so a map that comes back
 *    fetches (usually from the HTTP cache) what it lost.
 *
 * State hangs off the game's texture registry (a WeakMap on
 * `scene.textures`), never the process, for the reason the sprite refcounts
 * do (CLAUDE.md, "Specs share module singletons").
 */

const MIB = 1024 * 1024;

/** Phaser's own textures (`TextureManager.boot`): never listed, never counted. */
const PHASER_BUILT_INS = new Set(['__DEFAULT', '__MISSING', '__WHITE', '__NORMAL']);

/**
 * `Phaser.Scenes.INIT` and `.SHUTDOWN` (phaser `src/scene/const.js`).
 * Copied, because `Phaser.Scenes` in the spec module mock is the events
 * table; anything strictly between the two is a scene that is starting,
 * running, paused or asleep, and so still owns what it shows. INIT is a
 * scene that was added and booted but never started (the title screen on
 * a `?title=0` load): it shows nothing and owns nothing.
 */
const SCENE_INIT = 1;
const SCENE_SHUTDOWN = 8;

export interface TextureRow {
    key: string;
    bytes: number;
}

export interface TextureBudgetPlan {
    /** Keys to remove, in eviction order. */
    evict: string[];
    /** Bytes of tracked (town-map) art before the sweep. */
    trackedBytes: number;
    /** …and after it. */
    afterBytes: number;
    budgetBytes: number;
}

export interface TextureEviction {
    key: string;
    bytes: number;
    /** The scene whose entry evicted it. */
    by: string;
}

interface Visit {
    seq: number;
    prefixes: readonly string[];
    held: Set<string>;
}

/**
 * What each scene's latest visit claims, and when each tracked texture was
 * last claimed. Pure bookkeeping: `plan` reads a texture list and returns
 * what to remove; `sweepDistrictTextures` is the part that touches Phaser.
 */
export class DistrictTextureLedger {
    private seq = 0;
    private readonly visits = new Map<string, Visit>();
    private readonly lastUsed = new Map<string, number>();
    private readonly log: TextureEviction[] = [];
    lastPlan: TextureBudgetPlan | null = null;
    /** A probe's budget in place of the device's (`__pmdTestApi.textureBudget({ mb })`); null for the device's. */
    budgetOverrideBytes: number | null = null;

    /** A scene's visit starts: what its previous visit held is no longer its claim. */
    beginVisit(sceneKey: string, prefixes: readonly string[] = []): void {
        this.visits.set(sceneKey, { seq: ++this.seq, prefixes: [...prefixes], held: new Set() });
    }

    /** The key prefixes this visit owns (its map's namespace), once the map is known. */
    declarePrefixes(sceneKey: string, prefixes: readonly string[]): void {
        this.visit(sceneKey).prefixes = [...prefixes];
    }

    /** Textures this visit uses by name (a painting, including another map's). */
    hold(sceneKey: string, keys: Iterable<string>): void {
        const visit = this.visit(sceneKey);
        for (const key of keys) {
            visit.held.add(key);
            // Dated now, not at the next sweep: a visit left before its reveal still ages its art.
            this.lastUsed.set(key, Math.max(this.lastUsed.get(key) ?? 0, visit.seq));
        }
    }

    /**
     * What to evict so tracked art fits `budgetBytes`. `live` answers whether
     * a scene still owns its claims; `inUse` is every texture a live scene
     * displays.
     */
    plan(
        rows: readonly TextureRow[],
        live: (sceneKey: string) => boolean,
        inUse: ReadonlySet<string>,
        budgetBytes: number,
    ): TextureBudgetPlan {
        const present = new Set<string>();
        const candidates: (TextureRow & { seq: number })[] = [];
        let trackedBytes = 0;
        for (const row of rows) {
            present.add(row.key);
            let owned = false;
            let protectedRow = inUse.has(row.key);
            for (const [sceneKey, visit] of this.visits) {
                if (!visit.held.has(row.key) && !visit.prefixes.some(prefix => row.key.startsWith(prefix))) continue;
                owned = true;
                this.lastUsed.set(row.key, Math.max(this.lastUsed.get(row.key) ?? 0, visit.seq));
                if (live(sceneKey)) protectedRow = true;
            }
            const seq = this.lastUsed.get(row.key);
            // Never claimed by a town map: not this budget's to spend.
            if (!owned && seq === undefined) continue;
            trackedBytes += row.bytes;
            if (!protectedRow) candidates.push({ ...row, seq: seq ?? 0 });
        }
        for (const key of [...this.lastUsed.keys()]) if (!present.has(key)) this.lastUsed.delete(key);

        candidates.sort((a, b) => a.seq - b.seq || b.bytes - a.bytes || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
        const evict: string[] = [];
        let afterBytes = trackedBytes;
        for (const row of candidates) {
            if (afterBytes <= budgetBytes) break;
            evict.push(row.key);
            afterBytes -= row.bytes;
        }
        return { evict, trackedBytes, afterBytes, budgetBytes };
    }

    /** A texture is gone: forget it, and log it for the readout. */
    evicted(eviction: TextureEviction): void {
        this.lastUsed.delete(eviction.key);
        this.log.push(eviction);
        const over = this.log.length - BALANCE.districtTextureBudget.logEntries;
        if (over > 0) this.log.splice(0, over);
    }

    evictions(): readonly TextureEviction[] {
        return this.log;
    }

    private visit(sceneKey: string): Visit {
        let visit = this.visits.get(sceneKey);
        if (!visit) {
            visit = { seq: ++this.seq, prefixes: [], held: new Set() };
            this.visits.set(sceneKey, visit);
        }
        return visit;
    }
}

const ledgers = new WeakMap<object, DistrictTextureLedger>();

/** The ledger of the game that owns `textures` (one per registry). */
export function districtTextureLedger(textures: object): DistrictTextureLedger {
    let ledger = ledgers.get(textures);
    if (!ledger) {
        ledger = new DistrictTextureLedger();
        ledgers.set(textures, ledger);
    }
    return ledger;
}

/** The key prefixes a map's own art is named under (`districtCacheKey`, and `district:<key>:` for its layers). */
export function districtTexturePrefixes(cacheKey: string): string[] {
    return [`${cacheKey}-`, `${cacheKey}:`, `district:${cacheKey}:`];
}

type TextureList = Record<string, { source?: readonly { width?: number; height?: number }[] }>;

/** Every texture in the registry with an RGBA estimate of its size (what the GPU holds for it). */
export function textureRows(textures: Phaser.Textures.TextureManager): TextureRow[] {
    const list = (textures as unknown as { list: TextureList }).list;
    const rows: TextureRow[] = [];
    for (const key of Object.keys(list)) {
        if (PHASER_BUILT_INS.has(key)) continue;
        let bytes = 0;
        for (const source of list[key]?.source ?? []) bytes += (source.width ?? 0) * (source.height ?? 0) * 4;
        rows.push({ key, bytes });
    }
    return rows;
}

interface SceneLike {
    sys: { settings: { status: number }; displayList?: { list?: readonly unknown[] } };
}

/** Is this scene starting, running, paused or asleep (so its claims and display stand)? */
export function sceneIsLive(scene: SceneLike | null | undefined): boolean {
    const status = scene?.sys?.settings?.status;
    return typeof status === 'number' && status > SCENE_INIT && status < SCENE_SHUTDOWN;
}

/** Every texture key a live scene's display list draws, containers and tilemap tilesets included. */
export function texturesOnScreen(scenes: readonly SceneLike[]): Set<string> {
    const keys = new Set<string>();
    const visit = (object: unknown, depth: number): void => {
        if (!object || typeof object !== 'object' || depth > 32) return;
        const node = object as {
            texture?: { key?: unknown };
            list?: unknown;
            tileset?: unknown;
            image?: { key?: unknown };
        };
        if (typeof node.texture?.key === 'string') keys.add(node.texture.key);
        if (Array.isArray(node.list)) for (const child of node.list) visit(child, depth + 1);
        if (Array.isArray(node.tileset)) {
            for (const tileset of node.tileset as { image?: { key?: unknown } }[]) {
                if (typeof tileset?.image?.key === 'string') keys.add(tileset.image.key);
            }
        }
    };
    for (const scene of scenes) {
        if (!sceneIsLive(scene)) continue;
        for (const object of scene.sys.displayList?.list ?? []) visit(object, 0);
    }
    return keys;
}

/** A phone, by its user agent or its screen: the device whose browser ends a tab over its memory. */
export function isPhoneDevice(
    nav: GraphicsNavigator | undefined = typeof navigator === 'undefined' ? undefined : navigator as GraphicsNavigator,
    phoneScreen: boolean = matchesPhoneScreen(),
): boolean {
    return detectGraphicsDevice('', nav, phoneScreen).mobile;
}

/** The budget for this device: a phone (UA or a phone-sized screen) gets the lower one. */
export function districtTextureBudgetBytes(
    nav: GraphicsNavigator | undefined = typeof navigator === 'undefined' ? undefined : navigator as GraphicsNavigator,
    phoneScreen: boolean = matchesPhoneScreen(),
): number {
    const budget = BALANCE.districtTextureBudget;
    return (isPhoneDevice(nav, phoneScreen) ? budget.phoneMb : budget.desktopMb) * MIB;
}

function matchesPhoneScreen(): boolean {
    try {
        return typeof matchMedia === 'function' && matchMedia(UI_PHONE_LAYOUT_QUERY).matches;
    } catch {
        return false;
    }
}

interface AnimationLike {
    key: string;
    frames?: readonly { textureKey?: string }[];
}

/**
 * Remove a texture and every global animation whose frames are cut from it.
 * Shared with the front door's release (`front-door-textures.ts`).
 */
export function removeTexture(scene: Phaser.Scene, key: string): void {
    const anims = scene.anims as unknown as {
        anims?: { getArray?: () => AnimationLike[] };
        remove?: (key: string) => unknown;
    } | undefined;
    for (const animation of anims?.anims?.getArray?.() ?? []) {
        if (anims?.remove && animation.frames?.some(frame => frame.textureKey === key)) removeAnimation(anims as { remove(key: string): unknown }, animation.key);
    }
    if (scene.textures.exists(key)) scene.textures.remove(key);
}

/**
 * The entry-side sweep: plan against the live registry and evict.
 * Call it once the entering scene is revealed (`DistrictScene.onCreate`).
 */
export function sweepDistrictTextures(scene: Phaser.Scene, budget?: number): TextureBudgetPlan {
    const ledger = districtTextureLedger(scene.textures);
    const budgetBytes = budget ?? ledger.budgetOverrideBytes ?? districtTextureBudgetBytes();
    const manager = scene.scene.manager as unknown as {
        scenes?: readonly SceneLike[];
        keys?: Record<string, SceneLike | undefined>;
    };
    const scenes = manager.scenes ?? [];
    const live = (sceneKey: string): boolean =>
        sceneKey === scene.scene.key || sceneIsLive(manager.keys?.[sceneKey]);
    const rows = textureRows(scene.textures);
    const bytesOf = new Map(rows.map(row => [row.key, row.bytes]));
    const plan = ledger.plan(rows, live, texturesOnScreen(scenes), budgetBytes);
    for (const key of plan.evict) {
        removeTexture(scene, key);
        ledger.evicted({ key, bytes: bytesOf.get(key) ?? 0, by: scene.scene.key });
    }
    ledger.lastPlan = plan;
    return plan;
}

/** The debug readout (`__pmdTestApi.textureBudget()`): resident texture memory and the budget's state. */
export interface TextureBudgetReport {
    residentCount: number;
    residentMb: number;
    trackedMb: number | null;
    budgetMb: number;
    evictions: readonly TextureEviction[];
    largest: { key: string; mb: number }[];
}

export function textureBudgetReport(textures: Phaser.Textures.TextureManager): TextureBudgetReport {
    const rows = textureRows(textures);
    const ledger = districtTextureLedger(textures);
    const mb = (bytes: number) => Math.round((bytes / MIB) * 100) / 100;
    return {
        residentCount: rows.length,
        residentMb: mb(rows.reduce((sum, row) => sum + row.bytes, 0)),
        trackedMb: ledger.lastPlan ? mb(ledger.lastPlan.afterBytes) : null,
        budgetMb: mb(ledger.lastPlan?.budgetBytes ?? ledger.budgetOverrideBytes ?? districtTextureBudgetBytes()),
        evictions: [...ledger.evictions()],
        largest: [...rows].sort((a, b) => b.bytes - a.bytes).slice(0, 10).map(row => ({ key: row.key, mb: mb(row.bytes) })),
    };
}

/** A Pokémon sheet's key: `<Animation>_<Anim|Shadow|Offsets>_<dex>_<coat>` (`PokemonSpriteManager`). */
const POKEMON_SHEET = /_(?:Anim|Shadow|Offsets)_(\d{4})_/;

/** The Pokémon sheets the registry holds: how many species, how many sheets, how big (a run's own growth, PMD-ONLINE-HA). */
export function pokemonSheetsHeld(textures: Phaser.Textures.TextureManager): { species: number; sheets: number; mb: number } {
    const species = new Set<string>();
    let sheets = 0;
    let bytes = 0;
    for (const row of textureRows(textures)) {
        const dex = POKEMON_SHEET.exec(row.key)?.[1];
        if (!dex) continue;
        species.add(dex);
        sheets++;
        bytes += row.bytes;
    }
    return { species: species.size, sheets, mb: Math.round((bytes / MIB) * 100) / 100 };
}

/** One line for the console after a sweep, like the `[Sprites]` line. */
export function formatTextureSweep(scene: string, plan: TextureBudgetPlan, residentBytes: number): string {
    const mb = (bytes: number) => (bytes / MIB).toFixed(1);
    return `[Textures] ${scene}: resident ${mb(residentBytes)} MB · town art ${mb(plan.afterBytes)}/${mb(plan.budgetBytes)} MB` +
        (plan.evict.length ? ` · evicted ${plan.evict.length} (${mb(plan.trackedBytes - plan.afterBytes)} MB)` : '');
}
