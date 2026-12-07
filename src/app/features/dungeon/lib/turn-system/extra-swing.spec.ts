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
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { EntityAction } from './entity-types';

/**
 * The leader's second swing in one turn (#5821, Discord pass dec7), against
 * Explorers of Sky:
 *
 * - Extra Striker and Quick Striker give a second REGULAR attack ("two
 *   regular attacks in one turn"). They never repeat a move, so a Quick
 *   Striker's Double Kick is two hits for 1 PP, not four.
 * - Chlorophyll / Swift Swim stand for EoS's doubled speed in their weather:
 *   two actions, each paid. A move's repeat costs its PP again (Double Kick
 *   in the rain: four hits for 2 PP), and a move the first cast emptied is
 *   not repeated at all.
 *
 * Driven through the engine's own attack path (`executeLinkedChain`, then
 * `executeExtraSwing`, as the attack branch calls them) on an empty floor,
 * like `linked-moves.spec.ts`: a cast into thin air still spends what a cast
 * spends, and the damage roll stays the combat golden's business.
 */

const OPEN_FLOOR = { getTileAt: () => ({ type: 1 }) };
const MOVES = ['Double Kick', 'Thunder Shock'];

interface Setup {
    weather?: string | null;
    ability?: string;
    iqSkills?: string[];
}

function harness(setup: Setup = {}) {
    const store = {
        belly: () => 100,
        currentWeather: () => setup.weather ?? null,
        inventory: () => [],
        removeFromInventory: vi.fn(() => 0),
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        turnNumber: () => 1,
        addDamageTrace: vi.fn(),
        allyTacticFor: () => 'together',
    };
    const stats = createEntityStats('Pikachu', 20);
    stats.ability = setup.ability ?? 'Static';
    stats.secondAbility = undefined;
    stats.iqSkills = setup.iqSkills ?? [];
    const adapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats,
        moves: MOVES,
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        /** Every swing this turn: the move's name, or '' for the regular attack. */
        swings: [] as string[],
        setConfusionRedirect: vi.fn(),
        lockInput: vi.fn(),
        getAttackHitDelayMs: () => 0,
        beginChainedAttack: vi.fn(),
        executeAction(action: EntityAction) {
            this.swings.push(action.moveName ?? '');
            return Promise.resolve();
        },
        destroy: vi.fn(),
    };
    const engine = new TurnEngine(store as never, new EntityGrid(), OPEN_FLOOR as never, adapter as never, {} as never);
    engine.setMoveLinks(adapter.id, [false]);
    const internals = engine as never as {
        ppTracker: PPTracker;
        running: boolean;
        executeLinkedChain(action: EntityAction): Promise<void>;
        executeExtraSwing(action: EntityAction): Promise<void>;
        payWeatherRepeatPp(action: EntityAction): void;
    };
    internals.ppTracker.initEntity(adapter.id, MOVES);
    internals.running = true;

    const ppOf = (move: string): number =>
        internals.ppTracker.getMoveSlotsForEntity('player')!.find(slot => slot.name === move)!.currentPp;
    return {
        adapter,
        store,
        ppOf,
        /** Leave `left` PP on `move`. */
        setPp(move: string, left: number): void {
            while (ppOf(move) > left) internals.ppTracker.deductPP('player', move);
        },
        /** One attack turn, as the engine's attack branch runs it. */
        async attack(action: EntityAction): Promise<void> {
            await internals.executeLinkedChain(action);
            await internals.executeExtraSwing(action);
        },
        payWeatherRepeatPp: (action: EntityAction) => internals.payWeatherRepeatPp(action),
        logged: (key: string) => store.addMessage.mock.calls.some(call => call[0] === key),
    };
}

const REGULAR: EntityAction = { type: 'attack', direction: 'down' };
const DOUBLE_KICK: EntityAction = { type: 'attack', moveName: 'Double Kick', direction: 'down' };

describe('Extra / Quick Striker: a second regular attack, never a second cast (#5821)', () => {
    it('Quick Striker swings the regular attack twice', async () => {
        const h = harness({ iqSkills: ['Quick Striker'] });
        await h.attack(REGULAR);
        expect(h.adapter.swings).toEqual(['', '']);
        expect(h.logged('dungeon.log.iq.extra-strike')).toBe(true);
    });

    it('Quick Striker casts a move once, for its one PP', async () => {
        const h = harness({ iqSkills: ['Quick Striker'] });
        const before = h.ppOf('Double Kick');
        await h.attack(DOUBLE_KICK);
        expect(h.adapter.swings).toEqual(['Double Kick']);
        expect(h.ppOf('Double Kick')).toBe(before - 1);
        expect(h.logged('dungeon.log.iq.extra-strike')).toBe(false);
    });

    it('Extra Striker never repeats a move either', async () => {
        const h = harness({ iqSkills: ['Extra Striker'] });
        for (let turn = 0; turn < 6; turn++) await h.attack(DOUBLE_KICK);
        expect(h.adapter.swings).toEqual(Array(6).fill('Double Kick'));
    });
});

describe('Chlorophyll / Swift Swim: a second cast, paid (#5821)', () => {
    it('repeats a move in its weather and charges the repeat its PP', async () => {
        const h = harness({ ability: 'Swift Swim', weather: 'rain' });
        const before = h.ppOf('Double Kick');
        await h.attack(DOUBLE_KICK);
        expect(h.adapter.swings).toEqual(['Double Kick', 'Double Kick']);
        expect(h.ppOf('Double Kick')).toBe(before - 2);
        expect(h.logged('dungeon.log.ability.strike-again')).toBe(true);
    });

    it('does not repeat a move the first cast emptied, and says nothing about PP', async () => {
        const h = harness({ ability: 'Chlorophyll', weather: 'sunny' });
        h.setPp('Double Kick', 1);
        await h.attack(DOUBLE_KICK);
        expect(h.adapter.swings).toEqual(['Double Kick']);
        expect(h.ppOf('Double Kick')).toBe(0);
        expect(h.logged('dungeon.log.ability.strike-again')).toBe(false);
        expect(h.logged('dungeon.log.move.no-pp')).toBe(false);
        expect(h.logged('dungeon.log.move.struggle')).toBe(false);
    });

    it('still repeats the regular attack, which costs nothing', async () => {
        const h = harness({ ability: 'Swift Swim', weather: 'rain' });
        await h.attack(REGULAR);
        expect(h.adapter.swings).toEqual(['', '']);
    });

    it('repeats nothing out of its weather', async () => {
        const h = harness({ ability: 'Swift Swim', weather: 'sunny' });
        await h.attack(DOUBLE_KICK);
        expect(h.adapter.swings).toEqual(['Double Kick']);
    });

    it('Quick Striker and Swift Swim never stack into three swings', async () => {
        const h = harness({ ability: 'Swift Swim', weather: 'rain', iqSkills: ['Quick Striker'] });
        await h.attack(REGULAR);
        expect(h.adapter.swings).toEqual(['', '']);
    });
});

describe('payWeatherRepeatPp: the repeat paid at decision time on a host-combat floor (#5821)', () => {
    it('pays one more PP when the cast left some and the weather holds', () => {
        const h = harness({ ability: 'Swift Swim', weather: 'rain' });
        h.setPp('Double Kick', 5);
        h.payWeatherRepeatPp(DOUBLE_KICK);
        expect(h.ppOf('Double Kick')).toBe(4);
    });

    it('pays nothing for an empty move, out of the weather, or for the regular attack', () => {
        const empty = harness({ ability: 'Swift Swim', weather: 'rain' });
        empty.setPp('Double Kick', 0);
        empty.payWeatherRepeatPp(DOUBLE_KICK);
        expect(empty.ppOf('Double Kick')).toBe(0);

        const dry = harness({ ability: 'Swift Swim', weather: null });
        dry.setPp('Double Kick', 5);
        dry.payWeatherRepeatPp(DOUBLE_KICK);
        expect(dry.ppOf('Double Kick')).toBe(5);

        const regular = harness({ ability: 'Swift Swim', weather: 'rain' });
        const before = regular.ppOf('Thunder Shock');
        regular.payWeatherRepeatPp(REGULAR);
        expect(regular.ppOf('Thunder Shock')).toBe(before);
    });
});
