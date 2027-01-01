import {
    EGG_ITEM_ID,
    FLOOR_LOOT_POOL,
    GARDEN_CAN_IDS,
    ITEM_REGISTRY,
    LINK_BOX_ITEM_ID,
    WATERING_CAN_ID,
    canZoomDungeon,
    describeItem,
    floorLootEntries,
    getItemDef,
    isEggItem,
    isExclusiveItem,
    isLookalike,
    isThrowOnlyItem,
    lookalikeCounterpart,
    lookalikeLooksLike,
    minimapHidesFor,
    minimapRevealsFor,
    PLAIN_SEED_ITEM_ID,
} from './item-registry';
import { isVaultEligible } from '@singularity/pmd-contracts';
import { EXCLUSIVE_ITEMS_TABLE } from './exclusive-items/exclusive-item-additions';
import { EXCLUSIVE_ITEM_DEFS, EXCLUSIVE_ROW_KINDS } from './exclusive-items/exclusive-item-defs';
import { exclusiveItemId } from './exclusive-items/exclusive-item-id';
import { isTradeable } from '../lib/items/item-trade';
import { NEUTRAL_LOOT_KEY, floorLootPool } from '../lib/items/floor-loot-pool';
import { BALANCE } from './balance.config';
import {
    COMPOST_ITEM_ID,
    FLOWER_COLOURS,
    HONEY_ITEM_ID,
    LUCKY_CHARM_ITEM_ID,
    LUCKY_CLOVER_ITEM_ID,
    SHOVEL_ITEM_ID,
    WEED_FIBER_ITEM_ID,
    bloomItemId,
} from './flower-genetics';
import { ITEM_CONFIGS } from '../types/dungeon-item-types';
import { SHOP_PRICING, dailyShopStock } from './shops/shop.config';
import { waresStockForDayKey } from '@singularity/pmd-contracts';
import { dungeonShopStock } from './shops/kecleon-shop.config';

describe('item registry (doc 06)', () => {
    it('covers the launch families with ~50 items', () => {
        const items = Object.values(ITEM_REGISTRY);
        expect(items.length).toBeGreaterThanOrEqual(45);
        const categories = new Set(items.map(i => i.category));
        for (const cat of ['food', 'berry', 'seed', 'orb', 'drink', 'held', 'tm', 'throwable', 'material', 'tool']) {
            expect(categories.has(cat as never), `missing category ${cat}`).toBe(true);
        }
    });

    it('keeps ids consistent and prices sane', () => {
        for (const [key, item] of Object.entries(ITEM_REGISTRY)) {
            expect(item.id).toBe(key);
            // The one exemption: a lookalike Explorers of Sky never sells
            // (doc 06 §3.12) has no buy price, written 0, so buy > sell
            // cannot hold. Nothing sells one (`shopWeight: 0`, `stallWeight:
            // 0`, `lookalike-sources.spec.ts`), so the counter cannot print
            // money with it: it buys the item back at `sellPrice` and never
            // sells it at all. Any lookalike Sky does sell (Oren Berry,
            // Gravelyrock, Mix Elixir, the Y-Ray Specs) keeps the rule.
            if (item.lookalike && item.buyPrice === 0) {
                expect(item.sellPrice, key).toBeGreaterThan(0);
                expect(item.shopWeight, key).toBe(0);
                continue;
            }
            // An exclusive item has no price either way (doc 88 §3): no shop
            // sells it and no counter buys it, so both are 0. So has an item
            // that gives a Pokémon another forme (doc 109).
            if (item.category === 'exclusive' || item.formeFor) {
                expect([item.buyPrice, item.sellPrice, item.shopWeight], key).toEqual([0, 0, 0]);
                // A mask, a Rusted item or a fusion tool has no sprite at all until its own is drawn (doc 109 §11 and §12, doc 113 §10).
                expect(item.texture.endsWith('.None'), key).toBe(!item.formeMask && !item.formeCrown && !item.formeFusion);
                continue;
            }
            expect(item.buyPrice).toBeGreaterThan(item.sellPrice);
            expect(item.texture.endsWith('.None')).toBe(true);
        }
    });

    it('keeps legacy save keys working (persisted bags reference these)', () => {
        for (const legacy of [
            'oran_berry', 'sitrus_berry', 'apple_red', 'elixir', 'max_elixir',
            'blast_seed', 'sleep_seed', 'reviver_seed', 'petrify_orb', 'escape_orb', 'wonder_orb',
        ]) {
            expect(getItemDef(legacy), `legacy id ${legacy} missing`).toBeDefined();
        }
    });

    it('marks Escape Orb as a stackable consumable', () => {
        expect(ITEM_REGISTRY['escape_orb'].stackable).toBe(true);
    });

    it('derives ITEM_CONFIGS and SHOP_PRICING from the registry', () => {
        expect(Object.keys(ITEM_CONFIGS).sort()).toEqual(Object.keys(ITEM_REGISTRY).sort());
        expect(Object.keys(SHOP_PRICING).sort()).toEqual(Object.keys(ITEM_REGISTRY).sort());
    });

    it('the Reviver Seed is half as common on the floor as its shop weight made it (owner 2026-11-04)', () => {
        const seed = ITEM_REGISTRY['reviver_seed'];
        expect(seed.shopWeight).toBe(3);
        expect(seed.lootWeight).toBe(1.5);
        const share = (pool: readonly string[]) => pool.filter(id => id === 'reviver_seed').length / pool.length;
        // The share it had at weight 3, every row at one entry per unit.
        const others = FLOOR_LOOT_POOL.filter(id => id !== 'reviver_seed').length / BALANCE.floorLoot.poolResolution;
        const before = 3 / (others + 3);
        expect(share(FLOOR_LOOT_POOL) / before).toBeCloseTo(0.5, 2);
        // Every other row keeps its weight relative to the rest.
        const oran = FLOOR_LOOT_POOL.filter(id => id === 'oran_berry').length;
        expect(oran).toBe(ITEM_REGISTRY['oran_berry'].shopWeight * BALANCE.floorLoot.poolResolution);
    });

    it('floor loot only contains registry items', () => {
        expect(FLOOR_LOOT_POOL.length).toBeGreaterThanOrEqual(15);
        for (const id of FLOOR_LOOT_POOL) {
            expect(ITEM_REGISTRY[id]).toBeDefined();
        }
    });

    it('held items declare their hooks', () => {
        expect(ITEM_REGISTRY['friend_bow'].held?.recruitBonus).toBe(0.1);
        expect(ITEM_REGISTRY['pecha_scarf'].held?.immuneStatuses).toContain('poison');
        expect(ITEM_REGISTRY['power_band'].held?.atk).toBeGreaterThan(0);
        // Catalogue pass 2026-09-20: the status bands cover the two states
        // the launch shelf left open, and the Pierce Band is the first held
        // item that changes a verb rather than a number.
        expect(ITEM_REGISTRY['persim_band'].held?.immuneStatuses).toEqual(['confusion']);
        expect(ITEM_REGISTRY['twist_band'].held?.immuneStatuses).toEqual(['cringe']);
        expect(ITEM_REGISTRY['pierce_band'].held?.thrownPierce).toBe(true);
    });

    it('the four +10 bands cost 1,900, sell for 250 and stay under the board\u2019s unique line (owner 2026-12-23)', () => {
        const bonus = { power_band: 'atk', special_band: 'spAtk', defense_scarf: 'def', zinc_band: 'spDef' } as const;
        for (const [id, stat] of Object.entries(bonus)) {
            const def = ITEM_REGISTRY[id];
            expect(def, id).toMatchObject({ buyPrice: 1900, sellPrice: 250, held: { [stat]: 10 } });
            expect(def.buyPrice, id).toBeLessThan(2000);
        }
    });

    /**
     * FLOOR LOOT IS A SEEDED INDEX (owner's ruling, 2026-09-20).
     *
     * `FLOOR_LOOT_POOL` is indexed by `Math.floor(gameplayRng() * length)`,
     * so adding ANY row changes both the array's length and its index
     * mapping: every existing floor seed in the game draws different items.
     * The owner accepted that cost for the catalogue pass, which is why the
     * new consumables carry `floorLoot` and the Specs (doc 06 §3.7–§3.8)
     * still do not.
     *
     * What this test guards is not the order — nothing can — but the shape
     * the order depends on: weights stay positive integers, and nothing
     * unfindable-by-design (TMs, shop-only held items, furniture) leaks in.
     */
    it('the floor-loot pool is weighted consumables only, never shop-only rows', () => {
        const counts = new Map<string, number>();
        for (const id of FLOOR_LOOT_POOL) counts.set(id, (counts.get(id) ?? 0) + 1);
        for (const [id, count] of counts) {
            const item = ITEM_REGISTRY[id];
            expect(item.floorLoot, `${id} is in the pool without floorLoot`).toBe(true);
            // The neutral beginner pool: base weight x resolution, the
            // beginner band's multipliers (which only gate the Golden and
            // Joy Seeds out) taking nothing else away.
            const entries = Math.max(1, item.lootWeight ?? item.shopWeight) * BALANCE.floorLoot.poolResolution;
            expect(Number.isInteger(entries), `${id}: weight × resolution must be whole`).toBe(true);
            expect(count, `${id} weight`).toBe(entries);
            expect(floorLootEntries(item), id).toBe(entries);
            expect(item.category, `${id}: a TM on the floor is a move 30 levels early`).not.toBe('tm');
        }
        // The catalogue pass is genuinely findable, not shop-gated. The
        // Golden Seed lies on floors from DL 41 (the late band) only, so it
        // is in a late pool and not in this beginner one.
        for (const id of ['leppa_berry', 'totter_seed', 'quick_seed', 'slumber_orb']) {
            expect(FLOOR_LOOT_POOL, id).toContain(id);
        }
        expect(FLOOR_LOOT_POOL).not.toContain('golden_seed');
        expect(floorLootPool({ ...NEUTRAL_LOOT_KEY, band: 'late' })).toContain('golden_seed');
    });

    it('the Specs are on the shelf and OFF the floor-loot pool', () => {
        for (const id of ['xray_specs', 'farsight_specs']) {
            const def = getItemDef(id);
            expect(def, id).toBeDefined();
            expect(def!.category).toBe('held');
            // Shop-only: FLOOR_LOOT_POOL is indexed by a seeded draw, so a
            // new row in it silently re-rolls every existing floor seed.
            expect(def!.shopWeight).toBeGreaterThan(0);
            expect(def!.floorLoot).toBeUndefined();
            expect(FLOOR_LOOT_POOL).not.toContain(id);
        }
    });

    /**
     * The Link Box (owner, 2026-09-22) — "shouldn't it need a Link Box or some
     * one-time-use item to link moves together?"
     *
     * Everything asserted here is what makes it a one-time-use consumable a
     * player can actually get hold of: an `effect` the bag refuses to eat
     * (spent on the Link Moves page instead), a mid-shelf price in the market's
     * uncommon band, a place on the green counter, and a place on the floor.
     */
    it('carries a Link Box: a one-use consumable, on the shelf and on the floor', () => {
        const box = getItemDef(LINK_BOX_ITEM_ID)!;
        expect(box.name).toBe('Link Box');
        // Its own effect verb, so `item-use-handler` can say WHERE it is spent
        // rather than eating it for nothing — the Key's treatment.
        expect(box.effect).toEqual({ kind: 'link-box' });
        expect(box.category).toBe('key');
        expect(box.stackable).toBe(true);
        // Mid-price and sellable, which is what puts it in the market's
        // uncommon band (refBuy 100–499, see market-items.generated.ts).
        expect(box.buyPrice).toBe(300);
        expect(box.sellPrice).toBeGreaterThan(0);
        expect(box.buyPrice).toBeGreaterThan(box.sellPrice);
        // Buyable from the green Kecleon AND findable, at the same weight —
        // `lootWeight` absent means "as often as the shelf".
        expect(box.shopWeight).toBeGreaterThan(0);
        expect(box.lootWeight).toBeUndefined();
        expect(box.floorLoot).toBe(true);
        expect(
            FLOOR_LOOT_POOL.filter(id => id === LINK_BOX_ITEM_ID).length,
        ).toBe(box.shopWeight * BALANCE.floorLoot.poolResolution);
        // The info pane says what it is for, and that it is gone afterwards.
        expect(describeItem(LINK_BOX_ITEM_ID)).toContain('Moves menu');
    });

    it('the shop still rotates 6–10 items from the bigger registry', () => {
        const stock = dailyShopStock('2026-07-04');
        expect(stock.length).toBeGreaterThanOrEqual(6);
        expect(stock.length).toBeLessThanOrEqual(10);
        for (const entry of stock) {
            expect(ITEM_REGISTRY[entry.itemKey].shopWeight).toBeGreaterThan(0);
        }
    });
});

/**
 * Crafting stock and tools (doc 53 §1). Ordinary rows in every respect but
 * where they come from: no counter rolls them, no floor drops them, and a
 * station — never the bag — is where they are used.
 */
describe('crafting materials and tools (doc 53 §1)', () => {
    const materials = Object.values(ITEM_REGISTRY).filter(item => item.category === 'material');
    // The fusion tools (doc 113) are no crafting tools: a boss's alone, with no price.
    const tools = Object.values(ITEM_REGISTRY).filter(item => item.category === 'tool' && !item.formeFusion);
    const crafting = new Set([...materials, ...tools].map(item => item.id));

    it('carries the 35 materials and 16 crafting tools, plus the three Watering Cans and the Lucky Charm', () => {
        // 19 since doc 53 §1, crafting v2's stone, paper and dye, and the
        // garden's ten blooms, Compost, Lucky Clover and Honey (doc 31 v2).
        expect(materials).toHaveLength(35);
        expect(tools).toHaveLength(20);
        expect(ITEM_REGISTRY[LUCKY_CHARM_ITEM_ID]?.category).toBe('tool');
        expect(ITEM_REGISTRY[WATERING_CAN_ID].category).toBe('tool');
        expect(GARDEN_CAN_IDS).toEqual(['watering_can_copper', 'watering_can_gold']);
        for (const id of GARDEN_CAN_IDS) expect(ITEM_REGISTRY[id]?.category, id).toBe('tool');
    });

    it('has a bloom row for every flower colour, and a row for every item the garden grants (doc 31 v2)', () => {
        for (const colour of FLOWER_COLOURS) {
            const def = ITEM_REGISTRY[bloomItemId(colour)];
            expect(def?.category, colour).toBe('material');
            expect(def?.texture, colour).toBe(`Bloom_${colour[0].toUpperCase()}${colour.slice(1)}.None`);
        }
        expect(Object.keys(ITEM_REGISTRY).filter(id => id.startsWith('bloom_'))).toHaveLength(FLOWER_COLOURS.length);
        for (const id of [COMPOST_ITEM_ID, LUCKY_CLOVER_ITEM_ID, HONEY_ITEM_ID, WEED_FIBER_ITEM_ID]) {
            expect(ITEM_REGISTRY[id]?.category, id).toBe('material');
        }
        expect(ITEM_REGISTRY[SHOVEL_ITEM_ID]?.category).toBe('tool');
        for (const can of BALANCE.gardenV2.wateringCans) expect(ITEM_REGISTRY[can.itemId]?.category, can.itemId).toBe('tool');
    });

    it('stacks materials and never tools', () => {
        for (const item of materials) expect(item.stackable, item.id).toBe(true);
        for (const item of tools) expect(item.stackable, item.id).toBe(false);
    });

    it('prices every row from BALANCE.crafting, the Watering Can excepted', () => {
        const bands = Object.values(BALANCE.crafting.materialPrice);
        for (const item of materials) {
            expect(bands, item.id).toContainEqual({ buy: item.buyPrice, sell: item.sellPrice });
        }
        for (const item of tools) {
            if (item.id === WATERING_CAN_ID || GARDEN_CAN_IDS.includes(item.id)) continue;
            expect({ buy: item.buyPrice, sell: item.sellPrice }, item.id).toEqual(BALANCE.crafting.toolPrice);
        }
        // The can is a one-time garden buy, and nothing buys it back. The
        // better cans are priced in BALANCE.gardenV2 and do sell back.
        expect(ITEM_REGISTRY[WATERING_CAN_ID].sellPrice).toBe(0);
        const prices: Readonly<Record<string, { buy: number; sell: number }>> = BALANCE.gardenV2.canPrice;
        for (const id of GARDEN_CAN_IDS) {
            expect({ buy: ITEM_REGISTRY[id].buyPrice, sell: ITEM_REGISTRY[id].sellPrice }, id).toEqual(prices[id]);
        }
    });

    it('is never in a daily roll, a dungeon stall or the floor loot pool', () => {
        for (const item of [...materials, ...tools]) {
            expect(item.shopWeight, item.id).toBe(0);
            expect(item.floorLoot, item.id).toBeFalsy();
        }
        expect(FLOOR_LOOT_POOL.filter(id => crafting.has(id))).toEqual([]);
        for (let day = 1; day <= 28; day++) {
            const date = `2026-10-${String(day).padStart(2, '0')}`;
            for (const kind of ['items', 'tms'] as const) {
                const stock = dailyShopStock(date, 9, kind);
                expect(stock.filter(entry => crafting.has(entry.itemKey)), `${date} ${kind}`).toEqual([]);
            }
            // Sudowoodo's day stock is api-time's (#4598), rolled from the
            // same day key every client sends.
            const wares = waresStockForDayKey(date) ?? [];
            expect(wares.filter(row => crafting.has(row.itemKey)), `${date} wares`).toEqual([]);
        }
        for (let seed = 1; seed <= 200; seed++) {
            const stall = dungeonShopStock(seed * 7919, 30);
            expect(stall.filter(entry => crafting.has(entry.itemKey)), `seed ${seed}`).toEqual([]);
        }
    });

    it('says in the Info pane that a station or a plot is where they are used', () => {
        for (const item of materials) {
            // Compost is the one material spent at a flower, not a station.
            if (item.id === COMPOST_ITEM_ID) continue;
            expect(describeItem(item.id), item.id).toContain('crafting station');
        }
        expect(describeItem(COMPOST_ITEM_ID)).toContain('one stage');
        for (const item of tools) expect(describeItem(item.id), item.id).toContain('never used up');
        for (const id of [WATERING_CAN_ID, ...GARDEN_CAN_IDS, SHOVEL_ITEM_ID, LUCKY_CHARM_ITEM_ID]) {
            expect(describeItem(id), id).toContain('garden');
        }
        expect(describeItem(LUCKY_CHARM_ITEM_ID)).toContain('likelier to breed');
    });
});

/**
 * The two Specs rules (doc 06 §3.7–§3.8), asserted at the predicates rather
 * than at their call sites — which is the point of there being predicates.
 * The minimap and the dungeon camera both hold exactly one reference each.
 */
describe('Farsight Specs and the one-is-enough held items (owner playtest 2026-11-29)', () => {
    it('prices Farsight Specs as a long-term goal that never sells back at a profit', () => {
        const specs = ITEM_REGISTRY['farsight_specs'];
        expect(specs.buyPrice).toBe(12_000);
        // About a tenth back: a pair from a stall is a find, not a jackpot.
        expect(specs.sellPrice).toBeLessThanOrEqual(specs.buyPrice * 0.1);
        expect(specs.sellPrice).toBeGreaterThan(0);
        // Dearer than every other held item on the green counter.
        for (const item of Object.values(ITEM_REGISTRY)) {
            if (item.category !== 'held' || item.id === 'farsight_specs' || item.shopWeight <= 0) continue;
            if (item.megaStone) continue;
            expect(specs.buyPrice, item.id).toBeGreaterThan(item.buyPrice);
        }
    });

    it('keeps Farsight Specs rare at the counter and far rarer on a floor', () => {
        const specs = ITEM_REGISTRY['farsight_specs'];
        expect(specs.shopWeight).toBeGreaterThan(0);
        expect(specs.shopWeight).toBeLessThan(1);
        expect(specs.stallWeight).toBeDefined();
        expect(specs.stallWeight!).toBeLessThan(specs.shopWeight);
        expect(specs.floorLoot).toBeUndefined();
    });

    it('caps every passive held item at one copy per stock', () => {
        const passive = Object.values(ITEM_REGISTRY).filter(
            item => item.category === 'held' && item.effect.kind === 'held' && !item.megaStone,
        );
        expect(passive.map(item => item.id)).toEqual(
            expect.arrayContaining(['farsight_specs', 'xray_specs', 'power_band', 'friend_bow', 'joy_ribbon']),
        );
        for (const item of passive) expect(item.maxPerStock, item.id).toBe(1);
    });

    it('gives every cap and every stall weight a sane value', () => {
        for (const item of Object.values(ITEM_REGISTRY)) {
            if (item.maxPerStock !== undefined) {
                expect(Number.isInteger(item.maxPerStock) && item.maxPerStock >= 1, item.id).toBe(true);
            }
            if (item.stallWeight !== undefined) expect(item.stallWeight, item.id).toBeGreaterThanOrEqual(0);
        }
    });
});

describe('the Specs (doc 06 §3.7–§3.8)', () => {
    /**
     * `as const` is a compile-time assertion, not `Object.freeze`, so the
     * switch really is writable here. Restored in a `finally` in every test
     * that touches it: `isolate: false` means this module object is SHARED
     * with every other spec in the same worker, and a leaked `false` would
     * turn the gate off for whichever file ran next.
     */
    const switchable = BALANCE as unknown as { dungeonZoomRequiresSpecs: boolean };
    const withSwitch = (value: boolean, body: () => void) => {
        const original = switchable.dungeonZoomRequiresSpecs;
        switchable.dungeonZoomRequiresSpecs = value;
        try {
            body();
        } finally {
            switchable.dungeonZoomRequiresSpecs = original;
        }
    };

    it('ships with the gate ON', () => {
        expect(BALANCE.dungeonZoomRequiresSpecs).toBe(true);
    });

    describe('canZoomDungeon — the one predicate every zoom route asks', () => {
        it('gate ON: only Farsight Specs unlock it', () => {
            withSwitch(true, () => {
                expect(canZoomDungeon('farsight_specs')).toBe(true);
                // Everything else a leader could be holding, including the
                // OTHER pair of Specs, is refused.
                expect(canZoomDungeon('xray_specs')).toBe(false);
                expect(canZoomDungeon('power_band')).toBe(false);
                expect(canZoomDungeon('oran_berry')).toBe(false);
                expect(canZoomDungeon(null)).toBe(false);
                expect(canZoomDungeon(undefined)).toBe(false);
                expect(canZoomDungeon('')).toBe(false);
                // An id that is not in the registry at all (a stale save)
                // must refuse rather than throw or pass.
                expect(canZoomDungeon('no_such_item')).toBe(false);
            });
        });

        it('gate OFF: the pre-2026-09-20 behaviour, for everyone', () => {
            withSwitch(false, () => {
                expect(canZoomDungeon(null)).toBe(true);
                expect(canZoomDungeon(undefined)).toBe(true);
                expect(canZoomDungeon('oran_berry')).toBe(true);
                // The item is redundant, not broken.
                expect(canZoomDungeon('farsight_specs')).toBe(true);
            });
        });
    });

    describe('minimapRevealsFor — what X-Ray Specs show', () => {
        it('items, foes and buried items, and nothing else', () => {
            expect([...minimapRevealsFor('xray_specs')].sort()).toEqual(['buried', 'foes', 'items']);
        });

        it('never stairs: no reveal family exists for them (doc 30 §1.3)', () => {
            for (const def of Object.values(ITEM_REGISTRY)) {
                expect(
                    (def.held?.revealsOnMap ?? []).filter(
                        r => r !== 'items' && r !== 'foes' && r !== 'buried' && r !== 'traps',
                    ),
                    def.id,
                ).toEqual([]);
            }
        });

        it('is empty for everyone else', () => {
            expect(minimapRevealsFor('farsight_specs')).toEqual([]);
            expect(minimapRevealsFor('pecha_scarf')).toEqual([]);
            expect(minimapRevealsFor(null)).toEqual([]);
            expect(minimapRevealsFor(undefined)).toEqual([]);
            expect(minimapRevealsFor('no_such_item')).toEqual([]);
        });

        it('does not depend on the zoom switch', () => {
            withSwitch(false, () => {
                expect([...minimapRevealsFor('xray_specs')].sort()).toEqual([
                    'buried',
                    'foes',
                    'items',
                ]);
            });
        });
    });

    it('both say what they do in their Info pane', () => {
        expect(describeItem('xray_specs')).toContain('on the map');
        expect(describeItem('xray_specs')).toContain('items, Pokémon and buried items');
        expect(describeItem('farsight_specs')).toContain('zoom');
    });

    it('the camera bounds bracket the base zoom', () => {
        const { base, min, max, step } = BALANCE.dungeonZoom;
        expect(min).toBeLessThan(base);
        expect(base).toBeLessThan(max);
        expect(step).toBeGreaterThan(0);
        expect(BALANCE.dungeonZoomRefusalCooldownMs).toBeGreaterThan(0);
        // A refusal that outlasts the banner would leave silent gaps.
        expect(BALANCE.dungeonZoomRefusalCooldownMs).toBeLessThan(
            BALANCE.floorWindBannerMs,
        );
    });
});

describe('crafting v2 items (doc 53 §15)', () => {
    it('adds stone, paper and dye as materials, stone the common band', () => {
        expect(['stone', 'paper', 'dye'].map(id => ITEM_REGISTRY[id]?.category)).toEqual(['material', 'material', 'material']);
        expect(ITEM_REGISTRY['stone'].sellPrice).toBe(BALANCE.crafting.materialPrice.common.sell);
        expect(ITEM_REGISTRY['paper'].sellPrice).toBe(BALANCE.crafting.materialPrice.uncommon.sell);
        expect(ITEM_REGISTRY['dye'].sellPrice).toBe(BALANCE.crafting.materialPrice.uncommon.sell);
    });

    it('gives each power-up an effect the engine already runs, at the order\'s price', () => {
        const rows = {
            meal_box: [100, { kind: 'heal-belly', amount: 100 }],
            berry_snack: [60, { kind: 'heal-hp', amount: 50 }],
            power_drink: [120, { kind: 'stat-stage', stats: ['atk', 'spAtk'], delta: 1 }],
            guard_drink: [120, { kind: 'stat-stage', stats: ['def', 'spDef'], delta: 1 }],
            swift_drink: [150, { kind: 'travel-speed' }],
            stick: [10, { kind: 'damage', amount: 4 }],
            corsola_twig: [30, { kind: 'damage', amount: 8 }],
            cacnea_spike: [40, { kind: 'damage', amount: 12 }],
        } as const;
        for (const [id, [buy, effect]] of Object.entries(rows)) {
            const def = ITEM_REGISTRY[id];
            expect(def.buyPrice, id).toBe(buy);
            expect(def.effect, id).toEqual(effect);
            expect(def.stackable, id).toBe(true);
            // Off the floor: a new loot row would move every floor seed's drops.
            expect(def.floorLoot, id).toBeUndefined();
            if (def.category === 'throwable') expect(def.throwable?.damage, id).toBe((effect as { amount: number }).amount);
        }
    });
});

describe('the Egg (doc 91 §6, §8)', () => {
    const egg = ITEM_REGISTRY[EGG_ITEM_ID];

    it('is one copy in one bag slot, in a category of its own', () => {
        expect(egg).toMatchObject({ id: 'egg', name: 'Egg', category: 'egg', effect: { kind: 'egg' }, stackable: false });
        expect(Object.values(ITEM_REGISTRY).filter(item => item.category === 'egg').map(item => item.id)).toEqual([EGG_ITEM_ID]);
        expect(isEggItem(EGG_ITEM_ID)).toBe(true);
        expect(isEggItem('oran_berry')).toBe(false);
    });

    it('is never sold, traded, sent by Post Vault or listed', () => {
        expect(egg.sellPrice).toBe(0);
        expect(egg.vaultEligible).toBe(false);
        expect(isVaultEligible(EGG_ITEM_ID)).toBe(false);
        expect(isTradeable(EGG_ITEM_ID)).toBe(false);
    });

    it('is never on a shelf, a stall or a floor: it comes from a notice alone', () => {
        expect(egg.shopWeight).toBe(0);
        expect(egg.stallWeight).toBe(0);
        expect(egg.floorLoot).toBeUndefined();
        expect(FLOOR_LOOT_POOL).not.toContain(EGG_ITEM_ID);
        expect(floorLootPool(NEUTRAL_LOOT_KEY)).not.toContain(EGG_ITEM_ID);
    });

    it('says what it is for, not that it does nothing', () => {
        expect(describeItem(EGG_ITEM_ID)).toMatch(/hatch/);
    });
});

describe('Explorers of Sky exclusive items (doc 88 §3, §6, EX-1a)', () => {
    const rows = Object.values(ITEM_REGISTRY).filter(item => item.category === 'exclusive');

    it('has a row for every source item of EX-1\'s ten kinds, EX-6a\'s six, EX-3a\'s three, EX-6b\'s one, EX-6c\'s eleven, EX-4c\'s one, EX-6d\'s four, EX-6e\'s six, EX-6f\'s seven and EX-6g\'s three, but Evolve Charm, and for no other', () => {
        const wanted = EXCLUSIVE_ITEMS_TABLE.filter(
            // Its number is an open question (doc 88 §11.2).
            row => EXCLUSIVE_ROW_KINDS.has(row.effect.kind) && row.name !== 'Evolve Charm',
        );
        expect(wanted).toHaveLength(909);
        expect(rows.map(item => item.exclusive?.eosName).sort()).toEqual(wanted.map(row => row.name).sort());
        expect(EXCLUSIVE_ITEM_DEFS).toHaveLength(909);
        // Every one of them is EoS's but the Fairy family's four.
        expect(wanted.filter(row => row.addition).map(row => row.name)).toEqual([
            'Pixie Silk', 'Fairy Dust', 'Fairy Gem', 'Pixie Globe',
        ]);
    });

    it('gives each source item an id no other item has, so no row is dropped from the registry in silence', () => {
        for (const row of EXCLUSIVE_ITEMS_TABLE) {
            const there = ITEM_REGISTRY[exclusiveItemId(row.name)];
            if (there) expect(there.exclusive?.eosName, row.name).toBe(row.name);
        }
        // The one name two items share: the garden's charm keeps its id.
        expect(ITEM_REGISTRY[LUCKY_CHARM_ITEM_ID].category).toBe('tool');
        expect(ITEM_REGISTRY['chansey_lucky_charm']).toMatchObject({ name: 'Lucky Charm', category: 'exclusive' });
    });

    it('works from the bag: one copy a slot, never sold, stocked, found, traded or listed', () => {
        for (const item of rows) {
            expect(item, item.id).toMatchObject({
                effect: { kind: 'exclusive' },
                buyPrice: 0,
                sellPrice: 0,
                shopWeight: 0,
                stallWeight: 0,
                stackable: false,
                vaultEligible: false,
            });
            expect(item.floorLoot, item.id).toBeUndefined();
            expect(item.held, item.id).toBeUndefined();
            expect(item.throwable, item.id).toBeUndefined();
            expect(isExclusiveItem(item.id), item.id).toBe(true);
            expect(isTradeable(item.id), item.id).toBe(false);
            expect(isVaultEligible(item.id), item.id).toBe(false);
            expect(FLOOR_LOOT_POOL, item.id).not.toContain(item.id);
        }
        expect(isExclusiveItem('oran_berry')).toBe(false);
        expect(isExclusiveItem(EGG_ITEM_ID)).toBe(false);
    });

    it('carries the source row\'s own facts, not copies of them', () => {
        const source = new Map(EXCLUSIVE_ITEMS_TABLE.map(row => [row.name, row]));
        for (const item of rows) {
            const row = source.get(item.exclusive!.eosName)!;
            expect(item.name).toBe(row.name);
            expect(item.exclusive!.effect).toBe(row.effect);
            expect(item.exclusive!.appliesTo).toBe(row.appliesTo);
        }
    });

    it('wears EoS\'s own look from the art table (EX-7), not a stand-in', () => {
        // Every row is held to the table in `exclusive-item-art.spec.ts`;
        // these name a few so a change of look reads in this file too.
        expect(ITEM_REGISTRY['grass_silk'].texture).toBe('Silk_Grass.None');
        expect(ITEM_REGISTRY['thundershard'].texture).toBe('Crystal_Yellow.None');
    });

    it('says what it does and whom it helps, in our words', () => {
        // `statBoost` works from the bag since EX-1b, so the Silk says nothing more.
        expect(describeItem('grass_silk')).toBe(
            'An exclusive item. It works from your bag and is never held: it helps every Grass-type Pokémon on the team (Sp. Atk +10, Sp. Def +7).',
        );
        expect(describeItem('thundershard')).toContain('only the Pichu it hatched with');
        // Every kind with registry rows works from the bag since EX-1d, so no row
        // says its effect is missing. The next kind's rows bring that line back.
        expect(EXCLUSIVE_ITEM_DEFS.filter(def => describeItem(def.id).includes('not in the game yet'))).toEqual([]);
        expect(describeItem('chansey_lucky_charm')).toContain('Blissey, Chansey and Happiny on the team');
    });
});

describe('the lookalikes (doc 06 §3.12, #6643)', () => {
    const LOOKALIKES = Object.values(ITEM_REGISTRY).filter(item => isLookalike(item));
    const byId = (id: string) => ITEM_REGISTRY[id];

    it('carries Explorers of Sky’s sell prices, and a buy price only where Sky sells it', () => {
        const prices = Object.fromEntries(LOOKALIKES.map(item => [item.id, [item.buyPrice, item.sellPrice]]));
        expect(prices).toEqual({
            dough_seed: [0, 20], dropeye_seed: [0, 6], gaggle_specs: [0, 350], gone_pebble: [0, 2], gravelyrock: [50, 5],
            mix_elixir: [250, 25], no_slip_cap: [0, 550], oren_berry: [50, 5], reviser_seed: [0, 80],
            slip_seed: [0, 35], via_seed: [0, 50], wander_gummi: [0, 60], yray_specs: [9000, 900],
        });
        expect([byId(PLAIN_SEED_ITEM_ID).buyPrice, byId(PLAIN_SEED_ITEM_ID).sellPrice]).toEqual([6, 1]);
    });

    it('imitates the items Sky pairs them with, wearing the counterpart’s icon', () => {
        const pairs = Object.fromEntries(LOOKALIKES.map(item => [item.id, lookalikeLooksLike(item)]));
        expect(pairs).toEqual({
            dough_seed: 'Doom Seed', dropeye_seed: 'Eyedrop Seed', gaggle_specs: 'Goggle Specs', gone_pebble: 'Geo Pebble',
            gravelyrock: 'Gravelerock', mix_elixir: 'Max Elixir', no_slip_cap: 'No-Stick Cap',
            oren_berry: 'Oran Berry', reviser_seed: 'Reviver Seed', slip_seed: 'Sleep Seed', via_seed: 'Vile Seed',
            wander_gummi: 'Wonder Gummi', yray_specs: 'X-Ray Specs',
        });
        for (const item of LOOKALIKES) {
            const counterpart = lookalikeCounterpart(item);
            if (counterpart) expect(item.texture, item.id).toBe(counterpart.texture);
        }
        // The one whose counterpart is not in this game wears a headwear
        // icon no other ordinary row wears. The Gaggle Specs did too until the
        // Goggle Specs arrived (doc 06 §3.14), and now wear theirs. An
        // exclusive item wears EoS's own look, whoever shares it: Bright
        // Tiara (doc 88 §8 EX-3a) is this same gray crown.
        expect(lookalikeCounterpart(byId('gaggle_specs'))?.id).toBe('goggle_specs');
        for (const id of ['no_slip_cap']) {
            expect(lookalikeCounterpart(byId(id)), id).toBeUndefined();
            const others = Object.values(ITEM_REGISTRY).filter(
                item => item.id !== id && item.category !== 'exclusive' && item.texture === byId(id).texture,
            );
            expect(others, id).toEqual([]);
        }
    });

    it('shows the pun name, and the counterpart’s Info text followed by "...?", never the truth', () => {
        for (const item of LOOKALIKES) {
            const text = describeItem(item.id);
            expect(text.endsWith('...?'), item.id).toBe(true);
            expect(text, item.id).not.toContain(item.lookalike!.truth);
            const counterpart = lookalikeCounterpart(item);
            if (counterpart) {
                expect(text, item.id).toBe(`${describeItem(counterpart.id).replace(/[.!]$/, '')}...?`);
            }
        }
        expect(describeItem('oren_berry')).toMatch(/^Restores 100 HP\./);
        expect(describeItem('gaggle_specs')).toBe('Give it to a team member to carry. Held: shows traps on the map, even where you have not been...?');
        expect(describeItem('no_slip_cap')).toBe('Held: keeps items from turning sticky...?');
        expect(describeItem(PLAIN_SEED_ITEM_ID)).toContain('no special effect');
    });

    it('gives each novel effect its own lookalike kind, and the Wander Gummi, Dropeye and Slip Seeds their statuses', () => {
        const variants = Object.fromEntries(
            LOOKALIKES.filter(item => item.effect.kind === 'lookalike').map(item => [item.id, (item.effect as { variant: string }).variant]),
        );
        expect(variants).toEqual({
            dough_seed: 'dough', gone_pebble: 'sob-endure', gravelyrock: 'species-iq', mix_elixir: 'species-pp',
            oren_berry: 'hurt-eater', reviser_seed: 'reviser', via_seed: 'see-ya-warp',
        });
        expect(byId('wander_gummi').effect).toEqual({ kind: 'apply-status', status: 'blinker' });
        expect(byId('dropeye_seed').effect).toEqual({ kind: 'apply-status', status: 'dropeye' });
        expect(byId('slip_seed').effect).toEqual({ kind: 'apply-status', status: 'slip' });
        // Thrown, each goes off on whoever it hits, like the seed it wears.
        for (const id of ['dropeye_seed', 'slip_seed']) expect(byId(id).throwable, id).toEqual({ applyEffectOnHit: true });
        expect(byId('oren_berry').effect).toMatchObject({ damage: 10 });
        expect(byId('mix_elixir').effect).toMatchObject({ species: ['Linoone'] });
        expect(byId('gravelyrock').effect).toMatchObject({ species: ['Sudowoodo', 'Bonsly'], iq: 10, belly: 11, maxBellyRaise: 5 });
    });

    it('files each in Sky’s category, the Gone Pebble and the Gravelyrock usable from the bag', () => {
        const categories = Object.fromEntries(LOOKALIKES.map(item => [item.id, item.category]));
        expect(categories).toEqual({
            dough_seed: 'seed', dropeye_seed: 'seed', gaggle_specs: 'held', gone_pebble: 'throwable', gravelyrock: 'food',
            mix_elixir: 'drink', no_slip_cap: 'held', oren_berry: 'berry', reviser_seed: 'seed',
            slip_seed: 'seed', via_seed: 'seed', wander_gummi: 'food', yray_specs: 'held',
        });
        expect(isThrowOnlyItem(byId('gone_pebble'))).toBe(false);
        expect(isThrowOnlyItem(byId('gravelyrock'))).toBe(false);
        expect(byId('gone_pebble').throwable).toEqual({ damage: 10, range: 5, arc: true });
        // Its counterpart is still ammunition only.
        expect(isThrowOnlyItem(byId('geo_pebble'))).toBe(true);
    });

    it('declares the held lookalikes’ flags, and the Y-Ray Specs hide what the X-Ray Specs show', () => {
        expect(byId('gaggle_specs').held).toEqual({ foesTargetFirst: true });
        expect(byId('no_slip_cap').held).toEqual({ bagTurnsSticky: true });
        expect(byId('yray_specs').held).toEqual({ hidesOnMap: ['items', 'foes'], blindsNonLeader: true });
        expect(minimapHidesFor('yray_specs')).toEqual(['items', 'foes']);
        expect(minimapRevealsFor('yray_specs')).toEqual([]);
        expect(minimapHidesFor('xray_specs')).toEqual([]);
        expect(minimapHidesFor(null)).toEqual([]);
        expect(minimapHidesFor('no_such_item')).toEqual([]);
    });
});

