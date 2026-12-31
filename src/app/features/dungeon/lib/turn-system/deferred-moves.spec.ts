import { vi } from 'vitest';

// A real TurnEngine, whose EventBus wraps a Phaser emitter the real bundle
// can't boot under jsdom: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TurnEngine } from './turn-engine';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import { hasStatus } from './status-engine';
import { logText } from '../../../../../testing/log-text';
import { resetGameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getMoveMechanics, getPMDMove } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, EntityAction, EntityStatus } from './entity-types';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import type { LogLine, LogParams } from '../../../../shared/lib/log-line/log-line';

/**
 * Charge, recharge and the Set Damage moves (doc 83 §3.8, §3.17) through the
 * real `CombatResolver` and the real turn loop, as Explorers of Sky has
 * them: a two-turn move charges and fires on the next turn by itself, a body
 * on Fly's charge turn is in the sky where a swing cannot reach it, a landed
 * Hyper Beam costs the next turn, and Future Sight's Set Damage makes every
 * hit land for exactly 30 on the turns it holds and on no other.
 *
 * Two scripted bodies in one open room, the leader at (1,2) facing right and
 * the foe at (2,2) facing left. Each says what it does from a list; the
 * engine does everything else (the auto-release, the lost turn, the status
 * clock). Every round the leader acts first and the foe second, so the
 * foe's prompt is where a round's outcome is read.
 */

const inRoom = (p: GridPosition) => p.x >= 0 && p.x < 8 && p.y >= 0 && p.y < 5;

const wait: EntityAction = { type: 'wait' };
const swing = (direction: Direction8): EntityAction => ({ type: 'attack', direction });
const cast = (moveName: string, direction: Direction8): EntityAction => ({ type: 'attack', moveName, direction });

/** What one round left behind, read at the foe's prompt. */
interface Round {
    /** Whether the leader was asked for an action this round. */
    leaderPrompted: boolean;
    leaderHp: number;
    foeHp: number;
    leaderCharging: string | undefined;
    leaderStatuses: string[];
    /** The leader's statuses as it was asked to act, after the clock ran (`[]` when not asked). */
    leaderStatusesAtPrompt: string[];
}

interface Side {
    species: string;
    moves: string[];
    script: EntityAction[];
    /** Statuses it starts with (Sure Shot, so a 90%-accurate move cannot miss). */
    statuses?: EntityStatus[];
    level?: number;
}

/** Sure Shot for the whole run: what is asserted is never a lucky miss. */
const SURE: EntityStatus[] = [{ type: 'sureShot', turnsLeft: 99 }];

function body(id: string, at: GridPosition, facing: Direction8, side: Side, isPlayer: boolean): DungeonEntity {
    return {
        id,
        speciesName: side.species,
        pokemonId: '0001',
        position: { ...at },
        direction: facing,
        stats: createEntityStats(side.species, side.level ?? 30),
        moves: [...side.moves],
        isPlayer,
        isAlly: false,
        statuses: [...(side.statuses ?? [])].map(status => ({ ...status })),
        waitForAction: () => Promise.resolve(wait),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

/**
 * Run `rounds` rounds of the real loop. The foe's prompt closes each round
 * (it acts after the leader), records it, and ends the run after the last.
 */
async function duel(opts: { leader: Side; foe: Side; rounds: number }) {
    TestBed.resetTestingModule();
    const store = TestBed.configureTestingModule({}).inject(DungeonTurnStore);
    store.startDungeon();

    const leaderScript = [...opts.leader.script];
    const foeScript = [...opts.foe.script];
    const rounds: Round[] = [];
    let prompted = false;
    let atPrompt: string[] = [];

    const leader = body('player', { x: 1, y: 2 }, 'right', opts.leader, true);
    Object.assign(leader, {
        setConfusionRedirect: vi.fn(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        beginChainedAttack: vi.fn(),
        waitForAction: () => {
            prompted = true;
            atPrompt = (leader.statuses ?? []).map(status => status.type);
            return Promise.resolve(leaderScript.shift() ?? wait);
        },
    });
    const foe = body('enemy-1', { x: 2, y: 2 }, 'left', opts.foe, false);
    foe.waitForAction = () => {
        rounds.push({
            leaderPrompted: prompted,
            leaderHp: leader.stats.hp,
            foeHp: foe.stats.hp,
            leaderCharging: leader.stats.charging?.moveName,
            leaderStatuses: (leader.statuses ?? []).map(status => status.type),
            leaderStatusesAtPrompt: atPrompt,
        });
        prompted = false;
        atPrompt = [];
        if (rounds.length >= opts.rounds) store.endDungeon();
        return Promise.resolve(foeScript.shift() ?? wait);
    };

    const grid = new EntityGrid();
    grid.add(leader);
    grid.add(foe);
    const engine = new TurnEngine(
        store,
        grid,
        // Floor (2) inside the room, nothing outside it.
        { getTileAt: (x: number, y: number) => (inRoom({ x, y }) ? { type: 2, roomIndex: 0 } : null) } as never,
        leader as never,
        {
            getTileStateAt: () => undefined,
            isShopTileAt: () => false,
            isMonsterHouseAt: () => false,
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
        } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(inRoom);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    // The floor's enemies, with their PP tracked as a floor's are.
    engine.setEnemies([foe]);

    // Every line the engine and the resolver log, as the HUD prints it.
    const log: string[] = [];
    const addMessage = engine.addMessage.bind(engine);
    engine.addMessage = (key: string | LogLine, params?: LogParams) => {
        log.push(logText(key, params));
        addMessage(key, params);
    };

    await engine.run();
    return { rounds, log, leader, foe, engine, store };
}

beforeEach(() => seedGameplayRng(20261205));
afterEach(() => resetGameplayRng());

describe('a two-turn move: charge, then release', () => {
    it('Solar Beam charges on its turn, then fires by itself on the next, for one PP', async () => {
        const { rounds, log, foe, engine } = await duel({
            leader: { species: 'Venusaur', moves: ['Solar Beam'], script: [cast('Solar Beam', 'right')], statuses: SURE },
            foe: { species: 'Snorlax', moves: ['Tackle'], script: [] },
            rounds: 3,
        });

        // Round 1: the charge. Nothing is hit and the charge is stored.
        expect(rounds[0].leaderPrompted).toBe(true);
        expect(rounds[0].foeHp).toBe(foe.stats.maxHp);
        expect(rounds[0].leaderCharging).toBe('Solar Beam');
        // Round 2: the engine fires it without asking, and it lands.
        expect(rounds[1].leaderPrompted).toBe(false);
        expect(rounds[1].leaderCharging).toBeUndefined();
        expect(rounds[1].foeHp).toBeLessThan(foe.stats.maxHp);
        // Round 3: an ordinary turn again.
        expect(rounds[2].leaderPrompted).toBe(true);

        const charged = log.findIndex(line => /began charging/i.test(line));
        const unleashed = log.findIndex(line => /unleashed Solar Beam/i.test(line));
        expect(charged).toBeGreaterThanOrEqual(0);
        expect(unleashed).toBeGreaterThan(charged);
        // The charge turn paid the PP; the release paid nothing.
        const max = getPMDMove('Solar Beam').pp;
        expect(engine.getPpSnapshot('player')?.[0]).toBe(max - 1);
    });

    it('fires at once in the weather that skips its charge (Electro Shot in rain)', async () => {
        const { leader, foe, engine } = await duel({
            leader: { species: 'Archaludon', moves: ['Electro Shot'], script: [], statuses: SURE },
            foe: { species: 'Snorlax', moves: ['Tackle'], script: [] },
            rounds: 1,
        });
        foe.stats.hp = foe.stats.maxHp;
        vi.spyOn(engine, 'getWeather').mockReturnValue('rain');
        CombatResolver.resolve(leader, cast('Electro Shot', 'right'), engine);
        expect(leader.stats.charging).toBeUndefined();
        expect(foe.stats.hp).toBeLessThan(foe.stats.maxHp);

        // The same move on a clear floor charges.
        vi.spyOn(engine, 'getWeather').mockReturnValue(null);
        CombatResolver.resolve(leader, cast('Electro Shot', 'right'), engine);
        expect(leader.stats.charging?.moveName).toBe('Electro Shot');
    });

    it('Focus Punch is a two-turn move, as Explorers of Sky has it', () => {
        expect(getMoveMechanics('Focus Punch')).toMatchObject({ charge: true });
        expect(getMoveMechanics('Focus Punch').sources.charge).toBe('eos');
    });
});

describe('out of view on the charge turn', () => {
    it('a swing at a body on Fly’s charge turn hits nothing; the next turn it connects', async () => {
        const { rounds, log, leader, foe } = await duel({
            leader: { species: 'Charizard', moves: ['Fly'], script: [cast('Fly', 'right')], statuses: SURE },
            foe: {
                species: 'Snorlax',
                moves: ['Tackle'],
                script: [cast('Tackle', 'left'), cast('Tackle', 'left')],
                statuses: SURE,
            },
            rounds: 3,
        });

        // Round 1: Charizard is in the sky when Snorlax swings, so the swing
        // finds nobody, and Charizard is untouched.
        expect(rounds[0].leaderCharging).toBe('Fly');
        // Round 2 opens with that swing resolved: no damage reached it.
        expect(rounds[1].leaderHp).toBe(rounds[0].leaderHp);
        expect(log).toContain('Lv30 Snorlax used Tackle! But it hit nothing.');
        // Round 2: Fly lands, and Charizard is back in reach.
        expect(rounds[1].foeHp).toBeLessThan(foe.stats.maxHp);
        expect(rounds[2].leaderHp).toBeLessThan(rounds[1].leaderHp);
        expect(leader.stats.charging).toBeUndefined();
    });

    it('the moves that name the place still reach it: Thunder the sky, Earthquake underground', async () => {
        const { leader, foe, engine } = await duel({
            leader: { species: 'Charizard', moves: ['Fly'], script: [], statuses: SURE },
            foe: { species: 'Snorlax', moves: ['Tackle'], script: [], statuses: SURE },
            rounds: 1,
        });
        leader.stats.charging = { moveName: 'Fly', direction: 'right' };

        const tackled = CombatResolver.resolve(foe, cast('Tackle', 'left'), engine);
        expect(tackled.every(result => !result.hit && result.damage === 0)).toBe(true);
        expect(leader.stats.hp).toBe(leader.stats.maxHp);

        const thunder = CombatResolver.resolve(foe, cast('Thunder', 'left'), engine);
        expect(thunder.some(result => result.targetId === 'player' && result.damage > 0)).toBe(true);

        leader.stats.hp = leader.stats.maxHp;
        leader.stats.charging = { moveName: 'Dig', direction: 'right' };
        expect(CombatResolver.resolve(foe, cast('Thunder', 'left'), engine).some(r => r.targetId === 'player')).toBe(false);
        expect(CombatResolver.resolve(foe, cast('Earthquake', 'left'), engine).some(r => r.targetId === 'player' && r.damage > 0))
            .toBe(true);

        // Shadow Force takes its user out of the world: nothing reaches it.
        leader.stats.charging = { moveName: 'Shadow Force', direction: 'right' };
        for (const move of ['Thunder', 'Earthquake', 'Surf', 'Tackle']) {
            expect(CombatResolver.resolve(foe, cast(move, 'left'), engine).some(r => r.targetId === 'player'), move).toBe(false);
        }
    });

    it('a projectile passes the hidden body and hits the one behind it', async () => {
        const { leader, foe, engine } = await duel({
            leader: { species: 'Charizard', moves: ['Fly'], script: [], statuses: SURE },
            foe: { species: 'Snorlax', moves: ['Tackle'], script: [], statuses: SURE },
            rounds: 1,
        });
        // Charizard at (1,2) in the sky, Snorlax at (2,2) firing left at it,
        // a second Snorlax-side body behind Charizard at (0,2).
        const behind = { ...leader, id: 'behind', position: { x: 0, y: 2 }, statuses: [], stats: createEntityStats('Blissey', 30) } as DungeonEntity;
        vi.spyOn(engine, 'getEntityAt').mockImplementation(pos =>
            pos.x === 1 && pos.y === 2 ? leader : pos.x === 0 && pos.y === 2 ? behind : pos.x === 2 && pos.y === 2 ? foe : undefined,
        );
        leader.stats.charging = { moveName: 'Fly', direction: 'right' };
        expect(getPMDMove('Hyper Beam').range).toBe('front-10');
        const shot = CombatResolver.resolve(foe, cast('Hyper Beam', 'left'), engine);
        expect(shot.map(result => result.targetId)).toEqual(['behind']);
    });

    it('Gust hits a flying body twice as hard, as its description says', async () => {
        const { leader, foe, engine } = await duel({
            leader: { species: 'Charizard', moves: ['Fly'], script: [], statuses: SURE },
            foe: { species: 'Pidgeot', moves: ['Gust'], script: [], statuses: SURE },
            rounds: 1,
        });
        const gustAt = (charging: string | undefined) => {
            leader.stats.hp = leader.stats.maxHp;
            leader.stats.charging = charging ? { moveName: charging, direction: 'right' } : undefined;
            seedGameplayRng(7);
            return CombatResolver.resolve(foe, cast('Gust', 'left'), engine).find(r => r.targetId === 'player')!.damage;
        };
        const grounded = gustAt(undefined);
        const flying = gustAt('Fly');
        expect(grounded).toBeGreaterThan(0);
        expect(flying / grounded).toBeGreaterThanOrEqual(1.8);
        expect(flying / grounded).toBeLessThanOrEqual(2.2);
    });
});

describe('recharge', () => {
    it('a landed Hyper Beam costs the next turn, and only the next', async () => {
        const { rounds, foe } = await duel({
            leader: { species: 'Snorlax', moves: ['Hyper Beam'], script: [cast('Hyper Beam', 'right')], statuses: SURE },
            foe: { species: 'Blissey', moves: ['Tackle'], script: [] },
            rounds: 3,
        });
        expect(rounds[0].leaderPrompted).toBe(true);
        expect(rounds[0].foeHp).toBeLessThan(foe.stats.maxHp);
        expect(rounds[0].leaderStatuses).toContain('recharging');
        // Round 2 is the lost one: the leader is never asked.
        expect(rounds[1].leaderPrompted).toBe(false);
        expect(rounds[2].leaderPrompted).toBe(true);
        expect(rounds[2].leaderStatuses).not.toContain('recharging');
    });

    it('a Hyper Beam that hits nobody costs nothing', async () => {
        const { leader, engine } = await duel({
            leader: { species: 'Snorlax', moves: ['Hyper Beam'], script: [], statuses: SURE },
            foe: { species: 'Blissey', moves: ['Tackle'], script: [] },
            rounds: 1,
        });
        leader.statuses = [];
        // The resolver aims along the body's own facing, as the engine sets it.
        leader.direction = 'up';
        const results = CombatResolver.resolve(leader, cast('Hyper Beam', 'up'), engine);
        expect(results.some(result => result.hit)).toBe(false);
        expect(hasStatus(leader, 'recharging')).toBe(false);
    });

    it('the EoS recharge family and the later one all rest; the later two-turn moves charge instead', () => {
        for (const move of ['Hyper Beam', 'Giga Impact', 'Blast Burn', 'Frenzy Plant', 'Hydro Cannon', 'Rock Wrecker', 'Roar of Time', 'Prismatic Laser', 'Eternabeam', 'Meteor Assault']) {
            expect(getMoveMechanics(move), move).toMatchObject({ recharge: true, charge: false });
        }
        for (const move of ['Meteor Beam', 'Electro Shot', 'Sky Drop', 'Geomancy', 'Freeze Shock', 'Ice Burn']) {
            expect(getMoveMechanics(move), move).toMatchObject({ recharge: false, charge: true });
        }
    });
});

describe('Future Sight and Doom Desire: Set Damage on the turns it holds', () => {
    it('every swing lands for exactly 30 while Set Damage holds, and for its own damage after', async () => {
        const rounds = 8;
        const { rounds: log, leader, foe } = await duel({
            leader: {
                species: 'Alakazam',
                moves: ['Future Sight'],
                // Future Sight, then the regular attack every turn after.
                script: [cast('Future Sight', 'right'), ...Array.from({ length: rounds }, () => swing('right'))],
                statuses: SURE,
                level: 10,
            },
            foe: { species: 'Snorlax', moves: ['Tackle'], script: [], level: 50 },
            rounds,
        });

        // Round 1: the cast itself hits nobody and lays the status.
        expect(log[0].foeHp).toBe(foe.stats.maxHp);
        expect(log[0].leaderStatuses).toContain('setDamage');

        // Each later round's damage, with whether Set Damage held as the
        // leader was asked to swing (the clock has run by then).
        const hits = log.slice(1).map((round, i) => ({
            held: round.leaderStatusesAtPrompt.includes('setDamage'),
            damage: log[i].foeHp - round.foeHp,
        }));
        const whileHeld = hits.filter(hit => hit.held);
        const after = hits.filter(hit => !hit.held);
        expect(whileHeld.length).toBeGreaterThanOrEqual(BALANCE.setDamageTurns.min - 1);
        expect(whileHeld.length).toBeLessThanOrEqual(BALANCE.setDamageTurns.max);
        expect(whileHeld.every(hit => hit.damage === BALANCE.setDamageAmount)).toBe(true);
        // It wears off, and the swings go back to their own number.
        expect(after.length).toBeGreaterThan(0);
        expect(after.every(hit => hit.damage > 0 && hit.damage !== BALANCE.setDamageAmount)).toBe(true);
        expect(hasStatus(leader, 'setDamage')).toBe(false);
    });

    it('is typeless: a Normal swing under Set Damage still lands on a Ghost', async () => {
        const { leader, foe, engine } = await duel({
            leader: { species: 'Jirachi', moves: ['Doom Desire'], script: [], statuses: SURE },
            foe: { species: 'Gengar', moves: ['Tackle'], script: [] },
            rounds: 1,
        });
        foe.stats.hp = foe.stats.maxHp;
        CombatResolver.resolve(leader, cast('Doom Desire', 'right'), engine);
        expect(hasStatus(leader, 'setDamage')).toBe(true);
        expect(foe.stats.hp).toBe(foe.stats.maxHp);

        const [hit] = CombatResolver.resolve(leader, swing('right'), engine);
        expect(hit.damage).toBe(BALANCE.setDamageAmount);
        expect(hit.isCritical).toBeFalsy();
    });

    it('Wish is EoS’s Wish: a raised natural recovery on the user, nothing delayed', async () => {
        const { leader, engine } = await duel({
            leader: { species: 'Jirachi', moves: ['Wish'], script: [], statuses: SURE },
            foe: { species: 'Snorlax', moves: ['Tackle'], script: [] },
            rounds: 1,
        });
        CombatResolver.resolve(leader, cast('Wish', 'right'), engine);
        expect(hasStatus(leader, 'wish')).toBe(true);
    });
});
