import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the package comes from the one
// shared factory (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { mulberry32 } from '@singularity/pmd-contracts';
import { calculatePMDDamage, PMD_VARIABLE_DAMAGE, getPMDMove } from '../../../../shared/lib/pokemon-data';
import type { Direction8 } from '../../../../shared/types/grid';
import { DIR_ORDER, DIRECTION_OFFSETS, chebyshev } from '../../../../shared/lib/grid/grid-util';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { CombatResolver, type CombatResult } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { toLogLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import { RangeResolver } from './range-resolver';
import { StatusEngine, hasStatus } from './status-engine';
import { printedParam } from '../../../../../testing/log-text';

/**
 * An area move resolves its targets one at a time (doc 07 §3.5, #3268):
 * nearest first, ties clockwise from the attacker's facing, and each target
 * is a unit — its announce line, then its hit and every proc the hit sets
 * off — before the next one is touched. A user knocked out by what it hit
 * stops there; a status it caught does not stop it.
 */

const ORIGIN: GridPosition = { x: 7, y: 7 };

function makeEntity(id: string, speciesName: string, position: GridPosition, isPlayer = false): DungeonEntity {
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { ...position },
        direction: 'up',
        stats: createEntityStats(speciesName, 20),
        moves: ['Tackle'],
        isPlayer,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function foe(id: string, at: GridPosition, ability?: string, hp = 400): DungeonEntity {
    const e = makeEntity(id, 'Rattata', at);
    if (ability) e.stats.ability = ability;
    e.stats.hp = e.stats.maxHp = hp;
    return e;
}

function world(entities: DungeonEntity[]) {
    const log: LogLine[] = [];
    const statusEngine = new StatusEngine(() => 0.05);
    const begun: { index: number; id: string }[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y && e.stats.hp > 0),
        canMoveTo: () => true,
        isWalkable: pos => pos.x >= 0 && pos.y >= 0 && pos.x < 15 && pos.y < 15,
        getRoomIndex: () => 0,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: (key, params) => void log.push(toLogLine(key, params)),
        removeEntity: () => undefined,
        getAllAllies: () => [],
        getAllEnemies: () => entities.filter(e => !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        applyStatusToEntity: (target, status, source) =>
            statusEngine.apply(target, status, () => undefined, source),
        beginTargetHit: (index, target) => void begun.push({ index, id: target.id }),
    };
    return { context, log, begun };
}

/**
 * The order, worked out a second way: the clockwise angle (screen y points
 * down) from the facing, within each Chebyshev ring.
 */
function expectedOrder(origin: GridPosition, facing: Direction8, tiles: GridPosition[]): GridPosition[] {
    const angle = (dx: number, dy: number) => {
        const a = Math.atan2(dx, -dy);
        return a < 0 ? a + 2 * Math.PI : a;
    };
    const face = DIRECTION_OFFSETS[facing];
    const faceAngle = angle(face.x, face.y);
    const full = 2 * Math.PI;
    const turn = (p: GridPosition) => {
        const rel = (angle(p.x - origin.x, p.y - origin.y) - faceAngle + full) % full;
        // Float noise must not put the faced tile itself last (2π - ε).
        return full - rel < 1e-9 ? 0 : rel;
    };
    return [...tiles].sort((a, b) => chebyshev(origin, a) - chebyshev(origin, b) || turn(a) - turn(b));
}

/** A body on every tile `tiles`, the attacker facing `facing`; the ids, in hit order. */
function orderFor(moveName: string, facing: Direction8, tiles: GridPosition[]): string[] {
    const attacker = makeEntity('hero', 'Machop', ORIGIN, true);
    attacker.direction = facing;
    // Shuffled, so the answer cannot be the order the bodies were listed in.
    const rng = mulberry32(DIR_ORDER.indexOf(facing) + 11);
    const foes = tiles.map(t => foe(`${t.x},${t.y}`, t));
    for (let i = foes.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [foes[i], foes[j]] = [foes[j]!, foes[i]!];
    }
    const { context } = world([attacker, ...foes]);
    return RangeResolver.findTargetsInRange(attacker, moveName, context).map(t => t.id);
}

const ids = (tiles: GridPosition[]) => tiles.map(t => `${t.x},${t.y}`);

function ring(radius: number): GridPosition[] {
    const out: GridPosition[] = [];
    for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
            if (dx === 0 && dy === 0) continue;
            out.push({ x: ORIGIN.x + dx, y: ORIGIN.y + dy });
        }
    }
    return out;
}

describe('area moves: the order targets are hit in', () => {
    it('the moves this spec leans on have the ranges it assumes', () => {
        expect(getPMDMove('Bulldoze').range).toBe('around-1');
        expect(getPMDMove('Brutal Swing').range).toBe('around-2');
        expect(getPMDMove('Rock Slide').range).toBe('room');
        expect(getPMDMove('Fusion Bolt').range).toBe('front-area');
        expect(getPMDMove('Magnitude').range).toBe('room');
    });

    for (const facing of DIR_ORDER) {
        it(`around-1 facing ${facing}: the faced tile, then clockwise round the ring`, () => {
            const tiles = ring(1);
            const order = orderFor('Bulldoze', facing, tiles);
            expect(order).toEqual(ids(expectedOrder(ORIGIN, facing, tiles)));
            // Spelled out once per facing: the eight directions from the facing.
            const start = DIR_ORDER.indexOf(facing);
            expect(order).toEqual(
                DIR_ORDER.map((_, i) => DIR_ORDER[(start + i) % 8]!).map(d => {
                    const o = DIRECTION_OFFSETS[d];
                    return `${ORIGIN.x + o.x},${ORIGIN.y + o.y}`;
                }),
            );
        });

        it(`around-2 facing ${facing}: the near ring, then the far ring from its faced tile`, () => {
            const tiles = ring(2);
            const order = orderFor('Brutal Swing', facing, tiles);
            expect(order).toHaveLength(24);
            expect(order).toEqual(ids(expectedOrder(ORIGIN, facing, tiles)));
            const face = DIRECTION_OFFSETS[facing];
            expect(order[8]).toBe(`${ORIGIN.x + 2 * face.x},${ORIGIN.y + 2 * face.y}`);
        });

        it(`room facing ${facing}: nearest first, ties clockwise from the facing`, () => {
            const tiles: GridPosition[] = [
                { x: ORIGIN.x + 3, y: ORIGIN.y - 1 },
                { x: ORIGIN.x - 4, y: ORIGIN.y + 4 },
                { x: ORIGIN.x, y: ORIGIN.y + 3 },
                { x: ORIGIN.x - 1, y: ORIGIN.y - 1 },
                { x: ORIGIN.x + 1, y: ORIGIN.y },
                { x: ORIGIN.x - 3, y: ORIGIN.y },
                { x: ORIGIN.x + 2, y: ORIGIN.y + 2 },
                { x: ORIGIN.x, y: ORIGIN.y - 3 },
            ];
            expect(orderFor('Rock Slide', facing, tiles)).toEqual(ids(expectedOrder(ORIGIN, facing, tiles)));
        });

        it(`front-area facing ${facing}: the front row first, centre then the clockwise flank`, () => {
            // Every tile within two: the cone picks its six, in order.
            const order = orderFor('Fusion Bolt', facing, ring(2));
            const i = DIR_ORDER.indexOf(facing);
            const cone = [0, 1, 7].map(k => DIRECTION_OFFSETS[DIR_ORDER[(i + k) % 8]!]);
            const expected = [1, 2].flatMap(d => cone.map(o => `${ORIGIN.x + o.x * d},${ORIGIN.y + o.y * d}`));
            expect(order).toEqual(expected);
        });
    }

    it('a line range still stops at the first body', () => {
        expect(orderFor('Tackle', 'right', [{ x: ORIGIN.x + 1, y: ORIGIN.y }, { x: ORIGIN.x + 2, y: ORIGIN.y }])).toEqual([
            `${ORIGIN.x + 1},${ORIGIN.y}`,
        ]);
    });
});

describe('area moves: one target at a time', () => {
    afterEach(() => resetGameplayRng());

    const up = { x: ORIGIN.x, y: ORIGIN.y - 1 };
    const upRight = { x: ORIGIN.x + 1, y: ORIGIN.y - 1 };
    const right = { x: ORIGIN.x + 1, y: ORIGIN.y };

    function bulldoze(first?: string, attackerHp?: number) {
        // 0.05: every hit lands and crits alike, every 12% proc fires.
        setGameplayRng(() => 0.05);
        const hero = makeEntity('hero', 'Machop', ORIGIN, true);
        // Not Guts, which would turn the burn into a boost.
        hero.stats.ability = 'Steadfast';
        if (attackerHp !== undefined) hero.stats.hp = attackerHp;
        const a = foe('a', up, first);
        const b = foe('b', upRight);
        const w = world([hero, a, b]);
        const results = CombatResolver.resolve(hero, { type: 'attack', moveName: 'Bulldoze' }, w.context);
        return { hero, a, b, results, ...w };
    }

    it('Flame Body burning the attacker on target 1 weakens its physical hit on target 2', () => {
        const plain = bulldoze();
        const burnt = bulldoze('Flame Body');
        expect(hasStatus(plain.hero, 'burn')).toBe(false);
        expect(hasStatus(burnt.hero, 'burn')).toBe(true);
        // Target 1 was hit before the burn landed: the same damage both ways.
        expect(burnt.results[0]!.damage).toBe(plain.results[0]!.damage);
        // Target 2 is hit by a burnt attacker.
        expect(burnt.results[1]!.damage).toBeLessThan(plain.results[1]!.damage);
        expect(burnt.results[1]!.damage).toBeLessThanOrEqual(Math.ceil(plain.results[1]!.damage * 0.75));
    });

    it('Static paralysing the attacker does not stop the move', () => {
        const { hero, b, results } = bulldoze('Static');
        expect(hasStatus(hero, 'paralysis')).toBe(true);
        expect(results.map(r => r.targetId)).toEqual(['a', 'b']);
        expect(results[1]!.hit).toBe(true);
        expect(b.stats.hp).toBeLessThan(b.stats.maxHp);
    });

    it('Rough Skin knocking the attacker out after target 1 leaves target 2 untouched', () => {
        const { hero, b, results, log, begun } = bulldoze('Rough Skin', 1);
        expect(hero.stats.hp).toBe(0);
        expect(results.map(r => r.targetId)).toEqual(['a']);
        expect(b.stats.hp).toBe(b.stats.maxHp);
        expect(begun).toEqual([{ index: 0, id: 'a' }]);
        expect(log.some(l => printedParam(l.params?.['target']) === 'Rattata' && l.key.startsWith('dungeon.log.combat.used-move-on'))).toBe(true);
        expect(log.filter(l => l.key.startsWith('dungeon.log.combat.used-move-on'))).toHaveLength(1);
    });

    it('the log alternates each target’s announce and outcome, and numbers the hits', () => {
        setGameplayRng(() => 0.5);
        const hero = makeEntity('hero', 'Machop', ORIGIN, true);
        const bodies = [foe('a', up), foe('b', upRight), foe('c', right)];
        const { context, log, begun } = world([hero, ...bodies]);
        const results = CombatResolver.resolve(hero, { type: 'attack', moveName: 'Bulldoze' }, context);
        expect(results.map(r => [r.targetId, r.hitIndex])).toEqual([['a', 0], ['b', 1], ['c', 2]]);
        expect(begun.map(b => b.id)).toEqual(['a', 'b', 'c']);

        // Announce, then that target's damage line, before the next announce.
        const shape = log
            .filter(l => l.key === 'dungeon.log.combat.used-move-on' || l.key === 'dungeon.log.combat.took-damage')
            .map(l => (l.key === 'dungeon.log.combat.used-move-on' ? 'announce' : 'damage'));
        expect(shape).toEqual(['announce', 'damage', 'announce', 'damage', 'announce', 'damage']);
    });

    it('Self-Destruct hits every target, then catches its user last (EoS: half a teammate’s HP)', () => {
        setGameplayRng(() => 0.5);
        const hero = makeEntity('hero', 'Geodude', ORIGIN, true);
        const bodies = [foe('a', up), foe('b', right)];
        const { context } = world([hero, ...bodies]);
        const before = hero.stats.hp;
        const results = CombatResolver.resolve(hero, { type: 'attack', moveName: 'Self-Destruct' }, context);
        expect(results.map(r => r.targetId)).toEqual(['a', 'b']);
        expect(results.every(r => r.hit && r.damage > 0)).toBe(true);
        expect(hero.stats.hp).toBe(before - Math.floor(before / 2));
    });

    it('Magnitude rolls once for all its targets', () => {
        // A live stream: a level rolled per target would differ between them.
        setGameplayRng(mulberry32(31));
        const hero = makeEntity('hero', 'Geodude', ORIGIN, true);
        const bodies = [foe('a', up), foe('b', right), foe('c', { x: ORIGIN.x - 2, y: ORIGIN.y }), foe('d', { x: ORIGIN.x, y: ORIGIN.y + 3 })];
        const { context, log } = world([hero, ...bodies]);
        const results: CombatResult[] = CombatResolver.resolve(hero, { type: 'attack', moveName: 'Magnitude' }, context);

        const levels = log.filter(l => l.key === 'dungeon.log.combat.magnitude');
        expect(levels).toHaveLength(1);
        const level = levels[0]!.params!['level'] as number;
        expect(PMD_VARIABLE_DAMAGE.magnitude.some(r => r.level === level)).toBe(true);
        // The level is news once, after the first target's announce.
        const firstAnnounce = log.findIndex(l => l.key.startsWith('dungeon.log.combat.used-move-on'));
        expect(log.indexOf(levels[0]!)).toBe(firstAnnounce + 1);

        const [expected] = calculatePMDDamage('Geodude', 'Rattata', 'Magnitude', {
            magnitudeLevel: level,
            attackerLevel: 20,
            defenderLevel: 20,
        }).damage;
        const landed = results.filter(r => r.hit);
        expect(landed.length).toBeGreaterThan(1);
        for (const r of landed) expect(r.damage).toBe(expected);
    });
});
