import { StatusEngine, hasStatus, mapDexStatus } from './status-engine';
import type { DungeonEntity } from './entity-types';
import type { TypeName } from '@pkmn/data';

function makeEntity(types: TypeName[] = ['Normal'], isBoss = false): DungeonEntity {
    return {
        id: 'e1',
        speciesName: 'Testmon',
        pokemonId: '0000',
        position: { x: 0, y: 0 },
        direction: 'down',
        stats: {
            hp: 30,
            maxHp: 30,
            atk: 10,
            def: 10,
            spAtk: 10,
            spDef: 10,
            speed: 10,
            level: 5,
            types,
            statStages: {
                atk: 10,
                def: 10,
                spAtk: 10,
                spDef: 10,
                speed: 10,
                accuracy: 10,
                evasion: 10,
            },
            travelSpeed: 1,
        },
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        isBoss,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** rng that returns a fixed sequence, then repeats the last value. */
function seqRng(...values: number[]): () => number {
    let i = 0;
    return () => values[Math.min(i++, values.length - 1)];
}

describe('StatusEngine', () => {
    describe('immunity matrix', () => {
        it.each([
            ['Electric', 'paralysis'],
            ['Fire', 'burn'],
            ['Ice', 'freeze'],
            ['Poison', 'poison'],
            ['Steel', 'badPoison'],
        ] as const)('%s types cannot get %s', (type, status) => {
            const engine = new StatusEngine(seqRng(0));
            const entity = makeEntity([type]);
            expect(engine.apply(entity, status)).toBe(false);
            expect(hasStatus(entity, status)).toBe(false);
        });

        it('bosses block petrify; sleep/freeze land capped at 1 turn (doc 03 §1)', () => {
            const engine = new StatusEngine(seqRng(0.99));
            const boss = makeEntity(['Normal'], true);
            expect(engine.apply(boss, 'petrified')).toBe(false);
            // Max roll (6 turns) still caps to 1 on a boss
            expect(engine.apply(boss, 'sleep')).toBe(true);
            expect(boss.statuses?.find(s => s.type === 'sleep')?.turnsLeft).toBe(1);
            expect(engine.apply(boss, 'yawn')).toBe(true);
            expect(boss.statuses?.find(s => s.type === 'yawn')?.turnsLeft).toBe(2);
        });

        it('bosses take other timed statuses at halved duration', () => {
            const engine = new StatusEngine(seqRng(0.99));
            const boss = makeEntity(['Normal'], true);
            // Paralysis max roll = 7 → ceil(7/2) = 4 on a boss
            expect(engine.apply(boss, 'paralysis')).toBe(true);
            expect(boss.statuses?.find(s => s.type === 'paralysis')?.turnsLeft).toBe(4);
            // Untimed statuses are unchanged
            const boss2 = makeEntity(['Normal'], true);
            expect(engine.apply(boss2, 'burn')).toBe(true);
            expect(boss2.statuses?.find(s => s.type === 'burn')?.turnsLeft).toBe(-1);
        });

        it('allows only one major status at a time, volatiles stack', () => {
            const engine = new StatusEngine(seqRng(0));
            const entity = makeEntity();
            expect(engine.apply(entity, 'poison')).toBe(true);
            expect(engine.apply(entity, 'burn')).toBe(false);
            expect(engine.apply(entity, 'confusion')).toBe(true);
            expect(engine.apply(entity, 'cringe')).toBe(true);
        });

        it('rejects duplicate applications', () => {
            const engine = new StatusEngine(seqRng(0));
            const entity = makeEntity();
            expect(engine.apply(entity, 'confusion')).toBe(true);
            expect(engine.apply(entity, 'confusion')).toBe(false);
        });
    });

    describe('duration rolls', () => {
        it('rolls min duration at rng=0 and max at rng≈1 (sleep 3–6)', () => {
            const low = makeEntity();
            new StatusEngine(seqRng(0)).apply(low, 'sleep');
            expect(low.statuses![0].turnsLeft).toBe(3);

            const high = makeEntity();
            new StatusEngine(seqRng(0.999)).apply(high, 'sleep');
            expect(high.statuses![0].turnsLeft).toBe(6);
        });

        it('poison is indefinite (-1) until cured', () => {
            const entity = makeEntity();
            new StatusEngine(seqRng(0)).apply(entity, 'poison');
            expect(entity.statuses![0].turnsLeft).toBe(-1);
        });
    });

    describe('tick math', () => {
        it('poison deals 1 damage every 2 ticks', () => {
            const engine = new StatusEngine(seqRng(0));
            const entity = makeEntity();
            engine.apply(entity, 'poison');
            expect(engine.tick(entity).damage).toBe(0);
            expect(engine.tick(entity).damage).toBe(1);
            expect(engine.tick(entity).damage).toBe(0);
            expect(engine.tick(entity).damage).toBe(1);
        });

        it('bad poison deals 2 damage every 2 ticks', () => {
            const engine = new StatusEngine(seqRng(0));
            const entity = makeEntity();
            engine.apply(entity, 'badPoison');
            expect(engine.tick(entity).damage).toBe(0);
            expect(engine.tick(entity).damage).toBe(2);
        });

        it('burn deals 2 damage every 3 ticks', () => {
            const engine = new StatusEngine(seqRng(0));
            const entity = makeEntity();
            engine.apply(entity, 'burn');
            expect(engine.tick(entity).damage).toBe(0);
            expect(engine.tick(entity).damage).toBe(0);
            expect(engine.tick(entity).damage).toBe(2);
        });

        it('expires timed statuses and messages the expiry', () => {
            const engine = new StatusEngine(seqRng(0)); // paralysis rolls 4 turns
            const entity = makeEntity();
            const messages: string[] = [];
            engine.apply(entity, 'paralysis', m => messages.push(m));
            for (let i = 0; i < 4; i++) engine.tick(entity, m => messages.push(m));
            expect(hasStatus(entity, 'paralysis')).toBe(false);
            expect(messages.some(m => m.includes('paralysis wore off'))).toBe(true);
        });

        it('yawn converts into sleep when it expires', () => {
            const engine = new StatusEngine(seqRng(0));
            const entity = makeEntity();
            engine.apply(entity, 'yawn');
            engine.tick(entity);
            engine.tick(entity);
            engine.tick(entity);
            expect(hasStatus(entity, 'yawn')).toBe(false);
            expect(hasStatus(entity, 'sleep')).toBe(true);
        });
    });

    describe('canAct', () => {
        it('sleep, freeze and petrify skip the turn', () => {
            for (const status of ['sleep', 'freeze', 'petrified'] as const) {
                const engine = new StatusEngine(seqRng(0));
                const entity = makeEntity();
                engine.apply(entity, status);
                expect(engine.canAct(entity)).toBe(false);
            }
        });

        it('cringe skips exactly one turn and is consumed', () => {
            const engine = new StatusEngine(seqRng(0));
            const entity = makeEntity();
            engine.apply(entity, 'cringe');
            expect(engine.canAct(entity)).toBe(false);
            expect(hasStatus(entity, 'cringe')).toBe(false);
            expect(engine.canAct(entity)).toBe(true);
        });

        it('paralysis skips 50% of turns by rng', () => {
            const entity = makeEntity();
            new StatusEngine(seqRng(0)).apply(entity, 'paralysis');

            const skips = new StatusEngine(seqRng(0.4));
            expect(skips.canAct(entity)).toBe(false);

            const acts = new StatusEngine(seqRng(0.6));
            expect(acts.canAct(entity)).toBe(true);
        });
    });

    describe('onDamaged', () => {
        it('wakes sleepers on a favorable roll only', () => {
            const wake = makeEntity();
            new StatusEngine(seqRng(0)).apply(wake, 'sleep');
            new StatusEngine(seqRng(0.4)).onDamaged(wake);
            expect(hasStatus(wake, 'sleep')).toBe(false);

            const stay = makeEntity();
            new StatusEngine(seqRng(0)).apply(stay, 'sleep');
            new StatusEngine(seqRng(0.6)).onDamaged(stay);
            expect(hasStatus(stay, 'sleep')).toBe(true);
        });

        it('thaws freeze only when hit by a Fire move', () => {
            const engine = new StatusEngine(seqRng(0.99));
            const entity = makeEntity();
            engine.apply(entity, 'freeze');
            engine.onDamaged(entity, undefined, 'Water');
            expect(hasStatus(entity, 'freeze')).toBe(true);
            engine.onDamaged(entity, undefined, 'Fire');
            expect(hasStatus(entity, 'freeze')).toBe(false);
        });

        it('breaks petrification on any hit', () => {
            const engine = new StatusEngine(seqRng(0.99));
            const entity = makeEntity();
            engine.apply(entity, 'petrified');
            engine.onDamaged(entity);
            expect(hasStatus(entity, 'petrified')).toBe(false);
        });
    });

    it('clearAll wipes everything (floor transition rule)', () => {
        const engine = new StatusEngine(seqRng(0));
        const entity = makeEntity();
        engine.apply(entity, 'poison');
        engine.apply(entity, 'confusion');
        engine.clearAll(entity);
        expect(entity.statuses).toEqual([]);
    });

    it('maps dex status ids to PMD statuses', () => {
        expect(mapDexStatus('slp')).toBe('sleep');
        expect(mapDexStatus('tox')).toBe('badPoison');
        expect(mapDexStatus('flinch')).toBe('cringe');
        expect(mapDexStatus('unknown-id')).toBeNull();
    });

    it('Shed Skin ability: end-of-turn roll clears all statuses (owner-local)', () => {
        const shed = makeEntity();
        shed.stats.ability = 'Shed Skin';
        // apply two statuses through the engine
        const applyEngine = new StatusEngine(seqRng(0));
        applyEngine.apply(shed, 'poison');
        applyEngine.apply(shed, 'paralysis');
        expect(hasStatus(shed, 'poison')).toBe(true);

        // roll < 0.5 → Shed Skin cures everything this tick
        new StatusEngine(seqRng(0.4)).tick(shed);
        expect(shed.statuses?.length ?? 0).toBe(0);

        // re-apply, then roll ≥ 0.5 → no cure
        applyEngine.apply(shed, 'burn');
        new StatusEngine(seqRng(0.9)).tick(shed);
        expect(hasStatus(shed, 'burn')).toBe(true);
    });
});
