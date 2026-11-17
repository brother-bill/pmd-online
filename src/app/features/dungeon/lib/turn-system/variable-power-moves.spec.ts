import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the one
// shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { mulberry32 } from '@singularity/pmd-contracts';
import { calculatePMDDamage, PMD_VARIABLE_DAMAGE } from '../../../../shared/lib/pokemon-data';
import type { CombatSheet, FloorEvent, ReplicatedHit } from '../../../multiplayer/lib/protocol';
import { parseFloorEvent } from '../../../multiplayer/lib/parse';
import { gameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { CombatResolver } from './combat-resolver';
import type { DungeonEntity } from './entity-types';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import {
    resolvePartyStrike,
    type PartyStrikeIntent,
    type PartyStrikeResolution,
} from './party-strike-resolver';
import {
    FLOOR_SEED,
    PEER_ID,
    makeEnemy,
    partyStrikeWorld,
    type PartyStrikeWorld,
} from '../../../../../testing/party-strike.harness';

/**
 * Variable-power moves through the turn system (the zero-power ticket, doc 55
 * host-resolved combat): the floor host rolls Magnitude ONCE per use, every
 * target reads that level, and every other screen gets the level as a log
 * line and the damage as the strike's hits, never a roll of its own. The
 * other rules get their context from the real body: IQ, PP, stocks, Half
 * Speed, a digging target.
 */

const GEODUDE: CombatSheet = {
    species: 'Geodude',
    level: 20,
    hp: 60,
    maxHp: 60,
    statuses: [],
    statStages: {},
    gender: 'M',
    travelSpeed: 1,
    iq: 0,
    moves: ['Magnitude', 'Return', 'Trump Card', 'Spit Up'],
    moveLinks: [],
};

/** Two Lv 50 Rattata either side of the mirror: same body, so same damage. */
function twoTargetWorld(sheet: CombatSheet = GEODUDE): PartyStrikeWorld {
    const world = partyStrikeWorld(sheet);
    world.enemies.splice(
        0,
        world.enemies.length,
        makeEnemy('enemy-0', 'Rattata', { x: 3, y: 2 }, 50),
        makeEnemy('enemy-1', 'Rattata', { x: 1, y: 2 }, 50),
    );
    return world;
}

function strike(world: PartyStrikeWorld, intent: PartyStrikeIntent, seq = 1): PartyStrikeResolution {
    return resolvePartyStrike(world.ctx, world.mirror, intent, { floorSeed: FLOOR_SEED, seq });
}

const MAGNITUDE: PartyStrikeIntent = { moveName: 'Magnitude', direction: 'right' };

const magnitudeLevels = (log: LogLine[]): number[] =>
    log.filter(line => line.key === 'dungeon.log.combat.magnitude')
        .map(line => line.params!['level'] as number);

/** The host's outcome as the wire carries it to the other screens. */
function onTheWire(outcome: PartyStrikeResolution): FloorEvent {
    const event: FloorEvent = {
        seq: 1,
        floor: 1,
        body: {
            kind: 'strikeResolved',
            peerId: PEER_ID,
            seq: 1,
            moveName: 'Magnitude',
            direction: outcome.direction,
            at: { x: 2, y: 2 },
            strikes: outcome.strikes,
            self: outcome.self,
            log: outcome.log,
        },
    };
    const parsed = parseFloorEvent(JSON.parse(JSON.stringify(event)));
    expect(parsed).toEqual(event);
    return parsed!;
}

describe('Magnitude: one host roll per use, the same number on every screen', () => {
    it("deals the rolled magnitude's damage to both targets", () => {
        const world = twoTargetWorld();
        const outcome = strike(world, MAGNITUDE);

        const levels = magnitudeLevels(outcome.log);
        expect(levels).toHaveLength(1);
        const [level] = levels;
        const row = PMD_VARIABLE_DAMAGE.magnitude.find(r => r.level === level);
        expect(row).toBeDefined();

        const hits = outcome.strikes.flatMap(s => s.hits);
        expect(hits.map(hit => hit.targetEnemyId).sort()).toEqual(['enemy-0', 'enemy-1']);
        // Fixed damage: the table's number, Ground STAB on a Rock/Ground user,
        // neutral on Normal — and no variance, so both bodies take the same.
        const expected = Math.floor(row!.damage * 1.5);
        expect(calculatePMDDamage('Geodude', 'Rattata', 'Magnitude', {
            magnitudeLevel: level,
            attackerLevel: 20,
            defenderLevel: 50,
        }).damage).toEqual([expected, expected]);
        for (const hit of hits) {
            if (hit.miss) continue;
            expect(hit.damage).toBe(expected);
        }
        expect(hits.some(hit => !hit.miss)).toBe(true);
        for (const enemy of world.enemies) {
            const hit = hits.find(h => h.targetEnemyId === enemy.id)!;
            expect(enemy.stats.hp).toBe(hit.hpAfter);
        }
    });

    it('lands identically on a second client, which rolls nothing', () => {
        const host = twoTargetWorld();
        const outcome = strike(host, MAGNITUDE, 3);
        const event = onTheWire(outcome);
        if (event.body.kind !== 'strikeResolved') throw new Error('unreachable');

        // The second client: its own copies of the same two bodies, its own
        // gameplay stream on a different seed. It applies the hits verbatim.
        seedGameplayRng(4242);
        const copies: DungeonEntity[] = [
            makeEnemy('enemy-0', 'Rattata', { x: 3, y: 2 }, 50),
            makeEnemy('enemy-1', 'Rattata', { x: 1, y: 2 }, 50),
        ];
        const peer = twoTargetWorld();
        const log: LogLine[] = [...event.body.log];
        const ctx = { ...peer.ctx, addMessage: () => undefined };
        for (const hit of event.body.strikes.flatMap(s => s.hits) as ReplicatedHit[]) {
            const target = copies.find(c => c.id === hit.targetEnemyId);
            CombatResolver.applyReplicatedHit(peer.mirror, target, 'Magnitude', hit, false, ctx);
        }

        expect(copies.map(c => c.stats.hp)).toEqual(host.enemies.map(e => e.stats.hp));
        expect(magnitudeLevels(log)).toEqual(magnitudeLevels(outcome.log));
        // Not one draw on the second client's stream.
        expect(gameplayRng()).toBe(mulberry32(4242)());
    });

    it('rolls from the seeded stream: the same use repeats, different uses vary', () => {
        const levelOf = (seq: number) => magnitudeLevels(strike(twoTargetWorld(), MAGNITUDE, seq).log)[0];
        expect(levelOf(5)).toBe(levelOf(5));
        const seen = new Set(Array.from({ length: 40 }, (_, seq) => levelOf(seq + 1)));
        expect(seen.size).toBeGreaterThan(2);
        for (const level of seen) {
            expect(PMD_VARIABLE_DAMAGE.magnitude.map(row => row.level)).toContain(level);
        }
    });

    it('doubles against a target mid-Dig', () => {
        const world = twoTargetWorld();
        world.enemies[0].stats.charging = { moveName: 'Dig', direction: 'left' };
        const outcome = strike(world, MAGNITUDE, 9);
        const row = PMD_VARIABLE_DAMAGE.magnitude.find(r => r.level === magnitudeLevels(outcome.log)[0])!;
        const hit = (id: string) => outcome.strikes.flatMap(s => s.hits).find(h => h.targetEnemyId === id)!;
        expect(hit('enemy-0').damage).toBe(Math.floor(row.damage * PMD_VARIABLE_DAMAGE.diggingScalar * 1.5));
        expect(hit('enemy-1').damage).toBe(Math.floor(row.damage * 1.5));
    });
});

describe('the other rules read the real body', () => {
    it('Return reads the sheet IQ', () => {
        const low = strike(twoTargetWorld({ ...GEODUDE, iq: 0 }), { moveName: 'Return', direction: 'right' }, 2);
        const high = strike(twoTargetWorld({ ...GEODUDE, iq: 700 }), { moveName: 'Return', direction: 'right' }, 2);
        const first = (o: PartyStrikeResolution) => o.strikes.flatMap(s => s.hits).find(h => !h.miss)!;
        expect(first(low).damage).toBe(5);
        expect(first(high).damage).toBe(45);
    });

    it("Trump Card reads the owner's PP from the sheet", () => {
        const sheet = (current: number): CombatSheet => ({
            ...GEODUDE,
            pp: [{ current: 10, max: 10 }, { current: 10, max: 10 }, { current, max: 5 }, { current: 10, max: 10 }],
        });
        const world = twoTargetWorld(sheet(1));
        expect(world.mirror.movePpFraction('Trump Card')).toBe(0.2);
        expect(() => strike(world, { moveName: 'Trump Card', direction: 'right' })).not.toThrow();
    });

    it('a missing context is an error that fails the spec, not a quiet 3–5', () => {
        const world = twoTargetWorld(GEODUDE); // no PP on the sheet
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            expect(() => strike(world, { moveName: 'Trump Card', direction: 'right' }))
                .toThrow(/movePpFraction/);
            expect(log).toHaveBeenCalled();
        } finally {
            log.mockRestore();
        }
    });

    it('Spit Up spends every stock, and the spent count goes back in self', () => {
        const world = twoTargetWorld({ ...GEODUDE, stockpile: 2 });
        const outcome = strike(world, { moveName: 'Spit Up', direction: 'right' });
        expect(world.mirror.stats.stockpile).toBe(0);
        expect(outcome.self.stockpile).toBe(0);
        expect(outcome.strikes.flatMap(s => s.hits).length).toBeGreaterThan(0);
    });

    it('Spit Up with nothing stored fails before it aims', () => {
        const world = twoTargetWorld({ ...GEODUDE, stockpile: 0 });
        const outcome = strike(world, { moveName: 'Spit Up', direction: 'right' });
        expect(outcome.strikes.flatMap(s => s.hits)).toEqual([]);
        expect(outcome.log.map(line => line.key)).toContain('dungeon.log.combat.failed');
        expect(world.enemies.map(e => e.stats.hp)).toEqual(world.enemies.map(e => e.stats.maxHp));
    });

    it('Stockpile stores up to three, and reports the count back', () => {
        const world = twoTargetWorld({ ...GEODUDE, moves: ['Stockpile'] });
        for (const expected of [1, 2, 3, 3]) {
            const outcome = strike(world, { moveName: 'Stockpile', direction: 'right' }, expected);
            expect(world.mirror.stats.stockpile).toBe(expected);
            if (expected < 3) expect(outcome.self.stockpile).toBe(expected);
        }
    });

    it('Gyro Ball doubles for a Half Speed user', () => {
        const ctxFor = (travelSpeed: number) => {
            const user: DungeonEntity = makeEnemy('user', 'Geodude', { x: 2, y: 2 }, 20);
            user.isAlly = true;
            user.direction = 'right';
            user.stats.travelSpeed = travelSpeed;
            const target = makeEnemy('t', 'Rattata', { x: 3, y: 2 }, 50);
            const world = partyStrikeWorld();
            seedGameplayRng(1);
            const results = CombatResolver.resolve(
                user,
                { type: 'attack', moveName: 'Gyro Ball', direction: 'right' },
                {
                    ...world.ctx,
                    getEntityAt: pos => (pos.x === 3 && pos.y === 2 ? target : undefined),
                    getEntitiesById: id => (id === 't' ? target : undefined),
                },
            );
            return results.find(r => r.targetId === 't')!;
        };
        const normal = ctxFor(1);
        const slow = ctxFor(0.5);
        expect(normal.hit && slow.hit).toBe(true);
        expect(slow.damage).toBeGreaterThanOrEqual(normal.damage * 2 - 1);
    });

    it('Present settles one gift per use on the host, and a heal crosses the wire as a heal', () => {
        const sheet: CombatSheet = { ...GEODUDE, species: 'Delibird', moves: ['Present'] };
        const gifts = { heal: 0, hit: 0 };
        for (let seq = 1; seq <= 40 && (gifts.heal === 0 || gifts.hit === 0); seq++) {
            const world = partyStrikeWorld(sheet);
            const target = world.enemies[0];
            target.stats.hp = Math.floor(target.stats.maxHp / 2);
            const before = target.stats.hp;
            const outcome = strike(world, { moveName: 'Present', direction: 'right' }, seq);
            const hit = outcome.strikes.flatMap(s => s.hits).find(h => h.targetEnemyId === target.id);
            if (!hit || hit.miss) continue;
            const wire = onTheWire({ ...outcome });
            if (wire.body.kind !== 'strikeResolved') throw new Error('unreachable');
            const sent = wire.body.strikes.flatMap(s => s.hits).find(h => h.targetEnemyId === target.id)!;
            if (hit.heal) {
                gifts.heal++;
                expect(hit.damage).toBe(0);
                expect(sent.heal).toBe(target.stats.hp - before);
                expect(hit.heal).toBe(
                    Math.floor(target.stats.maxHp * PMD_VARIABLE_DAMAGE.presentHealFraction),
                );
            } else {
                gifts.hit++;
                expect(hit.damage).toBeGreaterThan(0);
                expect(target.stats.hp).toBe(Math.max(0, before - hit.damage));
            }
        }
        expect(gifts.heal).toBeGreaterThan(0);
        expect(gifts.hit).toBeGreaterThan(0);
    });
});
