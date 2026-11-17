import { vi, describe, expect, it } from 'vitest';
// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { CombatResolver } from './combat-resolver';
import { setGameplayRng, resetGameplayRng } from '../../../../shared/lib/util/rng';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';

function makeEntity(over: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>): DungeonEntity {
    return {
        pokemonId: '0000', position: { x: 1, y: 1 }, direction: 'right',
        stats: createEntityStats(over.speciesName, 5), moves: ['Tackle'],
        isPlayer: false, isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(), destroy: () => undefined, ...over,
    };
}
function ctx(entities: DungeonEntity[]): TurnEngineContext {
    return {
        getEntityAt: (pos: { x: number; y: number }) => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true, isWalkable: () => true,
        getTurnNumber: () => 1, getPhase: () => 'enemy',
        addMessage: () => undefined,
    } as unknown as TurnEngineContext;
}

const BASIC = { type: 'attack' as const, direction: 'right' as const };
const TACKLE = { ...BASIC, moveName: 'Tackle' };

/** One resolved regular attack of `attacker` into `defender`, fixed roll. */
function hit(
    attacker: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    defender: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    action: { type: 'attack'; direction: 'right'; moveName?: string } = BASIC,
): number {
    setGameplayRng(() => 0.5);
    try {
        const a = makeEntity({ isPlayer: true, ...attacker });
        const d = makeEntity({ position: { x: 2, y: 1 }, ...defender });
        return CombatResolver.resolve(a, action, ctx([a, d]))[0]?.damage ?? -1;
    } finally {
        resetGameplayRng();
    }
}

describe('regular attack (no moveName) parity', () => {
    it('basic attack equals cast Tackle even when moves[0] is stronger', () => {
        // Shinx is Electric into a Poison/Flying Zubat: no STAB either way and
        // Normal is neutral on both defending types, so typeless and Normal
        // agree here — this stays a pure "doesn't borrow moves[0]" guard.
        const results = {
            basic: hit(
                { id: 'p', speciesName: 'Shinx', moves: ['Spark', 'Tackle'] },
                { id: 'e', speciesName: 'Zubat' },
            ),
            move: hit(
                { id: 'p', speciesName: 'Shinx', moves: ['Spark', 'Tackle'] },
                { id: 'e', speciesName: 'Zubat' },
                TACKLE,
            ),
        };
        expect(results.basic).toBe(results.move);
    });
});

describe('regular attack is typeless', () => {
    it('connects with a Ghost that is flatly immune to cast Tackle', () => {
        // PMD lists Normal>Ghost as a TRUE immunity (0x, not the usual 0.5x),
        // so a Normal-typed regular attack would leave the player unable to
        // touch a Gengar with the one action that never runs out of PP.
        const basic = hit(
            { id: 'p', speciesName: 'Rattata' },
            { id: 'e', speciesName: 'Gengar' },
        );
        const tackle = hit(
            { id: 'p', speciesName: 'Rattata' },
            { id: 'e', speciesName: 'Gengar' },
            TACKLE,
        );
        expect(tackle).toBe(0);
        expect(basic).toBeGreaterThan(0);
    });

    it('grants no STAB to a Normal-type attacker', () => {
        // Level 50: at level 5 the STAB gap is real but rounds away.
        const snorlax = {
            id: 'p',
            speciesName: 'Snorlax',
            stats: createEntityStats('Snorlax', 50),
        };
        const rattata = {
            id: 'e',
            speciesName: 'Rattata',
            stats: createEntityStats('Rattata', 50),
        };
        expect(hit(snorlax, rattata)).toBeLessThan(hit(snorlax, rattata, TACKLE));
    });
});

describe('regular attack feeds the defeat pipeline (XP)', () => {
    it('reports targetDefeated + targetId on a lethal swing', () => {
        // This is the contract handleDefeatedEntities → defeatEntity →
        // awardExperience consumes. The retired applyBasicAttack produced no
        // CombatResult at all and called removeEntity itself, so a spacebar
        // kill bypassed the whole pipeline — no XP, and no wild-recruit roll
        // either. Anything lethal through the resolver now reports both.
        setGameplayRng(() => 0.5);
        try {
            const machamp = makeEntity({
                id: 'p',
                speciesName: 'Machamp',
                isPlayer: true,
                stats: createEntityStats('Machamp', 60),
            });
            const rattata = makeEntity({
                id: 'e',
                speciesName: 'Rattata',
                position: { x: 2, y: 1 },
                stats: { ...createEntityStats('Rattata', 5), hp: 1 },
            });
            const [result] = CombatResolver.resolve(machamp, BASIC, ctx([machamp, rattata]));

            expect(result.targetDefeated).toBe(true);
            expect(result.targetId).toBe('e');
        } finally {
            resetGameplayRng();
        }
    });
});

describe('regular attack runs the real damage formula', () => {
    it('reads the defender defenses', () => {
        // The retired formula was base + (ATK - DEF): linear in the raw stat
        // gap and blind to everything else. A real roll separates a paper
        // defender from a steel wall by far more than the flat difference.
        const soft = hit({ id: 'p', speciesName: 'Machop' }, { id: 'e', speciesName: 'Chansey' });
        const armored = hit({ id: 'p', speciesName: 'Machop' }, { id: 'e', speciesName: 'Steelix' });
        expect(armored).toBeLessThan(soft);
    });

    it('falls off with level instead of running away like ATK - DEF did', () => {
        // The reported bug, stated as a property. The retired 5 + (ATK - DEF)
        // read an unbounded raw-stat gap, so the FREE swing grew faster than
        // the moves it was meant to be a fallback for and eventually beat
        // them. Through the real formula both sides scale together, so the
        // swing's SHARE of a real move must not grow with level.
        const share = (level: number) => {
            const attacker = {
                id: 'p',
                speciesName: 'Machamp',
                stats: createEntityStats('Machamp', level),
            };
            const defender = {
                id: 'e',
                speciesName: 'Machoke',
                stats: createEntityStats('Machoke', level),
                position: { x: 2, y: 1 },
            };
            const basic = hit(attacker, defender);
            const realMove = hit(attacker, defender, { ...BASIC, moveName: 'Brick Break' });
            return { ratio: basic / realMove };
        };

        const low = share(20);
        const high = share(80);

        // The swing is always a fallback, never a replacement for the moveset,
        // and its share stays flat across 60 levels instead of climbing. (The
        // retired formula's runaway was matchup-dependent — it ballooned
        // wherever ATK outgrew the target's DEF — so the guard here is on the
        // new behavior being level-stable, not on reproducing the old curve.)
        expect(low.ratio).toBeLessThan(0.5);
        expect(high.ratio).toBeLessThan(0.5);
        expect(high.ratio / low.ratio).toBeLessThan(1.2);
    });
});
