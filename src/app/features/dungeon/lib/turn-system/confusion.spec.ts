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
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { setGameplayRng, resetGameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { createEntityStats } from './entity-stats-factory';
import type {
    ConfusionRedirect,
    DungeonEntity,
    EntityAction,
    EntityStatus,
    TurnEngineContext,
} from './entity-types';
import { DungeonPlayer } from '../dungeon-player/dungeon-player';
import type { Direction8 } from '../../../../shared/types/grid';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { pushLog } from '../../../../../testing/log-text';
import { DungeonActionService } from '../../services/dungeon-action.service';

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
        releaseStaleActionLock: () => false,
    };
}

function adapterFor(player: ReturnType<typeof stubPlayer>, actions$: Subject<EntityAction>) {
    return new PlayerEntityAdapter(
        player as unknown as DungeonPlayer,
        'Charmander',
        '0004',
        5,
        bridged(actions$),
    );
}

/** A real action service fed from the spec's Subject (the adapter parks picks in it). */
function bridged(actions$: Subject<EntityAction>): DungeonActionService {
    const service = new DungeonActionService();
    actions$.subscribe(action => service.submitAction(action));
    return service;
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

/**
 * The leader's confusion roll, made at INPUT time (was
 * `e2e/tests/confusion.spec.ts`). The e2e walked a confused leader twenty
 * keypresses and asserted it stepped somewhere it was not pointed at least
 * once, and that the log said "is confused!". That splits into the two
 * halves below: the engine's roll (`playerConfusionRedirect`, handed to the
 * input layer by `runTurns` via the adapter — wiring pinned above), and the
 * input layer committing its step to wherever the roll said.
 */
describe('the leader’s confusion roll (doc 07 §1)', () => {
    const STEPS: Direction8[] = ['right', 'down', 'left', 'up'];

    /** A TurnEngine whose floor is open everywhere except `walls`. */
    function confusedLeader(confused = true, walls: (x: number, y: number) => boolean = () => false) {
        const messages: string[] = [];
        const store = {
            belly: () => 100,
            currentWeather: () => null,
            inventory: () => [],
            allyTactic: () => 'normal',
            addMessage: pushLog(messages),
            syncEntities: vi.fn(),
        };
        const leader = {
            id: 'player',
            speciesName: 'Charmander',
            pokemonId: '0004',
            position: { x: 5, y: 5 },
            direction: 'right' as const,
            stats: createEntityStats('Charmander', 5),
            moves: ['Scratch'],
            isPlayer: true,
            isAlly: false,
            statuses: (confused ? [{ type: 'confusion', turnsLeft: 5 }] : []) as EntityStatus[],
        };
        const engine = new TurnEngine(
            store as never,
            new EntityGrid(),
            // DmaType 2 is floor (1 is secondary terrain — water, for a Charmander)
            { getTileAt: (x: number, y: number) => ({ type: walls(x, y) ? 0 : 2 }) } as never,
            leader as never,
            { getTileStateAt: () => null } as never,
        );
        const redirect = (engine as never as { playerConfusionRedirect: ConfusionRedirect })
            .playerConfusionRedirect;
        return { redirect, messages };
    }

    it('a confused leader is sent somewhere other than the pressed direction', () => {
        // Twenty steps like the e2e, on a pinned stream instead of a live one
        seedGameplayRng(20260922);
        const { redirect, messages } = confusedLeader();
        let redirected = 0;
        for (let step = 0; step < 20; step++) {
            const pressed = STEPS[step % STEPS.length];
            const result = redirect('move', pressed);
            // A redirect is never "the key you pressed" — that comes back null
            expect(result).not.toBe(pressed);
            if (result !== null && result !== 'hold') redirected++;
        }

        expect(redirected).toBeGreaterThan(0);
        expect(messages.some(m => /is confused!/i.test(m))).toBe(true);
        expect(messages).toContain('Charmander is confused!');
    });

    it('an unconfused leader goes where it is pointed, and nothing is logged', () => {
        seedGameplayRng(20260922);
        const { redirect, messages } = confusedLeader(false);
        for (let step = 0; step < 20; step++) {
            expect(redirect('move', STEPS[step % STEPS.length])).toBeNull();
        }
        expect(messages).toEqual([]);
    });

    it('a redirect into a wall spends the turn holding, not a free re-roll', () => {
        setGameplayRng(() => 0); // confused roll lands, first direction picked
        const { redirect } = confusedLeader(true, (x, y) => !(x === 5 && y === 5));
        expect(redirect('move', 'right')).toBe('hold');
    });
});

/**
 * The input layer's half: `DungeonPlayer`'s movement stream asks the hook
 * BEFORE the tween starts and commits the step to the redirected tile, so
 * the sprite and the grid agree on where the leader actually went. Built
 * over the prototype (as `dungeon-player-appearance.spec` does) because the
 * constructor mounts Phaser sprites; only the stream's own fields are real.
 */
describe('the input layer steps where the confusion roll says', () => {
    function walker(redirect: ConfusionRedirect | undefined) {
        const decided: EntityAction[] = [];
        const player = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
            destroy$: new Subject<void>(),
            logger: { debug: vi.fn() },
            input$: new Subject<{ dx: number; dy: number; timestamp: number }>(),
            update$: new Subject<{ time: number; delta: number }>(),
            keyTaps: { beginFrame: vi.fn() },
            // The scene's frame event feeds `update$`; this spec ticks it itself
            scene: { events: { on: vi.fn(), off: vi.fn() } },
            // No `scene` yet: the frame tick below bails before any polling
            sprite: {} as { scene?: unknown },
            shadow: {} as { scene?: unknown },
            isMoving: false,
            isAttacking: false,
            currentGridPosition: { x: 5, y: 5 },
            currentDirection: 'down',
            canMoveToWithDiagonalChecks: () => true,
            startWalkAnimation: vi.fn(),
            confusionRedirect: redirect,
            onTurnActionDecided: (action: EntityAction) => decided.push(action),
        }) as unknown as {
            input$: Subject<{ dx: number; dy: number; timestamp: number }>;
            update$: Subject<{ time: number; delta: number }>;
            destroy$: Subject<void>;
            sprite: { scene?: unknown };
            shadow: { scene?: unknown };
            setupRxJS(): void;
        };
        player.setupRxJS();
        // One frame for `withLatestFrom`, then the sprites are "mounted".
        player.update$.next({ time: 0, delta: 16 });
        player.sprite.scene = {};
        player.shadow.scene = {};
        return {
            press(dx: number, dy: number) {
                player.input$.next({ dx, dy, timestamp: 0 });
            },
            decided,
            teardown: () => player.destroy$.next(),
        };
    }

    it('an unconfused press steps onto the pressed tile', () => {
        const view = walker(() => null);
        view.press(1, 0);
        expect(view.decided).toEqual([
            { type: 'move', direction: 'right', targetPosition: { x: 6, y: 5 } },
        ]);
        view.teardown();
    });

    it('a redirected press steps onto the REDIRECTED tile, facing it', () => {
        const asked: [string, string][] = [];
        const view = walker((kind, intended) => {
            asked.push([kind, intended]);
            return 'up-left';
        });
        view.press(1, 0);

        expect(asked).toEqual([['move', 'right']]);
        const { x, y } = DIRECTION_OFFSETS['up-left'];
        expect(view.decided).toEqual([
            { type: 'move', direction: 'up-left', targetPosition: { x: 5 + x, y: 5 + y } },
        ]);
        view.teardown();
    });

    it("a 'hold' roll spends the turn standing still", () => {
        const view = walker(() => 'hold');
        view.press(1, 0);
        expect(view.decided).toEqual([{ type: 'wait', confused: true }]);
        view.teardown();
    });
});
