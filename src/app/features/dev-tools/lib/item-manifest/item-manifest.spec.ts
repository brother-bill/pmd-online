import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import OBJECTS_MANIFEST from '../../../../../testing/fixtures/objects-manifest.json';
import { ACCESSORIES } from '../../../../shared/config/accessories.config';
import { RELEASES } from '../../../../shared/config/catalog/releases';
import type { ReleaseRow } from '../../../../shared/config/catalog/releases';
import { EMOTE_REGISTRY } from '../../../../shared/config/emotes/emote-registry';
import { builtChamberPlacements } from '../../../../shared/config/exclusive-items/exclusive-chamber-placements';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import type { ExclusiveGroup, ExclusiveSource } from '../../../../shared/config/exclusive-items/exclusive-item-source';
import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { ITEM_REGISTRY, POKE_MONEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { SWATCH_LIST } from '../../../../shared/config/swatch-registry';
import { furniturePlaceholderRows, missingSheetRows } from '../../../../shared/lib/gallery/placeholder-art';
import { englishLookup } from './english-lookup';
import {
    NOT_IN_MANIFEST,
    buildItemManifest,
    manifestCounts,
    manifestSources,
    serializeItemManifest,
} from './item-manifest';
import type { ManifestEntry } from './item-manifest';

/**
 * The item manifest's validators (design doc 43 §2.3, ticket M1). Each rule
 * is one question no single file could answer before: "does anything hand
 * this out?" went unasked for nine prize rows for months (doc 43 §1.3).
 */

const ROOT = process.cwd();
const OBJECT_SHEETS: ReadonlySet<string> = new Set(OBJECTS_MANIFEST.sheets.map(sheet => sheet.key));
const EN = englishLookup(JSON.parse(readFileSync(join(ROOT, 'public/i18n/en.json'), 'utf8')));
const GENERATED = join(ROOT, 'src/app/features/dev-tools/lib/item-manifest/item-manifest.generated.json');

const manifest = buildItemManifest({ objectSheets: OBJECT_SHEETS, english: EN });
const byKey = new Map(manifest.map(entry => [entry.key, entry]));

describe('the item manifest', () => {
    it('has exactly one entry for every registry row, and nothing else', () => {
        const expected = [
            ...Object.keys(ITEM_REGISTRY)
                .filter(id => !NOT_IN_MANIFEST.has(id))
                // An exclusive item nothing hands out yet is left out (the next test).
                .filter(id => ITEM_REGISTRY[id].category !== 'exclusive' || byKey.has(`item:${id}`))
                .map(id =>
                    FURNITURE_REGISTRY[id] ? `furniture:${id}` : SWATCH_LIST.some(s => s.id === id) ? `swatch:${id}` : `item:${id}`,
                ),
            ...ACCESSORIES.map(def => `accessory:${def.id}`),
            ...EMOTE_REGISTRY.map(def => `emote:${def.id}`),
        ].sort();
        expect(manifest.map(entry => entry.key).sort()).toEqual(expected);
        expect(byKey.size).toBe(manifest.length);
    });

    it('lists an exclusive item only once something hands it out (doc 88 §8 EX-1a)', () => {
        // Five ways, each computed from the table the game reads, so wiring an
        // effect kind (EX-6) only regenerates the JSON: a hatch, a Treasure Box
        // (EX-4a), a sealed chamber (EX-3b, EX-5), a 5★ daily notice (EX-3c) and
        // the Swap Shop's type items (EX-2, EX-3d). Its species items are EX-4's
        // to list (§11.6), so they are the rows still left out.
        const withSource = (kind: ExclusiveSource['kind']): string[] =>
            EXCLUSIVE_ITEMS_TABLE.filter(row => row.sources.some(source => source.kind === kind))
                .map(row => exclusiveItemId(row.name))
                .filter(id => ITEM_REGISTRY[id]);
        const expected = new Map<string, string[]>();
        const give = (ids: readonly string[], kind: string): void => {
            expect(ids.length, kind).toBeGreaterThan(0);
            for (const id of ids) expected.set(id, [...(expected.get(id) ?? []), kind].sort());
        };
        give(withSource('egg'), 'derived');
        give(withSource('treasure-box'), 'loot');
        give(builtChamberPlacements().map(entry => exclusiveItemId(entry.item)), 'loot');
        give(withSource('job-reward'), 'board');
        const typeRows = new Set(EXCLUSIVE_ITEMS_TABLE.filter(row => row.group === 'type').map(row => exclusiveItemId(row.name)));
        give(withSource('swap').filter(id => typeRows.has(id)), 'shop');

        const listed = manifest.filter(entry => entry.kind === 'item' && entry.group === 'exclusive');
        expect(new Map(listed.map(entry => [entry.id, entry.sources.map(source => source.kind).sort()]))).toEqual(expected);
        const rows = Object.values(ITEM_REGISTRY).filter(def => def.category === 'exclusive');
        expect(rows.length).toBeGreaterThan(listed.length);
    });

    it('lists all 72 type items and the 15 egg items, each with where it comes from (doc 88 §8 EX-3d)', () => {
        const listed = (group: ExclusiveGroup) => EXCLUSIVE_ITEMS_TABLE.filter(row => row.group === group)
            .map(row => ({ row, sources: byKey.get(`item:${exclusiveItemId(row.name)}`)?.sources ?? [] }));
        const types = listed('type');
        expect(types).toHaveLength(72);
        expect(types.filter(({ sources }) => sources.length === 0).map(({ row }) => row.name)).toEqual([]);
        expect(listed('egg')).toHaveLength(15);
        expect(listed('egg').filter(({ sources }) => sources.length === 0).map(({ row }) => row.name)).toEqual([]);
        const via = (name: string) => types.find(({ row }) => row.name === name)!.sources.map(source => source.via);
        expect(via('Grass Silk')).toEqual(['sealed chamber in Uproar Forest, B15F']);
        expect(via('Grass Dust')).toEqual(['can be paid by a 5-star daily notice']);
        expect(via('Grass Gem')).toEqual(["Croagunk's Swap Shop, for Grass Silk + Grass Dust"]);
        expect(via('Soothe Globe')).toEqual(["Croagunk's Swap Shop, for Grass Silk + Grass Dust + Grass Gem"]);
    });

    it('leaves out only the wallet', () => {
        expect([...NOT_IN_MANIFEST]).toEqual([POKE_MONEY_ITEM_ID]);
    });

    it('is sorted by key, in code-unit order', () => {
        const keys = manifest.map(entry => entry.key);
        expect(keys).toEqual([...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    });

    it('offers every entry somewhere, unless it is retired', () => {
        const orphans = manifest.filter(entry => entry.sources.length === 0 && entry.retiredIn === undefined).map(entry => entry.key);
        expect(orphans, 'nothing hands these out: wire each to a table, or declare its grant in releases.ts').toEqual([]);
    });

    it('offers a retired entry nowhere', () => {
        const live = manifest.filter(entry => entry.retiredIn !== undefined && entry.sources.length > 0);
        expect(live.map(entry => `${entry.key}: ${entry.sources.map(source => source.via).join('; ')}`)).toEqual([]);
    });

    it('lists no source for a thing the registries do not have', () => {
        const dangling = [...manifestSources().keys()].filter(key => !byKey.has(key));
        expect(dangling).toEqual([]);
    });

    it('names every entry, and lists no source twice', () => {
        for (const entry of manifest) {
            expect(entry.name, entry.key).not.toBe('');
            const seen = entry.sources.map(source => `${source.kind}|${source.via}`);
            expect(new Set(seen).size, entry.key).toBe(seen.length);
        }
        // An accessory or emote name comes from the en pack; the id standing in means a missing row.
        const unnamed = manifest.filter(entry => (entry.kind === 'accessory' || entry.kind === 'emote') && entry.name === entry.id);
        expect(unnamed.map(entry => entry.key)).toEqual([]);
    });

    it('is always available until the calendar lands (doc 43 §3, tickets M3 and M4)', () => {
        expect(manifest.every(entry => entry.availability.kind === 'always')).toBe(true);
    });

    it('agrees with the placeholder ledger on which art is missing', () => {
        const ledger = new Set(
            [
                ...furniturePlaceholderRows(
                    Object.values(FURNITURE_REGISTRY).map(def => ({
                        id: def.id,
                        label: def.label,
                        category: def.category,
                        placeholder: !def.baseTexture,
                    })),
                ),
                ...missingSheetRows(
                    SWATCH_LIST.flatMap(def =>
                        def.art.kind === 'sheet'
                            ? [{
                                  id: def.id,
                                  label: def.themeName,
                                  category: def.section === 'wall' ? ('wallpaper' as const) : ('floor' as const),
                                  sheet: def.art.sheet,
                                  fallback: 'draws its static atlas twin',
                              }]
                            : [],
                    ),
                    OBJECT_SHEETS,
                ),
            ].map(row => row.id),
        );
        // An item with no sprite at all waits for its icon (Ogerpon's masks, doc 109 §11).
        for (const item of Object.values(ITEM_REGISTRY)) if (!item.texture) ledger.add(item.id);
        const missing = manifest.filter(entry => entry.placeholder !== 'none').map(entry => entry.id);
        expect(new Set(missing)).toEqual(ledger);
    });

    it('is what the checked-in JSON says (pnpm run generate:item-manifest)', () => {
        expect(readFileSync(GENERATED, 'utf8')).toBe(serializeItemManifest(manifest));
    });

    it('counts what it holds', () => {
        const counts = manifestCounts(manifest);
        expect(Object.values(counts.byKind).reduce((sum, n) => sum + n, 0)).toBe(manifest.length);
        expect(counts.withoutSource).toBe(0);
    });
});

describe('the item manifest, entry by entry', () => {
    const sourcesOf = (key: string): string[] => (byKey.get(key) as ManifestEntry).sources.map(source => `${source.kind}: ${source.via}`);

    it('sends the Treasure Box to defeated foes and its items to the box (doc 88 §5)', () => {
        expect(sourcesOf('item:treasure_box')).toEqual(['loot: dropped by a defeated foe']);
        expect(sourcesOf('item:bulba_claw')).toEqual(['loot: Treasure Box, opened by Xatu (dropped by a defeated foe)']);
    });

    it('sends a Silk and a legend item to their sealed chambers, and a Dust to the board (doc 88 §5)', () => {
        expect(sourcesOf('item:grass_silk')).toEqual(['loot: sealed chamber in Uproar Forest, B15F']);
        expect(sourcesOf('item:havoc_robe')).toEqual(['loot: sealed chamber in Future Temporal Tower, B17F']);
        expect(sourcesOf('item:grass_dust')).toEqual(['board: can be paid by a 5-star daily notice']);
    });

    it('finds the nine once-unobtainable prize rows (doc 43 §1.3) on their prize tables', () => {
        expect(sourcesOf('furniture:chess_table')).toContain('prize: Play Yard prize wall, 30 tickets');
        expect(sourcesOf('furniture:fish_mount')).toContain('prize: Play Yard prize wall, 15 tickets');
        expect(sourcesOf('furniture:bell')).toContain('prize: café milestone complete_remix');
        expect(sourcesOf('furniture:trophy_shelf')).toContain('prize: café milestone complete');
    });

    it('lists both dojo prizes on the dojo\'s wall, the dummy beside its recipe (doc 25 §2.2)', () => {
        expect(sourcesOf('accessory:dojo-headband')).toEqual(['prize: Marowak Dojo prize wall, 24 tickets']);
        const dummy = sourcesOf('furniture:dojo_dummy');
        expect(dummy).toContain('prize: Marowak Dojo prize wall, 12 tickets');
        expect(dummy.some(source => source.startsWith('craft: '))).toBe(true);
    });

    it('sends a Moon Stone hunter where the Luminous Spring does', () => {
        const sources = sourcesOf('item:moon_stone');
        expect(sources).toContain('stall: evolution stall in Crystal Crossing');
        expect(sources.some(source => source.startsWith('loot: Pretty Box'))).toBe(true);
        expect(sources).not.toContain('shop: green Kecleon counter');
    });

    it('reads a swatch off its dungeon, a mega stone off its counter and an emote off its own source', () => {
        expect(sourcesOf('swatch:swatch_floor_ampplains')).toContain('wares: Wares wallpaper shelf, once Amp Plains is cleared');
        const mega = manifest.find(entry => entry.kind === 'item' && ITEM_REGISTRY[entry.id]?.megaStone)!;
        expect(mega.sources.map(source => source.via)).toContain('Kecleon mega counter');
        const starter = EMOTE_REGISTRY.find(def => def.source.kind === 'starter')!;
        expect(byKey.get(`emote:${starter.id}`)?.ownership).toBe('free');
        expect(sourcesOf(`emote:${starter.id}`)).toEqual(['starter: on the emote wheel from the start']);
    });

    it('takes a hand-declared grant from releases.ts', () => {
        expect(sourcesOf('item:plain_seed')).toEqual([
            'authored: left held by an ally a Reviser Seed revived (features/dungeon/lib/turn-system/turn-engine.ts:reviseFromHeldSeed)',
        ]);
    });
});

describe('releases.ts', () => {
    it('names only entries the manifest has, under their own kind', () => {
        for (const [key, row] of Object.entries(RELEASES)) {
            expect(byKey.has(key), key).toBe(true);
            expect(key.startsWith(`${row.kind}:`), key).toBe(true);
        }
    });

    it('says something in every row', () => {
        for (const [key, row] of Object.entries(RELEASES)) {
            expect((row.sources?.length ?? 0) > 0 || row.retiredIn !== undefined, key).toBe(true);
        }
    });

    it('retires an entry out of every source pool it names', () => {
        const releases: Record<string, ReleaseRow> = { 'item:apple_red': { kind: 'item', retiredIn: '2027.01.01+abcdef0' } };
        const apple = buildItemManifest({}, releases).find(entry => entry.key === 'item:apple_red')!;
        expect(apple.retiredIn).toBe('2027.01.01+abcdef0');
        // The rule above would now fail: a retired Apple still on the counter is the bug it catches.
        expect(apple.sources.length).toBeGreaterThan(0);
    });
});
