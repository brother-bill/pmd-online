import { vi, describe, expect, it } from 'vitest';
// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { Subject } from 'rxjs';
import { CombatResolver } from './combat-resolver';
import { PlayerEntityAdapter } from './player-entity-adapter';
import { setGameplayRng, resetGameplayRng } from '../rng';
import { createEntityStats } from './entity-stats-factory';
import type { ConfusionRedirect, DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { DungeonPlayer } from '../dungeon-player/dungeon-player';
import type { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';

function makeEntity(
    over: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(over.speciesName, 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...over,
    };
}

function ctx(entities: DungeonEntity[]): TurnEngineContext {
    return {
        getEntityAt: (pos: { x: number; y: number }) =>
            entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: () => undefined,
    } as unknown as TurnEngineContext;
}

describe('confused friendly fire (doc 07 §1)', () => {
    it('a confused enemy-target move hits the teammate standing there', () => {
        setGameplayRng(() => 0.5);
        const leader = makeEntity({ id: 'player', speciesName: 'Charmander', isPlayer: true });
        const partner = makeEntity({
            id: 'ally-1',
            speciesName: 'Bulbasaur',
            isAlly: true,
            position: { x: 2, y: 1 },
        });

        const results = CombatResolver.resolve(
            leader,
            { type: 'attack', direction: 'right', moveName: 'Tackle', confused: true },
            ctx([leader, partner]),
        );
        resetGameplayRng();

        expect(results[0].hit).toBe(true);
        expect(results[0].damage).toBeGreaterThan(0);
        expect(partner.stats.hp).toBeLessThan(partner.stats.maxHp);
    });

    it('the same move without the confused flag passes straight through the teammate', () => {
        setGameplayRng(() => 0.5);
        const leader = makeEntity({ id: 'player', speciesName: 'Charmander', isPlayer: true });
        const partner = makeEntity({
            id: 'ally-1',
            speciesName: 'Bulbasaur',
            isAlly: true,
            position: { x: 2, y: 1 },
        });

        const results = CombatResolver.resolve(
            leader,
            { type: 'attack', direction: 'right', moveName: 'Tackle' },
            ctx([leader, partner]),
        );
        resetGameplayRng();

        expect(results[0].hit).toBe(false);
        expect(partner.stats.hp).toBe(partner.stats.maxHp);
    });
});

/** Minimal DungeonPlayer stand-in — the adapter only touches this surface. */
function stubPlayer() {
    return {
        currentGridPosition: { x: 1, y: 1 },
        direction: 'right' as const,
        turnLocked: false,
        isRunHeld: false,
        sprite: undefined,
        faced: [] as string[],
        usedMoves: [] as string[],
        onTurnActionComplete: undefined as ((a: EntityAction) => void) | undefined,
        onTurnActionDecided: undefined as ((a: EntityAction) => void) | undefined,
        confusionRedirect: undefined as ConfusionRedirect | undefined,
        face(dir: string) {
            this.faced.push(dir);
        },
        useMove(name: string) {
            this.usedMoves.push(name);
        },
    };
}

function adapterFor(player: ReturnType<typeof stubPlayer>, actions$: Subject<EntityAction>) {
    return new PlayerEntityAdapter(
        player as unknown as DungeonPlayer,
        'Charmander',
        '0004',
        5,
        { actions$ } as unknown as DungeonActionService,
    );
}

describe('confusion redirects menu-selected moves before they animate', () => {
    it('rotates the leader and flags the action', async () => {
        const player = stubPlayer();
        const actions$ = new Subject<EntityAction>();
        const adapter = adapterFor(player, actions$);
        adapter.setConfusionRedirect(() => 'up');

        const pending = adapter.waitForAction({} as TurnEngineContext);
        actions$.next({ type: 'attack', moveName: 'Ember', direction: 'right' });
        const action = await pending;

        expect(action.type).toBe('attack');
        expect(action.direction).toBe('up');
        expect(action.confused).toBe(true);
        // Facing changes BEFORE the animation — targeting reads the leader's
        // facing, so a rotation after the fact would hit the wrong tile.
        expect(player.faced).toEqual(['up']);
        expect(player.usedMoves).toEqual(['Ember']);
    });

    it("spends the turn doing nothing when the roll says 'hold'", async () => {
        const player = stubPlayer();
        const actions$ = new Subject<EntityAction>();
        const adapter = adapterFor(player, actions$);
        adapter.setConfusionRedirect(() => 'hold');

        const pending = adapter.waitForAction({} as TurnEngineContext);
        actions$.next({ type: 'attack', moveName: 'Ember', direction: 'right' });
        const action = await pending;

        expect(action.type).toBe('wait');
        expect(player.usedMoves).toEqual([]);
    });

    it('leaves the action alone when the roll passes', async () => {
        const player = stubPlayer();
        const actions$ = new Subject<EntityAction>();
        const adapter = adapterFor(player, actions$);
        adapter.setConfusionRedirect(() => null);

        const pending = adapter.waitForAction({} as TurnEngineContext);
        actions$.next({ type: 'attack', moveName: 'Ember', direction: 'right' });
        const action = await pending;

        expect(action.direction).toBe('right');
        expect(action.confused).toBeUndefined();
        expect(player.faced).toEqual([]);
    });

    it('wires the hook through to the Phaser input layer', () => {
        const player = stubPlayer();
        const adapter = adapterFor(player, new Subject<EntityAction>());
        const redirect: ConfusionRedirect = () => 'left';
        adapter.setConfusionRedirect(redirect);
        // The step and the spacebar swing commit inside DungeonPlayer — it
        // needs the same hook the adapter uses for menu moves.
        expect(player.confusionRedirect).toBe(redirect);
    });
});
