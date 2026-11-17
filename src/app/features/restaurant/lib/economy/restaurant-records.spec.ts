import { BALANCE } from '../../../../shared/config/balance.config';
import {
    bankDay,
    bankTotal,
    cafeLevel,
    emptyRestaurantRecord,
    healRestaurantRecord,
    levelUnlocks,
    payRun,
    payStaleBanks,
    renameCafe,
    restaurantRecordForDay,
    restaurantRecordOf,
    setZosmaPreset,
    settleDay,
    starGrantItem,
    unlockedDishes,
    unlockEverything,
} from './restaurant-records';
import { RECIPES } from '../../../../shared/config/cafe/recipes.config';
import { BLUEPRINTS } from '../../config/restaurant/blueprints';
import { RESTAURANT_RECORD_TRACKS } from '../../../../shared/config/music-registry';
import { CAFE_COSMETICS } from '../../config/restaurant-quests.config';
import { UPGRADE_IDS, upgradeRow } from '../kitchen/kitchen-run';
import { ownsCafeCosmetic } from './restaurant-rewards';
import type { RestaurantDayOutcome } from './restaurant-records';
import type { PmdRestaurantRecord } from './restaurant-records';

const R = BALANCE.restaurant;
const DAY = '2026-09-23';

const outcome = (over: Partial<RestaurantDayOutcome> = {}): RestaurantDayOutcome => ({
    key: 'ck1',
    blueprintId: 'diner',
    takings: 600,
    stars: 2,
    chefs: 1,
    ...over,
});

/** A JSON round trip — what a reload reads back from IndexedDB. */
const reload = (record: PmdRestaurantRecord) => restaurantRecordOf(JSON.parse(JSON.stringify(record)));

describe('restaurant records (doc 45 §7.3, §16.4)', () => {
    it('pays a day exactly once, across a reload', () => {
        const first = settleDay(emptyRestaurantRecord(), outcome(), DAY);
        expect(first.fresh).toBe(true);
        expect(first.share).toBe(600);

        const again = settleDay(reload(first.record), outcome(), DAY);
        expect(again.fresh).toBe(false);
        expect(again.share).toBe(0);
        expect(again.record.xp).toBe(first.record.xp);
    });

    it('splits the takings by D2 — ÷ chefs × the party bonus', () => {
        const two = settleDay(emptyRestaurantRecord(), outcome({ takings: 1000, chefs: 2 }), DAY);
        expect(two.share).toBe(Math.round((1000 / 2) * R.partyBonus[1]));
    });

    it('pays half above the game day budget, and says what it held back', () => {
        const record = { ...emptyRestaurantRecord(), dayKey: DAY, pokeToday: R.run.fullPayPokePerDay - 100 };
        const day = settleDay(record, outcome({ takings: 500 }), DAY);
        expect(day.share).toBe(100 + 400 * R.softCapPayMult);
        expect(day.capped).toBe(500 - day.share);
        expect(day.record.pokeToday).toBe(R.run.fullPayPokePerDay - 100 + day.share);
    });

    it('rolls the budget over on a new game day', () => {
        const record = { ...emptyRestaurantRecord(), dayKey: '2026-09-22', pokeToday: 99_999 };
        expect(settleDay(record, outcome(), DAY).share).toBe(600);
    });

    describe('the game-day heal (#1453)', () => {
        /** 20:00 EDT on the 23rd — game day 2026-09-23, already the 24th in Tokyo. */
        const NOW = new Date('2026-09-24T00:00:00Z');

        it('a future JST budget stamp heals to today: no fresh budget, none lost', () => {
            const spent = { ...emptyRestaurantRecord(), dayKey: '2026-09-24', pokeToday: R.run.fullPayPokePerDay };
            // A full budget stays full: the share is the soft-capped one.
            const day = settleDay(spent, outcome({ takings: 500 }), DAY);
            expect(day.share).toBe(500 * R.softCapPayMult);
            expect(day.record).toMatchObject({ dayKey: DAY, pokeToday: R.run.fullPayPokePerDay + day.share });
            // A partial one keeps exactly its room.
            const partial = restaurantRecordForDay({ ...spent, pokeToday: 100 }, DAY);
            expect(partial).toMatchObject({ dayKey: DAY, pokeToday: 100 });
        });

        it('healRestaurantRecord moves only a stamp ahead of today, keeping its count', () => {
            const jst = { ...emptyRestaurantRecord(), dayKey: '2026-09-24', pokeToday: 700 };
            expect(healRestaurantRecord(jst, NOW)).toMatchObject({ dayKey: DAY, pokeToday: 700 });
            const past = { ...emptyRestaurantRecord(), dayKey: '2026-09-22', pokeToday: 700 };
            expect(healRestaurantRecord(past, NOW)).toBe(past);
            const fresh = emptyRestaurantRecord();
            expect(healRestaurantRecord(fresh, NOW)).toBe(fresh);
        });
    });

    it('counts stars into café level and keeps the best day per layout', () => {
        const day = settleDay({ ...emptyRestaurantRecord(), xp: R.levelStars[1] - 1 }, outcome({ stars: 3 }), DAY);
        expect(day.levelBefore).toBe(0);
        expect(day.levelAfter).toBe(cafeLevel(R.levelStars[1] + 2));
        expect(day.record.best['diner']).toEqual({ score: 600, stars: 3 });
        expect(day.starItem).toBe(starGrantItem('ck1'));
        expect(R.starGrantPool).toContain(day.starItem);

        const worse = settleDay(day.record, outcome({ key: 'ck2', takings: 100, stars: 1 }), DAY);
        expect(worse.newBest).toBe(false);
        expect(worse.record.best['diner']).toEqual({ score: 600, stars: 3 });
        expect(worse.starItem).toBeNull();
    });

    it('bounds the pay-once ledger', () => {
        let record = emptyRestaurantRecord();
        for (let i = 0; i < R.run.paidKeysKept + 5; i++) {
            record = settleDay(record, outcome({ key: `ck${i}`, takings: 0, stars: 0 }), DAY).record;
        }
        expect(record.paidServices.length).toBe(R.run.paidKeysKept);
        expect(record.paidServices.at(-1)).toBe(`ck${R.run.paidKeysKept + 4}`);
    });

    it('banks run days and pays them once at the end, × the survival multiplier', () => {
        let record = emptyRestaurantRecord();
        for (const day of [1, 2, 3]) {
            const settled = settleDay(record, outcome({ key: `rnA:${day}`, takings: 500 }), DAY);
            record = bankDay(settled.record, 'rnA', day, settled.share, DAY);
        }
        expect(bankTotal(record, 'rnA')).toBe(1500);

        const end = payRun(record, { runId: 'rnA', daysPlayed: 3, completed: false, takings: 1500 }, new Date(0));
        expect(end.pay).toBe(Math.round(1500 * R.run.survivalMult.byDay[2]));
        expect(end.newBestRun).toBe(true);
        expect(bankTotal(end.record, 'rnA')).toBe(0);

        const twice = payRun(reload(end.record), { runId: 'rnA', daysPlayed: 3, completed: false, takings: 1500 }, new Date(0));
        expect(twice.pay).toBe(0);
    });

    it('pays a completed run at the completion multiplier and counts it', () => {
        const record = bankDay(emptyRestaurantRecord(), 'rnB', 10, 1000, DAY);
        const end = payRun(record, { runId: 'rnB', daysPlayed: 10, completed: true, takings: 9000 }, new Date(0));
        expect(end.pay).toBe(Math.round(1000 * R.run.survivalMult.complete));
        expect(end.record.runsCompleted).toBe(1);
    });

    it('pays a walked-away bank at ×1.0 on joining another run, or once it is stale', () => {
        const record = bankDay(emptyRestaurantRecord(), 'rnOld', 2, 300, '2026-09-01');
        expect(payStaleBanks(record, 'rnOld', '2026-09-02').pay).toBe(0);
        expect(payStaleBanks(record, 'rnNew', '2026-09-02').pay).toBe(300);
        expect(payStaleBanks(record, null, '2026-09-07').pay).toBe(0);
        const stale = payStaleBanks(record, null, '2026-09-08');
        expect(stale.pay).toBe(300);
        expect(stale.record.bank).toEqual([]);
    });

    it('reads a malformed record as empty, field by field', () => {
        expect(restaurantRecordOf(undefined)).toEqual(emptyRestaurantRecord());
        expect(restaurantRecordOf({ v: 2, xp: 50 })).toEqual(emptyRestaurantRecord());
        const read = restaurantRecordOf({ v: 1, xp: -4, dishes: ['x', 3], best: { diner: { score: 'a', stars: 9 } } });
        expect(read.xp).toBe(0);
        expect(read.dishes).toEqual(['x']);
        expect(read.best['diner']).toEqual({ score: 0, stars: 3 });
    });

    it('names the café (R18): kept across a reload, refused by the sign’s rule, empty for Spinda’s own', () => {
        const named = renameCafe(emptyRestaurantRecord(), '  Marill’s  Diner ');
        expect(named).toMatchObject({ cafeName: 'Marill’s Diner' });
        expect(reload(named as PmdRestaurantRecord).cafeName).toBe('Marill’s Diner');
        expect(renameCafe(emptyRestaurantRecord(), 'x'.repeat(R.run.signMaxChars + 1))).toBe('long');
        expect(renameCafe(emptyRestaurantRecord(), 'Shit Shack')).toBe('filtered');
        const plain = renameCafe(named as PmdRestaurantRecord, '');
        expect(plain).not.toHaveProperty('cafeName');
        // A stored name no sign would hang reads as the default, not as a broken record.
        expect(restaurantRecordOf({ v: 1, cafeName: 'x'.repeat(40) })).not.toHaveProperty('cafeName');
        expect(restaurantRecordOf({ v: 1, cafeName: 7 })).not.toHaveProperty('cafeName');
    });

    it('keeps a Zosma café preset (doc 75 §2.4): read clean across a reload, nothing half-valid stored', () => {
        const kept = setZosmaPreset(emptyRestaurantRecord(), { menu: ['steak', 'oran_stew', 'dream_juice'], theme: 'mint' });
        expect(reload(kept)).toMatchObject({ zosmaMenu: ['steak', 'oran_stew', 'dream_juice'], zosmaTheme: 'mint' });
        // A dish with no recipe and a repeat are dropped; a menu longer than a service's is not kept.
        expect(restaurantRecordOf({ v: 1, zosmaMenu: ['steak', 'steak', 'mystery', 4, 'hotcakes'] }).zosmaMenu).toEqual([
            'steak',
            'hotcakes',
        ]);
        const tooMany = ['steak', 'hotcakes', 'apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'];
        expect(restaurantRecordOf({ v: 1, zosmaMenu: tooMany })).not.toHaveProperty('zosmaMenu');
        expect(setZosmaPreset(kept, { menu: [], theme: 'Not A Theme!' })).not.toHaveProperty('zosmaMenu');
        expect(setZosmaPreset(kept, { menu: [], theme: 'Not A Theme!' })).not.toHaveProperty('zosmaTheme');
        expect(restaurantRecordOf({ v: 1, zosmaTheme: 9 })).not.toHaveProperty('zosmaTheme');
        // The name stays the sign's own field.
        expect(setZosmaPreset({ ...emptyRestaurantRecord(), cafeName: 'Bolt' }, { menu: [], theme: 'mint' }).cafeName).toBe('Bolt');
    });

    it('unlocks dishes by café level', () => {
        const fresh = emptyRestaurantRecord();
        expect(unlockedDishes(fresh)).toContain('apple_slices');
        expect(unlockedDishes(fresh)).not.toContain('wonder_parfait');
        expect(unlockedDishes({ ...fresh, dishes: ['wonder_parfait'] })).toContain('wonder_parfait');
    });
});

describe('levelUnlocks — what a café level opens (§1.5, §15.1)', () => {
    it('names the tier\'s dishes, the layouts and the upgrades that unlock at the level', () => {
        const one = levelUnlocks(1);
        expect(one).toContain('story.restaurant.dish.gummi_salad');
        expect(one).toContain('story.restaurant.upgrade.kecleon_knife.name');
        expect(one).not.toContain('story.restaurant.dish.apple_slices');
        expect(levelUnlocks(3)).toContain('story.restaurant.blueprint.split');
        expect(levelUnlocks(3)).toContain('story.restaurant.dish.wonder_parfait');
    });

    it('opens something at every level up to the full shop (§15.1: level 5)', () => {
        for (let level = 1; level <= 5; level++) {
            expect(levelUnlocks(level).length, `level ${level}`).toBeGreaterThan(0);
        }
    });
});

describe('unlockEverything — the Dev tools hub\'s café unlock (#4264 item 13)', () => {
    const all = unlockEverything(emptyRestaurantRecord());

    it('unlocks every dish, both by level and as a prize', () => {
        expect(unlockedDishes(all)).toEqual(RECIPES.map(dish => dish.id));
        expect([...all.dishes].sort()).toEqual(RECIPES.map(dish => dish.id).sort());
    });

    it('unlocks every blueprint', () => {
        expect([...all.blueprints].sort()).toEqual(BLUEPRINTS.map(blueprint => blueprint.id).sort());
    });

    it('owns every record track', () => {
        expect([...(all.records ?? [])].sort()).toEqual([...RESTAURANT_RECORD_TRACKS].sort());
    });

    it('owns every cosmetic', () => {
        for (const cosmetic of CAFE_COSMETICS) expect(ownsCafeCosmetic(all, cosmetic.id), cosmetic.id).toBe(true);
    });

    it('reaches the top café level, which covers every upgrade and every layout', () => {
        const level = cafeLevel(all.xp);
        expect(level).toBe(R.levelStars.length - 1);
        for (const id of UPGRADE_IDS) expect(upgradeRow(id)!.level, id).toBeLessThanOrEqual(level);
        for (const blueprint of BLUEPRINTS) expect(blueprint.unlockLevel, blueprint.id).toBeLessThanOrEqual(level);
        for (const dish of RECIPES) expect(dish.tier, dish.id).toBeLessThanOrEqual(level);
    });

    it('only adds: earned xp, prizes, records and the worn cosmetics are kept', () => {
        const earned: PmdRestaurantRecord = {
            ...emptyRestaurantRecord(),
            xp: 999,
            dishes: ['wonder_parfait'],
            records: [RESTAURANT_RECORD_TRACKS[1]],
            cosmetics: { owned: ['awning_mint'], awning: 'awning_mint' },
            cafeName: 'Bolt',
        };
        const next = unlockEverything(earned);
        expect(next.xp).toBe(999);
        expect(next.dishes.filter(id => id === 'wonder_parfait')).toHaveLength(1);
        expect(next.records?.filter(id => id === RESTAURANT_RECORD_TRACKS[1])).toHaveLength(1);
        expect(next.cosmetics?.awning).toBe('awning_mint');
        expect(next.cafeName).toBe('Bolt');
        expect(unlockEverything(next)).toEqual(next);
    });

    it('survives the record\'s own sanitiser', () => {
        expect(restaurantRecordOf(JSON.parse(JSON.stringify(all)))).toEqual(restaurantRecordOf(all));
        expect(restaurantRecordOf(all).cosmetics?.owned).toHaveLength(CAFE_COSMETICS.length);
    });
});
