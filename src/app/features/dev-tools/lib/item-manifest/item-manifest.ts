import { BOARD_REWARD_POOLS } from '@singularity/pmd-contracts';
import { ACCESSORIES, WARDROBE_WARES, cardBadgeFor, isEarnedAccessory, wardrobeKey } from '../../../../shared/config/accessories.config';
import type { ManifestKind, ReleaseRow } from '../../../../shared/config/catalog/releases';
import { RELEASES } from '../../../../shared/config/catalog/releases';
import { CRAFT_RECIPES, craftRecipeForEarnedBy } from '../../../../shared/config/craft-recipes.config';
import type { CraftRecipeDef } from '../../../../shared/config/craft-recipes.config';
import { DEPOSIT_BOXES } from '../../../../shared/config/deposit-box.config';
import { DUNGEON_REGISTRY, dungeonLevel } from '../../../../shared/config/dungeon-registry';
import { EMOTE_REGISTRY } from '../../../../shared/config/emotes/emote-registry';
import type { EmoteDef } from '../../../../shared/config/emotes/emote-registry';
import { FLOWER_SPECIES, FLOWER_SPECIES_DEFS, wildRowFor } from '../../../../shared/config/flower-genetics';
import { getFurniturePiece } from '../../../../shared/config/furniture-registry';
import type { FurniturePiece } from '../../../../shared/config/furniture-registry';
import { isReplacedFurniture } from '../../../../shared/config/furniture-old.config';
import { GARDEN_CAN_IDS, ITEM_REGISTRY, isHeldBackItem, POKE_MONEY_ITEM_ID, WATERING_CAN_ID } from '../../../../shared/config/item-registry';
import type { ItemDef } from '../../../../shared/config/item-registry';
import { dungeonStallCandidates } from '../../../../shared/config/shops/kecleon-shop.config';
import {
    WORKSHOP_MATERIALS,
    WORKSHOP_STATIONS,
    WORKSHOP_TOOLS,
    dailyShopCandidates,
    isCraftGated,
    isWaresRollCandidate,
} from '../../../../shared/config/shops/shop.config';
import { tmStallPool } from '../../../../shared/config/shops/tm-stall.config';
import { SWATCH_REGISTRY } from '../../../../shared/config/swatch-registry';
import type { SwatchDef } from '../../../../shared/config/swatch-registry';
import { itemSources } from '../../../../shared/lib/items/treasure-rates';
import { dungeonName, grantTableSources } from './grant-tables';
import type {
    ManifestAvailability,
    ManifestEntry,
    ManifestOwnership,
    ManifestPlaceholder,
    ManifestSource,
    ManifestSourceKind,
} from './manifest-entry';

/**
 * The item manifest (design doc 43 §2, ticket M1; owner 2026-12-19): every
 * obtainable thing in the game, one entry each, and every place it comes
 * from.
 *
 * It is a JOIN, never a copy. The registries say what a thing IS
 * (`ITEM_REGISTRY` with the furniture and swatch rows folded in,
 * `ACCESSORIES`, `EMOTE_REGISTRY`); the tables the game hands things out
 * from say who gives it (the Kecleon counters and stalls, the floor pools,
 * the deposit boxes, the Wares shelves, the recipes, the prize walls, the
 * board's reward pools, ...); the authored sidecar
 * (`shared/config/catalog/releases.ts`) adds what neither can say. Each
 * source here is read off the same table the game draws from, through the
 * same helper (`itemSources`, `dailyShopCandidates`, `isWaresRollCandidate`,
 * `depositBoxPrizesFor` through `itemSources`, ...), so a retune moves the
 * manifest with it and nothing here can disagree with the game.
 *
 * What it is for:
 *
 * - `item-manifest.spec.ts`'s validators (doc 43 §2.3): an id no source
 *   offers fails, which is how the nine prize rows of doc 43 §1.3 went
 *   unnoticed for months;
 * - the F3 asset map's Catalog tab: every entry, its sources, its art state;
 * - `item-manifest.generated.json` (`pnpm run generate:item-manifest`), the
 *   same view serialized for what cannot import app source.
 *
 * It decides nothing: the counters, prize dialogs and api-time's stalls
 * still do. Availability windows, seasons and events are doc 43 §3 (tickets
 * M3, M4) and `introducedIn` is M2; until those land every entry is
 * `always` available and carries no version.
 */

export type {
    ManifestAvailability,
    ManifestEntry,
    ManifestOwnership,
    ManifestPlaceholder,
    ManifestSource,
    ManifestSourceKind,
} from './manifest-entry';

export interface ItemManifestOptions {
    /**
     * Every `objects/` manifest key the CDN carries: the committed fixture
     * for the generator and the spec, the LIVE manifest in the asset map.
     * Absent, no sheet is judged missing.
     */
    readonly objectSheets?: ReadonlySet<string>;
    /** The en pack's string for a key, for the names only a pack carries (accessories, emotes). */
    readonly english?: (key: string) => string | undefined;
}

const ALWAYS: ManifestAvailability = Object.freeze({ kind: 'always' });

export function manifestKey(kind: ManifestKind, id: string): string {
    return `${kind}:${id}`;
}

// ─── the sources, one table at a time ───

/** A source index: manifest key → its sources, in the order they were added. */
type SourceIndex = Map<string, ManifestSource[]>;

function add(index: SourceIndex, key: string, kind: ManifestSourceKind, via: string): void {
    const list = index.get(key);
    if (!list) {
        index.set(key, [{ kind, via }]);
        return;
    }
    if (!list.some(source => source.kind === kind && source.via === via)) list.push({ kind, via });
}

/** The deepest dungeon level any table is tuned for: every stall's level gate is open there. */
function deepestDungeonLevel(): number {
    return Math.max(...DUNGEON_REGISTRY.map(dungeon => dungeonLevel(dungeon.index)));
}

/** `ITEM_REGISTRY` key for an item or furniture or swatch row. */
function registryKey(id: string): string {
    if (getFurniturePiece(id)) return manifestKey('furniture', id);
    if (SWATCH_REGISTRY[id]) return manifestKey('swatch', id);
    return manifestKey('item', id);
}

/** The counters, stalls, floors and boxes: `itemSources` plus the counters it leaves out. */
function addShopAndLootSources(index: SourceIndex): void {
    const tmCounter = new Set(dailyShopCandidates('tms').filter(([, p]) => p.shopWeight > 0).map(([id]) => id));
    const deep = deepestDungeonLevel();
    const dungeonStall = new Set(dungeonStallCandidates(deep).map(row => row.key));
    const tmStall = new Set(tmStallPool(deep));
    for (const item of Object.values(ITEM_REGISTRY)) {
        const key = registryKey(item.id);
        const found = itemSources(item.id);
        if (found.greenCounter) add(index, key, 'shop', 'green Kecleon counter');
        if (tmCounter.has(item.id)) add(index, key, 'shop', 'purple Kecleon counter (TMs)');
        if (item.megaStone) add(index, key, 'shop', 'Kecleon mega counter');
        if (item.genderItem && isHeldBackItem(item)) add(index, key, 'loot', "an evolution item's sources, once its switch is on (BALANCE.genderItem)");
        if (item.formeFusion) add(index, key, 'loot', 'its own boss, once its switch is on (BALANCE.fusions)');
        else if (item.formeFor) add(index, key, 'loot', `${item.formeFor}: own boss (BALANCE.${item.formeMask ? 'ogerponMasks' : item.formeFrom ? 'zygardeMega' : item.formeCrown ? 'crownedFormes' : 'formeItems'})`);
        if (found.importStall) add(index, key, 'shop', 'Kecleon Imports at the Post');
        if (dungeonStall.has(item.id)) {
            add(
                index,
                key,
                'stall',
                found.stallFromLevel === null
                    ? 'Kecleon stall on a dungeon floor'
                    : `Kecleon stall on a dungeon floor, from dungeon level ${found.stallFromLevel}`,
            );
        }
        if (tmStall.has(item.id)) add(index, key, 'stall', 'TM stall on a dungeon floor');
        for (const dungeonId of found.stallDungeons) {
            add(index, key, 'stall', `evolution stall in ${dungeonName(dungeonId)}`);
        }
        if (found.floor) {
            add(
                index,
                key,
                'loot',
                found.floorDungeons.length === 0
                    ? 'dungeon floors'
                    : `dungeon floors in ${found.floorDungeons.map(dungeonName).join(', ')}`,
            );
        }
        for (const box of found.boxes) {
            const where = [box.onFloors ? 'floors' : '', box.inChambers ? 'sealed chambers' : ''].filter(Boolean).join(' and ');
            const name = DEPOSIT_BOXES.find(row => row.id === box.boxId)?.name ?? box.boxId;
            add(index, key, 'loot', `${name}, opened by Xatu (found on ${where})`);
        }
    }
}

/** Sudowoodo's Wares counter: the day's roll and its fixed shelves. */
function addWaresSources(index: SourceIndex): void {
    for (const item of Object.values(ITEM_REGISTRY)) {
        if (isWaresRollCandidate(item.id)) add(index, registryKey(item.id), 'wares', "Wares counter's daily roll");
    }
    for (const swatch of Object.values(SWATCH_REGISTRY)) {
        add(index, manifestKey('swatch', swatch.id), 'wares', `Wares wallpaper shelf, once ${dungeonName(swatch.dungeonId)} is cleared`);
    }
    for (const id of [WATERING_CAN_ID, ...GARDEN_CAN_IDS]) add(index, registryKey(id), 'wares', 'Wares garden shelf');
    for (const species of FLOWER_SPECIES) {
        if (FLOWER_SPECIES_DEFS[species].retired) continue;
        add(index, registryKey(wildRowFor(species)), 'wares', 'Wares garden shelf, once the Garden Ledger has the species');
    }
    for (const id of [...WORKSHOP_STATIONS, ...WORKSHOP_TOOLS, ...WORKSHOP_MATERIALS]) {
        add(index, registryKey(id), 'wares', 'Wares workshop shelf');
    }
    for (const def of ACCESSORIES) {
        if (isEarnedAccessory(def) && def.earnedBy === WARDROBE_WARES && !isCraftGated('accessory', def.id)) {
            add(index, manifestKey('accessory', def.id), 'wares', 'Wares wardrobe shelf');
        }
    }
    for (const emote of EMOTE_REGISTRY) {
        if (emote.source.kind === 'shop') add(index, manifestKey('emote', emote.id), 'wares', 'Wares emote shelf');
    }
}

/** The trade a recipe is made in, all of them at the Crafting Table. */
function stationName(recipe: CraftRecipeDef): string {
    return recipe.station === 'table' ? 'Crafting Table' : `Crafting Table, ${recipe.station} trade`;
}

/** How a recipe is learned, by its source. */
const RECIPE_LEARNED: Readonly<Record<CraftRecipeDef['learn'], string>> = {
    starter: 'a starter recipe',
    scroll: 'once its recipe scroll is learned',
    story: 'once the story teaches its recipe',
};

/** Every recipe's output, at its station. */
function addCraftSources(index: SourceIndex): void {
    for (const recipe of CRAFT_RECIPES) {
        const key =
            recipe.output.kind === 'accessory' ? manifestKey('accessory', recipe.output.id) : registryKey(recipe.output.id);
        add(index, key, 'craft', `${stationName(recipe)} (${RECIPE_LEARNED[recipe.learn]})`);
    }
}

/** The board's reward pools (pmd-contracts), every band. */
function addBoardSources(index: SourceIndex): void {
    for (const [band, ids] of Object.entries(BOARD_REWARD_POOLS)) {
        for (const id of ids) add(index, registryKey(id), 'board', `board notice reward (${band} band)`);
    }
}

/** The emote registry's own `EmoteSource`, for what is not a Wares row. */
function addEmoteSources(index: SourceIndex): void {
    for (const emote of EMOTE_REGISTRY) {
        const key = manifestKey('emote', emote.id);
        const source = emote.source;
        switch (source.kind) {
            case 'starter':
                add(index, key, 'starter', 'on the emote wheel from the start');
                break;
            case 'dojo':
                add(index, key, 'derived', `Marowak Dojo ${source.belt} belt`);
                break;
            case 'fishing':
                add(index, key, 'fishing', `Whiscash Pond prize counter, ${source.costTickets} tickets`);
                break;
            case 'ledger':
                add(index, key, 'derived', `Garden Ledger: every ${source.species} color bloomed`);
                break;
            case 'story':
                add(index, key, 'reward', `story beat ${source.beat}`);
                break;
            case 'shop':
                break;
        }
    }
}

/** A free accessory is in every wardrobe; an earned one names its milestone. */
function addAccessorySources(index: SourceIndex): void {
    for (const def of ACCESSORIES) {
        const key = manifestKey('accessory', def.id);
        if (!isEarnedAccessory(def)) {
            add(index, key, 'starter', 'in every wardrobe');
            continue;
        }
        if (def.earnedBy === WARDROBE_WARES || craftRecipeForEarnedBy(def.earnedBy)) continue;
        // A café hat: `hatMilestonesReached` names the milestone, `accessoriesEarnedBy` grants its rows.
        if (def.earnedBy?.startsWith('cafe-')) add(index, key, 'prize', `café milestone ${def.earnedBy}`);
        // A Renown look (doc 64 §17): `renownMilestones` names it once the points reach its step.
        if (def.earnedBy?.startsWith('colosseum-')) add(index, key, 'prize', `Colosseum Renown ${def.earnedBy}`);
        // Owned off the player card, never granted (doc 87 §10.2).
        const badge = cardBadgeFor(def);
        if (badge) add(index, key, 'prize', `player card badge ${badge}`);
    }
}

/** What `releases.ts` declares by hand. */
function addAuthoredSources(index: SourceIndex, releases: Readonly<Record<string, ReleaseRow>>): void {
    for (const [key, row] of Object.entries(releases)) {
        for (const source of row.sources ?? []) add(index, key, 'authored', `${source.via} (${source.grantedAt})`);
    }
}

/** Every source of every entry, keyed by manifest key. */
export function manifestSources(releases: Readonly<Record<string, ReleaseRow>> = RELEASES): ReadonlyMap<string, readonly ManifestSource[]> {
    const index: SourceIndex = new Map();
    addShopAndLootSources(index);
    addWaresSources(index);
    addCraftSources(index);
    addBoardSources(index);
    addEmoteSources(index);
    addAccessorySources(index);
    for (const grant of grantTableSources()) add(index, grant.key, grant.kind, grant.via);
    addAuthoredSources(index, releases);
    return index;
}

// ─── the entries, one registry at a time ───

interface EntryDraft {
    readonly id: string;
    readonly kind: ManifestKind;
    readonly name: string;
    readonly group: string;
    readonly art: readonly string[];
    readonly placeholder: ManifestPlaceholder;
    readonly ownership: ManifestOwnership;
    readonly retired: boolean;
}

function itemDraft(item: ItemDef): EntryDraft {
    return {
        id: item.id,
        kind: 'item',
        name: item.name,
        group: item.category,
        // No texture at all: the icon it waits for (`ItemDef.texture`).
        art: [item.texture || !item.icon ? `item/${item.texture}` : item.icon.replace(/\.png$/, '')],
        placeholder: item.texture ? 'none' : 'absent',
        ownership: 'instance',
        retired: item.retired === true,
    };
}

function furnitureDraft(def: FurniturePiece, item: ItemDef | undefined): EntryDraft {
    const art = def.baseTexture ? [`objects/${def.baseTexture}`] : [];
    if (item?.texture) art.push(`item/${item.texture}`);
    return {
        id: def.id,
        kind: 'furniture',
        name: def.label,
        group: def.category,
        art,
        // `placeholder-art.ts`'s furniture rule: no `baseTexture`, a primitive.
        placeholder: def.baseTexture ? 'none' : 'primitive',
        ownership: 'instance',
        retired: item?.retired === true,
    };
}

function swatchDraft(def: SwatchDef, objectSheets: ReadonlySet<string> | undefined): EntryDraft {
    const art =
        def.art.kind === 'sheet'
            ? [`objects/${def.art.sheet}`, ...(def.art.tileset ? [`atlas/${def.art.tileset}/${def.art.variant ?? '0'}`] : [])]
            : [`atlas/${def.art.tileset}/${def.art.variant}`];
    // `placeholder-art.ts`'s sheet rule: a sheet the manifest lacks falls back to its atlas twin.
    const absent = def.art.kind === 'sheet' && objectSheets !== undefined && !objectSheets.has(def.art.sheet);
    return {
        id: def.id,
        kind: 'swatch',
        name: `${def.themeName} ${def.section === 'wall' ? 'Wallpaper' : 'Floor'}`,
        group: def.section,
        art,
        placeholder: absent ? 'absent' : 'none',
        // One purchase in the bag like any furniture item (doc 22 §5.3).
        ownership: 'instance',
        retired: ITEM_REGISTRY[def.id]?.retired === true,
    };
}

function accessoryDraft(def: (typeof ACCESSORIES)[number], english: ItemManifestOptions['english']): EntryDraft {
    return {
        id: def.id,
        kind: 'accessory',
        name: english?.(wardrobeKey(def.id)) ?? def.id,
        group: def.slot,
        art: ['code'],
        placeholder: 'none',
        ownership: isEarnedAccessory(def) ? 'owned-set' : 'free',
        retired: false,
    };
}

function emoteArt(def: EmoteDef): string[] {
    const art: string[] = [];
    if (def.anim) art.push(`anim/${def.anim.animation}`);
    if (def.portrait) art.push(`portrait/${def.portrait.emotion}`);
    if (def.sheet) art.push(`particle/${def.sheet}`);
    art.push(`glyph/${def.glyph}`);
    return art;
}

function emoteDraft(def: EmoteDef, english: ItemManifestOptions['english']): EntryDraft {
    return {
        id: def.id,
        kind: 'emote',
        name: english?.(def.nameKey) ?? def.id,
        group: def.kind,
        art: emoteArt(def),
        placeholder: 'none',
        ownership: def.source.kind === 'starter' ? 'free' : 'owned-set',
        retired: false,
    };
}

/**
 * `ITEM_REGISTRY` rows that are not things a player owns: Poké is the
 * wallet (its row exists for the floor's money piles and the sell screen),
 * never an item in the bag.
 */
export const NOT_IN_MANIFEST: ReadonlySet<string> = new Set([POKE_MONEY_ITEM_ID]);

/** Every registry row as a draft, registry by registry, each in its own order. */
function drafts(options: ItemManifestOptions): EntryDraft[] {
    const out: EntryDraft[] = [];
    for (const item of Object.values(ITEM_REGISTRY)) {
        if (NOT_IN_MANIFEST.has(item.id)) continue;
        const furniture = getFurniturePiece(item.id);
        const swatch = SWATCH_REGISTRY[item.id];
        if (furniture) out.push(furnitureDraft(furniture, item));
        else if (swatch) out.push(swatchDraft(swatch, options.objectSheets));
        else out.push(itemDraft(item));
    }
    for (const def of ACCESSORIES) out.push(accessoryDraft(def, options.english));
    for (const def of EMOTE_REGISTRY) out.push(emoteDraft(def, options.english));
    return out;
}

/** UTF-16 code-unit order, never `localeCompare` (which ignores ':' and '_' and depends on the locale). */
function byKey(a: ManifestEntry, b: ManifestEntry): number {
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/**
 * The manifest: one entry per registry row, sorted by key. Pure, and the
 * same on every call with the same options.
 */
export function buildItemManifest(
    options: ItemManifestOptions = {},
    releases: Readonly<Record<string, ReleaseRow>> = RELEASES,
): ManifestEntry[] {
    const sources = manifestSources(releases);
    return drafts(options)
        .map(draft => {
            const key = manifestKey(draft.kind, draft.id);
            const given = sources.get(key) ?? [];
            // Old furniture off its last shelf: only a build without the packs still offers the rest.
            const gone = draft.retired || (draft.kind === 'furniture' && !given.length && isReplacedFurniture(draft.id));
            const retiredIn = releases[key]?.retiredIn ?? (gone ? 'registry' : undefined);
            const entry: ManifestEntry = {
                key,
                id: draft.id,
                kind: draft.kind,
                name: draft.name,
                group: draft.group,
                art: draft.art,
                placeholder: draft.placeholder,
                sources: given,
                ownership: draft.ownership,
                availability: ALWAYS,
                ...(retiredIn ? { retiredIn } : {}),
            };
            return entry;
        })
        .filter(isObtainableOrMeantToBe)
        .sort(byKey);
}

/**
 * An exclusive item (doc 88 §8 EX-1a) is listed only when a source in
 * `grant-tables.ts` gives it: a Silk or legend item in its sealed chamber, a
 * Dust on a 5★ daily notice, a Gem or Globe from Croagunk's Swap Shop, an egg
 * item handed over at a hatch, or a Treasure Box's 1★ item. The rest are the
 * Swap Shop's species items, which EX-4 lists (doc 88 §11.6): they stay out
 * rather than read as rows somebody forgot. The wiki
 * lists the type and species items in its `exclusive-items` section
 * (`wiki-exclusive.content.ts`), and no per-category item table, there or on
 * the site, has an exclusive item.
 */
function isObtainableOrMeantToBe(entry: ManifestEntry): boolean {
    return !(entry.kind === 'item' && entry.group === 'exclusive' && entry.sources.length === 0);
}

/** The tallies the generator prints and the JSON's head carries. */
export interface ManifestCounts {
    readonly byKind: Readonly<Record<ManifestKind, number>>;
    readonly bySource: Readonly<Record<ManifestSourceKind, number>>;
    /** Entries no source offers and that are not retired: the spec holds this at zero. */
    readonly withoutSource: number;
}

const KIND_ORDER: readonly ManifestKind[] = ['item', 'furniture', 'swatch', 'accessory', 'emote'];
const SOURCE_ORDER: readonly ManifestSourceKind[] = [
    'wares', 'shop', 'stall', 'loot', 'prize', 'fishing', 'board', 'craft', 'reward', 'starter', 'derived', 'authored',
];

export function manifestCounts(entries: readonly ManifestEntry[]): ManifestCounts {
    const byKind = Object.fromEntries(KIND_ORDER.map(kind => [kind, 0])) as Record<ManifestKind, number>;
    const bySource = Object.fromEntries(SOURCE_ORDER.map(kind => [kind, 0])) as Record<ManifestSourceKind, number>;
    let withoutSource = 0;
    for (const entry of entries) {
        byKind[entry.kind]++;
        for (const kind of new Set(entry.sources.map(source => source.kind))) bySource[kind]++;
        if (entry.sources.length === 0 && entry.retiredIn === undefined) withoutSource++;
    }
    return { byKind, bySource, withoutSource };
}

/** What the JSON says it is, so a reader can refuse a shape it does not know. */
export const ITEM_MANIFEST_FORMAT = 'pmd-item-manifest';
export const ITEM_MANIFEST_SCHEMA = 1;

/**
 * The checked-in JSON, byte for byte: four-space indent like the packs, the
 * counts first, then one entry per line in key order, so a pull request that
 * moves a source shows as one changed line per entry it moved.
 */
export function serializeItemManifest(entries: readonly ManifestEntry[]): string {
    const counts = manifestCounts(entries);
    const lines = entries.map(entry => `        ${JSON.stringify(entry)}`);
    return (
        '{\n' +
        `    "format": ${JSON.stringify(ITEM_MANIFEST_FORMAT)},\n` +
        `    "schema": ${ITEM_MANIFEST_SCHEMA},\n` +
        `    "counts": ${JSON.stringify(counts)},\n` +
        '    "entries": [\n' +
        lines.join(',\n') +
        '\n    ]\n' +
        '}\n'
    );
}
