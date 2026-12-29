import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { StatusEngine, STATUS_META, isCharged, losesTurnOutright } from './status-engine';
import { abilityCommandedPartner, abilityDanceCopiers, isDanceMove } from './ability-engine';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { pushLog, pushLogKeys } from '../../../../../testing/log-text';
import { KEEPER_AWAY, shopkeeperBoard } from '../../../../../testing/shopkeeper-board';

/**
 * Charge, copying and partners (#6486, part 21): Wind Power and
 * Electromorphosis lay the new `charged` status, which a holder's next
 * Electric-type move spends for double damage; Dancer copies a dance
 * used near it; Commander raises a Dondozo teammate's stats as a floor
 * begins. RKS System is declined (no Memory items).
 */

/** The seeded stream pinned: moves hit, no crit at the base rate. */
const PINNED_RANDOM = 0.5;

/** One main-series stage on the engine's 0–20 scale. */
const STAGE = BALANCE.pmdStagesPerMainlineStage;

const TUNING = BALANCE.abilities;

type Side = 'player' | 'ally' | 'foe';

function body(id: string, speciesName: string, x: number, side: Side, ability = 'Synchronize', y = 5): DungeonEntity {
    const stats = createEntityStats(speciesName, 30);
    stats.ability = ability;
    delete stats.secondAbility;
    // Room for any hit here to leave it standing.
    stats.maxHp = 900;
    stats.hp = 900;
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { x, y },
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function makeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const keys: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    statusEngine.getFloorBodies = () => entities.filter(e => e.stats.hp > 0);
    const say = pushLog(messages);
    const sayKey = pushLogKeys(keys);
    const addMessage = ((key: never, params: never) => {
        say(key, params);
        sayKey(key, params);
    }) as TurnEngineContext['addMessage'];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => null,
        addMessage,
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getFloorBodies: () => entities.filter(e => e.stats.hp > 0),
        applyStatusToEntity: (target, status, source, data) => statusEngine.apply(target, status, addMessage, source, data),
        cureStatusOnEntity: (target, status) => statusEngine.cure(target, status, addMessage),
    };
    return { context, messages, keys };
}

const cast = (moveName: string | undefined): EntityAction => ({
    type: 'attack',
    ...(moveName ? { moveName } : {}),
    direction: 'right',
});

/** `attacker` at (1,5) strikes `holder` at (2,5). */
function strike(attacker: DungeonEntity, holder: DungeonEntity, moveName?: string) {
    const { context, messages, keys } = makeContext([attacker, holder]);
    const [result] = CombatResolver.resolve(attacker, cast(moveName), context);
    return { result, messages, keys, context };
}

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('the charged status', () => {
    it('is beneficial and untimed, with an icon and a line of its own', () => {
        expect(STATUS_META.charged).toMatchObject({ beneficial: true, major: false, duration: null });
    });
});

describe('Wind Power and Electromorphosis charge their holder when hit', () => {
    it('Wind Power: a wind move charges it, and the status rides the result', () => {
        const leader = body('player', 'Pidgeot', 1, 'player');
        const holder = body('enemy-0', 'Kilowattrel', 2, 'foe', 'Wind Power');
        const { result, keys } = strike(leader, holder, 'Gust');
        expect(result?.hit).toBe(true);
        expect(isCharged(holder)).toBe(true);
        expect(result?.statusApplied).toContain('charged');
        expect(keys).toContain('dungeon.log.ability.hit-stats');
        expect(keys).toContain('dungeon.log.status.charged.applied');
    });

    it('Wind Power: any other hit charges nothing', () => {
        const leader = body('player', 'Pidgeot', 1, 'player');
        const holder = body('enemy-0', 'Kilowattrel', 2, 'foe', 'Wind Power');
        strike(leader, holder);
        expect(isCharged(holder)).toBe(false);
        strike(leader, holder, 'Ember');
        expect(isCharged(holder)).toBe(false);
    });

    it('Electromorphosis: any hit charges it, the regular attack too', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('enemy-0', 'Bellibolt', 2, 'foe', 'Electromorphosis');
        strike(leader, holder);
        expect(isCharged(holder)).toBe(true);
    });

    it('a body with neither is never charged, and the stream is not touched by the holder', () => {
        const draws: number[] = [];
        setGameplayRng(() => {
            draws.push(PINNED_RANDOM);
            return PINNED_RANDOM;
        });
        const leader = body('player', 'Mew', 1, 'player');
        const plain = body('enemy-0', 'Bellibolt', 2, 'foe');
        strike(leader, plain, 'Gust');
        const plainDraws = draws.length;
        draws.length = 0;
        const holder = body('enemy-0', 'Bellibolt', 2, 'foe', 'Electromorphosis');
        strike(leader, holder, 'Gust');
        expect(isCharged(plain)).toBe(false);
        expect(draws.length).toBe(plainDraws);
    });
});

describe('a charged body’s next Electric-type move', () => {
    function charged(moveName: string, withCharge: boolean) {
        const attacker = body('player', 'Bellibolt', 1, 'player');
        const target = body('enemy-0', 'Mew', 2, 'foe');
        if (withCharge) attacker.statuses!.push({ type: 'charged', turnsLeft: -1 });
        const { result, keys } = strike(attacker, target, moveName);
        return { attacker, target, result, keys };
    }

    it(`deals ${TUNING.chargedPowerScalar} times the damage, and spends the charge`, () => {
        const plain = charged('Thunder Shock', false);
        const boosted = charged('Thunder Shock', true);
        expect(boosted.result?.damage).toBeGreaterThan(plain.result!.damage);
        expect(boosted.result!.damage / plain.result!.damage).toBeCloseTo(TUNING.chargedPowerScalar, 0);
        expect(isCharged(boosted.attacker)).toBe(false);
        expect(boosted.keys).toContain('dungeon.log.status.charged.expired');
    });

    it('another type, a status move or the regular attack keeps the charge and is not powered up', () => {
        for (const moveName of ['Tackle', 'Thunder Wave', undefined]) {
            const attacker = body('player', 'Bellibolt', 1, 'player');
            attacker.statuses!.push({ type: 'charged', turnsLeft: -1 });
            const target = body('enemy-0', 'Mew', 2, 'foe');
            strike(attacker, target, moveName);
            expect(isCharged(attacker), String(moveName)).toBe(true);
        }
    });

    it('a miss still spends it', () => {
        setGameplayRng(() => 0.999);
        const { attacker } = charged('Zap Cannon', true);
        expect(isCharged(attacker)).toBe(false);
    });
});

describe('the rules (ability-engine)', () => {
    it('reads the dex’s dance flag', () => {
        expect(isDanceMove('Swords Dance')).toBe(true);
        expect(isDanceMove('Fiery Dance')).toBe(true);
        expect(isDanceMove('Tackle')).toBe(false);
        expect(isDanceMove(undefined)).toBe(false);
    });

    it('Dancer: holders in reach on either side, never the user, a fallen one or one out of reach', () => {
        const user = body('player', 'Mew', 5, 'player');
        const foe = body('enemy-0', 'Oricorio', 5 + TUNING.dancerRadius, 'foe', 'Dancer');
        const ally = body('ally-1', 'Oricorio', 4, 'ally', 'Dancer');
        const far = body('enemy-1', 'Oricorio', 6 + TUNING.dancerRadius, 'foe', 'Dancer');
        const fallen = body('enemy-2', 'Oricorio', 6, 'foe', 'Dancer');
        fallen.stats.hp = 0;
        const copiers = abilityDanceCopiers(user, [user, foe, ally, far, fallen]);
        expect(copiers.map(copier => copier.holder.id)).toEqual(['enemy-0', 'ally-1']);
        expect(abilityDanceCopiers(foe, [foe])).toEqual([]);
    });

    it('Commander: a Dondozo on the holder’s side in the team reach, nobody else', () => {
        const dondozo = body('ally-1', 'Dondozo', 3, 'ally');
        const holder = body('ally-2', 'Tatsugiri', 3 + TUNING.teamAbilityRadius, 'ally', 'Commander');
        expect(abilityCommandedPartner(dondozo, [dondozo, holder])).toMatchObject({ holder, ability: 'Commander' });
        const foe = body('enemy-0', 'Tatsugiri', 4, 'foe', 'Commander');
        expect(abilityCommandedPartner(dondozo, [dondozo, foe])).toBeUndefined();
        const mew = body('ally-3', 'Mew', 4, 'ally');
        expect(abilityCommandedPartner(mew, [mew, holder])).toBeUndefined();
        holder.position = { x: 4 + TUNING.teamAbilityRadius, y: 5 };
        expect(abilityCommandedPartner(dondozo, [dondozo, holder])).toBeUndefined();
    });

    it('losesTurnOutright reads the rule-taking states, never a roll', () => {
        const mew = body('player', 'Mew', 1, 'player');
        expect(losesTurnOutright(mew)).toBe(false);
        mew.statuses!.push({ type: 'paralysis', turnsLeft: 3 });
        expect(losesTurnOutright(mew)).toBe(false);
        mew.statuses!.push({ type: 'sleep', turnsLeft: 3 });
        expect(losesTurnOutright(mew)).toBe(true);
    });
});

/** A bare engine on one floor: the leader, a partner, a grid. */
function makeEngine(leader: DungeonEntity, ...rest: DungeonEntity[]) {
    const messages: string[] = [];
    const keys: string[] = [];
    const log = pushLog(messages);
    const logKey = pushLogKeys(keys);
    const store = {
        inventory: () => [],
        addMessage: (key: string, params?: Record<string, unknown>) => {
            log(key, params as never);
            logKey(key, params as never);
        },
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        // The raise record's clock (`TurnEngine.noteStatsRose`).
        turnNumber: () => 1,
        setPhase: () => undefined,
        allyTacticFor: () => 'normal' as const,
        dungeonActive: () => true,
    };
    const grid = new EntityGrid();
    const floor = { getTileAt: (x: number, y: number) => (x >= 0 && y >= 0 && x < 30 && y < 30 ? { type: 2 } : null) };
    const engine = new TurnEngine(store as never, grid, floor as never, leader as never, {} as never);
    (engine as never as { running: boolean }).running = true;
    grid.add(leader);
    for (const other of rest) grid.add(other);
    engine.setEnemies(rest.filter(other => !other.isAlly));
    const enterFloor = (arrivals: DungeonEntity[]) =>
        (engine as unknown as { applyFloorEntryAbilities(arrivals: DungeonEntity[]): void }).applyFloorEntryAbilities(arrivals);
    const answerDance = (user: DungeonEntity, action: EntityAction) =>
        (engine as unknown as { answerDance(user: DungeonEntity, action: EntityAction): Promise<void> }).answerDance(user, action);
    return { engine, messages, keys, enterFloor, answerDance };
}

describe('Commander on floor entry (TurnEngine.applyFloorEntryAbilities)', () => {
    it('raises a Dondozo teammate’s four battle stats two stages and its speed a level, once a floor', () => {
        const leader = body('player', 'Dondozo', 1, 'player');
        const holder = body('ally-1', 'Tatsugiri', 2, 'ally', 'Commander');
        const { keys, enterFloor } = makeEngine(leader, holder);
        enterFloor([leader, holder]);
        const raised = TUNING.commanderStages * STAGE;
        expect(leader.stats.statStages).toMatchObject({ atk: 10 + raised, def: 10 + raised, spAtk: 10 + raised, spDef: 10 + raised });
        expect(leader.stats.travelSpeed).toBe(2);
        expect(keys.filter(key => key === 'dungeon.log.ability.commander')).toHaveLength(1);
        // A second arrival on the same floor gives nothing more.
        enterFloor([holder]);
        expect(leader.stats.statStages.atk).toBe(10 + raised);
        expect(keys.filter(key => key === 'dungeon.log.ability.commander')).toHaveLength(1);
        // The holder itself is not raised.
        expect(holder.stats.statStages.atk).toBe(10);
    });

    it('a foe’s Commander does not reach the player’s Dondozo', () => {
        const leader = body('player', 'Dondozo', 1, 'player');
        const foe = body('enemy-0', 'Tatsugiri', 2, 'foe', 'Commander');
        const { enterFloor } = makeEngine(leader, foe);
        enterFloor([leader, foe]);
        expect(leader.stats.statStages.atk).toBe(10);
    });
});

describe('Dancer copies a dance (TurnEngine.answerDance)', () => {
    it('a holder in reach uses the same dance at once, for no PP, once a turn', async () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('ally-1', 'Oricorio', 2, 'ally', 'Dancer');
        const { keys, answerDance } = makeEngine(leader, holder);
        await answerDance(leader, cast('Swords Dance'));
        const danced = holder.stats.statStages.atk;
        expect(danced).toBeGreaterThan(10);
        expect(keys).toContain('dungeon.log.ability.dancer');
        await answerDance(leader, cast('Swords Dance'));
        expect(holder.stats.statStages.atk).toBe(danced);
    });

    it('a copy (a called move) is never copied, and a move that is no dance sets nothing off', async () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('ally-1', 'Oricorio', 2, 'ally', 'Dancer');
        const { keys, answerDance } = makeEngine(leader, holder);
        await answerDance(leader, { ...cast('Swords Dance'), calledMove: true });
        await answerDance(leader, cast('Tackle'));
        expect(holder.stats.statStages.atk).toBe(10);
        expect(keys).not.toContain('dungeon.log.ability.dancer');
    });

    it('a sleeping holder, a dance that costs HP and a party floor copy nothing', async () => {
        const leader = body('player', 'Mew', 1, 'player');
        const holder = body('ally-1', 'Oricorio', 2, 'ally', 'Dancer');
        holder.statuses!.push({ type: 'sleep', turnsLeft: 5 });
        const asleep = makeEngine(leader, holder);
        await asleep.answerDance(leader, cast('Swords Dance'));
        expect(holder.stats.statStages.atk).toBe(10);
        holder.statuses = [];
        const hpBefore = holder.stats.hp;
        await makeEngine(leader, holder).answerDance(leader, cast('Clangorous Soul'));
        expect(holder.stats.hp).toBe(hpBefore);
        const party = makeEngine(leader, holder);
        party.engine.puppetEnemyPhase = () => false;
        await party.answerDance(leader, cast('Swords Dance'));
        expect(holder.stats.statStages.atk).toBe(10);
    });

    it('a foe’s holder turns to face the foe that danced', async () => {
        const leader = body('player', 'Mew', 1, 'player');
        const foe = body('enemy-0', 'Oricorio', 3, 'foe', 'Dancer', 7);
        foe.direction = 'right';
        const { answerDance } = makeEngine(leader, foe);
        await answerDance(leader, cast('Swords Dance'));
        expect(foe.direction).toBe('up-left');
        expect(foe.stats.statStages.atk).toBeGreaterThan(10);
    });
});

describe('an ally’s two-turn release and Dancer copy spare a calm shopkeeper', () => {
    /** An ally that stored a Meteor Beam to the right, the foe gone since. */
    function charged(keeperCalm: boolean) {
        const board = shopkeeperBoard({ moves: ['Meteor Beam'], keeperAt: { x: 8, y: 5 }, foeAt: null, keeperCalm });
        board.ally.stats.charging = { moveName: 'Meteor Beam', direction: 'right' };
        return board;
    }

    it('the release spends the charge and fails', async () => {
        const board = charged(true);
        await board.turn({ type: 'wait' });
        expect(board.ally.stats.charging).toBeUndefined();
        expect(board.swings).toEqual([]);
        expect(board.keys.slice(-2)).toEqual(['dungeon.log.combat.unleashed', 'dungeon.log.combat.failed']);
        expect(board.keeperHurt()).toBe(false);
    });

    it('the release fires at a hostile keeper', async () => {
        const board = charged(false);
        await board.turn({ type: 'wait' });
        expect(board.swings).toEqual(['Meteor Beam']);
        expect(board.keeperHurt()).toBe(true);
    });

    /** An ally with Dancer beside the leader, facing `keeperAt`'s side of the room. */
    function dancer(keeperAt: { x: number; y: number }) {
        const board = shopkeeperBoard({ moves: ['Tackle'], keeperAt, foeAt: null });
        board.ally.stats.ability = 'Dancer';
        board.moveTo(board.leader, { x: 4, y: 5 });
        return board;
    }

    it('a dance that would reach only him is skipped with no line, and a later one is still copied', async () => {
        const board = dancer({ x: 6, y: 5 });
        await board.answerDance(board.leader, 'Fiery Dance');
        expect(board.swings).toEqual([]);
        expect(board.keys).not.toContain('dungeon.log.ability.dancer');
        await board.answerDance(board.leader, 'Swords Dance');
        expect(board.swings).toEqual(['Swords Dance']);
    });

    it('with him out of reach the same dance is copied', async () => {
        const board = dancer(KEEPER_AWAY);
        await board.answerDance(board.leader, 'Teeter Dance');
        expect(board.swings).toEqual(['Teeter Dance']);
        expect(board.keys).toContain('dungeon.log.ability.dancer');
    });

    it('a dance that reaches a foe is copied beside him, and leaves him unhurt', async () => {
        const board = shopkeeperBoard({ moves: ['Tackle'], foeAt: { x: 4, y: 5 } });
        board.ally.stats.ability = 'Dancer';
        await board.answerDance(board.foe, 'Teeter Dance');
        expect(board.swings).toEqual(['Teeter Dance']);
        expect(board.keeper.statuses).toEqual([]);
        expect(board.keeperHurt()).toBe(false);
    });
});
