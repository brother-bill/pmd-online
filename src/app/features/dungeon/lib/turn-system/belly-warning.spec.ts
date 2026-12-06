import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { bellyWarningLevel } from './belly-warning';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity } from './entity-types';

/**
 * The belly's warnings and starvation (#5509, Explorers of Sky parity,
 * cited at `BALANCE.bellyWarningBelow` and `BALANCE.starvationDamagePerTurn`):
 * a line the turn the belly drops BELOW 20 and below 10, and at 0 the
 * leader loses the starvation damage every personal turn, said with its
 * amount. Driven through the real personal tick (`processPersonalWorldPhase`)
 * over the real `DungeonTurnStore`, as `reviver-belly.spec.ts` is.
 */

interface Internal {
    processPersonalWorldPhase(): Promise<boolean>;
    bellyDrainThousandths: number;
}

describe('bellyWarningLevel', () => {
    it('rises below each of BALANCE.bellyWarningBelow, and at empty', () => {
        const { first, second } = BALANCE.bellyWarningBelow;
        expect([first, second]).toEqual([20, 10]);
        expect(bellyWarningLevel(100)).toBe(0);
        expect(bellyWarningLevel(first)).toBe(0);
        expect(bellyWarningLevel(first - 1)).toBe(1);
        expect(bellyWarningLevel(second)).toBe(1);
        expect(bellyWarningLevel(second - 1)).toBe(2);
        expect(bellyWarningLevel(1)).toBe(2);
        expect(bellyWarningLevel(0)).toBe(3);
    });
});

describe('the turn engine: belly warnings and starvation (Explorers of Sky)', () => {
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
    });

    afterEach(() => TestBed.resetTestingModule());

    function build() {
        const leader = {
            id: 'player',
            speciesName: 'Pikachu',
            pokemonId: '0025',
            position: { x: 1, y: 1 },
            direction: 'down',
            stats: createEntityStats('Pikachu', 10),
            moves: ['Tackle'],
            isPlayer: true,
            isAlly: false,
            statuses: [],
            setConfusionRedirect: () => undefined,
            lockInput: () => undefined,
            warpTo: () => undefined,
        } as unknown as DungeonEntity;
        const grid = new EntityGrid();
        grid.add(leader);
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never,
            leader as never,
            { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
        );
        const internal = engine as unknown as Internal;
        /** One personal tick that drains exactly one belly point. */
        const drainOne = () => {
            internal.bellyDrainThousandths = 1000 - BALANCE.bellyDrainPerTurnThousandths;
            return internal.processPersonalWorldPhase();
        };
        return { leader, drainOne, tick: () => internal.processPersonalWorldPhase() };
    }

    const lines = () => store.messages().map(m => m.key);
    const bellyLines = () => lines().filter(k => k.startsWith('dungeon.log.belly.'));
    const setBelly = (n: number) => store.depleteBelly(store.belly() - n);

    it('warns the turn the belly drops below the first line, not at it', async () => {
        const { drainOne } = build();
        setBelly(BALANCE.bellyWarningBelow.first + 1);
        await drainOne();
        expect(store.belly()).toBe(BALANCE.bellyWarningBelow.first);
        expect(bellyLines()).toEqual([]);
        await drainOne();
        expect(store.belly()).toBe(BALANCE.bellyWarningBelow.first - 1);
        expect(bellyLines()).toEqual(['dungeon.log.belly.getting-empty']);
        // Once a line: the next drains below it say nothing more.
        await drainOne();
        expect(bellyLines()).toEqual(['dungeon.log.belly.getting-empty']);
    });

    it('warns again below the second line, not at it', async () => {
        const { drainOne } = build();
        setBelly(BALANCE.bellyWarningBelow.second + 1);
        await drainOne();
        // Entered below the first line: that one is said once.
        expect(bellyLines()).toEqual(['dungeon.log.belly.getting-empty']);
        await drainOne();
        expect(bellyLines()).toEqual(['dungeon.log.belly.getting-empty', 'dungeon.log.belly.very-hungry']);
    });

    it('warns again after the leader ate and the belly drains past the same line', async () => {
        const { drainOne, tick } = build();
        setBelly(BALANCE.bellyWarningBelow.first);
        await drainOne();
        expect(bellyLines()).toEqual(['dungeon.log.belly.getting-empty']);
        // An Apple's worth: back above the line, and a tick to notice.
        store.restoreBelly(10);
        await tick();
        setBelly(BALANCE.bellyWarningBelow.first);
        await drainOne();
        expect(bellyLines()).toEqual(['dungeon.log.belly.getting-empty', 'dungeon.log.belly.getting-empty']);
    });

    it('takes BALANCE.starvationDamagePerTurn each personal turn at 0, and says how much', async () => {
        const { leader, tick } = build();
        setBelly(0);
        const hp = leader.stats.hp;
        await tick();
        await tick();
        expect(leader.stats.hp).toBe(hp - 2 * BALANCE.starvationDamagePerTurn);
        const starving = store.messages().filter(m => m.key === 'dungeon.log.belly.starving');
        expect(starving.map(m => m.params)).toEqual([
            { amount: BALANCE.starvationDamagePerTurn },
            { amount: BALANCE.starvationDamagePerTurn },
        ]);
        // EoS: one HP a turn.
        expect(BALANCE.starvationDamagePerTurn).toBe(1);
    });

    it('reads the damage from BALANCE, not a literal', async () => {
        const balance = BALANCE as { starvationDamagePerTurn: number };
        const was = balance.starvationDamagePerTurn;
        balance.starvationDamagePerTurn = 3;
        try {
            const { leader, tick } = build();
            setBelly(0);
            const hp = leader.stats.hp;
            await tick();
            expect(leader.stats.hp).toBe(hp - 3);
            expect(store.messages().at(-1)).toMatchObject({ key: 'dungeon.log.belly.starving', params: { amount: 3 } });
        } finally {
            balance.starvationDamagePerTurn = was;
        }
    });
});
