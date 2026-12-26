import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { mulberry32 } from '@singularity/pmd-contracts';
import { AppEvents, EventBus } from '../../../../shared/events';
import { gameplayRng, seedGameplayRng, withSeededRng } from '../../../../shared/lib/util/rng';
import { DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { rollConfusedDirection } from './confusion-roll';
import { applyCombatSheet, RemotePeerEntity } from './remote-peer-entity';
import {
    partyStrikeSeed,
    resolvePartyStrike,
    type PartyStrikeIntent,
    type PartyStrikeResolution,
} from './party-strike-resolver';
import { StatusEngine } from './status-engine';
import { hitLogGroups } from './replicated-hits';
import {
    FLOOR_SEED,
    PEER_ID,
    SHEET,
    makeEnemy,
    partyStrikeWorld,
} from '../../../../../testing/party-strike.harness';
import type { CombatSheet } from '../../../multiplayer/lib/protocol';
import { entityRef } from '../../../../shared/lib/log-line/log-line';
import { printedParam } from '../../../../../testing/log-text';

/**
 * The floor host resolving a teammate's strike (doc 55 §4.3, ticket 5): the
 * sheet folded onto the mirror, the action run through the host's engine on
 * a per-action sub-stream, and everything it did captured rather than
 * printed. Nothing here touches the network — ticket 6 wires it.
 */

const RIGHT: PartyStrikeIntent = { direction: 'right' };

function resolve(
    intent: PartyStrikeIntent,
    seq = 1,
    sheet: CombatSheet = SHEET,
    runCap?: number,
): PartyStrikeResolution {
    const world = partyStrikeWorld(sheet, runCap);
    return resolvePartyStrike(world.ctx, world.mirror, intent, { floorSeed: FLOOR_SEED, seq });
}

describe('resolvePartyStrike: determinism (doc 55 §4.3)', () => {
    it('resolves the same (floor seed, peer, seq) to byte-identical outcomes', () => {
        for (const intent of [RIGHT, { moveName: 'Double Kick', direction: 'right' }]) {
            for (const seq of [1, 2, 17]) {
                expect(JSON.stringify(resolve(intent, seq))).toBe(JSON.stringify(resolve(intent, seq)));
            }
        }
    });

    it('seeds the action from the floor, the sender and its seq', () => {
        expect(partyStrikeSeed(FLOOR_SEED, PEER_ID, 3)).toBe(partyStrikeSeed(FLOOR_SEED, PEER_ID, 3));
        expect(partyStrikeSeed(FLOOR_SEED, PEER_ID, 3)).not.toBe(partyStrikeSeed(FLOOR_SEED, PEER_ID, 4));
        expect(partyStrikeSeed(FLOOR_SEED, PEER_ID, 3)).not.toBe(partyStrikeSeed(FLOOR_SEED, 'ccc-peer', 3));
    });

    it('never advances the host gameplay stream', () => {
        seedGameplayRng(777);
        resolve({ moveName: 'Double Kick', direction: 'right' }, 5);
        resolve(RIGHT, 6, { ...SHEET, statuses: ['confusion'] });
        expect(gameplayRng()).toBe(mulberry32(777)());
    });
});

describe('resolvePartyStrike: one strikes[] entry per swing', () => {
    it('gives a multi-hit move one entry per hit', () => {
        // Double Kick is a fixed two-hit move; Rattata at Lv 10 survives one.
        const outcome = resolve({ moveName: 'Double Kick', direction: 'right' }, 2, { ...SHEET, level: 6 });
        expect(outcome.strikes).toHaveLength(2);
        for (const strike of outcome.strikes) {
            expect(strike.hits).toHaveLength(1);
            expect(strike.hits[0].targetEnemyId).toBe('enemy-0');
        }
    });

    it('gives a linked chain one entry per move, and says so', () => {
        const outcome = resolve({ moveName: 'Thunder Shock', direction: 'right' }, 3);
        expect(outcome.strikes).toHaveLength(2);
        expect(outcome.log.map(line => line.key)).toContain('dungeon.log.move.linked-chain');
    });

    describe('casts exactly the links their owner paid for (paidMoves)', () => {
        const LINKED: CombatSheet = { ...SHEET, moveLinks: [true, true, false] };
        const swung = (paidMoves?: string[], sheet = LINKED) => {
            const world = partyStrikeWorld(sheet);
            world.enemies[0].stats = makeEnemy('enemy-0', 'Snorlax', { x: 3, y: 2 }, 60).stats;
            const moves: (string | undefined)[] = [];
            const outcome = resolvePartyStrike(
                world.ctx,
                world.mirror,
                { moveName: 'Thunder Shock', direction: 'right', ...(paidMoves ? { paidMoves } : {}) },
                { floorSeed: FLOOR_SEED, seq: 3 },
                { onSwing: move => void (moves.includes(move) || moves.push(move)) },
            );
            const line = outcome.log.find(entry => entry.key === 'dungeon.log.move.linked-chain');
            return { moves, outcome, chain: line?.params?.['chain'] };
        };

        it('leaves a dry link out of the swings and the chain line', () => {
            const cast = swung(['Thunder Shock', 'Double Kick']);
            expect(cast.moves).toEqual(['Thunder Shock', 'Double Kick']);
            expect(cast.chain).toBe('Thunder Shock → Double Kick');
        });

        it('is one ordinary cast when only the first move was paid for', () => {
            const cast = swung(['Thunder Shock']);
            expect(cast.chain).toBeUndefined();
            // To the byte what the move does with no link at all: no tax either.
            expect(cast.outcome).toEqual(swung(undefined, { ...LINKED, moveLinks: [false, false, false] }).outcome);
        });

        it('casts a paid move whose PP on the sheet is now 0', () => {
            const spent = { ...LINKED, pp: LINKED.moves!.map(() => ({ current: 0, max: 20 })) };
            const whole = ['Thunder Shock', 'Quick Attack', 'Double Kick'];
            expect(swung(whole, spent).moves).toEqual(whole);
        });

        it('casts every link for an older game, which sends no list', () => {
            expect(swung().moves).toEqual(['Thunder Shock', 'Quick Attack', 'Double Kick']);
        });

        it('adds no move the links do not reach', () => {
            expect(swung(['Take Down', 'Quick Attack', 'Thunder Shock']).moves).toEqual(['Thunder Shock', 'Quick Attack']);
        });
    });

    it('casts the move alone when its slot does not link', () => {
        const outcome = resolve({ moveName: 'Thunder Shock', direction: 'right' }, 3, {
            ...SHEET,
            moveLinks: [false, false, false],
        });
        expect(outcome.strikes).toHaveLength(1);
    });
});

/**
 * The second swing in one turn (#5821), as Explorers of Sky has it. Extra and
 * Quick Striker repeat the regular attack only. Chlorophyll / Swift Swim
 * repeat a move as part of the same use (Discord 2026-12-09, owner
 * 2026-12-10): the owner pays one PP for both, so the host repeats whatever
 * PP the sheet shows.
 */
describe('resolvePartyStrike: the second swing (#5821)', () => {
    // A Lv 60 Snorlax beside the mirror, so every swing finds a body standing.
    function strike(intent: PartyStrikeIntent, sheet: CombatSheet, weather: string | null = null) {
        const world = partyStrikeWorld(sheet);
        world.enemies[0].stats = makeEnemy('enemy-0', 'Snorlax', { x: 3, y: 2 }, 60).stats;
        const ctx = Object.assign(world.ctx, { getWeather: () => weather });
        return resolvePartyStrike(ctx, world.mirror, intent, { floorSeed: FLOOR_SEED, seq: 9 });
    }
    const unlinked = { ...SHEET, moveLinks: [false, false, false] };
    const withPp = (current: number): CombatSheet => ({
        ...unlinked,
        pp: [
            { current: 25, max: 30 },
            { current: 25, max: 30 },
            { current, max: 30 },
            { current: 15, max: 20 },
        ],
    });
    const DOUBLE_KICK: PartyStrikeIntent = { moveName: 'Double Kick', direction: 'right' };
    const keys = (outcome: PartyStrikeResolution) => outcome.log.map(line => line.key);

    it('Quick Striker repeats the regular attack', () => {
        const outcome = strike(RIGHT, { ...unlinked, iqSkills: ['Quick Striker'] });
        expect(outcome.strikes).toHaveLength(2);
        expect(keys(outcome)).toContain('dungeon.log.iq.extra-strike');
    });

    it('Quick Striker never repeats a move: Double Kick is two hits, not four', () => {
        const outcome = strike(DOUBLE_KICK, { ...withPp(20), iqSkills: ['Quick Striker'] });
        expect(outcome.strikes).toHaveLength(2);
        expect(keys(outcome)).not.toContain('dungeon.log.iq.extra-strike');
    });

    it('Swift Swim in the rain repeats a move', () => {
        const outcome = strike(DOUBLE_KICK, { ...withPp(20), ability: 'Swift Swim' }, 'rain');
        expect(outcome.strikes).toHaveLength(4);
        expect(keys(outcome)).toContain('dungeon.log.ability.strike-again');
    });

    it('Swift Swim repeats a move whose cast spent its last PP: one use, one PP', () => {
        const outcome = strike(DOUBLE_KICK, { ...withPp(0), ability: 'Swift Swim' }, 'rain');
        expect(outcome.strikes).toHaveLength(4);
        expect(keys(outcome)).toContain('dungeon.log.ability.strike-again');
    });

    it('Swift Swim still repeats the regular attack, which costs no PP', () => {
        const outcome = strike(RIGHT, { ...withPp(0), ability: 'Swift Swim' }, 'rain');
        expect(outcome.strikes).toHaveLength(2);
    });

    it('Swift Swim repeats nothing out of the rain', () => {
        expect(strike(DOUBLE_KICK, { ...withPp(20), ability: 'Swift Swim' }, 'sunny').strikes).toHaveLength(2);
    });
});

/**
 * A teammate reordered their moves (owner, 2026-12-04). Every strike carries
 * the whole moveset, its links and its PP in slot order on its sheet, and the
 * action names its move rather than a slot, so the host folds the new order
 * on before it resolves and can never fire the wrong slot or the old chain.
 */
describe('resolvePartyStrike: a teammate who reordered their moves', () => {
    // SHEET with Double Kick moved to the top: the Thunder Shock + Quick
    // Attack chain stepped down as one block, its link with it.
    const reordered: CombatSheet = {
        ...SHEET,
        moves: ['Double Kick', 'Thunder Shock', 'Quick Attack', 'Take Down'],
        moveLinks: [false, true, false],
        pp: [
            { current: 30, max: 30 },
            { current: 3, max: 30 },
            { current: 20, max: 30 },
            { current: 15, max: 20 },
        ],
    };

    function strikeAfterReorder(moveName: string): { outcome: PartyStrikeResolution; mirror: RemotePeerEntity } {
        // The mirror knew the OLD order first, as it would from an earlier strike.
        const world = partyStrikeWorld(SHEET);
        applyCombatSheet(world.mirror, reordered);
        const outcome = resolvePartyStrike(
            world.ctx,
            world.mirror,
            { moveName, direction: 'right' },
            { floorSeed: FLOOR_SEED, seq: 4 },
        );
        return { outcome, mirror: world.mirror };
    }

    it('fires the chain from its new slots', () => {
        const { outcome, mirror } = strikeAfterReorder('Thunder Shock');
        expect(mirror.moves).toEqual(reordered.moves);
        expect(mirror.moveLinks).toEqual([false, true, false]);
        expect(outcome.strikes).toHaveLength(2);
        const chain = outcome.log.find(line => line.key === 'dungeon.log.move.linked-chain');
        expect(chain?.params?.['chain']).toBe('Thunder Shock → Quick Attack');
    });

    it('fires the move now beside the old chain alone', () => {
        // Take Down never joined anything, wherever the chain went.
        const { outcome } = strikeAfterReorder('Take Down');
        expect(outcome.strikes).toHaveLength(1);
        expect(outcome.log.map(line => line.key)).not.toContain('dungeon.log.move.linked-chain');
    });

    it('reads each move\'s PP by its new slot', () => {
        const { mirror } = strikeAfterReorder('Take Down');
        expect(mirror.movePpFraction('Thunder Shock')).toBe(3 / 30);
        expect(mirror.movePpFraction('Double Kick')).toBe(1);
        expect(mirror.movePpFraction('Take Down')).toBe(15 / 20);
    });
});

describe('resolvePartyStrike: a confused attacker', () => {
    const confused: CombatSheet = { ...SHEET, statuses: ['confusion'] };

    /** The roll alone, on a fresh copy of the action's own sub-stream. */
    function expectedDirection(seq: number): string {
        const mirror = new RemotePeerEntity(PEER_ID, 'Pikachu', 12, { x: 2, y: 2 });
        applyCombatSheet(mirror, confused);
        const flail = withSeededRng(partyStrikeSeed(FLOOR_SEED, PEER_ID, seq), () =>
            rollConfusedDirection(mirror, 'attack', {
                confusionRoll: entity => new StatusEngine().confusionRoll(entity),
                getEntityAt: () => undefined,
                addMessage: () => undefined,
            }),
        );
        return typeof flail === 'string' && flail !== 'hold' ? flail : 'right';
    }

    it('takes its direction from the sub-stream', () => {
        let redirected = 0;
        for (let seq = 1; seq <= 24; seq++) {
            const outcome = resolve(RIGHT, seq, confused);
            expect(outcome.direction).toBe(expectedDirection(seq));
            expect(outcome.confused).toBe(outcome.direction !== 'right');
            if (outcome.confused) {
                redirected++;
                expect(outcome.log[0].key).toBe('dungeon.log.status.confusion.flailed');
            }
        }
        // Half of all swings flail; 24 seqs that never did would be a dead roll.
        expect(redirected).toBeGreaterThan(0);
        expect(redirected).toBeLessThan(24);
    });

    it('rolls no confusion for a clear-headed attacker', () => {
        for (let seq = 1; seq <= 8; seq++) {
            const outcome = resolve(RIGHT, seq);
            expect(outcome.direction).toBe('right');
            expect(outcome.confused).toBe(false);
        }
    });
});

describe('resolvePartyStrike: each hit says which lines are its own (doc 55 §4.2, #3268)', () => {
    it("an area move's hits end where their targets' lines do, in the resolver's order", () => {
        const world = partyStrikeWorld();
        world.enemies.push(makeEnemy('enemy-2', 'Geodude', { x: 2, y: 3 }), makeEnemy('enemy-3', 'Zubat', { x: 2, y: 1 }));
        const outcome = resolvePartyStrike(world.ctx, world.mirror, { moveName: 'Bulldoze', direction: 'right' }, {
            floorSeed: FLOOR_SEED,
            seq: 2,
        });
        const hits = outcome.strikes.flatMap(strike => strike.hits);
        expect(hits.map(hit => hit.targetEnemyId)).toEqual(['enemy-0', 'enemy-2', 'enemy-3']);
        const groups = hitLogGroups(hits, outcome.log)!;
        const targets = ['Rattata', 'Geodude', 'Zubat'];
        for (const [i, lines] of groups.perHit.entries()) {
            // Each group opens with its own target's announce, and names nobody else's target.
            expect(lines[0]).toMatchObject({ key: 'dungeon.log.combat.used-move-on', params: { target: entityRef('foe', targets[i]) } });
            const named = lines.flatMap(line => [printedParam(line.params?.['name']), printedParam(line.params?.['target'])]);
            expect(named.filter(name => targets.includes(name as string) && name !== targets[i])).toEqual([]);
        }
        expect(groups.perHit.flat().concat(groups.tail)).toEqual(outcome.log);
    });

    it('counts across the swings of a chain, never resetting at the second move', () => {
        const outcome = resolve({ moveName: 'Thunder Shock', direction: 'right' }, 3);
        expect(outcome.strikes).toHaveLength(2);
        const ends = outcome.strikes.flatMap(strike => strike.hits).map(hit => hit.logTo);
        expect(ends).toHaveLength(2);
        expect(ends[0]).toBeGreaterThan(0);
        expect(ends[1]).toBeGreaterThan(ends[0]!);
        expect(ends[1]).toBeLessThanOrEqual(outcome.log.length);
        // The chain's own line comes before the first hit, so it is the first hit's.
        const groups = hitLogGroups(outcome.strikes.flatMap(strike => strike.hits), outcome.log)!;
        expect(groups.perHit[0]!.map(line => line.key)).toContain('dungeon.log.move.linked-chain');
    });
});

describe('hitLogGroups: reading logTo (doc 55 §4.2)', () => {
    const line = (n: number) => ({ key: 'dungeon.log.attack.used', params: { n } });
    const LOG = [line(0), line(1), line(2), line(3), line(4)];
    const hit = (logTo?: number) => ({ targetEnemyId: 'enemy-0', damage: 1, ...(logTo === undefined ? {} : { logTo }) });

    it('is null when no hit carries the field, so the log prints as one block', () => {
        expect(hitLogGroups([hit(), hit()], LOG)).toBeNull();
        expect(hitLogGroups([], LOG)).toBeNull();
    });

    it('gives each hit the lines since the last end, and the rest to the tail', () => {
        expect(hitLogGroups([hit(2), hit(3)], LOG)).toEqual({ perHit: [[line(0), line(1)], [line(2)]], tail: [line(3), line(4)] });
    });

    it("gives a hit without the field nothing: its lines go with the next one's", () => {
        expect(hitLogGroups([hit(1), hit(), hit(4)], LOG)).toEqual({
            perHit: [[line(0)], [], [line(1), line(2), line(3)]],
            tail: [line(4)],
        });
    });

    it('ignores an end past the log or below an earlier one, on an event nobody parsed', () => {
        expect(hitLogGroups([hit(3), hit(1), hit(9)], LOG)).toEqual({
            perHit: [[line(0), line(1), line(2)], [], [line(3), line(4)]],
            tail: [],
        });
    });
});

/**
 * A peer's strike meets the team veils (#6486): it runs through the host's
 * own engine, so a wild Swirlix's Sweet Veil and a wild Flabébé's Flower
 * Veil guard the foe beside them against a party member's move exactly as
 * against the host's own.
 */
describe('resolvePartyStrike: the team veils hold against a peer', () => {
    const sheet = (move: string): CombatSheet => ({
        ...SHEET,
        moves: [move, 'Quick Attack', 'Double Kick', 'Take Down'],
        moveLinks: [false, false, false],
    });
    function cast(move: string, target: string, neighbour: string, neighbourAbility: string, seq: number) {
        const world = partyStrikeWorld(sheet(move));
        world.enemies[0].stats = makeEnemy('enemy-0', target, { x: 3, y: 2 }).stats;
        const beside = world.enemies[1];
        beside.stats = makeEnemy('enemy-1', neighbour, { x: 4, y: 2 }).stats;
        beside.stats.ability = neighbourAbility;
        delete beside.stats.secondAbility;
        resolvePartyStrike(world.ctx, world.mirror, { moveName: move, direction: 'right' }, { floorSeed: FLOOR_SEED, seq });
        return world.enemies[0];
    }
    const seqs = [1, 2, 3, 4, 5, 6, 7, 8];

    it("a wild Swirlix's Sweet Veil keeps a peer's Yawn off the Rattata beside it", () => {
        const veiled = seqs.map(seq => cast('Yawn', 'Rattata', 'Swirlix', 'Sweet Veil', seq));
        expect(veiled.filter(foe => foe.statuses?.some(s => s.type === 'yawn'))).toHaveLength(0);
        const bare = seqs.map(seq => cast('Yawn', 'Rattata', 'Swirlix', 'Run Away', seq));
        expect(bare.filter(foe => foe.statuses?.some(s => s.type === 'yawn')).length).toBeGreaterThan(0);
    });

    it("a wild Flabébé's Flower Veil keeps a peer's Growl off a Grass-type Oddish beside it", () => {
        const lowered = (foe: { stats: { statStages?: { atk?: number } } }) => (foe.stats.statStages?.atk ?? 10) < 10;
        const veiled = seqs.map(seq => cast('Growl', 'Oddish', 'Flabébé', 'Flower Veil', seq));
        expect(veiled.filter(lowered)).toHaveLength(0);
        const bare = seqs.map(seq => cast('Growl', 'Oddish', 'Flabébé', 'Run Away', seq));
        expect(bare.filter(lowered).length).toBeGreaterThan(0);
    });
});

describe('resolvePartyStrike: what it captures', () => {
    it('emits nothing on the EventBus and prints nothing on the host log', () => {
        const damaged = vi.fn();
        const defeated = vi.fn();
        EventBus.on(AppEvents.ENTITY_DAMAGED, damaged);
        EventBus.on(AppEvents.ENTITY_DEFEATED, defeated);
        const world = partyStrikeWorld();
        world.enemies[0].stats.hp = 1;
        const outcome = resolvePartyStrike(world.ctx, world.mirror, RIGHT, { floorSeed: FLOOR_SEED, seq: 1 });

        expect(damaged).not.toHaveBeenCalled();
        expect(defeated).not.toHaveBeenCalled();
        expect(world.hostLog).toEqual([]);
        expect(outcome.log.length).toBeGreaterThan(0);
    });

    it('captures the lines the host hooks print through their own this.addMessage', () => {
        // Thunder Shock's paralysis secondary lands through the host's
        // applyStatusToEntity, which logs via `this` — find a seq where it does.
        for (let seq = 1; seq <= 60; seq++) {
            const world = partyStrikeWorld({ ...SHEET, moveLinks: [false, false, false] });
            const outcome = resolvePartyStrike(
                world.ctx,
                world.mirror,
                { moveName: 'Thunder Shock', direction: 'right' },
                { floorSeed: FLOOR_SEED, seq },
            );
            if (!outcome.strikes[0].hits[0]?.status?.includes('paralysis')) continue;
            expect(world.hostLog).toEqual([]);
            expect(outcome.log.some(line => line.key.startsWith('dungeon.log.status.paralysis'))).toBe(true);
            return;
        }
        throw new Error('no seq in 1..60 paralysed the target');
    });

    it('reports a KO with its HP, its faint and its enemy id', () => {
        const world = partyStrikeWorld();
        world.enemies[0].stats.hp = 1;
        for (let seq = 1; seq <= 10; seq++) {
            world.enemies[0].stats.hp = 1;
            const outcome = resolvePartyStrike(world.ctx, world.mirror, RIGHT, { floorSeed: FLOOR_SEED, seq });
            const hit = outcome.strikes[0].hits[0];
            if (!hit || hit.miss) continue;
            expect(hit).toMatchObject({ targetEnemyId: 'enemy-0', hpAfter: 0, fainted: true });
            expect(outcome.defeats).toEqual(['enemy-0']);
            return;
        }
        throw new Error('no seq in 1..10 landed the swing');
    });

    it('reports recoil as the attacker\'s own damage, and gives its HP back as a data field', () => {
        for (let seq = 1; seq <= 20; seq++) {
            const world = partyStrikeWorld();
            const outcome = resolvePartyStrike(
                world.ctx,
                world.mirror,
                { moveName: 'Take Down', direction: 'right' },
                { floorSeed: FLOOR_SEED, seq },
            );
            const hit = outcome.strikes[0].hits[0];
            if (!hit || hit.miss || hit.damage === 0) continue;
            // Take Down recoils a quarter of what it dealt (dex 1/4).
            expect(outcome.self.damage).toBe(Math.max(1, Math.floor(hit.damage / 4)));
            expect(world.mirror.stats.hp).toBe(SHEET.hp! - outcome.self.damage!);
            const descriptor = Object.getOwnPropertyDescriptor(world.mirror.stats, 'hp');
            expect(descriptor).toMatchObject({ writable: true, enumerable: true });
            expect(descriptor?.get).toBeUndefined();
            return;
        }
        throw new Error('no seq in 1..20 landed Take Down');
    });

    it('reports a self boost as stage deltas for the owner to apply', () => {
        const outcome = resolve({ moveName: 'Swords Dance', direction: 'right' }, 1);
        expect(outcome.strikes).toHaveLength(1);
        // EoS's Swords Dance: +2 steps on the 0-20 scale (move-rules/stat-stages.ts).
        expect(outcome.self.boosts).toEqual({ atk: 2 });
        // Reported once, as `self` — never also as a hit on its own peer id.
        expect(outcome.strikes[0].hits).toEqual([]);
        expect(outcome.strikes[0].vfx.length).toBeGreaterThan(0);
    });

    it('releases a charged move without charging it again', () => {
        const world = partyStrikeWorld();
        const charge = resolvePartyStrike(
            world.ctx,
            world.mirror,
            { moveName: 'Solar Beam', direction: 'right' },
            { floorSeed: FLOOR_SEED, seq: 1 },
        );
        expect(charge.log.map(line => line.key)).toContain('dungeon.log.combat.charging');
        expect(world.mirror.stats.charging?.moveName).toBe('Solar Beam');

        const release = resolvePartyStrike(
            world.ctx,
            world.mirror,
            { moveName: 'Solar Beam', direction: 'right' },
            { floorSeed: FLOOR_SEED, seq: 2 },
        );
        expect(release.log[0].key).toBe('dungeon.log.combat.unleashed');
        expect(release.log.map(line => line.key)).not.toContain('dungeon.log.combat.charging');
        expect(world.mirror.stats.charging).toBeUndefined();
    });
});

describe('applyCombatSheet (doc 55 §4.3)', () => {
    const fresh = () => new RemotePeerEntity(PEER_ID, 'Pikachu', 5, { x: 2, y: 2 });

    it('folds the whole body onto the mirror', () => {
        const mirror = fresh();
        const fold = applyCombatSheet(mirror, {
            ...SHEET,
            heldItem: 'power_band',
            iqSkills: ['Sure-Hit Attacker'],
            statuses: ['burn'],
            statStages: { atk: 14 },
            combatBonuses: { atk: 3 },
            lastDamageTaken: { physical: 9 },
        });
        expect(fold).toEqual({ level: 12, sentLevel: 12, cap: undefined, clamped: false });
        expect(mirror.stats).toMatchObject({
            level: 12,
            hp: 34,
            maxHp: 34,
            ability: 'Static',
            iqSkills: ['Sure-Hit Attacker'],
            combatBonuses: { atk: 3 },
            gender: 'M',
            lastDamageTaken: { physical: 9 },
        });
        // A sheet's stages are a whole map: what it does not name is neutral.
        expect(mirror.stats.statStages).toMatchObject({ atk: 14, def: 10, accuracy: 10 });
        expect(mirror.heldItem).toBe('power_band');
        expect(mirror.statuses).toEqual([{ type: 'burn', turnsLeft: -1 }]);
        expect(mirror.moves).toEqual(SHEET.moves);
        expect(mirror.moveLinks).toEqual(SHEET.moveLinks);
    });

    it('resolves a level above the run cap AT the cap, and says so', () => {
        const mirror = fresh();
        const fold = applyCombatSheet(mirror, { ...SHEET, level: 60, hp: 100, maxHp: 200 }, 8);
        expect(fold).toEqual({ level: 8, sentLevel: 60, cap: 8, clamped: true });
        expect(mirror.stats.level).toBe(8);
        expect(mirror.stats.levelCap).toBe(8);
        // The uncapped body's numbers are not trusted: rebuilt at the cap,
        // keeping the HP fraction it reported.
        expect(mirror.stats.hp).toBe(Math.round(mirror.stats.maxHp / 2));
        expect(mirror.stats.maxHp).toBeLessThan(200);
    });

    it('takes the tighter of the body\'s own cap and the run\'s', () => {
        expect(applyCombatSheet(fresh(), { ...SHEET, level: 30, levelCap: 9 }, 15)).toMatchObject({
            level: 9,
            cap: 9,
            clamped: true,
        });
        expect(applyCombatSheet(fresh(), { ...SHEET, level: 7 }, 15)).toMatchObject({
            level: 7,
            cap: 15,
            clamped: false,
        });
    });

    it('hits at the cap: an uncapped sheet resolves exactly like the capped one', () => {
        const uncapped = resolve(RIGHT, 4, { ...SHEET, level: 70 }, 12);
        const capped = resolve(RIGHT, 4, SHEET, 12);
        expect(uncapped.strikes).toEqual(capped.strikes);
    });

    it('rebuilds a mega forme\'s types from the forme it reports', () => {
        const mirror = new RemotePeerEntity(PEER_ID, 'Charizard', 30, { x: 2, y: 2 });
        applyCombatSheet(mirror, { species: 'Charizard', megaForme: 'Mega-X', level: 30 });
        expect(mirror.megaForme).toBe('Mega-X');
        expect(mirror.stats.types).toEqual(['Fire', 'Dragon']);
    });

    it('keeps what the mirror holds for a field the sheet leaves out', () => {
        const mirror = fresh();
        applyCombatSheet(mirror, SHEET);
        applyCombatSheet(mirror, { hp: 20 });
        expect(mirror.stats).toMatchObject({ level: 12, hp: 20, maxHp: 34, ability: 'Static' });
        expect(Object.keys(DIRECTION_OFFSETS)).toContain(mirror.direction);
    });
});

/** Destiny Bond on a foe: the damage the attacker's own recoil passes on. */
describe("resolvePartyStrike: a Destiny Bond's share on a foe", () => {
    it('is a hit of its own behind the swing, and a KO by it is nobody’s', () => {
        const world = partyStrikeWorld();
        const [struck, bonded] = world.enemies;
        struck.stats.hp = struck.stats.maxHp = 500;
        bonded.stats.hp = 1;
        bonded.statuses = [{ type: 'destinyBond', turnsLeft: 5, data: { sourceId: world.mirror.id } }];
        const creditKnockout = vi.fn();
        const watched: number[] = [];
        const ctx = Object.assign(world.ctx, {
            getAllCombatants: () => world.enemies.filter(e => e.stats.hp > 0),
            creditKnockout,
        });
        const outcome = resolvePartyStrike(
            ctx,
            world.mirror,
            { moveName: 'Take Down', direction: 'right' },
            { floorSeed: FLOOR_SEED, seq: 2 },
            { onSwing: (_move, strike) => void watched.push(strike.hits.length) },
        );
        expect(outcome.strikes[0].hits[0].miss).toBe(false);
        expect(outcome.strikes[0].hits.map(hit => hit.targetEnemyId)).toEqual(['enemy-0', 'enemy-1']);
        expect(outcome.strikes[0].hits[1]).toMatchObject({ damage: outcome.self.damage, hpAfter: 0, fainted: true });
        expect(outcome.defeats).toEqual(['enemy-1']);
        expect(outcome.uncredited).toEqual(['enemy-1']);
        // Neither Moxie nor the move's own KO rules (Pay Day, rank points) see it.
        expect(creditKnockout).not.toHaveBeenCalled();
        expect(watched).toEqual([1]);
    });
});
