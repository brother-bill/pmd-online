import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TurnEngine } from '../turn-system/turn-engine';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import type { DungeonEntity } from '../turn-system/entity-types';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { treasureBoxIdFrom } from '../../../../shared/config/treasure-box.config';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { COLLECTOR_BOXES, COLLECTOR_BOX_DROP_CHANCE } from '../turn-system/iq-skills';

/**
 * EX-4c's kind in play (doc 88 §8 EX-4): `boxDropUp`, five egg items. A REAL
 * turn engine's bag hook puts the item on the Pokémon it is bound to, and
 * the engine's own knockout (`defeatEntity`, `settleOwnOrderedKill`) rolls
 * the Treasure Box, each case beside the same floor without the item.
 * `EXCLUSIVE_ITEMS_VERIFIED` names this spec for the Fallen Star.
 */

const CHANCE = BALANCE.exclusiveItems.treasureBoxDropChance;
const RAISED = CHANCE * BALANCE.exclusiveItems.treasureBoxDropUpScalar;
/** Loses at the base chance and wins at the raised one. */
const BETWEEN = (CHANCE + RAISED) / 2;
const FELL_AT = { x: 3, y: 1 };
const LEADER_ROSTER_ID = 'leader-roster-id';
const PARTNER_ROSTER_ID = 'partner-roster-id';
const BOX_ITEMS = EXCLUSIVE_ITEMS_TABLE.filter(row => row.effect.kind === 'boxDropUp');

afterEach(() => resetGameplayRng());

function body(id: string, species: string, position: { x: number; y: number }, over: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position,
        direction: 'right',
        stats: createEntityStats(species, 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        heldItem: null,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...over,
    };
}

interface Floor {
    leader?: string;
    partner?: string;
    items?: readonly string[];
    /** The roster id each item in the bag is bound to; null for no binding. */
    boundTo?: string | null;
    chance?: number;
}

/** A leader, a partner, a fallen foe and one foe far off, so the floor is never cleared. */
function floor({ leader: lead = 'Cleffa', partner: second = 'Chikorita', items = ['Fallen Star'], boundTo = LEADER_ROSTER_ID, chance = CHANCE }: Floor = {}) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    const leader = body('hero', lead, { x: 1, y: 1 }, { isPlayer: true });
    const partner = body('ally-1', second, { x: 2, y: 1 }, { isAlly: true });
    const foe = body('enemy-0', 'Rattata', { ...FELL_AT });
    foe.stats.hp = 0;
    const other = body('enemy-1', 'Rattata', { x: 30, y: 30 });
    const grid = new EntityGrid();
    for (const entity of [leader, partner, foe, other]) grid.add(entity);

    const placed: { x: number; y: number; itemKey: string }[] = [];
    const engine = new TurnEngine(store, grid, { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never, leader as never, {
        getTileStateAt: (x: number, y: number) =>
            placed.some(item => item.x === x && item.y === y) ? { hasItem: { pickedUp: false } } : undefined,
        setItemAt: (x: number, y: number, itemKey: string) => void placed.push({ x, y, itemKey }),
    } as never);
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    engine.setEnemies([foe, other]);
    engine.setXpDisabled(true);
    (engine as unknown as { running: boolean }).running = true;
    engine.setTreasureBoxChance(chance);
    // What the scene hands over for a dungeon run (`DungeonScene.exclusiveMember`).
    engine.setExclusiveBag({
        bindings: boundTo === null ? [] : items.map(name => ({ itemId: exclusiveItemId(name), rosterId: boundTo })),
        member: who => ({ rosterId: who.id === 'hero' ? LEADER_ROSTER_ID : PARTNER_ROSTER_ID }),
    });
    for (const name of items) store.addToInventory(exclusiveItemId(name), 1);
    engine.syncExclusiveGrants();
    return { engine, leader, partner, foe, placed };
}

/** Every draw is `value`; the counter is how many were taken. */
function pinned(value: number): { draws: number } {
    const stream = { draws: 0 };
    setGameplayRng(() => {
        stream.draws += 1;
        return value;
    });
    return stream;
}

const BOX = [{ ...FELL_AT, itemKey: treasureBoxIdFrom('rattata') }];

describe('Fallen Star (boxDropUp, an egg item)', () => {
    it('raises the chance for the Cleffa it hatched with: a roll the base chance loses drops a box', async () => {
        const f = floor();
        const stream = pinned(BETWEEN);
        await f.engine.defeatEntity(f.foe, f.leader);
        expect(f.placed).toEqual(BOX);
        expect(stream.draws).toBe(1);
    });

    it('stops at the raised chance', async () => {
        const f = floor();
        const stream = pinned(RAISED);
        await f.engine.defeatEntity(f.foe, f.leader);
        expect(f.placed).toEqual([]);
        expect(stream.draws).toBe(1);
    });

    it.each<[string, Floor]>([
        ['without the item', { items: [] }],
        ['for a Cleffa when it is bound to nobody', { boundTo: null }],
        ['for a Cleffa when it is bound to another', { boundTo: 'another-cleffa' }],
        ['once its Cleffa has evolved', { leader: 'Clefairy' }],
    ])('leaves the base chance %s, on one draw', async (_who, options) => {
        const f = floor(options);
        const stream = pinned(BETWEEN);
        await f.engine.defeatEntity(f.foe, f.leader);
        expect(f.placed).toEqual([]);
        expect(stream.draws).toBe(1);
    });

    it("does not raise a teammate's knockout, another Cleffa's included", async () => {
        for (const partner of ['Chikorita', 'Cleffa']) {
            const f = floor({ partner });
            pinned(BETWEEN);
            await f.engine.defeatEntity(f.foe, f.partner);
            expect(f.placed, partner).toEqual([]);
        }
    });

    it("raises a partner's own knockout when the partner is the one bound", async () => {
        const mine = floor({ leader: 'Pikachu', partner: 'Cleffa', boundTo: PARTNER_ROSTER_ID });
        pinned(BETWEEN);
        await mine.engine.defeatEntity(mine.foe, mine.partner);
        expect(mine.placed).toEqual(BOX);

        const leads = floor({ leader: 'Pikachu', partner: 'Cleffa', boundTo: PARTNER_ROSTER_ID });
        pinned(BETWEEN);
        await leads.engine.defeatEntity(leads.foe, leads.leader);
        expect(leads.placed).toEqual([]);
    });

    it("raises our leader's knockout the floor host ordered back", async () => {
        const ordered = { species: 'Rattata', level: 10, moves: ['Tackle'], position: { ...FELL_AT }, isBoss: false, shiny: false };
        for (const [items, expected] of [[['Fallen Star'], BOX], [[], []]] as const) {
            const f = floor({ items });
            const stream = pinned(BETWEEN);
            await f.engine.settleOwnOrderedKill(ordered);
            expect(f.placed).toEqual(expected);
            expect(stream.draws).toBe(1);
        }
    });

    it('draws nothing where the base chance is 0, and is certain at most', async () => {
        const off = floor({ chance: 0 });
        const none = pinned(0);
        await off.engine.defeatEntity(off.foe, off.leader);
        expect(off.placed).toEqual([]);
        expect(none.draws).toBe(0);

        const sure = floor({ chance: 0.9 });
        const one = pinned(0.999);
        await sure.engine.defeatEntity(sure.foe, sure.leader);
        expect(sure.placed).toEqual(BOX);
        expect(one.draws).toBe(1);
    });

    it("leaves Collector's own roll alone", async () => {
        const rollAt = async (roll: number) => {
            const f = floor();
            f.leader.stats = { ...f.leader.stats, iqSkills: ['Collector'] };
            // Collector's chance, its pick when it wins, then a losing Treasure Box roll.
            const values = roll < COLLECTOR_BOX_DROP_CHANCE ? [roll, 0] : [roll];
            setGameplayRng(() => values.shift() ?? 0.999);
            await f.engine.defeatEntity(f.foe, f.leader);
            return f.placed.map(item => item.itemKey);
        };
        expect(await rollAt(COLLECTOR_BOX_DROP_CHANCE)).toEqual([]);
        expect(await rollAt(COLLECTOR_BOX_DROP_CHANCE - 0.001)).toEqual([COLLECTOR_BOXES[0]]);
    });
});

describe('the five boxDropUp egg items', () => {
    it.each(BOX_ITEMS.map(row => [row.name, row.family] as const))('%s raises the chance for the %s it hatched with', async (name, baby) => {
        const f = floor({ leader: baby, items: [name] });
        pinned(BETWEEN);
        await f.engine.defeatEntity(f.foe, f.leader);
        expect(f.placed).toEqual(BOX);
    });

    it('are all five', () => {
        expect(BOX_ITEMS.map(row => row.family).sort()).toEqual(['Cleffa', 'Happiny', 'Igglybuff', 'Riolu', 'Wynaut']);
    });
});
