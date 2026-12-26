import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { xpForLevel } from '../../../../shared/lib/xp-engine/xp-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { TurnEngine } from './turn-engine';

/**
 * The boss's fall pays its EXP before the body leaves the board. When that
 * EXP takes a partner with four moves to a level that teaches another, the
 * keep-4 prompt opens then, and the outro (`onAnnihilationVictory`) waits for
 * the answer: it neither starts under the prompt nor gets lost behind it.
 */

const FOUR = ['Nuzzle', 'Quick Attack', 'Thunder Shock', 'Thunder Wave'];

function body(id: string, species: string, level: number, x: number, over: Partial<DungeonEntity>): DungeonEntity {
    const stats = createEntityStats(species, level);
    stats.xp = xpForLevel(level);
    return {
        id, speciesName: species, pokemonId: '0000', position: { x, y: 1 }, direction: 'right',
        stats, moves: ['Tackle'], statuses: [], isPlayer: false, isAlly: false, isBoss: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
        ...over,
    } as unknown as DungeonEntity;
}

function bossFight() {
    const leader = body('player', 'Charmander', 100, 1, { isPlayer: true, lockInput: vi.fn() } as Partial<DungeonEntity>);
    // One point short of Lv 8, where Pikachu learns Double Team.
    const partner = body('ally-0', 'Pikachu', 7, 2, { isAlly: true, moves: [...FOUR] });
    partner.stats.xp = xpForLevel(8) - 1;
    const boss = body('boss-0', 'Lugia', 17, 3, { isBoss: true });
    const grid = new EntityGrid();
    for (const entity of [leader, partner, boss]) grid.add(entity);
    const store = {
        inventory: () => [], currentWeather: () => null, belly: () => 100, turnNumber: () => 1,
        floorNumber: () => 11, addMessage: vi.fn(), syncEntities: vi.fn(), setEndReason: vi.fn(),
        endDungeon: vi.fn(),
    };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => null } as never, leader as never,
        { getTileStateAt: () => undefined } as never);
    (engine as unknown as { running: boolean }).running = true;
    engine.setEnemies([boss]);
    engine.setAnnihilationVictory(true);

    const asked: string[] = [];
    let answer!: (forget: string | null) => void;
    engine.onMoveReplacePrompt = (_learner, move) => {
        asked.push(move);
        return new Promise(resolve => { answer = resolve; });
    };
    const outro = vi.fn(() => Promise.resolve());
    engine.onAnnihilationVictory = outro;
    boss.stats.hp = 0;
    return { engine, leader, partner, boss, grid, store, asked, outro, answer: (forget: string | null) => answer(forget) };
}

describe('a move learned on the boss’s fall', () => {
    it.each([
        ['keeping the four', null, FOUR],
        ['forgetting one', 'Nuzzle', ['Double Team', ...FOUR.slice(1)]],
    ])('is asked about first, and %s starts the outro once', async (_name, forget, moves) => {
        const fight = bossFight();
        const fall = fight.engine.defeatEntity(fight.boss, fight.leader);
        await vi.waitFor(() => expect(fight.asked).toEqual(['Double Team']));

        // A few turns of the event loop with the prompt still up.
        for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve));
        expect(fight.outro).not.toHaveBeenCalled();
        expect(fight.grid.getById('boss-0')).toBe(fight.boss);

        fight.answer(forget);
        await fall;
        expect(fight.partner.moves).toEqual(moves);
        expect(fight.grid.getById('boss-0')).toBeFalsy();
        expect(fight.outro).toHaveBeenCalledTimes(1);
        await vi.waitFor(() => expect(fight.store.setEndReason).toHaveBeenCalledWith('clear'));
    });
});
