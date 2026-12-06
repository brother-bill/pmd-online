import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../../shared/config/balance.config';
import { TrapType } from '../../../../shared/config/trap-table';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import type { PPTracker } from './pp-tracker';
import { pushLog } from '../../../../../testing/log-text';

/**
 * The Grudge Trap (doc 30 §1.2) — the last canon trap, and the only one
 * whose cost is not paid at the moment it goes off.
 *
 * What is being fenced here is the SHAPE of that delay: the trap marks a
 * side of the floor, the mark does nothing on its own, and the bill arrives
 * later at exactly one place (`defeatEntity`) for exactly one reason (a cast
 * move landed the killing blow). Every free case — the regular attack, a
 * thrown rock, an already-spent slot, an unmarked victim — is a test here,
 * because a Grudge that fired on all of them would empty a moveset in a
 * single room and read as a bug in the PP counter rather than as a trap.
 */

function makeEnemy(id: string, x: number, moves = ['Tackle']): DungeonEntity {
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x, y: 3 },
        direction: 'down',
        stats: createEntityStats('Rattata', 5),
        moves,
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

function makeAlly(id: string, x: number): DungeonEntity {
    return {
        ...makeEnemy(id, x),
        id,
        speciesName: 'Chikorita',
        isAlly: true,
    } as unknown as DungeonEntity;
}

function makeEngine(options: { enemies?: DungeonEntity[]; allies?: DungeonEntity[] } = {}) {
    const messages: string[] = [];
    const store = {
        inventory: () => [],
        addMessage: pushLog(messages),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        terrainData: () => null,
        allyTacticFor: () => 'normal' as const,
    };
    const enemies = options.enemies ?? [makeEnemy('enemy-0', 4), makeEnemy('enemy-1', 6)];
    const allies = options.allies ?? [];
    const grid = new EntityGrid();
    for (const entity of [...enemies, ...allies]) grid.add(entity);

    const player = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 3 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 30),
        moves: ['Thunderbolt', 'Quick Attack'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        lockInput: vi.fn(),
    };

    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        player as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
    );
    engine.setEnemies(enemies);
    // No XP maths in the way of the assertions: a level-up mid-KO would drag
    // the roster and the move-learning flow into a trap spec.
    engine.isXpDisabled = () => true;

    const ppTracker = (engine as unknown as { ppTracker: PPTracker }).ppTracker;
    ppTracker.initEntity(player.id, player.moves);
    for (const entity of [...enemies, ...allies]) ppTracker.initEntity(entity.id, entity.moves);

    return {
        engine,
        store,
        messages,
        player: player as unknown as DungeonEntity,
        enemies,
        allies,
        ppTracker,
        pp: (id: string, move: string) =>
            ppTracker.getMoveSlotsForEntity(id)?.find(slot => slot.name === move)?.currentPp,
        springGrudgeTrap: (stepper: DungeonEntity) =>
            (
                engine as unknown as {
                    resolveTrap(
                        entity: DungeonEntity,
                        trapType: string,
                        pos: { x: number; y: number },
                    ): Promise<boolean>;
                }
            ).resolveTrap(stepper, TrapType.Grudge, { ...stepper.position }),
    };
}

describe('the Grudge Trap lays the mark (doc 30 §1.2)', () => {
    it('curses every enemy on the floor and leaves the stepper alone', async () => {
        const { springGrudgeTrap, player, enemies, messages } = makeEngine();

        await springGrudgeTrap(player);

        expect(enemies.every(e => e.stats.grudge)).toBe(true);
        expect(player.stats.grudge).toBeUndefined();
        expect(messages.join(' ')).toMatch(/grudge/i);
    });

    it('an ENEMY springing it curses its own kind, not your team', async () => {
        // The ruling this trap needed (`grudgeTrapRelativeToStepper`, default
        // false): traps fire for every stepper here, and the mirror reading
        // would turn a hazard a Rattata blundered into into a favour to you.
        expect(BALANCE.grudgeTrapRelativeToStepper).toBe(false);
        const { springGrudgeTrap, player, enemies, allies } = makeEngine({
            allies: [makeAlly('ally-0', 2)],
        });

        await springGrudgeTrap(enemies[0]);

        expect(enemies.every(e => e.stats.grudge)).toBe(true);
        expect(player.stats.grudge).toBeUndefined();
        expect(allies[0].stats.grudge).toBeUndefined();
    });

    it('a Pokémon that arrives after the trap went off is not cursed', async () => {
        // The trap is an EVENT, not a property of the floor. A latch here
        // would mean a Monster House sprung twenty turns later cost the
        // party its whole moveset.
        const { engine, springGrudgeTrap, player, enemies } = makeEngine();
        await springGrudgeTrap(player);

        const latecomer = makeEnemy('enemy-late', 8);
        engine.setEnemies([...enemies, latecomer]);
        expect(latecomer.stats.grudge).toBeUndefined();
    });
});

describe('the Grudge Trap collects, at the KO (doc 30 §1.2)', () => {
    it('the cast move that fells a cursed Pokémon loses all its PP', async () => {
        const { engine, player, enemies, pp, messages } = makeEngine();
        enemies[0].stats.grudge = true;
        enemies[0].stats.hp = 0;
        const before = pp('player', 'Thunderbolt')!;
        expect(before).toBeGreaterThan(0);

        await engine.defeatEntity(enemies[0], player, 'Thunderbolt');

        expect(pp('player', 'Thunderbolt')).toBe(0);
        // …and only that slot: the grudge takes the move, not the moveset.
        expect(pp('player', 'Quick Attack')).toBeGreaterThan(0);
        expect(messages.join(' ')).toMatch(/grudge drained .* Thunderbolt/i);
    });

    it('an uncursed Pokémon costs nothing to fell', async () => {
        const { engine, player, enemies, pp } = makeEngine();
        const before = pp('player', 'Thunderbolt');
        enemies[0].stats.hp = 0;

        await engine.defeatEntity(enemies[0], player, 'Thunderbolt');

        expect(pp('player', 'Thunderbolt')).toBe(before);
    });

    it('the regular attack is always free — it is not a move and has no PP', async () => {
        // `playCombatStrikes` passes `action.moveName`, which is undefined for
        // spacebar, rather than the REGULAR_ATTACK_MOVE name it uses for the
        // particles. A Grudge that named Tackle would drain a slot the player
        // never spent — or worse, one they actually know.
        const { engine, player, enemies, pp } = makeEngine();
        enemies[0].stats.grudge = true;
        enemies[0].stats.hp = 0;

        await engine.defeatEntity(enemies[0], player, undefined);

        expect(pp('player', 'Thunderbolt')).toBeGreaterThan(0);
        expect(pp('player', 'Quick Attack')).toBeGreaterThan(0);
    });

    it('a move the killer does not own drains nothing', async () => {
        // A thrown item and a trap blast both reach `defeatEntity` with no
        // move; this is the belt-and-braces case where a name arrives that
        // the killer has no slot for.
        const { engine, player, enemies, pp, messages } = makeEngine();
        enemies[0].stats.grudge = true;
        enemies[0].stats.hp = 0;

        await engine.defeatEntity(enemies[0], player, 'Hyper Beam');

        expect(pp('player', 'Thunderbolt')).toBeGreaterThan(0);
        expect(messages.join(' ')).not.toMatch(/grudge drained/i);
    });

    it('one body takes one move: a second defeat call cannot bill twice', async () => {
        const { engine, player, enemies, pp, messages } = makeEngine();
        enemies[0].stats.grudge = true;
        enemies[0].stats.hp = 0;

        await engine.defeatEntity(enemies[0], player, 'Thunderbolt');
        // Thunderbolt is already empty, so re-billing would be invisible in
        // the PP number — the log line is what shows a double collection.
        await engine.defeatEntity(enemies[0], player, 'Quick Attack');

        expect(pp('player', 'Quick Attack')).toBeGreaterThan(0);
        expect(messages.filter(m => /grudge drained/i.test(m))).toHaveLength(1);
    });

    it('a grudge cuts both ways: a cursed ally takes its killer’s move with it', async () => {
        // Reachable today only through `grudgeTrapRelativeToStepper`, but the
        // collection path is side-agnostic on purpose — the alternative is an
        // `isEnemy` branch in `collectGrudge` that would have to be found and
        // deleted the day the knob flips.
        const ally = makeAlly('ally-0', 2);
        const { engine, enemies, pp } = makeEngine({ allies: [ally] });
        ally.stats.grudge = true;
        ally.stats.hp = 0;

        await engine.defeatEntity(ally, enemies[0], 'Tackle');

        expect(pp('enemy-0', 'Tackle')).toBe(0);
    });
});
