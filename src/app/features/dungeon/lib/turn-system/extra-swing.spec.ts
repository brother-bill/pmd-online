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
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * The leader's second swing in one turn (#5821, Discord pass dec7), against
 * Explorers of Sky:
 *
 * - Extra Striker and Quick Striker give a second REGULAR attack ("two
 *   regular attacks in one turn"). They never repeat a move, so a Quick
 *   Striker's Double Kick is two hits for 1 PP, not four.
 * - Chlorophyll / Swift Swim repeat the attack in their weather, and the
 *   repeat is part of the same use: one PP for both (Discord 2026-12-09,
 *   owner 2026-12-10: Double Kick in the rain is four hits for 1 PP). A cast
 *   that spent the move's last point still repeats; a cast turned away for
 *   no PP does not.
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
        /** Each swing's factor on its damage (`damageScale`), undefined for none. */
        scales: [] as (number | undefined)[],
        setConfusionRedirect: vi.fn(),
        lockInput: vi.fn(),
        getAttackHitDelayMs: () => 0,
        beginChainedAttack: vi.fn(),
        executeAction(action: EntityAction) {
            this.swings.push(action.moveName ?? '');
            this.scales.push(action.damageScale);
            return Promise.resolve();
        },
        destroy: vi.fn(),
    };
    const engine = new TurnEngine(store as never, new EntityGrid(), OPEN_FLOOR as never, adapter as never, { getTileStateAt: () => undefined } as never);
    engine.setMoveLinks(adapter.id, [false]);
    const internals = engine as never as {
        ppTracker: PPTracker;
        running: boolean;
        executeLinkedChain(action: EntityAction): Promise<boolean>;
        executeExtraSwing(action: EntityAction, cast?: boolean): Promise<void>;
    };
    internals.ppTracker.initEntity(adapter.id, MOVES);
    internals.running = true;

    const ppOf = (move: string): number =>
        internals.ppTracker.getMoveSlotsForEntity('player')!.find(slot => slot.name === move)!.currentPp;
    return {
        engine,
        adapter,
        store,
        ppOf,
        /** Leave `left` PP on `move`. */
        setPp(move: string, left: number): void {
            while (ppOf(move) > left) internals.ppTracker.deductPP('player', move);
        },
        /** One attack turn, as the engine's attack branch runs it. */
        async attack(action: EntityAction): Promise<void> {
            const cast = await internals.executeLinkedChain(action);
            await internals.executeExtraSwing(action, cast);
        },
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

describe('Chlorophyll / Swift Swim: the repeat is the same use, one PP (Discord 2026-12-09)', () => {
    it('repeats a move in its weather for the one PP the cast spent', async () => {
        const h = harness({ ability: 'Swift Swim', weather: 'rain' });
        const before = h.ppOf('Double Kick');
        await h.attack(DOUBLE_KICK);
        expect(h.adapter.swings).toEqual(['Double Kick', 'Double Kick']);
        expect(h.ppOf('Double Kick')).toBe(before - 1);
        expect(h.logged('dungeon.log.ability.strike-again')).toBe(true);
    });

    it('Chlorophyll in the sun spends one PP for both strikes too', async () => {
        const h = harness({ ability: 'Chlorophyll', weather: 'sunny' });
        h.setPp('Double Kick', 5);
        await h.attack(DOUBLE_KICK);
        expect(h.adapter.swings).toEqual(['Double Kick', 'Double Kick']);
        expect(h.ppOf('Double Kick')).toBe(4);
    });

    it('still repeats a cast that spent the last PP, without a no-PP line or Struggle', async () => {
        const h = harness({ ability: 'Chlorophyll', weather: 'sunny' });
        h.setPp('Double Kick', 1);
        h.setPp('Thunder Shock', 0);
        await h.attack(DOUBLE_KICK);
        expect(h.adapter.swings).toEqual(['Double Kick', 'Double Kick']);
        expect(h.ppOf('Double Kick')).toBe(0);
        expect(h.logged('dungeon.log.ability.strike-again')).toBe(true);
        expect(h.logged('dungeon.log.move.no-pp')).toBe(false);
        expect(h.logged('dungeon.log.move.struggle')).toBe(false);
    });

    it('does not repeat a cast turned away for no PP', async () => {
        const h = harness({ ability: 'Swift Swim', weather: 'rain' });
        h.setPp('Double Kick', 0);
        await h.attack(DOUBLE_KICK);
        expect(h.logged('dungeon.log.move.no-pp')).toBe(true);
        expect(h.logged('dungeon.log.ability.strike-again')).toBe(false);
        expect(h.ppOf('Double Kick')).toBe(0);
    });

    it('repeats a chain\'s first move on its last PP, with a dry link behind it left out', async () => {
        const h = harness({ ability: 'Chlorophyll', weather: 'sunny' });
        h.engine.setMoveLinks('player', MOVES.slice(1).map(() => true));
        for (const move of MOVES) h.setPp(move, move === 'Double Kick' ? 1 : 0);
        await h.attack(DOUBLE_KICK);
        expect(h.adapter.swings).toEqual(['Double Kick', 'Double Kick']);
        expect(h.logged('dungeon.log.move.linked-chain')).toBe(false);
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

describe('Parental Bond: a second, smaller strike of a move that strikes once (#6486, part 14)', () => {
    const THUNDER_SHOCK: EntityAction = { type: 'attack', moveName: 'Thunder Shock', direction: 'down' };
    const scale = BALANCE.abilities.parentalBondSecondStrikeScale;

    it('strikes again at the tuned share of the damage, for the one PP the cast spent', async () => {
        const h = harness({ ability: 'Parental Bond' });
        const before = h.ppOf('Thunder Shock');
        await h.attack(THUNDER_SHOCK);
        expect(h.adapter.swings).toEqual(['Thunder Shock', 'Thunder Shock']);
        expect(h.adapter.scales).toEqual([undefined, scale]);
        expect(h.ppOf('Thunder Shock')).toBe(before - 1);
        expect(h.logged('dungeon.log.ability.strike-again')).toBe(true);
    });

    it('leaves a move that already strikes more than once, and the regular attack, alone', async () => {
        const h = harness({ ability: 'Parental Bond' });
        await h.attack(DOUBLE_KICK);
        await h.attack(REGULAR);
        expect(h.adapter.swings).toEqual(['Double Kick', '']);
        expect(h.logged('dungeon.log.ability.strike-again')).toBe(false);
    });

    it('does not repeat a cast turned away for no PP', async () => {
        const h = harness({ ability: 'Parental Bond' });
        h.setPp('Thunder Shock', 0);
        await h.attack(THUNDER_SHOCK);
        expect(h.logged('dungeon.log.ability.strike-again')).toBe(false);
        expect(h.adapter.scales).not.toContain(scale);
    });

    it('rides a factor the cast already had, on the same use', async () => {
        const h = harness({ ability: 'Parental Bond' });
        await h.attack({ ...THUNDER_SHOCK, damageScale: 1.5 });
        expect(h.adapter.scales).toEqual([1.5, 1.5 * scale]);
    });
});
