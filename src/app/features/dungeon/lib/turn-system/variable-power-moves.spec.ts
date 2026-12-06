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
import { gameplayRng, seedGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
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
        expect(hit('enemy-0').damage).toBe(Math.floor(row.damage * PMD_VARIABLE_DAMAGE.hiddenBodyScalar * 1.5));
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

/**
 * The fixed, one-hit KO and HP-based rules held to Explorers of Sky, and the
 * moves EoS never had on doc 83's rule (each move's Bulbapedia "Mystery
 * Dungeon series" section), through the real resolver. Every draw is pinned,
 * so two moves of the same power, type and category from the same user on
 * the same target land the same roll and the same damage.
 */
describe('fixed, one-hit KO and HP-based damage against EoS (doc 83)', () => {
    const PIN = 0.5;
    beforeEach(() => setGameplayRng(() => PIN));

    /** The user at (2, 2) facing right at `foeSpecies` on (3, 2). */
    function duel(userSpecies: string, foeSpecies: string, userLevel = 30, foeLevel = userLevel) {
        const user: DungeonEntity = makeEnemy('user', userSpecies, { x: 2, y: 2 }, userLevel);
        user.isAlly = true;
        user.direction = 'right';
        const foe = makeEnemy('foe', foeSpecies, { x: 3, y: 2 }, foeLevel);
        const world = partyStrikeWorld();
        const log: LogLine[] = [];
        const ctx = {
            ...world.ctx,
            getEntityAt: (pos: { x: number; y: number }) => (pos.x === 3 && pos.y === 2 ? foe : undefined),
            getEntitiesById: (id: string) => (id === 'foe' ? foe : id === 'user' ? user : undefined),
            movePpFraction: () => 1,
            addMessage: (key: string | LogLine, params?: LogLine['params']) => {
                log.push(typeof key === 'string' ? { key, params } : key);
            },
        };
        const use = (moveName: string) => {
            foe.stats.hp = Math.max(foe.stats.hp, 1);
            const results = CombatResolver.resolve(user, { type: 'attack', moveName, direction: 'right' }, ctx);
            return results.find(r => r.targetId === 'foe')!;
        };
        /** `moveName`'s damage on a fresh full-HP foe. */
        const damageOf = (moveName: string) => {
            foe.stats.hp = foe.stats.maxHp;
            const hit = use(moveName);
            foe.stats.hp = foe.stats.maxHp;
            return hit.damage;
        };
        return { user, foe, log, use, damageOf };
    }

    const keys = (log: LogLine[]) => log.map(line => line.key);

    describe('Psywave: EoS share of the level, with type matchup and STAB', () => {
        it.each([
            [0, 128],
            [0.5, 256],
            [0.999, 383],
        ])('a draw of %s is %s/256 of the level, then Psychic STAB', (draw, ratio) => {
            setGameplayRng(() => draw);
            const { use } = duel('Drowzee', 'Rattata', 30);
            expect(use('Psywave').damage).toBe(Math.floor(Math.floor((30 * ratio) / 256) * 1.5));
        });

        it('a Dark target resists it rather than shrugging it off, and it is never 0', () => {
            const { use } = duel('Drowzee', 'Umbreon', 30);
            const hit = use('Psywave');
            expect(hit.damage).toBeGreaterThan(0);
            expect(hit.damage).toBeLessThan(45);
        });
    });

    describe("Super Fang's rule: half the HP, and a target on 1 HP is not knocked out", () => {
        it.each(['Super Fang', "Nature's Madness", 'Ruination', 'Guardian of Alola'])('%s fails on 1 HP', move => {
            const { foe, log, use } = duel('Rattata', 'Bulbasaur');
            foe.stats.hp = 1;
            const hit = use(move);
            expect(hit.damage).toBe(0);
            expect(hit.targetDefeated).toBe(false);
            expect(foe.stats.hp).toBe(1);
            expect(keys(log)).toContain('dungeon.log.combat.failed');
        });

        it.each([
            ["Nature's Madness", 40, 20],
            ['Ruination', 41, 20],
            ['Guardian of Alola', 40, 30],
            ['Guardian of Alola', 2, 1],
        ])('%s on %s HP deals %s', (move, hp, damage) => {
            const { foe, use } = duel('Rattata', 'Snorlax');
            foe.stats.hp = hp;
            expect(use(move).damage).toBe(damage);
        });
    });

    describe('one-hit KOs: EoS 20%, no effect on a boss or a higher level (§4.5)', () => {
        const OHKO = [
            ['Fissure', 'Diglett'],
            ['Guillotine', 'Krabby'],
            ['Sheer Cold', 'Lapras'],
            ['Horn Drill', 'Nidoking'],
        ] as const;

        it.each(OHKO)('%s has no effect on a higher-level target, and draws nothing', (move, user) => {
            const { foe, log, use } = duel(user, 'Bulbasaur', 30, 31);
            const rng = vi.fn(() => 0);
            setGameplayRng(rng);
            const hit = use(move);
            expect(rng).not.toHaveBeenCalled();
            expect(hit.hit).toBe(false);
            expect(foe.stats.hp).toBe(foe.stats.maxHp);
            expect(keys(log)).toContain('dungeon.log.combat.no-effect');
            expect(keys(log)).not.toContain('dungeon.log.combat.missed');
        });

        it.each(OHKO)('%s has no effect on a boss of any level', (move, user) => {
            const { foe, log, use } = duel(user, 'Bulbasaur', 60, 20);
            foe.isBoss = true;
            setGameplayRng(() => 0);
            expect(use(move).hit).toBe(false);
            expect(foe.stats.hp).toBe(foe.stats.maxHp);
            expect(keys(log)).toContain('dungeon.log.combat.no-effect');
        });

        it.each(OHKO)('%s rolls twenty in a hundred at an equal level, one more a level above, fifty at most', (move, user) => {
            // [user level, target level, the chance]: a draw just under it lands, just over misses.
            for (const [userLevel, foeLevel, percent] of [[20, 20, 20], [30, 20, 30], [80, 20, 50]] as const) {
                for (const [draw, lands] of [[percent / 100 - 0.005, true], [percent / 100 + 0.005, false]] as const) {
                    const { foe, use } = duel(user, 'Bulbasaur', userLevel, foeLevel);
                    setGameplayRng(() => draw);
                    use(move);
                    expect(foe.stats.hp === 0, `${move} ${userLevel}→${foeLevel} at ${draw}`).toBe(lands);
                }
            }
        });
    });

    describe('Flail, Reversal, Crush Grip, Wring Out and the rest: EoS tiers on the calc power scale', () => {
        // At the EoS ×1 point each lands exactly what a same-type, same-power move does.
        it.each([
            ['Flail', 'Tackle', 'Magikarp', 'Bulbasaur'],
            ['Reversal', 'Rock Smash', 'Machop', 'Snorlax'],
            ['Crush Grip', 'Double-Edge', 'Snorlax', 'Bulbasaur'],
            ['Hard Press', 'Iron Tail', 'Steelix', 'Bulbasaur'],
            ['Low Kick', 'Submission', 'Machop', 'Golbat'], // 55 kg: EoS's ×1 class
            ['Grass Knot', 'Grass Pledge', 'Bulbasaur', 'Golbat'],
            ['Trump Card', 'Echoed Voice', 'Eevee', 'Bulbasaur'],
            ['Punishment', 'Bite', 'Sneasel', 'Bulbasaur'],
            ['Electro Ball', 'Shock Wave', 'Pikachu', 'Bulbasaur'], // equal travel speed
            ['Heavy Slam', 'Bullet Punch', 'Bronzong', 'Steelix'], // a heavier target: ×1
            ['Eruption', 'Blast Burn', 'Camerupt', 'Snorlax'],
            ['Water Spout', 'Hydro Cannon', 'Wailord', 'Snorlax'],
        ])('%s at its ×1 point equals %s', (move, reference, user, target) => {
            const { damageOf } = duel(user, target);
            // The move first: a reference with recoil or a recharge must not touch it.
            const damage = damageOf(move);
            const expected = damageOf(reference);
            expect(expected).toBeGreaterThan(1);
            expect(damage).toBe(expected);
        });

        it('Wring Out keeps its 120 at full HP, above a 90-power Hyper Voice', () => {
            const { damageOf } = duel('Bellsprout', 'Snorlax');
            expect(damageOf('Wring Out')).toBeGreaterThan(damageOf('Hyper Voice'));
        });

        it.each(['Flail', 'Reversal'])('%s: ×1.5 at half HP, ×2 at a quarter (EoS)', move => {
            const { user, damageOf } = duel(move === 'Flail' ? 'Magikarp' : 'Machop', 'Snorlax');
            const full = damageOf(move);
            user.stats.hp = Math.floor(user.stats.maxHp / 2);
            expect(Math.abs(damageOf(move) - full * 1.5)).toBeLessThanOrEqual(2);
            user.stats.hp = Math.floor(user.stats.maxHp / 4);
            expect(Math.abs(damageOf(move) - full * 2)).toBeLessThanOrEqual(2);
        });

        it.each(['Crush Grip', 'Wring Out', 'Hard Press'])('%s falls off with the target HP on EoS tiers', move => {
            const { foe, use, damageOf } = duel(move === 'Hard Press' ? 'Steelix' : 'Snorlax', 'Snorlax', 30);
            const full = damageOf(move);
            for (const [share, scalar] of [[0.7, 0.5], [0.45, 51 / 256], [0.2, 25 / 256]] as const) {
                foe.stats.hp = Math.floor(foe.stats.maxHp * share);
                expect(Math.abs(use(move).damage - full * scalar), `${move} at ${share}`).toBeLessThanOrEqual(2);
            }
        });

        it.each([
            ['Eruption', 'Camerupt'],
            ['Water Spout', 'Wailord'],
        ])("%s falls off with the user's HP on EoS tiers", (move, species) => {
            const { user, damageOf } = duel(species, 'Snorlax', 40);
            const full = damageOf(move);
            for (const [share, scalar] of [[0.7, 0.5], [0.45, 51 / 256], [0.2, 25 / 256]] as const) {
                user.stats.hp = Math.floor(user.stats.maxHp * share);
                expect(Math.abs(damageOf(move) - full * scalar), `${move} at ${share}`).toBeLessThanOrEqual(2);
            }
        });

        it('Electro Ball: ×1.5 when the user is faster (Gates to Infinity, Super Mystery Dungeon)', () => {
            const { user, damageOf } = duel('Pikachu', 'Snorlax');
            const even = damageOf('Electro Ball');
            user.stats.travelSpeed = 2;
            expect(Math.abs(damageOf('Electro Ball') - even * 1.5)).toBeLessThanOrEqual(2);
        });

        it.each([
            // [move, user, a same-type physical reference, its power]
            ['Heavy Slam', 'Bronzong', 'Bullet Punch', 40],
            ['Heat Crash', 'Camerupt', 'Flame Wheel', 60],
        ] as const)("%s reads both weights: 120 power on a target under a fifth the user's weight", (move, user, reference, power) => {
            const light = duel(user, 'Bulbasaur');
            const damage = light.damageOf(move);
            // The rule scales a 40-power hit by 3, so the formula's flat +2 is scaled too: a few percent over.
            const expected = light.damageOf(reference) * (120 / power);
            expect(Math.abs(damage - expected)).toBeLessThanOrEqual(Math.max(3, expected * 0.05));
        });

        it('Gyro Ball hits on the calc scale now, and still doubles at Half Speed', () => {
            const { user, damageOf } = duel('Bronzong', 'Snorlax');
            const normal = damageOf('Gyro Ball');
            expect(normal).toBeGreaterThan(damageOf('Bullet Punch') / 2);
            user.stats.travelSpeed = 0.5;
            expect(Math.abs(damageOf('Gyro Ball') - normal * 2)).toBeLessThanOrEqual(2);
        });
    });
});
