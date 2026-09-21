import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { EntityAction } from './entity-types';
import { resetGameplayRng, setGameplayRng } from '../rng';
import { BALANCE } from '../../../config/balance.config';
import { logText } from '../../../../../testing/log-text';

/**
 * Linked moves in the turn engine (doc 30 §1.6).
 *
 * The chain is driven through the engine's real player-attack path — the
 * same `executeAttackStrike` a single cast uses — so what these assert is
 * the behaviour a player gets: every move in the chain pays its own PP, in
 * order, on one turn; a caster who goes down mid-chain stops there; and the
 * accuracy tax rides the cast rather than being applied twice or forgotten.
 *
 * The grid is deliberately EMPTY. A chain firing into thin air still spends
 * exactly what a chain spends, and it keeps the test off the damage roll —
 * the combat golden already owns that, and a spec that fought a real enemy
 * here would be asserting the RNG stream by accident.
 */

interface Harness {
    engine: TurnEngine;
    adapter: ReturnType<typeof makeAdapter>;
    store: ReturnType<typeof makeStore>;
    pp: PPTracker;
    /** Run the private chain driver the player-attack branch calls. */
    cast(action: EntityAction): Promise<void>;
    /** Remaining PP for a slot. */
    ppOf(move: string): number;
}

function makeStore() {
    return {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        removeFromInventory: vi.fn(),
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        turnNumber: () => 1,
        addDamageTrace: vi.fn(),
        allyTacticFor: () => 'together',
    };
}

function makeAdapter(moves: string[]) {
    return {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 20),
        moves,
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        /** Every cast this turn, in the order the engine fired them. */
        cast: [] as string[],
        /** Chain re-arms: what `beginChainedAttack` was asked to play. */
        rearmed: [] as string[],
        setConfusionRedirect: vi.fn(),
        // The engine's own down-handling stops the run, and stopping locks
        // the leader's input — that is the path a chain interrupted by a
        // faint actually takes, so the fake has to answer it.
        lockInput: vi.fn(),
        getAttackHitDelayMs: () => 0,
        beginChainedAttack(moveName: string) {
            this.rearmed.push(moveName);
        },
        executeAction(action: EntityAction) {
            if (action.moveName) this.cast.push(action.moveName);
            return Promise.resolve();
        },
        destroy: vi.fn(),
    };
}

/**
 * An open floor. `type: 1` is "not a wall", which is all the engine's
 * `isWalkable` asks — a chain fired across it reaches whatever is standing
 * there, and with no foes on the grid it simply reaches nothing.
 */
const OPEN_FLOOR = { getTileAt: () => ({ type: 1 }) };

function harness(moves: string[], links: boolean[]): Harness {
    const store = makeStore();
    const grid = new EntityGrid();
    const adapter = makeAdapter(moves);
    const engine = new TurnEngine(
        store as never,
        grid,
        OPEN_FLOOR as never,
        adapter as never,
        {} as never,
    );
    engine.playerMoveLinks = [...links];

    const internals = engine as never as {
        ppTracker: PPTracker;
        running: boolean;
        executeLinkedChain(action: EntityAction): Promise<void>;
    };
    // `runTurns` is what normally inits PP and arms the loop; this spec
    // drives one turn's attack branch rather than a whole floor.
    internals.ppTracker.initEntity(adapter.id, moves);
    internals.running = true;

    return {
        engine,
        adapter,
        store,
        pp: internals.ppTracker,
        cast: action => internals.executeLinkedChain(action),
        ppOf: move =>
            internals.ppTracker.getMoveSlotsForEntity('player')!.find(s => s.name === move)!
                .currentPp,
    };
}

/** PP a freshly-initialised slot starts on. */
function fullPp(h: Harness, move: string): number {
    return h.pp.getMoveSlotsForEntity('player')!.find(s => s.name === move)!.maxPp;
}

describe('a linked chain spends one turn and every move in it', () => {
    it('fires each move in slot order, re-arming the animation for each', async () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        await h.cast({ type: 'attack', moveName: 'Ember' });

        expect(h.adapter.cast).toEqual(['Ember', 'Thunder Shock', 'Growl']);
        // The first cast rides the animation the input prompt already
        // started; only the later ones re-arm one of their own.
        expect(h.adapter.rearmed).toEqual(['Thunder Shock', 'Growl']);
    });

    it('takes PP from every move in the chain, not just the head', async () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        const before = ['Ember', 'Thunder Shock', 'Growl'].map(m => fullPp(h, m));
        await h.cast({ type: 'attack', moveName: 'Ember' });

        expect(h.ppOf('Ember')).toBe(before[0] - 1);
        expect(h.ppOf('Thunder Shock')).toBe(before[1] - 1);
        expect(h.ppOf('Growl')).toBe(before[2] - 1);
    });

    it('leaves an unlinked moveset firing exactly one move', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [false]);
        const thunderBefore = fullPp(h, 'Thunder Shock');
        await h.cast({ type: 'attack', moveName: 'Ember' });

        expect(h.adapter.cast).toEqual(['Ember']);
        expect(h.ppOf('Thunder Shock')).toBe(thunderBefore);
    });

    it('fires from the middle of a chain forward, never backward', async () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        const emberBefore = fullPp(h, 'Ember');
        await h.cast({ type: 'attack', moveName: 'Thunder Shock' });

        expect(h.adapter.cast).toEqual(['Thunder Shock', 'Growl']);
        expect(h.ppOf('Ember')).toBe(emberBefore);
    });

    it('stops at a slot with no PP left instead of casting it anyway', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [true]);
        h.pp.drainPP('player', 'Thunder Shock');
        await h.cast({ type: 'attack', moveName: 'Ember' });

        // The chain still REACHES the empty slot — that is the turn the
        // player spent — but the engine refuses the cast and says so.
        expect(h.ppOf('Thunder Shock')).toBe(0);
        const said = h.store.addMessage.mock.calls.map(call => logText(call[0], call[1]));
        expect(said.some(line => line.includes('Thunder Shock has no PP left'))).toBe(true);
    });

    it('announces the chain once, by name, before it fires', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [true]);
        await h.cast({ type: 'attack', moveName: 'Ember' });

        const announced = h.store.addMessage.mock.calls
            .map(call => logText(call[0], call[1]))
            .filter(line => line.includes('linked'));
        expect(announced).toHaveLength(1);
        expect(announced[0]).toContain('Ember → Thunder Shock');
    });
});

describe('interruption', () => {
    it('stops the chain when the caster goes down mid-way', async () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        const thunderBefore = fullPp(h, 'Thunder Shock');
        const growlBefore = fullPp(h, 'Growl');
        // A linked Explosion, recoil, or a Counter: the first cast is what
        // kills the caster, and the engine's own down-handling stops the run.
        h.adapter.executeAction = function (action: EntityAction) {
            if (action.moveName) this.cast.push(action.moveName);
            this.stats.hp = 0;
            return Promise.resolve();
        };

        await h.cast({ type: 'attack', moveName: 'Ember' });

        expect(h.adapter.cast).toEqual(['Ember']);
        expect(h.ppOf('Thunder Shock')).toBe(thunderBefore);
        expect(h.ppOf('Growl')).toBe(growlBefore);
    });
});

describe('the accuracy tax', () => {
    it('rides every cast in a chain of two or more', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [true]);
        const seen: (number | undefined)[] = [];
        const spy = vi
            .spyOn(CombatResolver, 'strikes')
            .mockImplementation(function* (_attacker, action) {
                seen.push(action.accuracyScale);
                yield () => [];
            });

        await h.cast({ type: 'attack', moveName: 'Ember' });
        spy.mockRestore();

        expect(seen).toEqual([
            BALANCE.linkedMoveAccuracyScale,
            BALANCE.linkedMoveAccuracyScale,
        ]);
    });

    it('is absent on an ordinary single cast', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [false]);
        const seen: (number | undefined)[] = [];
        const spy = vi
            .spyOn(CombatResolver, 'strikes')
            .mockImplementation(function* (_attacker, action) {
                seen.push(action.accuracyScale);
                yield () => [];
            });

        await h.cast({ type: 'attack', moveName: 'Ember' });
        spy.mockRestore();

        expect(seen).toEqual([undefined]);
    });
});

describe('the accuracy tax, as the resolver applies it', () => {
    /**
     * A lone target for the roll to be made against. Built by hand rather
     * than through the spawner: this is about one accuracy check, and a real
     * spawn would draw from the seeded stream before the check got there.
     */
    function target(id = 'enemy-1') {
        const stats = createEntityStats('Rattata', 20);
        return {
            id,
            speciesName: 'Rattata',
            pokemonId: '0019',
            position: { x: 1, y: 2 },
            direction: 'up' as const,
            stats,
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: false,
            statuses: [],
            destroy: vi.fn(),
        };
    }

    /** The engine's own context, with a foe standing in front of the leader. */
    function board(draw: number) {
        const h = harness(['Thunder Shock'], []);
        const foe = target();
        (h.engine as never as { entityGrid: EntityGrid }).entityGrid.add(foe as never);
        h.engine.setEnemies([foe as never]);
        setGameplayRng(() => draw);
        return { h, foe };
    }

    afterEach(() => resetGameplayRng());

    it('turns a hit into a miss exactly where the scale bites', () => {
        // Thunder Shock is a 100-accuracy move: unscaled its hit chance is
        // 1.0 and a 0.95 draw lands, scaled to 0.9 the same draw misses.
        // One draw, two answers — that IS the tax, with no statistics.
        const unscaled = board(0.95);
        const landed = CombatResolver.resolve(
            unscaled.h.adapter as never,
            { type: 'attack', moveName: 'Thunder Shock' },
            unscaled.h.engine as never,
        );
        expect(landed.some(result => result.hit)).toBe(true);

        const scaled = board(0.95);
        const missed = CombatResolver.resolve(
            scaled.h.adapter as never,
            {
                type: 'attack',
                moveName: 'Thunder Shock',
                accuracyScale: BALANCE.linkedMoveAccuracyScale,
            },
            scaled.h.engine as never,
        );
        expect(missed.some(result => result.hit)).toBe(false);
    });

    it('leaves a PMD sure-hit move sure', () => {
        // Aerial Ace is accuracy 0 in PMD terms ("never misses"), and
        // 0 × 0.9 is still 0 — linking it must not make it missable.
        const { h } = board(0.999);
        h.adapter.moves = ['Aerial Ace'];
        const results = CombatResolver.resolve(
            h.adapter as never,
            {
                type: 'attack',
                moveName: 'Aerial Ace',
                accuracyScale: BALANCE.linkedMoveAccuracyScale,
            },
            h.engine as never,
        );
        expect(results.some(result => result.hit)).toBe(true);
    });
});

describe('what never chains', () => {
    it('leaves the regular attack alone — it is not a move', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [true]);
        const emberBefore = fullPp(h, 'Ember');
        await h.cast({ type: 'attack' });

        expect(h.adapter.cast).toEqual([]);
        expect(h.ppOf('Ember')).toBe(emberBefore);
    });

    it('leaves a charged release alone — its turn was already spent', async () => {
        const h = harness(['Ember', 'Thunder Shock'], [true]);
        const thunderBefore = fullPp(h, 'Thunder Shock');
        await h.cast({ type: 'attack', moveName: 'Ember', chargedRelease: true });

        expect(h.adapter.cast).toEqual(['Ember']);
        expect(h.ppOf('Thunder Shock')).toBe(thunderBefore);
    });
});

describe('the HUD is told', () => {
    it('publishes the chain on the leader’s move slots', () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, false]);
        const snapshot = (
            h.engine as never as {
                snapshotEntities(): { isPlayer: boolean; moveSlots?: { linkedToNext?: boolean }[] }[];
            }
        ).snapshotEntities();
        const slots = snapshot.find(entity => entity.isPlayer)!.moveSlots!;

        expect(slots.map(slot => slot.linkedToNext === true)).toEqual([true, false, false]);
    });

    it('re-normalises through toggleMoveLink rather than trusting the ask', () => {
        const h = harness(['Ember', 'Thunder Shock', 'Growl'], [true, true]);
        // Slot 2 is already the tail of a three-chain; there is no slot 3.
        expect(h.engine.toggleMoveLink(2)).toEqual([true, true]);
        expect(h.engine.toggleMoveLink(0)).toEqual([false, true]);
    });
});
