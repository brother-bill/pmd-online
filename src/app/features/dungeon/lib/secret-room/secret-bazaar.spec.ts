import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TerrainType } from '../../../../shared/lib/floor-generator';
import { bagLimitFor } from '../../../../shared/config/bag-limits.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    BAZAAR_STALLS,
    bazaarServicePrice,
    bazaarTradeReturn,
    bazaarWares,
} from '../../config/secret-bazaar.config';
import { buildSecretBazaar } from './secret-bazaar-builder';
import { buildSecretRoom } from './secret-room-builder';
import { DETOUR_WIRE_CODE, detourFromWireCode, hiddenStairsDestination } from '../../../../shared/lib/dungeon-detour/dungeon-detour';
import { applyBazaarOffer, bazaarSheet } from '../secret-bazaar';
import { splitCarriedSpend } from '../carried-money';
import type { BazaarParty, BazaarPartyPp } from '../secret-bazaar';
import { DungeonStateManager } from '../dungeon-state';
import { getItemDef } from '../../../../shared/config/item-registry';
import { resetGameplayRng } from '../../../../shared/lib/util/rng';
import { useBagLimits } from '../../../../../testing/bag-limits-switch';
import { logTexts } from '../../../../../testing/log-text';
import { TestBed } from '@angular/core/testing';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';

/**
 * The Secret Bazaar (doc 30 §1.3.2) — the destination G2 left open.
 *
 * Three claims, in three describes:
 *
 *  1. the hall is a pure function of the floor seed, so a party walks into
 *     ONE bazaar with the keepers in one place (doc 10 §2.1, bucket 1);
 *  2. each counter's sheet is a function of the LIVE party, so a service
 *     that would do nothing is greyed rather than sold;
 *  3. buying moves money, bag and party in that order — and never moves
 *     money for something that did not happen.
 */

const SEED = 0x51de;

interface PpSlot {
    currentPp: number;
    maxPp: number;
}

/**
 * The party's move PP as the turn engine's tracker holds it, keyed by member
 * id. A member the table does not list has every move full.
 */
function trackedPp(slots: Record<string, PpSlot[]> = {}): BazaarPartyPp & { slots: Record<string, PpSlot[]> } {
    return {
        slots,
        missing: id => (slots[id] ?? []).some(s => s.currentPp < s.maxPp),
        refill: id => {
            for (const slot of slots[id] ?? []) slot.currentPp = slot.maxPp;
        },
    };
}

const fullPp = () => trackedPp();

describe('buildSecretBazaar — the hall (doc 30 §1.3.2)', () => {
    afterEach(() => resetGameplayRng());

    function itemTiles(hall: ReturnType<typeof buildSecretBazaar>): string[] {
        const out: string[] = [];
        for (let x = 0; x < hall.width; x++) {
            for (let y = 0; y < hall.height; y++) {
                if (hall.tiles[x][y].spawn_or_visibility_flags.f_item) out.push(`${x},${y}`);
            }
        }
        return out;
    }

    it('is a walled room with the party in west and the way out east', () => {
        const hall = buildSecretBazaar(SEED);
        expect(hall.width).toBe(BALANCE.secretBazaarWidth);
        expect(hall.height).toBe(BALANCE.secretBazaarHeight);
        expect(hall.spawn.x).toBe(1);
        expect(hall.stairs.x).toBe(hall.width - 2);
        expect(hall.spawn.y).toBe(hall.stairs.y);
        expect(hall.tiles[hall.stairs.x][hall.stairs.y].terrain_flags.f_stairs).toBe(true);
        // The border is wall the whole way round, or the room leaks into the
        // rest of a floor that is not there.
        for (let x = 0; x < hall.width; x++) {
            for (const y of [0, hall.height - 1]) {
                expect(hall.tiles[x][y].terrain_flags.terrain_type).toBe(TerrainType.TERRAIN_WALL);
            }
        }
    });

    it('stands all five keepers in one row, west to east, off the aisle', () => {
        const hall = buildSecretBazaar(SEED);
        expect(hall.stalls.map(s => s.kind)).toEqual(BAZAAR_STALLS.map(s => s.key));
        const row = new Set(hall.stalls.map(s => s.y));
        expect(row.size, 'one counter row').toBe(1);
        const keeperY = hall.stalls[0].y;

        // TWO tiles off the walk, not one: a keeper hails you from chebyshev
        // 1, so a row beside the aisle would open all five counters on the
        // way to the stairs. This is the assertion that keeps that decision.
        expect(Math.abs(hall.spawn.y - keeperY)).toBe(2);

        // Strictly increasing x, none of them in a doorway, none of them on
        // a wall tile (a keeper drawn inside the rock is not a keeper).
        const xs = hall.stalls.map(s => s.x);
        expect([...xs].sort((a, b) => a - b)).toEqual(xs);
        expect(new Set(xs).size, 'no two keepers share a tile').toBe(xs.length);
        for (const stall of hall.stalls) {
            expect(stall.x).toBeGreaterThan(1);
            expect(stall.x).toBeLessThan(hall.width - 2);
            expect(
                hall.tiles[stall.x][stall.y].terrain_flags.terrain_type,
                `${stall.kind} stands on floor`,
            ).toBe(TerrainType.TERRAIN_NORMAL);
        }
    });

    it('lays its loose items SOUTH of the aisle, never under a keeper', () => {
        const hall = buildSecretBazaar(SEED);
        const items = itemTiles(hall).map(key => {
            const [x, y] = key.split(',').map(Number);
            return { x, y };
        });
        expect(items).toHaveLength(BALANCE.secretBazaarItems);
        for (const item of items) {
            expect(item.y).toBeGreaterThan(hall.spawn.y);
            expect(hall.stalls.some(s => s.x === item.x && s.y === item.y)).toBe(false);
        }
    });

    it('is identical on every peer, whatever the gameplay stream has done', () => {
        // The whole MP story of a detour: same seed → same room, with no
        // message sent. The builder OWNS the rng stream while it runs, so a
        // client that has drawn a different number of rolls still reads the
        // same hall — a builder that merely READ the stream would fail here.
        resetGameplayRng();
        const a = buildSecretBazaar(SEED);
        for (let i = 0; i < 37; i++) Math.random();
        const b = buildSecretBazaar(SEED);
        expect(b.stalls).toEqual(a.stalls);
        expect(itemTiles(b)).toEqual(itemTiles(a));
    });

    it('is not the treasure room the same staircase could have opened', () => {
        // The two destinations share a floor seed, so the bazaar carries its
        // own salt and its own footprint (see the builder's header).
        const hall = buildSecretBazaar(SEED);
        const room = buildSecretRoom(SEED);
        expect(hall.width).not.toBe(room.width);
        expect(hall.stalls.length).toBeGreaterThan(0);
    });
});

describe('hiddenStairsDestination — which room the staircase opens on', () => {
    it('answers the same thing every time for a given floor seed', () => {
        for (const seed of [1, 2, 99, 0x51de, 0x7fffffff]) {
            expect(hiddenStairsDestination(seed)).toBe(hiddenStairsDestination(seed));
        }
    });

    it('splits roughly on the balance knob and only ever names the two rooms', () => {
        let bazaars = 0;
        const runs = 4000;
        for (let seed = 0; seed < runs; seed++) {
            const destination = hiddenStairsDestination(seed);
            expect(['bazaar', 'room']).toContain(destination);
            if (destination === 'bazaar') bazaars++;
        }
        const share = bazaars / runs;
        expect(share).toBeGreaterThan(BALANCE.secretBazaarChance - 0.05);
        expect(share).toBeLessThan(BALANCE.secretBazaarChance + 0.05);
    });

    it('round-trips through the stair-vote wire code, and refuses an unknown one', () => {
        // The one thing about a detour that IS replicated (doc 10 §3): a peer
        // who decodes this wrong builds the wrong room.
        for (const kind of ['room', 'bazaar', 'chamber'] as const) {
            expect(detourFromWireCode(DETOUR_WIRE_CODE[kind])).toBe(kind);
        }
        expect(detourFromWireCode(0), 'the floor’s own exit').toBeUndefined();
        expect(detourFromWireCode(99)).toBeUndefined();
    });
});

describe('the five counters — what is on offer', () => {
    const DL = 20;

    function makeStore(over: Record<string, unknown> = {}) {
        let money = 5000;
        const inventory: { itemKey: string; count: number; sticky?: boolean }[] = [
            { itemKey: 'oran_berry', count: 2 },
        ];
        return {
            runMoney: () => money,
            earnRunMoney: (amount: number) => {
                money = Math.max(0, money + amount);
            },
            // No wallet brought in: what the party carries is its run money.
            carriedMoney(this: { runMoney(): number }) {
                return this.runMoney();
            },
            inventory: () => inventory,
            addToInventory: vi.fn(() => true),
            removeInventorySlot: vi.fn((index: number, count = 1) => {
                const slot = inventory[index];
                if (!slot) return null;
                slot.count -= count;
                return { ...slot };
            }),
            restoreBelly: vi.fn(),
            bazaarWaresSold: () => [] as string[],
            ...over,
        };
    }

    function hurtParty(): BazaarParty {
        return {
            members: [
                { id: 'leader', speciesName: 'Piplup', stats: { hp: 10, maxHp: 40 } },
                { id: 'ally', speciesName: 'Chimchar', stats: { hp: 5, maxHp: 30 } },
            ],
            pp: fullPp(),
            belly: 40,
            maxBelly: 100,
        };
    }

    it('prices the three service stalls off the balance table and the depth', () => {
        for (const kind of ['heal', 'belly', 'escape'] as const) {
            const base = BALANCE.secretBazaarPrices[kind];
            expect(bazaarServicePrice(kind, 0)).toBe(base);
            // Kecleon's own markup, shared on purpose (see the config header)
            expect(bazaarServicePrice(kind, DL)).toBeGreaterThan(base);
        }
        // The two that price themselves have no single number.
        expect(bazaarServicePrice('wares', DL)).toBe(0);
        expect(bazaarServicePrice('trade', DL)).toBe(0);
    });

    it('greys a heal nobody needs and a belly that is full', () => {
        const store = makeStore();
        const full: BazaarParty = {
            members: [{ id: 'leader', speciesName: 'Piplup', stats: { hp: 40, maxHp: 40 } }],
            pp: fullPp(),
            belly: 100,
            maxBelly: 100,
        };
        const heal = bazaarSheet('heal', 'Kirlia', store as never, full, SEED, DL).offers[0];
        expect(heal.disabled).toBe(true);
        expect(heal.whyKey).toBe('story.bazaar.why.unhurt');
        const belly = bazaarSheet('belly', 'Mime Jr.', store as never, full, SEED, DL).offers[0];
        expect(belly.disabled).toBe(true);
        expect(belly.whyKey).toBe('story.bazaar.why.full');
    });

    it('offers the heal at full HP when a move is out of PP (Kirlia restores PP too)', () => {
        const store = makeStore();
        const party: BazaarParty = {
            members: [{ id: 'leader', speciesName: 'Piplup', stats: { hp: 40, maxHp: 40 } }],
            pp: trackedPp({ leader: [{ currentPp: 0, maxPp: 20 }, { currentPp: 15, maxPp: 15 }] }),
            belly: 100,
            maxBelly: 100,
        };
        const heal = bazaarSheet('heal', 'Kirlia', store as never, party, SEED, DL).offers[0];
        expect(heal.disabled).toBe(false);
        expect(heal.whyKey).toBeUndefined();
    });

    it('greys everything a broke party cannot pay for, and says why', () => {
        const store = makeStore({ runMoney: () => 0 });
        for (const kind of ['heal', 'belly', 'escape'] as const) {
            const offer = bazaarSheet(kind, 'x', store as never, hurtParty(), SEED, DL).offers[0];
            expect(offer.disabled, kind).toBe(true);
            expect(offer.whyKey, kind).toBe('story.bazaar.why.broke');
        }
        const wares = bazaarSheet('wares', 'Ursaring', store as never, hurtParty(), SEED, DL);
        for (const offer of wares.offers) expect(offer.disabled).toBe(true);
    });

    it('lays out the seeded shelf Ursaring actually stocks', () => {
        const store = makeStore();
        const sheet = bazaarSheet('wares', 'Ursaring', store as never, hurtParty(), SEED, DL);
        const wares = bazaarWares(SEED, DL);
        expect(wares.length).toBeLessThanOrEqual(BALANCE.secretBazaarWares);
        expect(sheet.offers).toHaveLength(wares.length);
        expect(sheet.offers.map(o => o.id)).toEqual(wares.map(w => `buy:${w.itemKey}`));
        expect(sheet.offers.map(o => o.price)).toEqual(wares.map(w => w.buyPrice));
    });

    it('greys a ware Ursaring already sold, and says so before money', () => {
        const wares = bazaarWares(SEED, DL);
        const sold = wares[0];
        // Broke as well as sold out: the row says sold out, because money
        // would not bring it back.
        const store = makeStore({ runMoney: () => 0, bazaarWaresSold: () => [sold.itemKey] });
        const sheet = bazaarSheet('wares', 'Ursaring', store as never, hurtParty(), SEED, DL);
        const row = sheet.offers.find(o => o.id === `buy:${sold.itemKey}`);
        expect(row?.disabled).toBe(true);
        expect(row?.whyKey).toBe('story.bazaar.why.soldOut');
        for (const other of sheet.offers.filter(o => o !== row)) {
            expect(other.whyKey, other.id).toBe('story.bazaar.why.broke');
        }
    });

    it('offers Swalot two rows per bag stack and skips the stuck ones', () => {
        const store = makeStore({
            inventory: () => [
                { itemKey: 'oran_berry', count: 2 },
                { itemKey: 'apple_red', count: 1, sticky: true },
            ],
        });
        const offers = bazaarSheet('trade', 'Swalot', store as never, hurtParty(), SEED, DL).offers;
        expect(offers.map(o => o.id)).toEqual(['swap:0', 'sell:0']);
        // The sell row is a NEGATIVE price: the counter pays you.
        expect(offers[1].price).toBeLessThan(0);
    });

    it('offers Swalot no row for an Egg: it is never sold or swapped (doc 91 §8)', () => {
        const store = makeStore({
            inventory: () => [
                { itemKey: 'egg', count: 1 },
                { itemKey: 'oran_berry', count: 2 },
            ],
        });
        const offers = bazaarSheet('trade', 'Swalot', store as never, hurtParty(), SEED, DL).offers;
        expect(offers.map(o => o.id)).toEqual(['swap:1', 'sell:1']);
    });

    it('offers Swalot no row for an exclusive item: it works from the bag (doc 88 §3)', () => {
        const store = makeStore({
            inventory: () => [
                { itemKey: 'grass_silk', count: 1 },
                { itemKey: 'oran_berry', count: 2 },
            ],
        });
        const offers = bazaarSheet('trade', 'Swalot', store as never, hurtParty(), SEED, DL).offers;
        expect(offers.map(o => o.id)).toEqual(['swap:1', 'sell:1']);
    });

    it('names every row and every refusal with an i18n key, never a sentence', () => {
        // CLAUDE.md: nothing in a dialog is inline English. The sheet decides
        // the rows, so the sheet names the keys.
        const store = makeStore({ runMoney: () => 0 });
        for (const stall of BAZAAR_STALLS) {
            const sheet = bazaarSheet(
                stall.key,
                stall.species,
                store as never,
                hurtParty(),
                SEED,
                DL,
            );
            for (const offer of sheet.offers) {
                expect(offer.labelKey, stall.key).toMatch(/^story\.bazaar\.offer\./);
                if (offer.whyKey) expect(offer.whyKey).toMatch(/^story\.bazaar\.why\./);
            }
        }
    });
});

describe('applyBazaarOffer — buying it', () => {
    const DL = 20;

    function harness(money = 5000, walletMoney = 0) {
        const inventory: { itemKey: string; count: number; sticky?: boolean }[] = [
            { itemKey: 'oran_berry', count: 2 },
        ];
        let purse = money;
        let wallet = walletMoney;
        /** What reached the save: every wallet debit, in order. */
        const walletDebits: number[] = [];
        const sold: string[] = [];
        const store = {
            runMoney: () => purse,
            walletMoney: () => wallet,
            walletDebits,
            earnRunMoney: (amount: number) => {
                purse = Math.max(0, purse + amount);
            },
            carriedMoney: () => purse + wallet,
            /** The real store's split, run money first (`splitCarriedSpend`). */
            spendCarriedMoney: (amount: number) => {
                const spend = splitCarriedSpend(purse, wallet, amount);
                if (!spend) return false;
                purse -= spend.fromRun;
                wallet -= spend.fromWallet;
                if (spend.fromWallet > 0) walletDebits.push(spend.fromWallet);
                return true;
            },
            inventory: () => inventory,
            addToInventory: vi.fn(() => true),
            removeInventorySlot: vi.fn((index: number, count = 1) => {
                const slot = inventory[index];
                if (!slot || slot.count < count) return null;
                slot.count -= count;
                return { itemKey: slot.itemKey, count };
            }),
            hasRoomForSwap: () => true,
            restoreBelly: vi.fn(),
            /** The real store's per-floor ledger of rows Ursaring has sold. */
            sold,
            bazaarWaresSold: () => sold,
            markBazaarWareSold: (itemKey: string) => {
                if (!sold.includes(itemKey)) sold.push(itemKey);
            },
        };
        const party: BazaarParty = {
            members: [
                { id: 'leader', speciesName: 'Piplup', stats: { hp: 10, maxHp: 40 } },
                { id: 'ally', speciesName: 'Chimchar', stats: { hp: 5, maxHp: 30 } },
            ],
            pp: fullPp(),
            belly: 40,
            maxBelly: 100,
        };
        return { store, party, inventory, purse: () => purse };
    }

    it("Kirlia fills every standing member's HP and charges once", () => {
        const { store, party, purse } = harness();
        const price = bazaarServicePrice('heal', DL);
        const result = applyBazaarOffer('heal', 'heal', store as never, party, SEED, DL);
        expect(result.ok).toBe(true);
        expect(party.members.map(m => m.stats.hp)).toEqual([40, 30]);
        expect(purse()).toBe(5000 - price);
    });

    it("Kirlia refills every move's PP, even for a member at full HP, and charges once", () => {
        const { store, party, purse } = harness();
        party.members[0].stats.hp = 40;
        party.members[1].stats.hp = 30;
        const pp = trackedPp({
            leader: [{ currentPp: 0, maxPp: 20 }, { currentPp: 15, maxPp: 15 }],
            ally: [{ currentPp: 3, maxPp: 10 }],
        });
        party.pp = pp;
        const price = bazaarServicePrice('heal', DL);
        const result = applyBazaarOffer('heal', 'heal', store as never, party, SEED, DL);
        expect(result.ok).toBe(true);
        expect(pp.slots['leader'].map(s => s.currentPp)).toEqual([20, 15]);
        expect(pp.slots['ally'].map(s => s.currentPp)).toEqual([10]);
        expect(party.members.map(m => m.stats.hp)).toEqual([40, 30]);
        expect(purse()).toBe(5000 - price);
    });

    it('Kirlia refuses, and takes nothing, when nobody is missing HP or PP', () => {
        const { store, party, purse } = harness();
        party.members[0].stats.hp = 40;
        party.members[1].stats.hp = 30;
        const result = applyBazaarOffer('heal', 'heal', store as never, party, SEED, DL);
        expect(result.ok).toBe(false);
        expect(logTexts(result.messages)).toEqual(['Nobody here is missing HP or PP.']);
        expect(purse()).toBe(5000);
    });

    it('Mime Jr. fills the belly to its CEILING, not by a fixed amount', () => {
        // The ceiling is a live value (Survivalist IQ raises it), so a paid
        // refill has to read it rather than add 100.
        const { store, party } = harness();
        party.maxBelly = 150;
        expect(applyBazaarOffer('belly', 'belly', store as never, party, SEED, DL).ok).toBe(true);
        expect(store.restoreBelly).toHaveBeenCalledWith(150);
    });

    it('Shedinja reports the escape rather than ending the run itself', () => {
        // The pure module must not own a run's last step — the engine's
        // `visitBazaarStall` does, for the same reason the Escape Orb does.
        const { store, party } = harness();
        const result = applyBazaarOffer('escape', 'escape', store as never, party, SEED, DL);
        expect(result.ok).toBe(true);
        expect(result.escaped).toBe(true);
    });

    it('never takes money for a service it could not perform', () => {
        const { store, party, purse } = harness(10);
        for (const id of ['heal', 'belly', 'escape'] as const) {
            expect(applyBazaarOffer(id, id, store as never, party, SEED, DL).ok).toBe(false);
        }
        expect(purse()).toBe(10);
        expect(party.members[0].stats.hp).toBe(10);
    });

    it('Ursaring charges only once the ware is in the bag', () => {
        const { store, party, purse } = harness();
        const ware = bazaarWares(SEED, DL)[0];
        store.addToInventory = vi.fn(() => false); // bag full
        expect(
            applyBazaarOffer('wares', `buy:${ware.itemKey}`, store as never, party, SEED, DL).ok,
        ).toBe(false);
        expect(purse(), 'a refused ware is a free refusal').toBe(5000);

        store.addToInventory = vi.fn(() => true);
        expect(
            applyBazaarOffer('wares', `buy:${ware.itemKey}`, store as never, party, SEED, DL).ok,
        ).toBe(true);
        expect(store.addToInventory).toHaveBeenCalledWith(ware.itemKey, ware.count);
        expect(purse()).toBe(5000 - ware.buyPrice);
    });

    /**
     * Discord 2026-12-09: a Leppa Berry row never ran out, so one shelf sold
     * as many as the party could pay for. Every row is one stack, like a
     * Kecleon ware on its tile, and is gone once bought.
     */
    it('sells every ware on the shelf once, and then it is sold out', () => {
        const { store, party, purse } = harness(1_000_000);
        const wares = bazaarWares(SEED, DL);
        expect(wares.length).toBeGreaterThan(1);
        let spent = 0;
        for (const ware of wares) {
            const id = `buy:${ware.itemKey}`;
            expect(applyBazaarOffer('wares', id, store as never, party, SEED, DL).ok, id).toBe(true);
            spent += ware.buyPrice;

            const again = applyBazaarOffer('wares', id, store as never, party, SEED, DL);
            expect(again.ok, `${id} a second time`).toBe(false);
            expect(logTexts(again.messages)).toEqual([
                `Ursaring: “The ${ware.name} is sold. That was all I had.”`,
            ]);
            expect(purse(), 'a sold-out row costs nothing').toBe(1_000_000 - spent);
        }
        expect(store.addToInventory).toHaveBeenCalledTimes(wares.length);
        expect(store.sold).toEqual(wares.map(w => w.itemKey));

        const sheet = bazaarSheet('wares', 'Ursaring', store as never, party, SEED, DL);
        for (const offer of sheet.offers) {
            expect(offer.disabled, offer.id).toBe(true);
            expect(offer.whyKey, offer.id).toBe('story.bazaar.why.soldOut');
        }
    });

    it('a ware the bag refused is still on the shelf', () => {
        const { store, party } = harness();
        const ware = bazaarWares(SEED, DL)[0];
        store.addToInventory = vi.fn(() => false);
        expect(
            applyBazaarOffer('wares', `buy:${ware.itemKey}`, store as never, party, SEED, DL).ok,
        ).toBe(false);
        expect(store.sold).toEqual([]);
        store.addToInventory = vi.fn(() => true);
        expect(
            applyBazaarOffer('wares', `buy:${ware.itemKey}`, store as never, party, SEED, DL).ok,
        ).toBe(true);
    });

    describe('a ware at its bag limit', () => {
        useBagLimits(true);

        it('is refused for the limit, unpaid and still on the shelf', () => {
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({});
            const store = TestBed.inject(DungeonTurnStore);
            store.startDungeon();
            store.setBagCap(16);
            store.earnRunMoney(1_000_000);
            const ware = bazaarWares(SEED, DL).find(w => bagLimitFor(w.itemKey) !== undefined)!;
            const limit = bagLimitFor(ware.itemKey)!;
            store.addToInventory(ware.itemKey, limit - ware.count + 1);
            const purse = store.carriedMoney();
            const buy = () => applyBazaarOffer('wares', `buy:${ware.itemKey}`, store, harness().party, SEED, DL);
            expect(buy()).toEqual({
                ok: false,
                messages: [{ key: 'dungeon.log.bazaar.at-limit', params: { item: ware.name, max: limit } }],
            });
            expect([store.carriedMoney(), store.bazaarWaresSold()]).toEqual([purse, []]);
            store.removeFromInventory(ware.itemKey, 1);
            expect(buy().ok).toBe(true);
            expect(store.looseCount(ware.itemKey)).toBe(limit);
        });
    });

    it('refuses an offer id it never minted', () => {
        const { store, party, purse } = harness();
        expect(applyBazaarOffer('wares', 'buy:nonesuch', store as never, party, SEED, DL).ok).toBe(
            false,
        );
        expect(applyBazaarOffer('heal', 'free-heal', store as never, party, SEED, DL).ok).toBe(
            false,
        );
        expect(purse()).toBe(5000);
    });

    /**
     * Owner 2026-12-06 (split from #5850): Poké carried into the dungeon
     * pays at a keeper as it does at Kecleon's, run money first.
     */
    it('a party with only wallet money can buy, and the wallet is debited', () => {
        const { store, party, purse } = harness(0, 3000);
        const ware = bazaarWares(SEED, DL)[0];
        const sheet = bazaarSheet('wares', 'Ursaring', store as never, party, SEED, DL);
        expect(sheet.money).toBe(3000);
        expect(sheet.offers.find(o => o.id === `buy:${ware.itemKey}`)?.disabled).toBe(false);

        expect(
            applyBazaarOffer('wares', `buy:${ware.itemKey}`, store as never, party, SEED, DL).ok,
        ).toBe(true);
        expect(purse()).toBe(0);
        expect(store.walletMoney()).toBe(3000 - ware.buyPrice);
        expect(store.walletDebits).toEqual([ware.buyPrice]);
    });

    it('a heal takes run money first and only the rest from the wallet', () => {
        const price = bazaarServicePrice('heal', DL);
        const { store, party, purse } = harness(price - 1, 5);
        expect(applyBazaarOffer('heal', 'heal', store as never, party, SEED, DL).ok).toBe(true);
        expect(purse()).toBe(0);
        expect(store.walletDebits).toEqual([1]);
    });

    it('Swalot swallows one and brings up the seeded return', () => {
        const { store, party, inventory } = harness();
        const expected = bazaarTradeReturn(SEED, 'oran_berry', 1);
        expect(expected).toBeTruthy();
        const result = applyBazaarOffer('trade', 'swap:0', store as never, party, SEED, DL);
        expect(result.ok).toBe(true);
        expect(store.removeInventorySlot).toHaveBeenCalledWith(0, 1);
        expect(store.addToInventory).toHaveBeenCalledWith(expected, 1);
        expect(inventory[0].count).toBe(1);
        // Named in the log, so a player can see what the gamble paid
        expect(logTexts(result.messages).join(' ')).toContain(getItemDef(expected!)!.name);
    });

    // The real run store: a full bag is its slot rules, which the harness fakes.
    describe.each([false, true])("Swalot's swap never destroys an item (bag limits %s)", limitsOn => {
        useBagLimits(limitsOn);
        const back = bazaarTradeReturn(SEED, 'oran_berry', 1)!;
        const FILLER = { itemKey: 'power_band', count: 1 };

        function swapFirstSlot(bag: { itemKey: string; count: number; sticky?: boolean }[], bagCap = bag.length) {
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({});
            const store = TestBed.inject(DungeonTurnStore);
            store.startDungeon();
            store.setBagCap(bagCap);
            for (const { itemKey, count, sticky } of bag) {
                expect(store.addInventoryStack(itemKey, count, sticky)).toBe(true);
            }
            const before = store.inventory();
            const result = applyBazaarOffer('trade', 'swap:0', store, harness().party, SEED, DL);
            return { result, before, after: store.inventory() };
        }

        it('refuses one off a stack in a full bag, with the bag untouched', () => {
            const { result, before, after } = swapFirstSlot([{ itemKey: 'oran_berry', count: 5 }, FILLER]);
            expect(result.ok).toBe(false);
            expect(logTexts(result.messages)).toEqual(['Swalot turns his head away.']);
            expect(after).toEqual(before);
        });

        it('refuses when the only pile of the return is stuck: nothing joins it', () => {
            const { result, before, after } = swapFirstSlot([
                { itemKey: 'oran_berry', count: 5 },
                { itemKey: back, count: 1, sticky: true },
            ]);
            expect(result.ok).toBe(false);
            expect(after).toEqual(before);
        });

        it('takes the last of a pile in a full bag: it empties the slot', () => {
            const { result, after } = swapFirstSlot([{ itemKey: 'oran_berry', count: 1 }, FILLER]);
            expect(result.ok).toBe(true);
            expect(after).toEqual([FILLER, { itemKey: back, count: 1 }]);
        });

        it('takes one off a stack in a full bag when the return joins a pile', () => {
            const { result, after } = swapFirstSlot([
                { itemKey: 'oran_berry', count: 5 },
                { itemKey: back, count: 1 },
            ]);
            expect(result.ok).toBe(true);
            expect(after).toEqual([{ itemKey: 'oran_berry', count: 4 }, { itemKey: back, count: 2 }]);
        });

        it('refuses a return at its bag limit, even with slots free', () => {
            const limit = bagLimitFor(back)!;
            const { result, before, after } = swapFirstSlot([
                { itemKey: 'oran_berry', count: 5 },
                { itemKey: back, count: limit },
            ], 10);
            expect(result.ok).toBe(!limitsOn);
            if (limitsOn) expect(after).toEqual(before);
        });

        it('takes one off a stack when a slot is free', () => {
            const { result, after } = swapFirstSlot([{ itemKey: 'oran_berry', count: 5 }], 2);
            expect(result.ok).toBe(true);
            expect(after).toEqual([{ itemKey: 'oran_berry', count: 4 }, { itemKey: back, count: 1 }]);
        });
    });

    it('will not take a stuck pile, however the id arrives', () => {
        const { store, party } = harness();
        store.inventory = () => [{ itemKey: 'oran_berry', count: 1, sticky: true }];
        expect(applyBazaarOffer('trade', 'swap:0', store as never, party, SEED, DL).ok).toBe(false);
        expect(applyBazaarOffer('trade', 'sell:0', store as never, party, SEED, DL).ok).toBe(false);
        expect(store.removeInventorySlot).not.toHaveBeenCalled();
    });

    it('will not take an Egg, however the id arrives (doc 91 §8)', () => {
        const { store, party, purse } = harness();
        store.inventory = () => [{ itemKey: 'egg', count: 1 }];
        expect(applyBazaarOffer('trade', 'swap:0', store as never, party, SEED, DL).ok).toBe(false);
        expect(applyBazaarOffer('trade', 'sell:0', store as never, party, SEED, DL).ok).toBe(false);
        expect(store.removeInventorySlot).not.toHaveBeenCalled();
        expect(purse()).toBe(5000);
    });

    it('will not take an exclusive item, however the id arrives (doc 88 §3)', () => {
        const { store, party, purse } = harness();
        store.inventory = () => [{ itemKey: 'grass_silk', count: 1 }];
        expect(applyBazaarOffer('trade', 'swap:0', store as never, party, SEED, DL).ok).toBe(false);
        expect(applyBazaarOffer('trade', 'sell:0', store as never, party, SEED, DL).ok).toBe(false);
        expect(store.removeInventorySlot).not.toHaveBeenCalled();
        expect(purse()).toBe(5000);
    });

    it('trades the same way on every peer, and never for itself', () => {
        for (const key of ['oran_berry', 'apple_red', 'gravelerock']) {
            const back = bazaarTradeReturn(SEED, key, 1);
            expect(back, key).toBeTruthy();
            expect(back).toBe(bazaarTradeReturn(SEED, key, 1));
            expect(back).not.toBe(key);
            // Only things a dungeon floor can hold come back out of him.
            expect(getItemDef(back!)?.floorLoot, back!).toBe(true);
        }
        expect(bazaarTradeReturn(SEED, 'not_an_item', 1)).toBeNull();
    });
});

describe('a bazaar keeper is solid (doc 30 §1.3.2)', () => {
    it('is held in tile state so the turn engine refuses the tile', () => {
        // The same shape `hasMissionClient` uses, and the reason: you are
        // served across a counter, so the interaction is adjacency.
        const state = new DungeonStateManager();
        state.setBazaarStall(4, 2, { kind: 'heal', species: 'Kirlia' });
        expect(state.getTileStateAt(4, 2)?.hasBazaarStall).toEqual({
            kind: 'heal',
            species: 'Kirlia',
        });
        expect(state.getTileStateAt(4, 3)?.hasBazaarStall).toBeUndefined();
    });
});

describe('DungeonTurnStore.bazaarWaresSold — the shelf ledger', () => {
    it('records a row once and starts every floor empty', () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        const store = TestBed.inject(DungeonTurnStore);
        expect(store.bazaarWaresSold()).toEqual([]);
        store.markBazaarWareSold('leppa_berry');
        store.markBazaarWareSold('leppa_berry');
        store.markBazaarWareSold('oran_berry');
        expect(store.bazaarWaresSold()).toEqual(['leppa_berry', 'oran_berry']);
        // The next floor is a new bazaar, or none: a fresh shelf.
        store.resetForNewFloor();
        expect(store.bazaarWaresSold()).toEqual([]);
    });
});
