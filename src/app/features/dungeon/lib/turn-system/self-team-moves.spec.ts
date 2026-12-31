import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import {
    StatusEngine,
    STATUS_META,
    drawsAttacks,
    hasStatus,
    mapDexStatus,
    wishRegenPerTurn,
} from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { DecoyEntity } from './decoy-entity';
import { replicatedHitsFromResults } from './replicated-hits';
import { ACUPRESSURE_STAGES, MOVE_BOOSTS } from './move-support';
import { resolvePartyStrike } from './party-strike-resolver';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { parseCombatSheet } from '../../../multiplayer/lib/parse';
import { FLOOR_SEED, SHEET, partyStrikeWorld } from '../../../../../testing/party-strike.harness';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { WeatherType } from './dungeon-turn.store';
import type { StatusType } from '../../../../shared/types/status';
import { pushLog } from '../../../../../testing/log-text';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { specRooms } from '../../../../../testing/spec-rooms';

/**
 * Dungeon moves 1/2: the withheld status moves whose target is the user or
 * its team, one block per shared mechanic (move-support.ts's tables). Every
 * number is the BALANCE knob or the table row it comes from, and every roll
 * is pinned, so each assertion is about the RULE.
 */

/** Pinned roll for the StatusEngine's duration draws. */
const PINNED_RANDOM = 0.5;

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    level = 20,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, level),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

interface Board {
    context: TurnEngineContext;
    messages: string[];
    statusEngine: StatusEngine;
    warped: DungeonEntity[];
    belly: { value: number | null };
    weather: { value: WeatherType | null };
}

/**
 * One room (index 1) with a REAL StatusEngine behind every status hook, and
 * a team Belly (`belly.value`, null = the caster carries none).
 */
function makeBoard(entities: DungeonEntity[]): Board {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    const warped: DungeonEntity[] = [];
    const belly = { value: 100 as number | null };
    const weather = { value: null as WeatherType | null };
    const context: TurnEngineContext = {
        // The rows these specs pin weigh moves in the tuned picker (a boss's);
        // a wild Pokémon only asks them whether a drawn move is worth it
        // (`EnemyAI.eosMoveDraw`, wild-move-draw.spec.ts).
        enemyMovePicker: 'tuned',
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: specRooms(1),
        getWeather: () => weather.value,
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0 && !e.isDecoy),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        cureAfflictions: (target, addMessage) => statusEngine.cureAfflictions(target, addMessage ?? pushLog(messages)),
        cureStatusOnEntity: (target, status) => statusEngine.cure(target, status, pushLog(messages)),
        payBelly: (entity, keep) => {
            if (belly.value === null || !(entity.isPlayer || entity.isAlly)) return 'none';
            if (belly.value <= keep) return 'short';
            belly.value = keep;
            return 'paid';
        },
        warpEntity: entity => {
            warped.push(entity);
            return true;
        },
        spawnDecoy: owner => {
            const decoy = new DecoyEntity(
                `decoy-${owner.id}`,
                owner.isPlayer || owner.isAlly,
                { x: owner.position.x, y: owner.position.y + 1 },
                owner.stats.level,
            );
            entities.push(decoy);
            return decoy;
        },
    };
    return { context, messages, statusEngine, warped, belly, weather };
}

function cast(user: DungeonEntity, moveName: string, context: TurnEngineContext) {
    return CombatResolver.resolve(user, { type: 'attack', moveName, direction: user.direction }, context);
}

/** The leader, an ally beside it, and a foe two tiles off, all in one room. */
function team() {
    const leader = makeEntity({ id: 'leader', speciesName: 'Pikachu', isPlayer: true, position: { x: 2, y: 2 } });
    const ally = makeEntity({ id: 'ally', speciesName: 'Bulbasaur', isAlly: true, position: { x: 2, y: 3 } });
    const foe = makeEntity({ id: 'foe', speciesName: 'Rattata', position: { x: 5, y: 2 }, direction: 'left' });
    const board = makeBoard([leader, ally, foe]);
    return { leader, ally, foe, ...board };
}

afterEach(() => resetGameplayRng());

describe('the self states (dungeon moves 1/2)', () => {
    it('maps the dex volatiles that ARE the EoS status', () => {
        expect(mapDexStatus('endure')).toBe('enduring');
        expect(mapDexStatus('focusenergy')).toBe('focusEnergy');
        expect(mapDexStatus('laserfocus')).toBe('focusEnergy');
        expect(mapDexStatus('aquaring')).toBe('aquaRing');
        expect(mapDexStatus('followme')).toBe('followMe');
        expect(mapDexStatus('ragepowder')).toBe('followMe');
    });

    it('rolls each new state for its EoS turns, and every one is a boon', () => {
        const rows: [StatusType, { min: number; max: number }][] = [
            ['enduring', BALANCE.enduringTurns],
            ['focusEnergy', BALANCE.focusEnergyTurns],
            ['aquaRing', BALANCE.aquaRingTurns],
            ['wish', BALANCE.wishTurns],
            ['sureShot', BALANCE.sureShotTurns],
            ['luckyChant', BALANCE.luckyChantTurns],
            ['followMe', BALANCE.followMeTurns],
        ];
        for (const [type, turns] of rows) {
            expect(STATUS_META[type].duration, type).toEqual([turns.min, turns.max]);
            expect(STATUS_META[type].beneficial, type).toBe(true);
        }
    });

    it('Endure: a lethal hit leaves the holder at 1 HP while it lasts', () => {
        const { leader, foe, context, messages } = team();
        // A guard on EoS's chain lands at 75% (doc 83 §3.14): pinned under it.
        setGameplayRng(() => 0);
        cast(leader, 'Endure', context);
        expect(hasStatus(leader, 'enduring')).toBe(true);

        leader.stats.hp = 2;
        foe.position = { x: 3, y: 2 };
        setGameplayRng(() => 0); // the hit lands
        cast(foe, 'Tackle', context);
        expect(leader.stats.hp).toBe(1);
        expect(messages.some(line => line.includes('endured the hit'))).toBe(true);
    });

    it('Focus Energy: every landed move is a critical hit, unless Lucky Chant guards the target', () => {
        const { leader, foe, context, statusEngine } = team();
        foe.position = { x: 3, y: 2 };
        statusEngine.apply(leader, 'focusEnergy');
        // A crit roll far above the normal rate still crits: the ratio is 999%.
        setGameplayRng(() => 0.9);
        const [hit] = cast(leader, 'Tackle', context);
        expect(hit.isCritical).toBe(true);

        statusEngine.apply(foe, 'luckyChant');
        const [guarded] = cast(leader, 'Tackle', context);
        expect(guarded.isCritical).toBe(false);
    });

    it('Lock-On and Mind Reader give the USER Sure Shot, and its moves skip the accuracy roll', () => {
        const { leader, foe, context } = team();
        foe.position = { x: 3, y: 2 };
        cast(leader, 'Lock-On', context);
        expect(hasStatus(leader, 'sureShot')).toBe(true);
        expect(hasStatus(foe, 'sureShot')).toBe(false);
        // Every roll at the top of the range: an ordinary 100-accuracy move
        // at stage 0 accuracy would miss.
        leader.stats.statStages.accuracy = 0;
        setGameplayRng(() => 0.999);
        const [hit] = cast(leader, 'Tackle', context);
        expect(hit.hit).toBe(true);
    });

    it('Aqua Ring heals its EoS beat on its EoS cadence', () => {
        const { leader, context, statusEngine } = team();
        cast(leader, 'Aqua Ring', context);
        leader.stats.hp = 1;
        for (let tick = 1; tick < BALANCE.aquaRingEveryTurns; tick++) statusEngine.tick(leader);
        expect(leader.stats.hp).toBe(1);
        statusEngine.tick(leader);
        expect(leader.stats.hp).toBe(1 + BALANCE.aquaRingHeal);
    });

    /**
     * Discord #bugs, 2026-12-09: "Aqua Ring lasts 5 turns but heals only on
     * the 4th turn, then it is gone; sometimes it heals twice, sometimes
     * once." Self-Curer was taking a turn off the ring every tick, as it does
     * off a poison. These step a ring through its whole life, one world tick
     * a turn, and count the heals.
     */
    describe('Aqua Ring over its whole life', () => {
        /** The roll that draws `turns` from `[min, max]` in `rollDuration`. */
        function rollFor(turns: number): number {
            const { min, max } = BALANCE.aquaRingTurns;
            return (turns - min + 0.5) / (max - min + 1);
        }

        /** Ticks the ring until it ends; returns each turn it healed on, and how long it lasted. */
        function liveOut(leader: DungeonEntity, statusEngine: StatusEngine) {
            const healedOn: number[] = [];
            const healLines: string[] = [];
            let turn = 0;
            while (hasStatus(leader, 'aquaRing')) {
                turn++;
                // Never full: every beat has room to land.
                leader.stats.hp = 1;
                const before = healLines.length;
                statusEngine.tick(leader, pushLog(healLines));
                if (leader.stats.hp > 1) {
                    expect(leader.stats.hp, `turn ${turn}`).toBe(1 + BALANCE.aquaRingHeal);
                    expect(healLines.length, `turn ${turn}`).toBeGreaterThan(before);
                    healedOn.push(turn);
                }
                expect(turn, 'the ring never ends').toBeLessThanOrEqual(BALANCE.aquaRingTurns.max);
            }
            return { healedOn, lasted: turn };
        }

        /** Every turn of the cadence that falls inside `lasted` turns. */
        function beats(lasted: number): number[] {
            const out: number[] = [];
            for (let t = BALANCE.aquaRingEveryTurns; t <= lasted; t += BALANCE.aquaRingEveryTurns) out.push(t);
            return out;
        }

        it('lasts its whole rolled length and heals on every beat of it', () => {
            const { min, max } = BALANCE.aquaRingTurns;
            for (let turns = min; turns <= max; turns++) {
                const leader = makeEntity({ id: 'leader', speciesName: 'Pikachu', isPlayer: true });
                const statusEngine = new StatusEngine(() => rollFor(turns));
                expect(statusEngine.apply(leader, 'aquaRing')).toBe(true);
                expect(leader.statuses?.[0]?.turnsLeft, `${turns}`).toBe(turns);

                const { healedOn, lasted } = liveOut(leader, statusEngine);
                expect(lasted, `${turns}`).toBe(turns);
                expect(healedOn, `${turns}`).toEqual(beats(turns));
                expect(healedOn.length, `${turns}`).toBe(Math.floor(turns / BALANCE.aquaRingEveryTurns));
            }
        });

        it('Self-Curer neither shortens the ring nor drops a heal', () => {
            for (const turns of [BALANCE.aquaRingTurns.min, BALANCE.aquaRingTurns.max]) {
                const plain = makeEntity({ id: 'plain', speciesName: 'Pikachu', isPlayer: true });
                const curer = makeEntity({ id: 'curer', speciesName: 'Pikachu', isPlayer: true });
                curer.stats.iqSkills = ['Self-Curer'];
                new StatusEngine(() => rollFor(turns)).apply(plain, 'aquaRing');
                new StatusEngine(() => rollFor(turns)).apply(curer, 'aquaRing');

                const engine = new StatusEngine(() => 0);
                const withCurer = liveOut(curer, engine);
                expect(withCurer).toEqual(liveOut(plain, engine));
                expect(withCurer.lasted, `${turns}`).toBe(turns);
                expect(withCurer.healedOn, `${turns}`).toEqual(beats(turns));
            }
        });

        it('cast as a move by a Self-Curer leader, it lives out its roll', () => {
            const { leader, context, statusEngine } = team();
            leader.stats.iqSkills = ['Self-Curer'];
            cast(leader, 'Aqua Ring', context);
            // The board's pinned roll, through the same draw as `rollDuration`.
            const { min, max } = BALANCE.aquaRingTurns;
            const rolled = min + Math.floor(PINNED_RANDOM * (max - min + 1));
            expect(leader.statuses?.find(s => s.type === 'aquaRing')?.turnsLeft).toBe(rolled);

            const { healedOn, lasted } = liveOut(leader, statusEngine);
            expect(lasted).toBe(rolled);
            expect(healedOn).toEqual(beats(rolled));
        });

        it('Self-Curer still shortens an affliction', () => {
            const curer = makeEntity({ id: 'curer', speciesName: 'Pikachu', isPlayer: true });
            curer.stats.iqSkills = ['Self-Curer'];
            const statusEngine = new StatusEngine(() => 0);
            curer.statuses = [{ type: 'confusion', turnsLeft: 4 }];
            statusEngine.tick(curer);
            expect(curer.statuses.find(s => s.type === 'confusion')?.turnsLeft).toBe(2);
        });
    });

    it('Wish raises natural recovery to a share of max HP a turn', () => {
        const { leader, context } = team();
        expect(wishRegenPerTurn(leader)).toBe(0);
        cast(leader, 'Wish', context);
        expect(hasStatus(leader, 'wish')).toBe(true);
        expect(wishRegenPerTurn(leader)).toBe(
            Math.max(1, Math.round(leader.stats.maxHp * BALANCE.wishRegenFraction)),
        );
    });

    it('Follow Me: the holder draws an enemy in sight before a nearer body', () => {
        const decide = (followMe: boolean) => {
            const { leader, ally, foe, context, statusEngine } = team();
            ally.position = { x: 5, y: 3 }; // adjacent to the foe, below it
            foe.position = { x: 5, y: 2 };
            if (followMe) statusEngine.apply(leader, 'followMe');
            setGameplayRng(() => 0.5);
            return EnemyAI.decide(foe, context);
        };
        // Without it the foe swings at the ally beside it; with it, it leaves
        // the ally and heads for the leader three tiles west.
        expect(decide(false)).toMatchObject({ type: 'attack', direction: 'down' });
        const drawn = decide(true);
        expect(drawn.type === 'attack' && drawn.direction === 'down').toBe(false);
    });

    it('Follow Me lays the Decoy state on its user', () => {
        const { leader, context } = team();
        cast(leader, 'Follow Me', context);
        expect(drawsAttacks(leader)).toBe(true);
    });

    it('Grudge raises the Grudge Trap flag, once', () => {
        const { leader, context, messages } = team();
        cast(leader, 'Grudge', context);
        expect(leader.stats.grudge).toBe(true);
        cast(leader, 'Grudge', context);
        expect(messages.filter(line => line.includes('bears a grudge'))).toHaveLength(1);
    });

    it('Teleport warps the user through warpEntity', () => {
        const { leader, context, warped } = team();
        cast(leader, 'Teleport', context);
        expect(warped).toEqual([leader]);
    });

    it('the late Protect family is Protect', () => {
        // A guard on EoS's chain lands at 75% (doc 83 §3.14): pinned under it.
        setGameplayRng(() => 0);
        for (const move of ['Obstruct', 'Silk Trap', 'Burning Bulwark', 'Max Guard']) {
            const { leader, context } = team();
            cast(leader, move, context);
            expect(hasStatus(leader, 'protect'), move).toBe(true);
        }
    });
});

// The tables count in steps on the 0-20 scale, as EoS's own handlers do
// (DoMoveStockpile's BoostDefensiveStat(…, 1) is one step).
describe('stat changes the dex hides in a hook (MOVE_BOOSTS and friends)', () => {
    it('Stockpile stores a stock and raises Defense and Sp. Def one step with it', () => {
        const { leader, context } = team();
        cast(leader, 'Stockpile', context);
        expect(leader.stats.stockpile).toBe(1);
        expect(MOVE_BOOSTS['Stockpile']).toEqual({ def: 1, spd: 1 });
        expect(leader.stats.statStages.def).toBe(11);
        expect(leader.stats.statStages.spDef).toBe(11);
    });

    it('Tailwind raises the travel speed of the team in the room, not the foe', () => {
        const { leader, ally, foe, context } = team();
        cast(leader, 'Tailwind', context);
        expect(leader.stats.travelSpeed).toBe(2);
        expect(ally.stats.travelSpeed).toBe(2);
        expect(foe.stats.travelSpeed ?? 1).toBe(1);
    });

    it('Helping Hand raises the room’s teammates and never the user', () => {
        const { leader, ally, context } = team();
        cast(leader, 'Helping Hand', context);
        expect(leader.stats.statStages.atk).toBe(10);
        expect(ally.stats.statStages.atk).toBe(10 + (MOVE_BOOSTS['Helping Hand']?.['atk'] ?? NaN));
        expect(ally.stats.statStages.spAtk).toBe(10 + (MOVE_BOOSTS['Helping Hand']?.['spa'] ?? NaN));
    });

    it('Geomancy raises the user and the room’s teammates, not the foe (Super, owner 2026-12-31)', () => {
        const { leader, ally, foe, context } = team();
        // The charge turn raises nobody; the release raises them all.
        cast(leader, 'Geomancy', context);
        expect(ally.stats.statStages.spAtk).toBe(10);
        CombatResolver.resolve(leader, { type: 'attack', moveName: 'Geomancy', direction: 'right', chargedRelease: true }, context);
        for (const body of [leader, ally]) {
            expect(body.stats.statStages, body.id).toMatchObject({ spAtk: 11, spDef: 11 });
            expect(body.stats.travelSpeed, body.id).toBe(2);
        }
        expect(foe.stats.statStages).toMatchObject({ spAtk: 10, spDef: 10 });
    });

    it('Gear Up and Magnetic Flux reach only a Plus or Minus holder', () => {
        const { leader, ally, context } = team();
        ally.stats.ability = 'Plus';
        leader.stats.ability = 'Static';
        cast(leader, 'Magnetic Flux', context);
        // Super Mystery Dungeon's "sharply": two steps.
        expect(ally.stats.statStages.def).toBe(10 + (MOVE_BOOSTS['Magnetic Flux']?.['def'] ?? NaN));
        expect(leader.stats.statStages.def).toBe(10);
    });

    it('Acupressure raises one open stat by two steps, and fails with all four at the top', () => {
        const { leader, context, messages } = team();
        leader.stats.statStages.atk = 20;
        leader.stats.statStages.def = 20;
        leader.stats.statStages.spAtk = 20;
        setGameplayRng(() => 0);
        cast(leader, 'Acupressure', context);
        // The only open stat is Sp. Def.
        expect(leader.stats.statStages.spDef).toBe(10 + ACUPRESSURE_STAGES);

        leader.stats.statStages.spDef = 20;
        messages.length = 0;
        cast(leader, 'Acupressure', context);
        expect(messages.some(line => line.includes('failed'))).toBe(true);
    });

    it('Power Trick swaps the Attack and Defense stages and reports the deltas', () => {
        const { leader, context } = team();
        leader.stats.statStages.atk = 14;
        leader.stats.statStages.def = 6;
        const [result] = cast(leader, 'Power Trick', context);
        expect(leader.stats.statStages.atk).toBe(6);
        expect(leader.stats.statStages.def).toBe(14);
        expect(result.boostDeltas).toEqual({ atk: -8, def: 8 });
    });

    it('Belly Drum: Attack to the top for the Belly, and a body with no Belly pays half its HP', () => {
        const { leader, foe, context, belly, messages } = team();
        cast(leader, 'Belly Drum', context);
        expect(leader.stats.statStages.atk).toBe(20);
        expect(belly.value).toBe(1);

        // Belly at 1: no effect (EoS).
        leader.stats.statStages.atk = 10;
        messages.length = 0;
        cast(leader, 'Belly Drum', context);
        expect(leader.stats.statStages.atk).toBe(10);
        expect(messages.some(line => line.includes('failed'))).toBe(true);

        const hp = foe.stats.hp;
        cast(foe, 'Belly Drum', context);
        expect(foe.stats.statStages.atk).toBe(20);
        expect(foe.stats.hp).toBe(hp - Math.floor(foe.stats.maxHp * BALANCE.bellyDrumHpFraction));
    });
});

describe('the team cures and heals', () => {
    it('Heal Bell cures the team’s afflictions, leaves their boons, and puts the cure on the wire', () => {
        const { leader, ally, foe, context, statusEngine } = team();
        statusEngine.apply(leader, 'burn');
        statusEngine.apply(ally, 'confusion');
        statusEngine.apply(ally, 'reflect');
        statusEngine.apply(foe, 'poison');
        const results = cast(leader, 'Heal Bell', context);
        expect(hasStatus(leader, 'burn')).toBe(false);
        expect(hasStatus(ally, 'confusion')).toBe(false);
        expect(hasStatus(ally, 'reflect')).toBe(true);
        expect(hasStatus(foe, 'poison')).toBe(true);
        expect(results.find(r => r.targetId === 'ally')?.cured).toEqual(['confusion']);

        const hits = replicatedHitsFromResults(results, {
            entityById: id => [leader, ally, foe].find(e => e.id === id),
            localPeerId: 'me',
        });
        expect(hits.find(hit => hit.targetPeerId === 'me')?.cured).toEqual(['burn']);
    });

    it('a replicated cure comes off the owner’s body before what the hit lays', () => {
        const { leader, foe, context, statusEngine } = team();
        statusEngine.apply(leader, 'sleep');
        CombatResolver.applyReplicatedHit(foe, leader, 'Heal Bell', { damage: 0, cured: ['sleep'] }, true, context);
        expect(hasStatus(leader, 'sleep')).toBe(false);
    });

    it('Refresh with nothing to cure says so', () => {
        const { leader, context, messages } = team();
        cast(leader, 'Refresh', context);
        expect(messages.some(line => line.includes('no status problems'))).toBe(true);
    });

    it('Synthesis heals a share of max HP by the weather: half clear, three quarters in sun, a quarter otherwise (owner 2026-12-10)', () => {
        const rows: [WeatherType | null, number][] = [
            [null, 0.5],
            ['sunny', 0.75],
            ['rain', 0.25],
            ['sandstorm', 0.25],
            ['hail', 0.25],
            ['snow', 0.25],
            ['fog', 0.25],
            ['cloudy', 0.25],
        ];
        for (const [weather, share] of rows) {
            const { leader, context, weather: sky } = team();
            sky.value = weather;
            leader.stats.maxHp = 200;
            leader.stats.hp = 1;
            cast(leader, 'Synthesis', context);
            expect(leader.stats.hp, String(weather)).toBe(1 + Math.floor(200 * share));
        }
        expect(BALANCE.weatherHealShare).toEqual({ clear: 0.5, sunny: 0.75, other: 0.25 });
    });

    it('Morning Sun and Moonlight share the rule, for every teammate they reach', () => {
        for (const move of ['Morning Sun', 'Moonlight']) {
            const { leader, ally, context, weather: sky } = team();
            sky.value = 'sunny';
            leader.stats.maxHp = 200;
            ally.stats.maxHp = 120;
            leader.stats.hp = 1;
            ally.stats.hp = 1;
            cast(leader, move, context);
            expect(leader.stats.hp, move).toBe(1 + Math.floor(200 * 0.75));
            expect(ally.stats.hp, move).toBe(1 + Math.floor(120 * 0.75));
        }
    });

    it('Moonlight reaches the team on the whole floor, not the foe', () => {
        const { leader, ally, foe, context } = team();
        ally.position = { x: 40, y: 40 };
        leader.stats.hp = 1;
        ally.stats.hp = 1;
        foe.stats.hp = 1;
        cast(leader, 'Moonlight', context);
        expect(leader.stats.hp).toBeGreaterThan(1);
        expect(ally.stats.hp).toBeGreaterThan(1);
        expect(foe.stats.hp).toBe(1);
    });

    it('Life Dew heals the user and its team in the room, never the foe in front (#chat 2026-12-05)', () => {
        const { leader, ally, foe, context } = team();
        foe.position = { x: 3, y: 2 };
        for (const body of [leader, ally, foe]) body.stats.hp = 1;
        cast(leader, 'Life Dew', context);
        expect(leader.stats.hp).toBeGreaterThan(1);
        expect(ally.stats.hp).toBeGreaterThan(1);
        expect(foe.stats.hp).toBe(1);
    });

    it('Swallow heals by the stocks it spends, and fails with none', () => {
        const { leader, context, messages } = team();
        leader.stats.maxHp = 500;
        leader.stats.hp = 1;
        leader.stats.stockpile = 2;
        cast(leader, 'Swallow', context);
        expect(leader.stats.hp).toBe(1 + BALANCE.swallowHealHp[2]);
        expect(leader.stats.stockpile).toBe(0);

        messages.length = 0;
        cast(leader, 'Swallow', context);
        expect(messages.some(line => line.includes('failed'))).toBe(true);
    });

    it('Heal Pulse heals the teammate it reaches by half its max HP, as its line says (owner 2026-12-19)', () => {
        const { leader, ally, context } = team();
        ally.position = { x: 3, y: 2 };
        ally.stats.hp = 1;
        cast(leader, 'Heal Pulse', context);
        expect(ally.stats.hp).toBe(1 + Math.max(1, Math.floor(ally.stats.maxHp / 2)));
    });

    it('Healing Wish heals and cures every teammate, then drops its user to 1 HP', () => {
        const { leader, ally, context, statusEngine } = team();
        ally.stats.hp = 1;
        statusEngine.apply(ally, 'paralysis');
        const results = cast(leader, 'Healing Wish', context);
        expect(ally.stats.hp).toBe(ally.stats.maxHp);
        expect(hasStatus(ally, 'paralysis')).toBe(false);
        expect(leader.stats.hp).toBe(1);
        expect(results.find(r => r.targetId === 'ally')).toMatchObject({ healed: ally.stats.maxHp - 1, cured: ['paralysis'] });
    });

    it('Healing Wish with nobody to heal fails, and still leaves its user at 1 HP (EoS)', () => {
        const leader = makeEntity({ id: 'leader', speciesName: 'Pikachu', isPlayer: true });
        const { context } = makeBoard([leader]);
        cast(leader, 'Healing Wish', context);
        expect(leader.stats.hp).toBe(1);
    });

    it('Aurora Veil screens the team in Hail only', () => {
        const { leader, ally, context, weather } = team();
        cast(leader, 'Aurora Veil', context);
        expect(hasStatus(leader, 'reflect')).toBe(false);
        weather.value = 'hail';
        cast(leader, 'Aurora Veil', context);
        for (const body of [leader, ally]) {
            expect(hasStatus(body, 'reflect')).toBe(true);
            expect(hasStatus(body, 'lightScreen')).toBe(true);
        }
    });

    it('Shed Tail stands a decoy for half the user’s HP, and fails when it cannot pay', () => {
        const { leader, context } = team();
        const hp = leader.stats.hp;
        cast(leader, 'Shed Tail', context);
        expect(leader.stats.hp).toBe(hp - Math.floor(leader.stats.maxHp / 2));

        const low = makeEntity({ id: 'low', speciesName: 'Pikachu', isPlayer: true });
        low.stats.hp = 1;
        const board = makeBoard([low]);
        cast(low, 'Shed Tail', board.context);
        expect(low.stats.hp).toBe(1);
    });
});

describe('the enemy AI and the team moves', () => {
    it('never casts Healing Wish, and may cast a team cure or heal', () => {
        expect(EnemyAI.mayChoose('Healing Wish')).toBe(false);
        expect(EnemyAI.mayChoose('Heal Bell')).toBe(true);
        expect(EnemyAI.mayChoose('Synthesis')).toBe(true);
    });

    it('reaches for Endure with a foe adjacent and its HP low, and never at full HP', () => {
        const decide = (hpFraction: number) => {
            const { foe, context } = team();
            foe.position = { x: 3, y: 2 };
            foe.moves = ['Tackle', 'Endure'];
            foe.stats.hp = Math.max(1, Math.floor(foe.stats.maxHp * hpFraction));
            // The top of the weighted pick: the last candidate, Endure, when it is one.
            setGameplayRng(() => 0.99);
            return EnemyAI.decide(foe, context).moveName;
        };
        expect(decide(0.1)).toBe('Endure');
        expect(decide(1)).not.toBe('Endure');
    });

    it('casts a team cure only when someone it reaches is afflicted', () => {
        const decide = (afflicted: boolean) => {
            const { leader, foe, context, statusEngine } = team();
            foe.position = { x: 3, y: 2 };
            foe.direction = 'left';
            foe.moves = ['Tackle', 'Refresh'];
            if (afflicted) statusEngine.apply(foe, 'burn');
            setGameplayRng(() => 0.99);
            void leader;
            return EnemyAI.decide(foe, context).moveName;
        };
        expect(decide(true)).toBe('Refresh');
        expect(decide(false)).not.toBe('Refresh');
    });

    it('a partner casts Life Dew only when someone it reaches is hurt, never at the foe (#chat 2026-12-05)', () => {
        const decide = (hurt: boolean, roll: number) => {
            const { leader, ally, foe, context } = team();
            // The partner faces a fresh, unafflicted foe: the situation that
            // used to score Life Dew as a status move against it.
            ally.position = { x: 2, y: 3 };
            ally.direction = 'right';
            foe.position = { x: 3, y: 3 };
            foe.direction = 'left';
            ally.moves = ['Tackle', 'Life Dew'];
            if (hurt) leader.stats.hp = 1;
            setGameplayRng(() => roll);
            return EnemyAI.decide(ally, context).moveName;
        };
        for (const roll of [0, 0.25, 0.5, 0.75, 0.99]) {
            expect(decide(false, roll), `roll ${roll}`).not.toBe('Life Dew');
        }
        expect([0, 0.25, 0.5, 0.75, 0.99].map(roll => decide(true, roll))).toContain('Life Dew');
    });
});

describe('the co-op wire (doc 55)', () => {
    it('the host captures a mirror’s cure, Belly, Grudge and warp for its owner to apply', () => {
        const run = (moveName: string, sheet = SHEET) => {
            const world = partyStrikeWorld(sheet);
            const statusEngine = new StatusEngine();
            const ctx: TurnEngineContext = {
                ...world.ctx,
                cureAfflictions: (target, addMessage) => statusEngine.cureAfflictions(target, addMessage),
                warpEntity: () => {
                    throw new Error('the host must not move a mirror');
                },
            };
            return resolvePartyStrike(ctx, world.mirror, { moveName, direction: 'right' }, { floorSeed: FLOOR_SEED, seq: 1 });
        };
        expect(run('Refresh', { ...SHEET, statuses: ['burn'] }).self.cured).toEqual(['burn']);
        const drum = run('Belly Drum', { ...SHEET, belly: 50 });
        expect(drum.self.belly).toBe(1);
        expect(drum.self.damage).toBeUndefined();
        expect(run('Grudge').self.grudge).toBe(true);
        expect(run('Teleport').self.warp).toBe(true);
    });

    it('a combat sheet carries the team Belly', () => {
        expect(parseCombatSheet({ belly: 42 })?.belly).toBe(42);
    });
});

/**
 * Move data against the Mystery Dungeon games (Discord 2026-12-09 and
 * 2026-12-10, owner approved 2026-12-10). Recoil is pinned in
 * recoil-drain-moves.spec.ts and the weather double-strike's PP in
 * extra-swing.spec.ts.
 */
describe('move data vs PMD (Discord 2026-12-09)', () => {
    it('Growth raises Attack and Sp. Atk one step each', () => {
        const { leader, context } = team();
        const [result] = cast(leader, 'Growth', context);
        expect(leader.stats.statStages.atk).toBe(11);
        expect(leader.stats.statStages.spAtk).toBe(11);
        expect(result?.boostDeltas).toMatchObject({ atk: 1, spAtk: 1 });
    });

    it('Growth raises each two steps in sun', () => {
        const { leader, context, weather } = team();
        weather.value = 'sunny';
        cast(leader, 'Growth', context);
        expect(leader.stats.statStages.atk).toBe(12);
        expect(leader.stats.statStages.spAtk).toBe(12);
    });

    it('Growth in rain is the plain one step each', () => {
        const { leader, context, weather } = team();
        weather.value = 'rain';
        cast(leader, 'Growth', context);
        expect(leader.stats.statStages.atk).toBe(11);
        expect(leader.stats.statStages.spAtk).toBe(11);
    });

    it('Pollen Puff heals a teammate in its line by half its max HP and never hurts it', () => {
        const { leader, ally, foe, context } = team();
        leader.direction = 'down';
        ally.stats.maxHp = 100;
        ally.stats.hp = 10;
        const results = cast(leader, 'Pollen Puff', context);
        expect(ally.stats.hp).toBe(10 + 50);
        expect(results).toHaveLength(1);
        expect(results[0]).toMatchObject({ targetId: 'ally', damage: 0, healed: 50 });
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
    });

    it('Pollen Puff stops at a teammate standing between the user and a foe', () => {
        const { leader, ally, foe, context } = team();
        ally.position = { x: 3, y: 2 };
        ally.stats.hp = 1;
        cast(leader, 'Pollen Puff', context);
        expect(ally.stats.hp).toBeGreaterThan(1);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);
    });

    it('Pollen Puff damages a foe in its line', () => {
        const { leader, foe, context } = team();
        setGameplayRng(() => 0.5);
        const [result] = cast(leader, 'Pollen Puff', context);
        expect(result?.targetId).toBe('foe');
        expect(result?.damage).toBeGreaterThan(0);
        expect(foe.stats.hp).toBeLessThan(foe.stats.maxHp);
    });

    it('a wild Pokémon’s Pollen Puff heals the wild Pokémon it reaches', () => {
        const { foe, context } = team();
        const other = makeEntity({ id: 'wild', speciesName: 'Rattata', position: { x: 4, y: 2 } });
        other.stats.hp = 1;
        const ctx = { ...context, getEntityAt: (pos: { x: number; y: number }) =>
            pos.x === 4 && pos.y === 2 ? other : context.getEntityAt(pos) };
        cast(foe, 'Pollen Puff', ctx);
        expect(other.stats.hp).toBeGreaterThan(1);
    });

    it('Growl keeps its Explorers of Sky range: every foe in the room', () => {
        const growl = getPMDMove('Growl');
        expect({ range: growl.range, target: growl.target }).toEqual({ range: 'room', target: 'enemy' });
        const { leader, ally, foe, context } = team();
        // Three tiles off on another axis: the board is one open room, read
        // by the room flood within its tile cap.
        const far = makeEntity({ id: 'far', speciesName: 'Rattata', position: { x: 2, y: 5 } });
        const ctx = { ...context, getEntityAt: (pos: { x: number; y: number }) =>
            pos.x === 2 && pos.y === 5 ? far : context.getEntityAt(pos) };
        setGameplayRng(() => 0.5);
        cast(leader, 'Growl', ctx);
        expect(foe.stats.statStages.atk).toBe(9);
        expect(far.stats.statStages.atk).toBe(9);
        expect(ally.stats.statStages.atk).toBe(10);
    });
});
