import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine, hasStatus, statusRefused } from './status-engine';
import {
    abilityAvoidsTeammate,
    abilityTeamAccuracyScalar,
    abilityTeamCurer,
    abilityTeamHost,
    abilityTeamVeilAgainstStatDrop,
    abilityTeamVeilAgainstStatus,
    teammatesNear,
} from './ability-engine';
import { strikeHitChance } from './strike-inputs';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import { RemotePeerEntity } from './remote-peer-entity';
import { TurnEngine } from './turn-engine';
import type { DungeonEntity, EntityAction, EntityStatus, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { pushLog } from '../../../../../testing/log-text';
import { specRooms } from '../../../../../testing/spec-rooms';

/**
 * The team abilities (#6486, part 3): Healer, Flower Veil, Sweet Veil, Aroma
 * Veil, Telepathy, Victory Star and Hospitality. A dungeon has no "ally on
 * the field", so each reaches the holder's teammates within
 * `BALANCE.abilities.teamAbilityRadius` tiles (`teammatesNear`). Each is
 * proved through the real `CombatResolver` / `StatusEngine` / `TurnEngine`
 * where it is read, not only by its predicate (`ability-behaviour.spec.ts`'s
 * rule).
 */

const T = BALANCE.abilities;
const R = T.teamAbilityRadius;

/** Math.random pinned to 0.5: a 90-accuracy move hits, no crit at the base rate. */
const PINNED_RANDOM = 0.5;

type Side = 'player' | 'ally' | 'foe';

function body(id: string, speciesName: string, x: number, side: Side, ability?: string, y = 5): DungeonEntity {
    const stats = createEntityStats(speciesName, 20);
    if (ability) {
        stats.ability = ability;
        delete stats.secondAbility;
    }
    return {
        id,
        pokemonId: '0000',
        speciesName,
        position: { x, y },
        direction: 'right',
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

function state(type: StatusType): EntityStatus {
    return { type, turnsLeft: 5 };
}

function makeContext(entities: DungeonEntity[], rng: () => number = () => PINNED_RANDOM) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(rng);
    statusEngine.getFloorBodies = () => entities.filter(e => e.stats.hp > 0);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        getWeather: () => null,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getFloorBodies: () => entities.filter(e => e.stats.hp > 0),
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
    };
    return { context, messages, statusEngine };
}

const cast = (moveName: string, direction: EntityAction['direction'] = 'right'): EntityAction => ({
    type: 'attack',
    moveName,
    direction,
});

/** A confused swing, the way a teammate's move reaches its own side. */
const confusedCast = (moveName: string, direction: EntityAction['direction']): EntityAction => ({
    ...cast(moveName, direction),
    confused: true,
});

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('teammatesNear: the one read of "teammates near the holder"', () => {
    it('finds the living teammates within the radius on the holder\'s side, never the holder or a decoy', () => {
        const holder = body('player', 'Audino', 1, 'player');
        const near = body('partner', 'Pikachu', 1 + R, 'ally');
        const far = body('far', 'Pikachu', 2 + R, 'ally');
        const fallen = body('fallen', 'Pikachu', 2, 'ally');
        fallen.stats.hp = 0;
        const decoy = { ...body('decoy', 'Pikachu', 2, 'ally', undefined, 6), isDecoy: true };
        const foe = body('enemy-0', 'Rattata', 2, 'foe', undefined, 4);
        const found = teammatesNear(holder, [holder, near, far, fallen, decoy, foe]);
        expect(found.map(e => e.id)).toEqual(['partner']);
        // A foe's teammates are the foes beside it, never the leader.
        expect(teammatesNear(foe, [holder, near, foe, body('enemy-1', 'Rattata', 3, 'foe')]).map(e => e.id)).toEqual([
            'enemy-1',
        ]);
    });

    it('measures reach in Chebyshev tiles, as Bad Dreams does', () => {
        const holder = body('player', 'Audino', 5, 'player');
        const diagonal = body('partner', 'Pikachu', 5 + R, 'ally', undefined, 5 + R);
        expect(teammatesNear(holder, [holder, diagonal])).toHaveLength(1);
    });
});

describe('Healer: a chance each turn to cure a nearby teammate', () => {
    function tick(roll: number, patientX = 2, holderAbility = 'Healer') {
        const healer = body('partner', 'Audino', 1, 'ally', holderAbility);
        const patient = body('player', 'Pikachu', patientX, 'player');
        patient.statuses = [state('poison'), state('reflect')];
        let draws = 0;
        const engine = new StatusEngine(() => {
            draws++;
            return roll;
        });
        const messages: string[] = [];
        engine.tick(patient, pushLog(messages), { getEntitiesById: () => undefined, getFloorBodies: () => [healer, patient] });
        return { patient, healer, draws, messages };
    }

    it(`cures the harmful status on a roll under ${T.healerCureChance}, and leaves a Reflect standing`, () => {
        const { patient, messages, draws } = tick(T.healerCureChance - 0.01);
        expect(hasStatus(patient, 'poison')).toBe(false);
        expect(hasStatus(patient, 'reflect')).toBe(true);
        expect(draws).toBe(1);
        expect(messages.some(line => /Healer cured/.test(line))).toBe(true);
    });

    it('keeps the status on a roll at the chance or above', () => {
        const { patient, messages } = tick(T.healerCureChance);
        expect(hasStatus(patient, 'poison')).toBe(true);
        expect(messages.some(line => /Healer/.test(line))).toBe(false);
    });

    it('draws nothing without a holder in reach, or without the ability', () => {
        expect(tick(0, 2 + R).draws).toBe(0);
        expect(tick(0, 2 + R).patient.statuses?.some(s => s.type === 'poison')).toBe(true);
        expect(tick(0, 2, 'Regenerator').draws).toBe(0);
    });

    it('draws nothing when the teammate has nothing to cure', () => {
        const healer = body('partner', 'Audino', 1, 'ally', 'Healer');
        const patient = body('player', 'Pikachu', 2, 'player');
        patient.statuses = [state('reflect')];
        let draws = 0;
        new StatusEngine(() => (draws++, 0)).tick(patient, undefined, { getEntitiesById: () => undefined, getFloorBodies: () => [healer, patient] });
        expect(draws).toBe(0);
    });

    it('never cures its own holder, nor a foe beside it', () => {
        const healer = body('partner', 'Audino', 1, 'ally', 'Healer');
        const foe = body('enemy-0', 'Rattata', 2, 'foe');
        expect(abilityTeamCurer(healer, [healer, foe])).toBeUndefined();
        expect(abilityTeamCurer(foe, [healer, foe])).toBeUndefined();
    });
});

describe('Sweet Veil and Aroma Veil: what the team cannot be given', () => {
    it('keeps sleep and drowsiness off the holder and a teammate in reach, not one out of it', () => {
        const veil = body('partner', 'Swirlix', 1, 'ally', 'Sweet Veil');
        const near = body('player', 'Pikachu', 1 + R, 'player');
        const far = body('scout', 'Pikachu', 2 + R, 'ally');
        const foe = body('enemy-0', 'Gastly', 4, 'foe');
        const bodies = [veil, near, far, foe];
        for (const status of ['sleep', 'yawn', 'napping'] as const) {
            expect(statusRefused(veil, status, foe, undefined, null, bodies), status).toBe(true);
            expect(statusRefused(near, status, foe, undefined, null, bodies), status).toBe(true);
        }
        expect(statusRefused(far, 'sleep', foe, undefined, null, bodies)).toBe(false);
        // Nothing else.
        expect(statusRefused(near, 'poison', foe, undefined, null, bodies)).toBe(false);
        // Without the bodies, only the holder's own veil holds.
        expect(statusRefused(near, 'sleep', foe)).toBe(false);
        expect(statusRefused(veil, 'sleep', foe)).toBe(true);
    });

    it('turns a foe\'s Hypnosis away from the leader through the real resolver', () => {
        const leader = body('player', 'Pikachu', 1, 'player');
        const veil = body('partner', 'Swirlix', 1, 'ally', 'Sweet Veil', 6);
        const gastly = body('enemy-0', 'Gastly', 2, 'foe');
        gastly.direction = 'left';
        setGameplayRng(() => 0);
        const { context } = makeContext([leader, veil, gastly]);
        CombatResolver.resolve(gastly, cast('Hypnosis', 'left'), context);
        expect(hasStatus(leader, 'sleep')).toBe(false);

        const unveiled = body('player', 'Pikachu', 1, 'player');
        const bare = makeContext([unveiled, body('partner', 'Swirlix', 1, 'ally', 'Run Away', 6), gastly]);
        CombatResolver.resolve(gastly, cast('Hypnosis', 'left'), bare.context);
        expect(hasStatus(unveiled, 'sleep')).toBe(true);
    });

    it('keeps the foes\' side veiled too: a wild Swirlix guards the Gastly beside it', () => {
        const leader = body('player', 'Pikachu', 1, 'player');
        const gastly = body('enemy-0', 'Gastly', 2, 'foe');
        const veil = body('enemy-1', 'Swirlix', 3, 'foe', 'Sweet Veil');
        expect(statusRefused(gastly, 'sleep', leader, undefined, null, [leader, gastly, veil])).toBe(true);
    });

    it('Aroma Veil keeps Taunt, Encore, Torment, Disable and Heal Block off the team', () => {
        const veil = body('partner', 'Lechonk', 1, 'ally', 'Aroma Veil');
        const near = body('player', 'Pikachu', 2, 'player');
        near.stats.lastMoveUsed = 'Thunder Shock';
        const foe = body('enemy-0', 'Rattata', 3, 'foe');
        const bodies = [veil, near, foe];
        for (const status of ['taunt', 'encore', 'torment', 'disable', 'healBlock'] as const) {
            expect(abilityTeamVeilAgainstStatus(near, status, foe, bodies)?.ability, status).toBe('Aroma Veil');
            expect(statusRefused(near, status, foe, { moveName: 'Thunder Shock' }, null, bodies), status).toBe(true);
        }
        expect(abilityTeamVeilAgainstStatus(near, 'sleep', foe, bodies)).toBeUndefined();
    });

    it('a Mold Breaker foe walks past a teammate\'s veil, never the target\'s own', () => {
        const veil = body('partner', 'Swirlix', 1, 'ally', 'Sweet Veil');
        const near = body('player', 'Pikachu', 2, 'player');
        const breaker = body('enemy-0', 'Pinsir', 3, 'foe', 'Mold Breaker');
        expect(abilityTeamVeilAgainstStatus(near, 'sleep', breaker, [veil, near, breaker])).toBeUndefined();
        expect(abilityTeamVeilAgainstStatus(veil, 'sleep', breaker, [veil, near, breaker])?.ability).toBe('Sweet Veil');
    });
});

describe('Flower Veil: the Grass-type teammates kept whole', () => {
    function team(leaderSpecies = 'Bulbasaur', foeAbility?: string) {
        const leader = body('player', leaderSpecies, 1, 'player');
        const veil = body('partner', 'Flabébé', 1, 'ally', 'Flower Veil', 6);
        const foe = body('enemy-0', 'Rattata', 2, 'foe', foeAbility);
        foe.direction = 'left';
        return { leader, veil, foe, bodies: [leader, veil, foe] };
    }

    it('refuses another Pokémon\'s status on a Grass-type teammate, never the holder\'s own doing', () => {
        const { leader, veil, foe, bodies } = team();
        expect(statusRefused(leader, 'poison', foe, undefined, null, bodies)).toBe(true);
        expect(statusRefused(leader, 'sleep', foe, undefined, null, bodies)).toBe(true);
        // Its own doing passes (a Toxic Orb's self-poison, its own Rest).
        expect(abilityTeamVeilAgainstStatus(leader, 'poison', leader, bodies)).toBeUndefined();
        expect(abilityTeamVeilAgainstStatus(leader, 'napping', leader, bodies)).toBeUndefined();
        // Flabébé is Fairy-type: the veil does not cover it.
        expect(statusRefused(veil, 'poison', foe, undefined, null, bodies)).toBe(false);
    });

    it('does not guard a teammate that is not Grass-type', () => {
        const { leader, foe, bodies } = team('Pikachu');
        expect(statusRefused(leader, 'poison', foe, undefined, null, bodies)).toBe(false);
        expect(abilityTeamVeilAgainstStatDrop(leader, foe, bodies)).toBeUndefined();
    });

    it('stops a foe\'s Growl lowering a Grass-type leader\'s Attack, through the resolver', () => {
        const guarded = team();
        const { context, messages } = makeContext(guarded.bodies);
        const before = guarded.leader.stats.statStages?.atk ?? 10;
        CombatResolver.resolve(guarded.foe, cast('Growl', 'left'), context);
        expect(guarded.leader.stats.statStages?.atk ?? 10).toBe(before);
        expect(messages.some(line => /Flower Veil prevents stat loss/.test(line))).toBe(true);

        const bare = team('Pikachu');
        CombatResolver.resolve(bare.foe, cast('Growl', 'left'), makeContext(bare.bodies).context);
        expect(bare.leader.stats.statStages?.atk ?? 10).toBeLessThan(before);
    });

    it('lets a Mold Breaker foe lower it anyway', () => {
        const { leader, foe, bodies } = team('Bulbasaur', 'Mold Breaker');
        const before = leader.stats.statStages?.atk ?? 10;
        CombatResolver.resolve(foe, cast('Growl', 'left'), makeContext(bodies).context);
        expect(leader.stats.statStages?.atk ?? 10).toBeLessThan(before);
    });
});

describe('Telepathy: a teammate\'s hit passes it by', () => {
    it('reads only a teammate\'s strike, never its own or a foe\'s', () => {
        const holder = body('player', 'Elgyem', 1, 'player', 'Telepathy');
        const mate = body('partner', 'Pikachu', 2, 'ally');
        const foe = body('enemy-0', 'Rattata', 0, 'foe');
        expect(abilityAvoidsTeammate(mate, holder)).toBe(true);
        expect(abilityAvoidsTeammate(holder, holder)).toBe(false);
        expect(abilityAvoidsTeammate(foe, holder)).toBe(false);
        expect(abilityAvoidsTeammate(mate, body('player', 'Elgyem', 1, 'player', 'Synchronize'))).toBe(false);
    });

    it('takes nothing from a partner\'s Tackle, and says so, while a foe\'s Tackle still lands', () => {
        const holder = body('player', 'Elgyem', 1, 'player', 'Telepathy');
        const mate = body('partner', 'Machop', 2, 'ally');
        mate.direction = 'left';
        const { context, messages } = makeContext([holder, mate]);
        const hp = holder.stats.hp;
        const result = CombatResolver.resolve(mate, confusedCast('Tackle', 'left'), context);
        expect(holder.stats.hp).toBe(hp);
        expect(result[0]?.hit).toBe(false);
        expect(messages.some(line => /Telepathy/.test(line))).toBe(true);

        // The same swing hurts a leader without it.
        const plain = body('player', 'Elgyem', 1, 'player', 'Synchronize');
        CombatResolver.resolve(mate, confusedCast('Tackle', 'left'), makeContext([plain, mate]).context);
        expect(plain.stats.hp).toBeLessThan(plain.stats.maxHp);

        const foe = body('enemy-0', 'Machop', 2, 'foe');
        foe.direction = 'left';
        CombatResolver.resolve(foe, cast('Tackle', 'left'), makeContext([holder, foe]).context);
        expect(holder.stats.hp).toBeLessThan(hp);
    });

    it('takes nothing from a partner\'s Earthquake or Explosion, which hit everyone around', () => {
        for (const move of ['Earthquake', 'Explosion']) {
            const holder = body('player', 'Elgyem', 1, 'player', 'Telepathy');
            const plain = body('scout', 'Pikachu', 3, 'ally');
            const mate = body('partner', 'Golem', 2, 'ally');
            plain.stats.hp = plain.stats.maxHp = holder.stats.hp = holder.stats.maxHp = 999;
            const ctx = makeContext([holder, plain, mate]);
            ctx.context.getRoomIndex = specRooms(0);
            CombatResolver.resolve(mate, cast(move), ctx.context);
            expect(holder.stats.hp, move).toBe(999);
            expect(plain.stats.hp, move).toBeLessThan(999);
        }
    });

    it('lets a teammate\'s status move through', () => {
        const holder = body('player', 'Elgyem', 1, 'player', 'Telepathy');
        const mate = body('partner', 'Pikachu', 2, 'ally');
        mate.direction = 'left';
        setGameplayRng(() => 0);
        CombatResolver.resolve(mate, confusedCast('Thunder Wave', 'left'), makeContext([holder, mate]).context);
        expect(hasStatus(holder, 'paralysis')).toBe(true);
    });
});

describe('Victory Star: the team hits a tenth more often', () => {
    it(`scales the holder's and a nearby teammate's hit chance by ${T.victoryStarAccuracyScalar}, never a foe's`, () => {
        const star = body('partner', 'Victini', 1, 'ally', 'Victory Star');
        const near = body('player', 'Pikachu', 1 + R, 'player');
        const far = body('scout', 'Pikachu', 2 + R, 'ally');
        const foe = body('enemy-0', 'Rattata', 3, 'foe');
        const bodies = [star, near, far, foe];
        expect(abilityTeamAccuracyScalar(star, bodies)).toBe(T.victoryStarAccuracyScalar);
        expect(abilityTeamAccuracyScalar(near, bodies)).toBe(T.victoryStarAccuracyScalar);
        expect(abilityTeamAccuracyScalar(far, bodies)).toBe(1);
        expect(abilityTeamAccuracyScalar(foe, bodies)).toBe(1);
        // Two holders do not stack.
        const second = body('second', 'Victini', 2, 'ally', 'Victory Star', 6);
        expect(abilityTeamAccuracyScalar(near, [...bodies, second])).toBe(T.victoryStarAccuracyScalar);
    });

    it('moves the threshold of the one accuracy draw, never the number of draws', () => {
        const leader = body('player', 'Pikachu', 1, 'player');
        const foe = body('enemy-0', 'Rattata', 2, 'foe');
        const p = strikeHitChance(70, leader, foe);
        expect(p).toBeLessThan(1 / T.victoryStarAccuracyScalar);
        const roll = (p * (1 + T.victoryStarAccuracyScalar)) / 2;
        const check = (bodies: DungeonEntity[]) => {
            let draws = 0;
            setGameplayRng(() => (draws++, roll));
            const hit = CombatResolver['checkAccuracy'](70, leader, foe, null, undefined, makeContext(bodies).context);
            return { hit, draws };
        };
        expect(check([leader, foe])).toEqual({ hit: false, draws: 1 });
        const star = body('partner', 'Victini', 1, 'ally', 'Victory Star', 6);
        expect(check([leader, star, foe])).toEqual({ hit: true, draws: 1 });
    });
});

describe('Hospitality: the team gets HP back as a floor begins', () => {
    function makeEngine(hostAbility = 'Hospitality') {
        const messages: string[] = [];
        const store = { syncEntities: () => undefined, addMessage: pushLog(messages), turnNumber: () => 1 };
        const grid = new EntityGrid();
        const leader = body('player', 'Pikachu', 1, 'player');
        const host = body('partner', 'Sinistcha', 2, 'ally', hostAbility);
        const scout = body('scout', 'Pikachu', 3 + R, 'ally');
        for (const entity of [leader, host, scout]) entity.stats.hp = Math.floor(entity.stats.maxHp / 2);
        grid.add(leader);
        grid.add(host);
        grid.add(scout);
        const floor = { getTileAt: (x: number, y: number) => (x >= 0 && y >= 0 && x < 20 && y < 20 ? { type: 2 } : null) };
        const engine = new TurnEngine(store as never, grid, floor as never, leader as never, {} as never);
        const wild = body('enemy-0', 'Rattata', 1, 'foe', undefined, 6);
        wild.stats.hp = 1;
        engine.setEnemies([wild]);
        const enterFloor = () => (engine as unknown as { applyHospitality(): void }).applyHospitality();
        return { engine, grid, leader, host, scout, wild, messages, enterFloor };
    }

    it(`gives a nearby teammate ${T.hospitalityHealFraction} of its maximum HP, not the host or anyone out of reach`, () => {
        const { leader, host, scout, wild, messages, enterFloor } = makeEngine();
        const [leaderHp, hostHp, scoutHp] = [leader.stats.hp, host.stats.hp, scout.stats.hp];
        enterFloor();
        expect(leader.stats.hp - leaderHp).toBe(Math.floor(leader.stats.maxHp * T.hospitalityHealFraction));
        expect(host.stats.hp).toBe(hostHp);
        expect(scout.stats.hp).toBe(scoutHp);
        // A foe beside the host is nobody's guest.
        expect(wild.stats.hp).toBe(1);
        expect(messages.some(line => /Hospitality restored/.test(line))).toBe(true);
    });

    it('heals nobody under Heal Block, and nothing without the ability', () => {
        const blocked = makeEngine();
        blocked.leader.statuses = [state('healBlock')];
        const hp = blocked.leader.stats.hp;
        blocked.enterFloor();
        expect(blocked.leader.stats.hp).toBe(hp);

        const plain = makeEngine('Run Away');
        const plainHp = plain.leader.stats.hp;
        plain.enterFloor();
        expect(plain.leader.stats.hp).toBe(plainHp);
        expect(plain.messages).toEqual([]);
    });

    /**
     * In a party the other player's body is a mirror built from presence,
     * after the floor's entry abilities have run: its Hospitality reaches our
     * leader as it arrives, on our own game.
     */
    describe('from a teammate player', () => {
        function arriving(ability: string, x: number, id = 'friend') {
            const mirror = new RemotePeerEntity(id, 'Eevee', 20, { x, y: 5 });
            mirror.stats.ability = ability;
            delete mirror.stats.secondAbility;
            return mirror;
        }

        it('heals our leader as it arrives, once a floor, and never the mirror', () => {
            const { engine, grid, leader, messages } = makeEngine('Run Away');
            const hp = leader.stats.hp;
            const healed = Math.floor(leader.stats.maxHp * T.hospitalityHealFraction);
            const mirror = arriving('Hospitality', 2);
            mirror.position.y = 6;
            mirror.stats.hp = 1;
            grid.add(mirror);
            engine.teammateArrived(mirror);
            engine.teammateArrived(mirror);
            expect(leader.stats.hp).toBe(hp + healed);
            expect(mirror.stats.hp).toBe(1);
            expect(messages.filter(line => /Hospitality restored/.test(line))).toHaveLength(1);
            // A second host on the same floor adds nothing.
            const second = arriving('Hospitality', 2, 'second');
            second.position.y = 4;
            grid.add(second);
            engine.teammateArrived(second);
            expect(leader.stats.hp).toBe(hp + healed);
        });

        it('keeps the team abilities’ reach, and does nothing without the ability', () => {
            for (const [ability, x] of [['Hospitality', 2 + R], ['Run Away', 2]] as const) {
                const { engine, grid, leader, messages } = makeEngine('Run Away');
                const hp = leader.stats.hp;
                const mirror = arriving(ability, x);
                mirror.position.y = 6;
                grid.add(mirror);
                engine.teammateArrived(mirror);
                expect(leader.stats.hp).toBe(hp);
                expect(messages).toEqual([]);
            }
        });

        it('says nothing on the host’s own screen: the guest’s game heals its own', () => {
            const { grid, leader, enterFloor, messages } = makeEngine('Run Away');
            leader.stats.hp = leader.stats.maxHp;
            leader.stats.ability = 'Hospitality';
            const guest = arriving('Run Away', 2);
            guest.position.y = 6;
            guest.stats.hp = 1;
            grid.add(guest);
            enterFloor();
            expect(guest.stats.hp).toBe(1);
            expect(messages.filter(line => /Eevee/.test(line))).toEqual([]);
        });

        it('a teammate’s Commander orders our Dondozo once', () => {
            const { engine, grid, leader } = makeEngine('Run Away');
            Object.assign(leader, { speciesName: 'Dondozo' });
            const mirror = arriving('Commander', 2);
            mirror.position.y = 6;
            grid.add(mirror);
            const before = leader.stats.statStages.atk;
            engine.teammateArrived(mirror);
            const raised = leader.stats.statStages.atk;
            expect(raised).toBeGreaterThan(before);
            engine.teammateArrived(mirror);
            expect(leader.stats.statStages.atk).toBe(raised);
        });
    });

    it('answers with one host however many stand near, and never with the host for itself', () => {
        const host = body('partner', 'Sinistcha', 2, 'ally', 'Hospitality');
        const second = body('second', 'Poltchageist', 2, 'ally', 'Hospitality', 6);
        const guest = body('player', 'Pikachu', 1, 'player');
        expect(abilityTeamHost(guest, [guest, host, second])?.holder.id).toBe('partner');
        expect(abilityTeamHost(host, [host])).toBeUndefined();
    });
});
