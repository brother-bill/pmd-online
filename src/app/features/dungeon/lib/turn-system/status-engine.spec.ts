import { vi } from 'vitest';
// TurnEngine (the leader-path block at the bottom) reaches the EventBus,
// which wraps a Phaser emitter — stubbed from the ONE shared factory, never
// re-inlined (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import {
    StatusEngine,
    STATUS_META,
    curableByWonderTile,
    dotBeatLands,
    hasStatus,
    mapDexStatus,
    wonderTileCureLists,
} from './status-engine';
import type { DungeonEntity } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import type { TypeName } from '@pkmn/data';
import { logTexts, pushLog } from '../../../../../testing/log-text';
import { entityRef, toLogLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { BALANCE } from '../../../../shared/config/balance.config';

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
        // The two poisons over 20 ticks, against BALANCE: one beat on the
        // first tick, then one every `everyTurns`. The beat ticks are written
        // out here rather than asked of `dotBeatLands`, so the engine's
        // cadence is checked against the rule, not against itself.
        function poisonBeats(rule: { everyTurns: number; firstTurn: number }, ticks: number) {
            const beats: number[] = [];
            for (let t = rule.firstTurn; t <= ticks; t += rule.everyTurns) beats.push(t);
            return beats;
        }

        for (const type of ['poison', 'badPoison'] as const) {
            it(`${type} lands on the next tick, then every ${BALANCE.statusDot[type].everyTurns}, over 20 ticks`, () => {
                const rule = BALANCE.statusDot[type];
                const engine = new StatusEngine(seqRng(0));
                const entity = makeEntity();
                entity.stats.hp = entity.stats.maxHp = 500;
                engine.apply(entity, type);
                const hits: number[] = [];
                let total = 0;
                for (let t = 1; t <= 20; t++) {
                    const { damage } = engine.tick(entity);
                    if (damage > 0) hits.push(t);
                    total += damage;
                }
                const beats = poisonBeats(rule, 20);
                expect(hits).toEqual(beats);
                expect(total).toBe(beats.length * rule.damage);
            });
        }

        it('holds the poisons and burn to the EoS ROM (pret/pmd-sky, pmdsky-debug names)', () => {
            // POISON_DAMAGE / POISON_DAMAGE_COOLDOWN,
            // BAD_POISON_DAMAGE_TABLE (all 6) / BAD_POISON_DAMAGE_COOLDOWN,
            // and BURN_DAMAGE / BURN_DAMAGE_COOLDOWN, each countdown zeroed
            // when the status is laid. Retuning these is leaving EoS parity:
            // say so in balance.config.
            expect(BALANCE.statusDot.poison).toEqual({ damage: 2, everyTurns: 20, firstTurn: 1 });
            expect(BALANCE.statusDot.badPoison).toEqual({ damage: 6, everyTurns: 5, firstTurn: 1 });
            expect(BALANCE.statusDot.burn).toEqual({ damage: 6, everyTurns: 50, firstTurn: 1 });
        });

        it('burn lands on the next tick, then every BALANCE period, over two periods', () => {
            const rule = BALANCE.statusDot.burn;
            const ticks = rule.everyTurns * 2 + 1;
            const engine = new StatusEngine(seqRng(0));
            const entity = makeEntity();
            entity.stats.hp = entity.stats.maxHp = 500;
            engine.apply(entity, 'burn');
            const hits: number[] = [];
            for (let t = 1; t <= ticks; t++) {
                if (engine.tick(entity).damage > 0) hits.push(t);
            }
            expect(hits).toEqual(poisonBeats(rule, ticks));
            expect(hits).toEqual([1, 1 + rule.everyTurns, 1 + 2 * rule.everyTurns]);
        });

        it('bad poison never escalates: every beat deals the same', () => {
            const engine = new StatusEngine(seqRng(0));
            const entity = makeEntity();
            entity.stats.hp = entity.stats.maxHp = 500;
            engine.apply(entity, 'badPoison');
            const dealt = new Set<number>();
            for (let t = 1; t <= 100; t++) {
                const { damage } = engine.tick(entity);
                if (damage > 0) dealt.add(damage);
            }
            expect([...dealt]).toEqual([BALANCE.statusDot.badPoison.damage]);
        });

        it('a cured and re-laid poison starts its count again', () => {
            const engine = new StatusEngine(seqRng(0));
            const entity = makeEntity();
            engine.apply(entity, 'poison');
            engine.tick(entity); // the first beat
            engine.tick(entity);
            entity.statuses = entity.statuses!.filter(s => s.type !== 'poison');
            engine.apply(entity, 'poison');
            expect(engine.tick(entity).damage).toBe(BALANCE.statusDot.poison.damage);
        });

        it('dotBeatLands: no firstTurn waits a whole period', () => {
            const rule = { damage: 1, everyTurns: 3 };
            expect([1, 2, 3, 4, 5, 6].filter(t => dotBeatLands(rule, t))).toEqual([3, 6]);
            const early = { ...rule, firstTurn: 1 };
            expect([1, 2, 3, 4, 5, 6, 7].filter(t => dotBeatLands(early, t))).toEqual([1, 4, 7]);
        });

        it('expires timed statuses and messages the expiry', () => {
            const engine = new StatusEngine(seqRng(0)); // paralysis rolls 4 turns
            const entity = makeEntity();
            const messages: string[] = [];
            engine.apply(entity, 'paralysis', pushLog(messages));
            for (let i = 0; i < 4; i++) engine.tick(entity, pushLog(messages));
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

    /**
     * The Wonder Tile ruleset (doc 07 §5). Both halves are written out in
     * full rather than derived here: the predicate under test is itself
     * derived, so a spec that re-derived it would agree with any bug. A new
     * status lands on one of these two lists on purpose, or this goes red.
     */
    describe('Wonder Tile cure list (doc 07 §5)', () => {
        it('cures exactly the timed afflictions', () => {
            expect(wonderTileCureLists().cured).toEqual([
                'sleep',
                'paralysis',
                'freeze',
                'confusion',
                'yawn',
                'cringe',
                'recharging',
                'petrified',
                'immobilized',
                // Wrap's hold (doc 83 §3.9): timed, and a foe's doing.
                'wrapped',
                'curse',
                'taunt',
                'encore',
                'infatuation',
                // G4c: the two timed ones. Perish Song being curable here is
                // the point of the tile — a countdown to a faint with no
                // other answer on the floor would be a coin flip, not a run.
                'perishSong',
                'disable',
                // G4d: the five timed exotics. Napping is here and it COSTS
                // the sleeper — waking early forfeits the full heal, so a
                // tile is a real decision rather than a free cure, and that
                // is the only place in this table where being cured hurts.
                'napping',
                'nightmare',
                'blinker',
                'terrified',
                'muzzled',
                // The last three, all timed. Sleepless is here even when
                // Uproar put it on your own side: it is not `beneficial`
                // (Worry Seed is its other producer), so a tile reads it as
                // the status problem it is on a foe.
                'whiffer',
                'sleepless',
                'embargo',
                // Dungeon moves 2/2: the four foe states, all timed.
                'paused',
                'healBlock',
                'gastroAcid',
                'destinyBond',
                // The Dropeye Seed's state (#6643): timed, 40-49 turns.
                'dropeye',
                // Throat Chop's (doc 83 §3.11, #7114): timed, 2 turns.
                'throatChop',
                // Glaive Rush's Wide Open (doc 83 §3.11): a price its user
                // pays, timed, so a tile takes it off as it takes a recharge.
                'wideOpen',
                // Smack Down's Grounded (doc 83 §3.11): a foe's doing, timed.
                'grounded',
                // Doc 98's four type changes laid on a target, all timed.
                'soaked',
                'magicPowdered',
                'forestCursed',
                'trickOrTreated',
            ]);
        });

        it('keeps exactly the item-only afflictions and the self-cast boons', () => {
            expect(wonderTileCureLists().kept).toEqual([
                // need an item (Pecha / Rawst / Heal Seed) — the owner's
                // stated exception, plus Leech Seed, which belongs to whoever
                // planted it
                'poison',
                'badPoison',
                'burn',
                // Wrap's user, held by its own move: the price, not a harm
                'wrapping',
                // boons the holder put on ITSELF: a tile that stripped these
                // would be a hazard wearing a boon's sprite
                'protect',
                'reflect',
                'lightScreen',
                'safeguard',
                'mist',
                // untimed and SOURCED: it belongs to whoever planted it
                'leechSeed',
                // G4c. Ingrain is a boon the holder rooted ITSELF for, and
                // Torment is untimed by EoS's own rule ("persists as long as
                // the target remains on the floor"), which puts it on the
                // needs-an-item side with the poisons.
                'ingrain',
                'torment',
                // G4d. Exposed is untimed by EoS's rule, like Torment —
                // being SEEN does not wear off, the Ghost leaves the floor.
                'exposed',
                // Invisible and Magnet Rise are boons off the team's own orb
                // and the user's own move, so they sit with Protect.
                'invisible',
                'magnetRise',
                // The EoS reactive states, cast by the holder on itself.
                'counter',
                'mirrorCoat',
                'metalBurst',
                'shellTrap',
                // Dungeon moves 1/2: every one is cast on the user or its
                // team, so every one is a boon a tile leaves standing.
                'enduring',
                'focusEnergy',
                'aquaRing',
                'wish',
                'setDamage',
                'sureShot',
                'luckyChant',
                'followMe',
                // Doc 83 §3.14's team guards, cast by the user on its team.
                'wideGuard',
                'quickGuard',
                'craftyShield',
                'matBlock',
                // The Slip Seed's state (#6643): a way across water, untimed
                // until the floor ends, and a tile that took it off a walker
                // on water would strand it there.
                'slip',
                // Charged (#6486, part 21): the holder's own stored power,
                // untimed until an Electric move spends it.
                'charged',
                // Doc 98: what the holder's own move did to its types (Double
                // Shock's spent Electric, Roost's folded wings), not a harm.
                'discharged',
                'roosting',
                // The cure berries' guards (doc 07 §6): a tile is a cure, and
                // no cure takes one off.
                'poisonGuard',
                'paralysisGuard',
                'sleepGuard',
                'burnGuard',
                'freezeGuard',
                'lumGuard',
            ]);
        });

        it('every status is on exactly one of the two lists', () => {
            const { cured, kept } = wonderTileCureLists();
            expect([...cured, ...kept].sort()).toEqual(
                (Object.keys(STATUS_META) as StatusType[]).sort(),
            );
            expect(cured.every(curableByWonderTile)).toBe(true);
            expect(kept.some(curableByWonderTile)).toBe(false);
        });

        it('clears the curable half, leaves poison, and announces each cure', () => {
            const engine = new StatusEngine(seqRng(0.99));
            const entity = makeEntity();
            // Applied directly: poison and sleep are both MAJOR, and the
            // engine refuses a second major — the tile still has to deal
            // with an entity that carries both (a trap, then a move).
            entity.statuses = [
                { type: 'poison', turnsLeft: -1 },
                { type: 'sleep', turnsLeft: 4 },
                { type: 'confusion', turnsLeft: 3 },
                { type: 'reflect', turnsLeft: 5 },
            ];
            const messages: string[] = [];
            const cured = engine.clearWonderTileCurable(entity, pushLog(messages));

            expect(cured).toEqual(['sleep', 'confusion']);
            expect(entity.statuses.map(s => s.type)).toEqual(['poison', 'reflect']);
            expect(messages).toEqual(
                logTexts([
                    STATUS_META.sleep.expireMsg('Testmon')!,
                    STATUS_META.confusion.expireMsg('Testmon')!,
                ]),
            );
        });

        it('cures nothing, says nothing and redraws nothing on a clean stepper', () => {
            const engine = new StatusEngine(seqRng(0.99));
            const entity = makeEntity();
            const indicator = vi.fn();
            entity.updateStatusIndicator = indicator;
            entity.statuses = [{ type: 'badPoison', turnsLeft: -1 }];
            const messages: string[] = [];

            expect(engine.clearWonderTileCurable(entity, pushLog(messages))).toEqual([]);
            expect(messages).toEqual([]);
            expect(indicator).not.toHaveBeenCalled();
            expect(entity.statuses.map(s => s.type)).toEqual(['badPoison']);
        });

        it('refreshes the badge row when it did cure something', () => {
            const engine = new StatusEngine(seqRng(0.99));
            const entity = makeEntity();
            const indicator = vi.fn();
            entity.updateStatusIndicator = indicator;
            entity.statuses = [{ type: 'paralysis', turnsLeft: 4 }];

            engine.clearWonderTileCurable(entity);
            expect(indicator).toHaveBeenCalledExactlyOnceWith([]);
        });
    });
});


describe('status refusal feedback', () => {
    const key = 'story.dungeon.status.unaffected';

    function expectRefused(entity: DungeonEntity, status: StatusType): void {
        const rng = vi.fn(() => 0.5);
        const messages: string[] = [];
        const before = JSON.stringify(entity.statuses ?? []);
        const engine = new StatusEngine(rng);
        expect(engine.apply(entity, status, pushLog(messages))).toBe(false);
        expect(messages).toEqual([`${entity.speciesName} is unaffected!`]);
        expect(JSON.stringify(entity.statuses ?? [])).toBe(before);
        expect(rng).not.toHaveBeenCalled();
    }

    for (const status of Object.keys(STATUS_META) as StatusType[]) {
        const meta = STATUS_META[status];
        for (const type of meta.immuneTypes) {
            it(`announces ${type} immunity to ${status} without drawing RNG`, () => {
                expectRefused(makeEntity([type]), status);
            });
        }
        if (meta.bossBlocked) {
            it(`announces boss immunity to ${status} without drawing RNG`, () => {
                expectRefused(makeEntity(['Normal'], true), status);
            });
        }
        it(`announces refusal of an existing ${status}`, () => {
            const entity: DungeonEntity = { ...makeEntity(), speciesName: 'Nidoran-F' };
            entity.statuses = [{ type: status, turnsLeft: 3 }];
            const messages: string[] = [];
            const rng = vi.fn(() => 0.5);
            const source = { ...makeEntity(), speciesName: 'Nidoran-M' };
            expect(new StatusEngine(rng).apply(entity, status, pushLog(messages), source))
                .toBe(false);
            expect(messages).toEqual(['Nidoran-F is unaffected!']);
            expect(entity.statuses).toEqual([{ type: status, turnsLeft: 3 }]);
            expect(rng).not.toHaveBeenCalled();
        });
    }

    it('announces held-item, ability, IQ, Safeguard and major-status blocks', () => {
        const held = makeEntity();
        held.heldItem = 'sleepless';
        expectRefused(held, 'sleep');
        const ability = makeEntity();
        ability.stats.ability = 'Insomnia';
        expectRefused(ability, 'sleep');
        const iq = makeEntity();
        iq.stats.iq = 160;
        iq.stats.iqGroup = 'A';
        expectRefused(iq, 'sleep');
        const guarded = makeEntity();
        guarded.statuses = [{ type: 'safeguard', turnsLeft: 3 }];
        expectRefused(guarded, 'sleep');
        const poisoned = makeEntity();
        poisoned.statuses = [{ type: 'poison', turnsLeft: -1 }];
        expectRefused(poisoned, 'sleep');
    });

    it('announces missing-source and incompatible-gender refusals', () => {
        expectRefused(makeEntity(), 'leechSeed');
        expectRefused(makeEntity(), 'infatuation');
    });

    it('names the target through the key, not through a spliced-in sentence', () => {
        // The refusal is `{ key, params }` all the way to the HUD (doc 30
        // §1.7) — the engine never resolves it, so the name has to ride the
        // params or it is lost the moment the language changes.
        const target = makeEntity(['Fire']);
        const logged: LogLine[] = [];
        new StatusEngine().apply(target, 'burn', line => logged.push(toLogLine(line)));
        expect(logged).toEqual([{ key, params: { name: entityRef('foe', 'Testmon') } }]);
        expect(logTexts(logged)).toEqual(['Testmon is unaffected!']);
    });
});

/**
 * The leader's own path (was `e2e/tests/status.spec.ts` + the apply half of
 * `status-badges.spec.ts`): a status landing through `TurnEngine.
 * applyStatusToEntity` — the call `__pmdTestApi.applyStatusToPlayer`, a
 * Sleep Seed and a Spore all make — logs the StatusEngine's line and hands
 * the HUD a snapshot that carries it. What the HUD then DRAWS from that
 * snapshot is `dungeon-status-panel.component.spec.ts`.
 */
describe('a status landing on the leader through the engine (doc 07)', () => {
    function leaderEngine() {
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
            position: { x: 1, y: 1 },
            direction: 'right' as const,
            stats: createEntityStats('Charmander', 5),
            moves: ['Scratch'],
            isPlayer: true,
            isAlly: false,
            statuses: [] as { type: string; turnsLeft: number }[],
        };
        const engine = new TurnEngine(
            store as never,
            new EntityGrid(),
            { getTileAt: () => ({ type: 2 }) } as never,
            leader as never,
            {} as never,
        );
        /** The leader as the HUD was last told about it. */
        const hudLeader = () =>
            (store.syncEntities.mock.lastCall?.[0] as { isPlayer: boolean; statuses: { type: string }[] }[])
                ?.find(entity => entity.isPlayer);
        return { engine, leader: leader as unknown as DungeonEntity, messages, hudLeader };
    }

    it('poison sticks, says so in the log, and reaches the HUD snapshot', () => {
        const { engine, leader, messages, hudLeader } = leaderEngine();

        expect(engine.applyStatusToEntity(leader, 'poison')).toBe(true);

        expect(hasStatus(leader, 'poison')).toBe(true);
        expect(messages).toContain('Charmander was poisoned!');
        expect(hudLeader()?.statuses.map(status => status.type)).toEqual(['poison']);
    });

    it('a second major status is refused while poison holds (PMD rule)', () => {
        const { engine, leader, hudLeader } = leaderEngine();
        engine.applyStatusToEntity(leader, 'poison');

        expect(engine.applyStatusToEntity(leader, 'burn')).toBe(false);
        expect(hasStatus(leader, 'burn')).toBe(false);
        expect(hudLeader()?.statuses.map(status => status.type)).toEqual(['poison']);
    });

    it('sleep sticks on an unafflicted leader and reaches the HUD snapshot', () => {
        const { engine, leader, hudLeader } = leaderEngine();

        expect(engine.applyStatusToEntity(leader, 'sleep')).toBe(true);
        expect(hudLeader()?.statuses.map(status => status.type)).toEqual(['sleep']);
    });
});
