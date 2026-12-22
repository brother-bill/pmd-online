import { BOARD_REWARD_POOLS, BOARD_REWARD_TUNING, PmdBagEntrySchema, mulberry32 } from '@singularity/pmd-contracts';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { DEPOSIT_BOXES, isDepositBox } from '../../config/deposit-box.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../config/exclusive-items/exclusive-item-id';
import { FLOOR_LOOT_POOL, getItemDef } from '../../config/item-registry';
import {
    TREASURE_BOX,
    isTreasureBox,
    registryItemId,
    treasureBoxFoe,
    treasureBoxIdFrom,
} from '../../config/treasure-box.config';
import { itemConfigOf } from '../../types/dungeon-item-types';
import { openDepositBox } from './deposit-box';
import { exclusiveItemHelps } from './exclusive-item-helps';
import { TREASURE_SUBPOOL } from './floor-loot-pool';
import { itemIconChain } from './item-icon';
import { itemNameLine } from './item-name';
import { stackCapFor } from './item-stacking';
import { isTradeable } from './item-trade';
import { staysWithItsFinder } from './rescue-gift';
import { storagePoolFor } from './storage-pools';
import {
    TREASURE_BOX_ORDINARY_ITEMS,
    TREASURE_BOX_PRIZES,
    openFoeTreasureBox,
    openTreasureBox,
    treasureBoxFoeSpecies,
    treasureBoxLeftBy,
    treasureBoxPrizesFor,
} from './treasure-box';

/**
 * The Treasure Box (doc 88 §5, EX-4a): one registry row that is not a deposit
 * box, a pool read from the source table, and a draw that is a function of
 * its rolls.
 */

const ids = TREASURE_BOX_PRIZES.map(prize => prize.itemId);
/** The last roll `Math.random()` can come near. */
const LAST = 0.999999999;

describe('the box is a real item, and not a deposit box', () => {
    it('has its registry row: a box Xatu opens, on no floor, shelf or stall', () => {
        const item = getItemDef(TREASURE_BOX.id)!;
        expect(item).toMatchObject({
            name: 'Treasure Box',
            category: 'box',
            effect: { kind: 'deposit-box' },
            buyPrice: 700,
            sellPrice: 200,
            shopWeight: 0,
            stallWeight: 0,
            vaultEligible: false,
        });
        expect(item.floorLoot ?? false).toBe(false);
        expect(stackCapFor(TREASURE_BOX.id)).toBe(1);
        expect(FLOOR_LOOT_POOL).not.toContain(TREASURE_BOX.id);
        expect(TREASURE_SUBPOOL).not.toContain(TREASURE_BOX.id);
        expect(isTradeable(TREASURE_BOX.id)).toBe(false);
    });

    it('stays out of the deposit boxes, which drive the chambers, Collector and the rate tables', () => {
        expect(isTreasureBox(TREASURE_BOX.id)).toBe(true);
        expect(isDepositBox(TREASURE_BOX.id)).toBe(false);
        expect(openDepositBox(TREASURE_BOX.id, 0)).toBeNull();
        for (const box of DEPOSIT_BOXES) expect(isTreasureBox(box.id), box.id).toBe(false);
    });

    it('shares its sprite only with a box that never lies on a floor', () => {
        const twins = DEPOSIT_BOXES.filter(box => box.texture === TREASURE_BOX.texture);
        expect(twins.map(box => box.id)).toEqual(['box_shiny']);
        expect(twins.some(box => box.onFloors)).toBe(false);
    });
});

describe('what is inside', () => {
    it('is exactly the 220 items the source table gives from a Treasure Box, all built 1★ species items', () => {
        const source = EXCLUSIVE_ITEMS_TABLE.filter(row => row.sources.some(s => s.kind === 'treasure-box'));
        expect(source).toHaveLength(220);
        expect(ids).toEqual(source.map(row => exclusiveItemId(row.name)));
        expect(new Set(ids).size).toBe(220);
        for (const { itemId, row } of TREASURE_BOX_PRIZES) {
            expect(row.group, itemId).toBe('species');
            expect(row.stars, itemId).toBe(1);
            expect(getItemDef(itemId)?.exclusive?.eosName, itemId).toBe(row.name);
        }
    });

    it('holds every 1★ species item a swap asks for, so every such swap can be made', () => {
        const byName = new Map(EXCLUSIVE_ITEMS_TABLE.map(row => [row.name, row]));
        const wanted = new Set(
            EXCLUSIVE_ITEMS_TABLE.flatMap(row => row.sources.flatMap(s => (s.kind === 'swap' ? s.inputs : [])))
                .filter(name => byName.get(name)?.group === 'species' && byName.get(name)?.stars === 1)
                .map(exclusiveItemId),
        );
        expect(wanted.size).toBeGreaterThan(200);
        expect([...wanted].filter(id => !ids.includes(id))).toEqual([]);
    });
});

describe('openTreasureBox — the draw', () => {
    const TEAM = ['Pikachu', 'Bulbasaur'];
    const helpsTeam = (itemId: string | null, team = TEAM) => {
        const prize = TREASURE_BOX_PRIZES.find(p => p.itemId === itemId)!;
        return team.some(species => exclusiveItemHelps(prize.row, species));
    };
    const rolls = Array.from({ length: 440 }, (_, i) => i / 440);

    it('draws only for the team at a share of 1, every item that helps it and no other', () => {
        const seen = new Set(rolls.map(item => openTreasureBox(TEAM, { team: LAST, item }, 1)));
        expect(seen).toEqual(new Set(treasureBoxPrizesFor(TEAM).map(p => p.itemId)));
        expect(seen.size).toBeGreaterThan(0);
        for (const id of seen) expect(helpsTeam(id), String(id)).toBe(true);
        // Both members count, not only the leader.
        expect([...seen].some(id => helpsTeam(id, ['Pikachu']))).toBe(true);
        expect([...seen].some(id => helpsTeam(id, ['Bulbasaur']))).toBe(true);
    });

    it('draws from the whole pool at a share of 0', () => {
        expect(new Set(rolls.map(item => openTreasureBox(TEAM, { team: 0, item }, 0)))).toEqual(new Set(ids));
    });

    it('splits on the tuned share', () => {
        const share = BALANCE.exclusiveItems.treasureBoxTeamShare;
        const helpful = treasureBoxPrizesFor(TEAM);
        expect(openTreasureBox(TEAM, { team: share - 1e-6, item: LAST })).toBe(helpful[helpful.length - 1].itemId);
        expect(openTreasureBox(TEAM, { team: share, item: LAST })).toBe(ids[ids.length - 1]);
    });

    it('opens the whole pool for a team no item is made for, and for no team', () => {
        // Generation 5 and later: Explorers of Sky never made them an item.
        for (const team of [['Snivy'], []]) {
            expect(treasureBoxPrizesFor(team)).toEqual([]);
            expect(new Set(rolls.map(item => openTreasureBox(team, { team: 0, item }, 1)))).toEqual(new Set(ids));
        }
    });

    it('takes the first item at 0 and the last just under 1, and survives a bad roll', () => {
        expect(openTreasureBox([], { team: 0, item: 0 })).toBe(ids[0]);
        expect(openTreasureBox([], { team: 0, item: LAST })).toBe(ids[219]);
        for (const bad of [-1, 1, 2, Number.NaN, Infinity]) {
            expect(ids, String(bad)).toContain(openTreasureBox(TEAM, { team: bad, item: bad }));
        }
        // A bad team roll still obeys a share of 1.
        expect(helpsTeam(openTreasureBox(TEAM, { team: 1, item: 0 }, 1))).toBe(true);
    });

    it('gives the same item for the same rolls', () => {
        for (const item of [0, 0.25, 0.5, 0.75]) {
            const once = openTreasureBox(TEAM, { team: 0.3, item });
            expect(openTreasureBox(TEAM, { team: 0.3, item })).toBe(once);
        }
    });
});

describe('a box remembers the foe that left it, in its id (EX-4d)', () => {
    const BOX = treasureBoxLeftBy('Pikachu');

    it('keeps the species, a forme as its base species, and gives the name back', () => {
        expect(BOX).toBe('treasure_box_pikachu');
        expect(treasureBoxFoeSpecies(BOX)).toBe('Pikachu');
        expect(treasureBoxFoeSpecies(treasureBoxLeftBy('Mr. Mime'))).toBe('Mr. Mime');
        expect(treasureBoxLeftBy('Rattata-Alola')).toBe(treasureBoxLeftBy('Rattata'));
        // A species the dex does not know leaves the plain box.
        expect(treasureBoxLeftBy('Not A Pokémon')).toBe(TREASURE_BOX.id);
        expect(treasureBoxIdFrom('Not A Pokémon')).toBe(TREASURE_BOX.id);
    });

    it('every species leaves an id a save row takes, and none is another item', () => {
        const leavers = new Set(EXCLUSIVE_ITEMS_TABLE.flatMap(row => ('species' in row.appliesTo ? row.appliesTo.species : [])));
        expect(leavers.size).toBeGreaterThan(400);
        for (const species of leavers) {
            const id = treasureBoxLeftBy(species);
            expect(PmdBagEntrySchema.safeParse({ itemId: id, qty: 1 }).success, id).toBe(true);
            expect(isTreasureBox(id), id).toBe(true);
        }
        for (const id of ['treasure_box', 'treasure_box_', 'treasure_box_A', 'box_shiny', 'oran_berry']) {
            expect(treasureBoxFoe(id), id).toBeNull();
            expect(treasureBoxFoeSpecies(id), id).toBeNull();
            expect(registryItemId(id), id).toBe(id);
        }
    });

    it('is the Treasure Box to everything that reads an item: row, name, art, space, prices, trades', () => {
        const plain = getItemDef(TREASURE_BOX.id)!;
        expect(getItemDef(BOX)).toEqual({ ...plain, id: BOX });
        // One object an id, or a template that binds it never settles.
        expect(getItemDef(BOX)).toBe(getItemDef(BOX));
        expect(itemConfigOf(BOX)).toBe(itemConfigOf(TREASURE_BOX.id));
        expect(itemNameLine(BOX)).toEqual(itemNameLine(TREASURE_BOX.id));
        expect(itemIconChain(BOX)).toEqual(itemIconChain(TREASURE_BOX.id));
        expect(storagePoolFor(BOX)).toBe(storagePoolFor(TREASURE_BOX.id));
        expect(stackCapFor(BOX)).toBe(1);
        expect(isTradeable(BOX)).toBe(false);
        expect(staysWithItsFinder(BOX)).toBe(true);
        expect(isDepositBox(BOX)).toBe(false);
        expect(getItemDef('treasure_box_')).toBeUndefined();
    });
});

describe('openFoeTreasureBox — hunting, and the letdown (owner, 2026-12-22)', () => {
    const SHARES = BALANCE.exclusiveItems;
    const fits = (species: string) => new Set(treasureBoxPrizesFor([species]).map(prize => prize.itemId));
    const pool = new Set(ids);
    const rolls = Array.from({ length: 440 }, (_, i) => i / 440);
    /** Past the letdown. */
    const NOT_ORDINARY = LAST;

    /** A seeded sample of boxes one species left, by what was in them. */
    function sample(species: string, n = 20_000) {
        const rng = mulberry32(20261222);
        const helpful = fits(species);
        const counts = { ordinary: 0, fits: 0, other: 0 };
        for (let i = 0; i < n; i++) {
            const id = openFoeTreasureBox(species, { ordinary: rng(), foe: rng(), item: rng() })!;
            counts[!pool.has(id) ? 'ordinary' : helpful.has(id) ? 'fits' : 'other']++;
        }
        return { ordinary: counts.ordinary / n, fits: counts.fits / n, other: counts.other / n };
    }

    it('is 2 in 10 ordinary, and half of the rest fits the foe, over a seeded sample', () => {
        expect(SHARES.treasureBoxOrdinaryShare).toBe(0.2);
        expect(SHARES.treasureBoxFoeShare).toBe(0.5);
        const share = sample('Pikachu');
        // An item that fits can still turn up in the other half: Pikachu's few of the 220.
        const stray = 0.4 * (fits('Pikachu').size / ids.length);
        expect(Math.abs(share.ordinary - 0.2)).toBeLessThan(0.015);
        expect(Math.abs(share.fits - (0.4 + stray))).toBeLessThan(0.015);
        expect(Math.abs(share.other - (0.4 - stray))).toBeLessThan(0.015);
    });

    it('for a species no item is made for, is still 2 in 10 ordinary and the rest is the whole pool', () => {
        expect(fits('Snivy').size).toBe(0);
        const share = sample('Snivy');
        expect(Math.abs(share.ordinary - 0.2)).toBeLessThan(0.015);
        expect(share.fits).toBe(0);
        for (const species of ['Snivy', null]) {
            const seen = rolls.map(item => openFoeTreasureBox(species, { ordinary: NOT_ORDINARY, foe: 0, item }));
            expect(new Set(seen), String(species)).toEqual(new Set(ids));
        }
    });

    it('under the foe share gives every item that helps the foe and no other; past it, any of the 220', () => {
        const at = (foe: number) => new Set(rolls.map(item => openFoeTreasureBox('Bulbasaur', { ordinary: NOT_ORDINARY, foe, item })));
        expect(fits('Bulbasaur').size).toBeGreaterThan(0);
        expect(at(SHARES.treasureBoxFoeShare - 1e-6)).toEqual(fits('Bulbasaur'));
        expect(at(SHARES.treasureBoxFoeShare)).toEqual(new Set(ids));
    });

    it('a letdown is an item a two-star job pays, by the job\'s own bands, and never a box', () => {
        const bands = BOARD_REWARD_TUNING.itemBands[SHARES.treasureBoxOrdinaryStars];
        bands.forEach((band, i) => {
            const seen = rolls.map(item => openFoeTreasureBox('Pikachu', { ordinary: 0, foe: (i + 0.5) / bands.length, item }));
            expect(new Set(seen), band).toEqual(new Set(BOARD_REWARD_POOLS[band]));
        });
        expect(new Set(TREASURE_BOX_ORDINARY_ITEMS)).toEqual(new Set(bands.flatMap(band => BOARD_REWARD_POOLS[band])));
        for (const id of TREASURE_BOX_ORDINARY_ITEMS) {
            expect(getItemDef(id), id).toBeDefined();
            expect(['box', 'exclusive', 'held'], id).not.toContain(getItemDef(id)!.category);
        }
    });

    it('turns on the ordinary share, and survives a bad roll', () => {
        const edge = SHARES.treasureBoxOrdinaryShare;
        const open = (ordinary: number) => openFoeTreasureBox('Pikachu', { ordinary, foe: 0, item: 0 });
        expect(TREASURE_BOX_ORDINARY_ITEMS).toContain(open(edge - 1e-6));
        expect(ids).toContain(open(edge));
        for (const bad of [-1, 1, Number.NaN, Infinity]) {
            const id = openFoeTreasureBox('Pikachu', { ordinary: bad, foe: bad, item: bad });
            expect(getItemDef(id!), String(bad)).toBeDefined();
        }
    });

    it('leaves a box from before as it was: never ordinary, and it still leans toward the team', () => {
        const rng = mulberry32(7);
        const n = 20_000;
        const helpful = fits('Pikachu');
        let forTeam = 0;
        let ordinary = 0;
        for (let i = 0; i < n; i++) {
            const id = openTreasureBox(['Pikachu'], { team: rng(), item: rng() })!;
            if (!pool.has(id)) ordinary++;
            if (helpful.has(id)) forTeam++;
        }
        expect(ordinary).toBe(0);
        expect(Math.abs(forTeam / n - (0.5 + 0.5 * (helpful.size / ids.length)))).toBeLessThan(0.015);
    });
});
