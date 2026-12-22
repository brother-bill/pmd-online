import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance.config';
import { DEPOSIT_BOXES, isDepositBox } from '../../config/deposit-box.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../config/exclusive-items/exclusive-item-id';
import { FLOOR_LOOT_POOL, getItemDef } from '../../config/item-registry';
import { TREASURE_BOX, isTreasureBox } from '../../config/treasure-box.config';
import { openDepositBox } from './deposit-box';
import { exclusiveItemHelps } from './exclusive-item-helps';
import { TREASURE_SUBPOOL } from './floor-loot-pool';
import { stackCapFor } from './item-stacking';
import { isTradeable } from './item-trade';
import { TREASURE_BOX_PRIZES, openTreasureBox, treasureBoxPrizesFor } from './treasure-box';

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
