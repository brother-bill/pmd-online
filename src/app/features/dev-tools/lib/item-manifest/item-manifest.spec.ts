import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import OBJECTS_MANIFEST from '../../../../../testing/fixtures/objects-manifest.json';
import { ACCESSORIES } from '../../../../shared/config/accessories.config';
import { RELEASES } from '../../../../shared/config/catalog/releases';
import type { ReleaseRow } from '../../../../shared/config/catalog/releases';
import { EMOTE_REGISTRY } from '../../../../shared/config/emotes/emote-registry';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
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
        // `grant-tables.ts` knows two ways so far: a hatch, for the nine egg items with a row,
        // and a Treasure Box, for the 220 items the source table says are in one (EX-4a).
        const listed = manifest.filter(entry => entry.kind === 'item' && entry.group === 'exclusive');
        const hatched = [
            'blue_jewel', 'chic_shard', 'egg_shard', 'guard_sand', 'heroic_medal',
            'purple_jewel', 'red_jewel', 'thundershard', 'yellow_jewel',
        ];
        const boxed = EXCLUSIVE_ITEMS_TABLE.filter(row => row.sources.some(source => source.kind === 'treasure-box')).map(row =>
            exclusiveItemId(row.name),
        );
        expect(boxed).toHaveLength(220);
        expect(listed.map(entry => entry.id).sort()).toEqual([...hatched, ...boxed].sort());
        for (const entry of listed) {
            expect(entry.sources.map(source => source.kind), entry.id).toEqual([hatched.includes(entry.id) ? 'derived' : 'loot']);
        }
        const rows = Object.values(ITEM_REGISTRY).filter(def => def.category === 'exclusive');
        expect(rows.length).toBeGreaterThan(listed.length);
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

    it('finds the nine once-unobtainable prize rows (doc 43 §1.3) on their prize tables', () => {
        expect(sourcesOf('furniture:chess_table')).toContain('prize: Play Yard prize wall, 30 tickets');
        expect(sourcesOf('furniture:fish_mount')).toContain('prize: Play Yard prize wall, 15 tickets');
        expect(sourcesOf('furniture:bell')).toContain('prize: café milestone complete_remix');
        expect(sourcesOf('furniture:trophy_shelf')).toContain('prize: café milestone complete');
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
