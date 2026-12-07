import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import { EventBus, AppEvents } from '../../../../shared/events';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * The Reviver Seed question for a fainted PARTNER, through the real strike
 * path (`performEntityAttack` → `handleDefeatedEntities` → `defeatEntity`).
 *
 * Owner 2026-09-23: the partner fainted, the player was asked, and the seed
 * was spent with the partner left down. Two faults, two halves of the fix:
 *
 * - The prompt answered itself: focus opened on "Use the seed" and the
 *   attack press still held answered it. That half is the dialog's
 *   (`confirm-grace.spec.ts`, `confirm-dialog.component.spec.ts`).
 * - The engine could spend a seed and then take the partner off the board
 *   anyway. Bodyguard folds every cornered target of a spread move onto the
 *   one guard, so a guard can be felled TWICE in one strike; the first
 *   report asked, spent the seed and stood it back up, and the second found
 *   a standing ally, skipped the question and ran the faint — animation,
 *   removal, gone. That half is this file's.
 */

/** The seeded stream pinned low: every accuracy roll lands. */
const ALWAYS_HITS = () => 0;

function body(
    id: string,
    at: { x: number; y: number },
    overrides: Partial<DungeonEntity> = {},
): DungeonEntity {
    return {
        id,
        speciesName: id,
        pokemonId: '0001',
        position: at,
        direction: 'down',
        stats: createEntityStats('Bulbasaur', 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
        ...overrides,
    } as DungeonEntity;
}

function harness(seeds = 1) {
    let bag = [{ itemKey: 'reviver_seed', count: seeds }];
    const store = {
        inventory: () => bag,
        removeFromInventory: vi.fn((key: string) => {
            bag = bag
                .map(item => (item.itemKey === key ? { ...item, count: item.count - 1 } : item))
                .filter(item => item.count > 0);
        }),
        currentWeather: () => null,
        turnNumber: () => 1,
        phase: () => 'enemy',
        addMessage: vi.fn(),
        addDamageTrace: vi.fn(),
        syncEntities: vi.fn(),
        dungeonActive: () => true,
        isMpPuppet: () => false,
    };
    const grid = new EntityGrid();
    const leader = body('Pikachu', { x: 2, y: 2 }, { isPlayer: true, moves: ['Tackle'] });
    const partner = body('Bulbasaur', { x: 2, y: 1 }, { isAlly: true });
    grid.add(leader);
    grid.add(partner);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
        leader as never,
        {} as never,
    );
    // A 5×5 room: bounded, so a room-wide move has an edge to stop at.
    vi.spyOn(engine, 'isWalkable').mockImplementation(
        pos => pos.x >= 0 && pos.x < 5 && pos.y >= 0 && pos.y < 5,
    );
    engine.localPeerId = () => 'self';
    (engine as never as { running: boolean }).running = true;
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        performEntityAttack(attacker: DungeonEntity, action: EntityAction): Promise<void>;
    };
    const asked: string[] = [];
    let answer = true;
    engine.onConfirmAllyRevive = async fallen => {
        asked.push(fallen.id);
        return answer;
    };
    return {
        engine,
        internal,
        grid,
        store,
        leader,
        partner,
        asked,
        answerWith: (value: boolean) => void (answer = value),
        seedsLeft: () => bag.find(item => item.itemKey === 'reviver_seed')?.count ?? 0,
    };
}

/** An enemy standing east of the partner, facing it. */
function enemyNextTo(h: ReturnType<typeof harness>, moves: string[]): DungeonEntity {
    const enemy = body('Rattata', { x: 3, y: 1 }, { direction: 'left', moves });
    enemy.stats = { ...createEntityStats('Rattata', 50) };
    h.grid.add(enemy);
    h.engine.setEnemies([enemy]);
    h.internal.ppTracker.initEntity(enemy.id, enemy.moves);
    return enemy;
}

afterEach(() => resetGameplayRng());

describe('Reviver Seed on a fainted partner — the answer is the answer', () => {
    it('a "no" leaves the bag alone and the partner fainted', async () => {
        setGameplayRng(ALWAYS_HITS);
        const h = harness();
        const enemy = enemyNextTo(h, ['Tackle']);
        h.partner.stats.hp = 1;
        h.answerWith(false);

        await h.internal.performEntityAttack(enemy, { type: 'attack', direction: 'left' });

        expect(h.asked).toEqual([h.partner.id]);
        expect(h.store.removeFromInventory).not.toHaveBeenCalled();
        expect(h.seedsLeft()).toBe(1);
        expect(h.partner.stats.hp).toBe(0);
        expect(h.grid.getById(h.partner.id)).toBeUndefined();
    });

    it('a "yes" spends exactly one seed and stands the partner back up', async () => {
        setGameplayRng(ALWAYS_HITS);
        const h = harness(2);
        const enemy = enemyNextTo(h, ['Tackle']);
        h.partner.stats.hp = 1;

        await h.internal.performEntityAttack(enemy, { type: 'attack', direction: 'left' });

        expect(h.asked).toEqual([h.partner.id]);
        expect(h.store.removeFromInventory).toHaveBeenCalledTimes(1);
        expect(h.seedsLeft()).toBe(1);
        expect(h.partner.stats.hp).toBe(h.partner.stats.maxHp);
        expect(h.grid.getById(h.partner.id)).toBe(h.partner);
        expect(h.partner.destroy).not.toHaveBeenCalled();
    });

    it('tells the scene about a revive, and only about a revive (escorts, Discord dec7)', async () => {
        setGameplayRng(ALWAYS_HITS);
        const revived: string[] = [];
        const yes = harness();
        yes.engine.onAllyRevived = ally => void revived.push(ally.id);
        yes.partner.stats.hp = 1;
        await yes.internal.performEntityAttack(enemyNextTo(yes, ['Tackle']), { type: 'attack', direction: 'left' });
        expect(revived).toEqual([yes.partner.id]);
        // Told after the revive, so the HP the scene reads is the new one.
        expect(yes.partner.stats.hp).toBe(yes.partner.stats.maxHp);

        const no = harness();
        no.engine.onAllyRevived = ally => void revived.push(`no:${ally.id}`);
        no.answerWith(false);
        no.partner.stats.hp = 1;
        await no.internal.performEntityAttack(enemyNextTo(no, ['Tackle']), { type: 'attack', direction: 'left' });
        expect(revived).toEqual([yes.partner.id]);
    });

    it('a partner felled twice in one strike stays revived — the seed is not spent for nothing', async () => {
        setGameplayRng(ALWAYS_HITS);
        const h = harness();
        // Discharge hits every enemy in the room. The leader is cornered
        // (under Bodyguard's HP line) and the partner beside it holds
        // Bodyguard, so BOTH of Discharge's targets become the partner.
        const enemy = enemyNextTo(h, ['Discharge']);
        h.leader.stats.hp = 1;
        h.partner.stats.hp = 1;
        h.partner.stats.iq = 999;
        h.partner.stats.iqGroup = 'B';
        const felled: string[] = [];
        const off = (data: { entityId: string }) => void felled.push(data.entityId);
        EventBus.on(AppEvents.ENTITY_DEFEATED, off);

        await h.internal.performEntityAttack(enemy, {
            type: 'attack',
            direction: 'left',
            moveName: 'Discharge',
        });
        EventBus.off(AppEvents.ENTITY_DEFEATED, off);

        // The shape that did it is real: one strike, two KO reports, one body.
        expect(felled).toEqual([h.partner.id, h.partner.id]);
        expect(h.leader.stats.hp).toBe(1);
        // …and it still asks once, spends once, and leaves the partner up.
        expect(h.asked).toEqual([h.partner.id]);
        expect(h.store.removeFromInventory).toHaveBeenCalledTimes(1);
        expect(h.partner.stats.hp).toBe(h.partner.stats.maxHp);
        expect(h.grid.getById(h.partner.id)).toBe(h.partner);
        expect(h.partner.destroy).not.toHaveBeenCalled();
    });
});
