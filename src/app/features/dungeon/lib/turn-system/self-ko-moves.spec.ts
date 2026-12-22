import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import { captureBoard, statsAfterRebuild, type PartyCarry } from './leader-switch';
import { liveTypes } from './live-types';
import { StatusEngine } from './status-engine';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';
import {
    EOS_EXPLOSION_FOE_DAMAGE,
    EOS_EXPLOSIONS,
    getMoveMechanics,
} from '../../../../shared/lib/pokemon-data';
import { setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Self-KO and HP cost through the real `CombatResolver` (parent #5461, doc
 * 83 §3.16 and §4.5). Combat reads what a move costs its user off the
 * mechanics profile (`move-rules/self-ko.ts`, its `explosion` and `hpCost`),
 * and those are Explorers of Sky's, read from the ROM:
 *
 * - Explosion and Self-Destruct are `TryExplosion`, radius 2 and 1. Every
 *   body in the square and the user itself take the blast: a team member
 *   half its current HP, anyone else 80 or 40, a Fire type half of either.
 *   No EoS move faints its own user outright. Damp anywhere on the floor,
 *   or rain, stops the whole explosion.
 * - Memento leaves its user at 1 HP and warps it, when it lands.
 * - Healing Wish leaves its user at 1 HP, even with nobody to heal.
 * - A Ghost's Curse halves its user's current HP, never below 1.
 * - Belly Drum costs Belly, Substitute nothing.
 *
 * The moves EoS never had take doc 83 §4.5's rule: Misty Explosion is
 * Self-Destruct's blast, Final Gambit leaves 1 HP, and the mainline prices
 * (Steel Beam, Chloroblast, Clangorous Soul, Fillet Away, Shed Tail) keep
 * their share of max HP without taking the user below 1 HP, an up-front one
 * failing at no cost when the user cannot pay.
 *
 * Every draw is pinned at 0.5: each move here lands (accuracy 90% or more,
 * or a sure hit), and no strike is critical (rate 0.12).
 */

const PINNED = 0.5;
const MAX_HP = 300;

function body(
    id: string,
    species: string,
    at: { x: number; y: number },
    flags: Partial<DungeonEntity> = {},
): DungeonEntity {
    const stats = createEntityStats(species, 30);
    // No ability unless a test gives one: Sturdy, Damp or a contact
    // reaction would move the HP this spec reads.
    stats.ability = undefined;
    stats.maxHp = MAX_HP;
    stats.hp = MAX_HP;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { ...at },
        direction: 'right',
        stats,
        statuses: [],
        moves: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

interface Board {
    readonly context: TurnEngineContext;
    readonly messages: string[];
    readonly warped: string[];
}

/** A board of `entities` on open ground, optionally in `weather`. */
function board(entities: DungeonEntity[], opts: { weather?: string } = {}): Board {
    const messages: string[] = [];
    const warped: string[] = [];
    const team = entities.filter(e => e.isPlayer || e.isAlly);
    const context: TurnEngineContext = {
        getEntityAt: pos =>
            entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: () => true,
        getTeamLeader: () => team.find(e => e.isPlayer),
        getAllAllies: () => team.filter(e => !e.isPlayer),
        getAllEnemies: () => entities.filter(e => !e.isPlayer && !e.isAlly),
        getWeather: () => (opts.weather ?? 'clear') as ReturnType<NonNullable<TurnEngineContext['getWeather']>>,
        warpEntity: entity => {
            warped.push(entity.id);
            return true;
        },
        payBelly: () => 'paid',
    };
    return { context, messages, warped };
}

function use(user: DungeonEntity, moveName: string, { context }: Board) {
    setGameplayRng(() => PINNED);
    return CombatResolver.resolve(user, { type: 'attack', moveName, direction: user.direction }, context);
}

const lost = (entity: DungeonEntity): number => MAX_HP - entity.stats.hp;

describe('self-KO moves: explosions (EoS TryExplosion)', () => {
    it('Explosion catches every body within two tiles and its own user: half a teammate, 80 a foe', () => {
        const user = body('user', 'Geodude', { x: 5, y: 5 }, { isPlayer: true });
        const ally = body('ally', 'Machop', { x: 4, y: 5 }, { isAlly: true });
        const near = body('near', 'Rattata', { x: 6, y: 5 });
        const far = body('far', 'Pidgey', { x: 7, y: 7 });
        const fire = body('fire', 'Growlithe', { x: 5, y: 3 });
        const ghost = body('ghost', 'Gastly', { x: 3, y: 4 });
        const out = body('out', 'Zubat', { x: 8, y: 5 });
        ally.stats.hp = 101;
        const b = board([user, ally, near, far, fire, ghost, out]);

        use(user, 'Explosion', b);

        expect(lost(near)).toBe(80);
        expect(lost(far)).toBe(80);
        // A Fire type takes half; EoS's fixed bite reads no type matchup, so a Ghost is hit.
        expect(lost(fire)).toBe(40);
        expect(lost(ghost)).toBe(80);
        expect(out.stats.hp).toBe(MAX_HP);
        // A teammate loses half its CURRENT HP, rounded down.
        expect(ally.stats.hp).toBe(101 - 50);
        // …and so does the user: no Explorers of Sky move faints its own user.
        expect(user.stats.hp).toBe(MAX_HP / 2);
        expect(b.messages.join(' ')).toMatch(/exploded/);
    });

    it('Self-Destruct reaches one tile and bites a foe for 40', () => {
        const user = body('user', 'Geodude', { x: 5, y: 5 }, { isPlayer: true });
        const near = body('near', 'Rattata', { x: 6, y: 6 });
        const far = body('far', 'Pidgey', { x: 7, y: 5 });
        const b = board([user, near, far]);

        use(user, 'Self-Destruct', b);

        expect(lost(near)).toBe(EOS_EXPLOSION_FOE_DAMAGE[1]);
        expect(far.stats.hp).toBe(MAX_HP);
        expect(user.stats.hp).toBe(MAX_HP / 2);
    });

    it('an explosion with nobody around still catches its user', () => {
        const user = body('user', 'Voltorb', { x: 5, y: 5 }, { isPlayer: true });
        const b = board([user]);
        use(user, 'Self-Destruct', b);
        expect(user.stats.hp).toBe(MAX_HP / 2);
    });

    it('a teammate on 1 HP still loses 1 to its own blast and faints', () => {
        const user = body('user', 'Voltorb', { x: 5, y: 5 }, { isPlayer: true });
        user.stats.hp = 1;
        const b = board([user]);
        use(user, 'Self-Destruct', b);
        expect(user.stats.hp).toBe(0);
    });

    it('one-shot risk: an enemy Explosion at two tiles takes half a full-HP teammate, never all of it', () => {
        const enemy = body('enemy', 'Graveler', { x: 5, y: 5 });
        const leader = body('leader', 'Pikachu', { x: 7, y: 6 }, { isPlayer: true });
        const partner = body('partner', 'Charmander', { x: 4, y: 4 }, { isAlly: true });
        const b = board([enemy, leader, partner]);

        use(enemy, 'Explosion', b);

        expect(leader.stats.hp).toBe(MAX_HP / 2);
        // Fire halves the half.
        expect(partner.stats.hp).toBe(MAX_HP - Math.floor(MAX_HP / 2 / 2));
        // The enemy itself is not on the team: it takes the flat 80.
        expect(lost(enemy)).toBe(EOS_EXPLOSION_FOE_DAMAGE[2]);
    });

    it('an enemy whose HP is under the flat bite is blown away by its own Explosion', () => {
        const enemy = body('enemy', 'Graveler', { x: 5, y: 5 });
        enemy.stats.hp = 60;
        const b = board([enemy]);
        use(enemy, 'Explosion', b);
        expect(enemy.stats.hp).toBe(0);
    });

    it('Damp anywhere on the floor stops the whole explosion: nobody is hurt, the user included', () => {
        const user = body('user', 'Geodude', { x: 5, y: 5 }, { isPlayer: true });
        const near = body('near', 'Rattata', { x: 6, y: 5 });
        const psyduck = body('psyduck', 'Psyduck', { x: 20, y: 20 });
        psyduck.stats.ability = 'Damp';
        const b = board([user, near, psyduck]);

        const [result] = use(user, 'Explosion', b);

        expect(result.hit).toBe(false);
        expect(user.stats.hp).toBe(MAX_HP);
        expect(near.stats.hp).toBe(MAX_HP);
        expect(b.messages.join(' ')).toMatch(/Damp/);
    });

    it('rain stops an explosion too', () => {
        const user = body('user', 'Geodude', { x: 5, y: 5 }, { isPlayer: true });
        const near = body('near', 'Rattata', { x: 6, y: 5 });
        const b = board([user, near], { weather: 'rain' });

        use(user, 'Self-Destruct', b);

        expect(user.stats.hp).toBe(MAX_HP);
        expect(near.stats.hp).toBe(MAX_HP);
        expect(b.messages.join(' ')).toMatch(/rain/);
    });

    it('Misty Explosion, which EoS never had, is Self-Destruct’s blast (doc 83 §4.5)', () => {
        expect(getMoveMechanics('Misty Explosion').explosion).toEqual(EOS_EXPLOSIONS.selfdestruct);
        expect(getMoveMechanics('Misty Explosion').sources.explosion).toBe('rule');
        const user = body('user', 'Weezing', { x: 5, y: 5 }, { isPlayer: true });
        const near = body('near', 'Rattata', { x: 5, y: 6 });
        const b = board([user, near]);

        use(user, 'Misty Explosion', b);

        expect(lost(near)).toBe(EOS_EXPLOSION_FOE_DAMAGE[1]);
        expect(user.stats.hp).toBe(MAX_HP / 2);
    });
});

describe('self-KO moves: sacrifices leave 1 HP', () => {
    it('Memento drops its user to 1 HP and warps it, when it lands', () => {
        const user = body('user', 'Murkrow', { x: 5, y: 5 }, { isPlayer: true });
        const foe = body('foe', 'Rattata', { x: 6, y: 5 });
        const b = board([user, foe]);

        use(user, 'Memento', b);

        expect(user.stats.hp).toBe(1);
        expect(b.warped).toEqual(['user']);
    });

    it('Memento with nobody to reach costs nothing', () => {
        const user = body('user', 'Murkrow', { x: 5, y: 5 }, { isPlayer: true });
        const b = board([user]);
        use(user, 'Memento', b);
        expect(user.stats.hp).toBe(MAX_HP);
        expect(b.warped).toEqual([]);
    });

    it('Healing Wish heals the team and leaves its user at 1 HP', () => {
        const user = body('user', 'Chansey', { x: 5, y: 5 }, { isPlayer: true });
        const ally = body('ally', 'Machop', { x: 6, y: 5 }, { isAlly: true });
        ally.stats.hp = 10;
        const b = board([user, ally]);

        use(user, 'Healing Wish', b);

        expect(ally.stats.hp).toBe(MAX_HP);
        expect(user.stats.hp).toBe(1);
    });

    it('Healing Wish with nobody to heal still leaves its user at 1 HP (EoS)', () => {
        const user = body('user', 'Chansey', { x: 5, y: 5 }, { isPlayer: true });
        const b = board([user]);
        use(user, 'Healing Wish', b);
        expect(user.stats.hp).toBe(1);
    });

    it('Final Gambit, which EoS never had, deals the user’s HP and leaves it at 1 HP (doc 83 §4.5)', () => {
        const user = body('user', 'Throh', { x: 5, y: 5 }, { isPlayer: true });
        const foe = body('foe', 'Snorlax', { x: 6, y: 5 });
        user.stats.hp = 120;
        const b = board([user, foe]);

        use(user, 'Final Gambit', b);

        expect(lost(foe)).toBe(120);
        expect(user.stats.hp).toBe(1);
        expect(getMoveMechanics('Final Gambit').sources.hpCost).toBe('rule');
    });
});

describe('HP-cost moves', () => {
    it('a Ghost’s Curse halves its user’s current HP (EoS)', () => {
        const user = body('user', 'Gengar', { x: 5, y: 5 }, { isPlayer: true });
        const foe = body('foe', 'Rattata', { x: 6, y: 5 });
        user.stats.hp = 77;
        const b = board([user, foe]);
        use(user, 'Curse', b);
        expect(user.stats.hp).toBe(77 - 38);
    });

    it('Belly Drum costs Belly and no HP, and Substitute costs nothing (EoS)', () => {
        const drummer = body('drummer', 'Snorlax', { x: 5, y: 5 }, { isPlayer: true });
        use(drummer, 'Belly Drum', board([drummer]));
        expect(drummer.stats.hp).toBe(MAX_HP);

        const maker = body('maker', 'Kirlia', { x: 5, y: 5 }, { isPlayer: true });
        use(maker, 'Substitute', board([maker]));
        expect(maker.stats.hp).toBe(MAX_HP);
    });

    it('Clangorous Soul, which EoS never had, pays a third of max HP up front and fails at no cost below it', () => {
        const user = body('user', 'Kommo-o', { x: 5, y: 5 }, { isPlayer: true });
        const b = board([user]);
        const atkBefore = user.stats.statStages.atk;
        use(user, 'Clangorous Soul', b);
        expect(user.stats.hp).toBe(MAX_HP - MAX_HP / 3);
        expect(user.stats.statStages.atk).toBeGreaterThan(atkBefore);

        const poor = body('poor', 'Kommo-o', { x: 5, y: 5 }, { isPlayer: true });
        poor.stats.hp = MAX_HP / 3;
        const before = poor.stats.statStages.atk;
        use(poor, 'Clangorous Soul', board([poor]));
        expect(poor.stats.hp).toBe(MAX_HP / 3);
        expect(poor.stats.statStages.atk).toBe(before);
    });

    it('Fillet Away pays half its max HP up front', () => {
        const user = body('user', 'Arrokuda', { x: 5, y: 5 }, { isPlayer: true });
        use(user, 'Fillet Away', board([user]));
        expect(user.stats.hp).toBe(MAX_HP / 2);
    });

    it('Steel Beam pays half its max HP hit or miss, but never takes its user below 1 HP', () => {
        const user = body('user', 'Magnezone', { x: 5, y: 5 }, { isPlayer: true });
        const foe = body('foe', 'Snorlax', { x: 6, y: 5 });
        use(user, 'Steel Beam', board([user, foe]));
        expect(user.stats.hp).toBe(MAX_HP / 2);

        // Nobody in front: the beam hits nothing and is paid for all the same.
        const alone = body('alone', 'Magnezone', { x: 5, y: 5 }, { isPlayer: true });
        use(alone, 'Steel Beam', board([alone]));
        expect(alone.stats.hp).toBe(MAX_HP / 2);

        const low = body('low', 'Magnezone', { x: 5, y: 5 }, { isPlayer: true });
        low.stats.hp = 20;
        use(low, 'Steel Beam', board([low, body('foe', 'Snorlax', { x: 6, y: 5 })]));
        expect(low.stats.hp).toBe(1);
    });

    /** A board whose statuses really land, on the engine's own rules. */
    function typed(entities: DungeonEntity[]): Board {
        const b = board(entities);
        const engine = new StatusEngine(() => PINNED);
        b.context.applyStatusToEntity = (target, status, source) =>
            engine.apply(target, status, (key, params) => b.context.addMessage(key, params), source);
        return b;
    }

    it('Double Shock spends its user’s Electric type when it lands, and then fails (doc 98)', () => {
        const user = body('user', 'Pawmot', { x: 5, y: 5 }, { isPlayer: true });
        const foe = body('foe', 'Snorlax', { x: 6, y: 5 });
        const b = typed([user, foe]);
        expect(liveTypes(user)).toEqual(['Electric', 'Fighting']);

        use(user, 'Double Shock', b);
        expect(lost(foe)).toBeGreaterThan(0);
        expect(liveTypes(user)).toEqual(['Fighting']);
        // The species' own types are never written to.
        expect(user.stats.types).toEqual(['Electric', 'Fighting']);

        const after = foe.stats.hp;
        const [again] = use(user, 'Double Shock', b);
        expect(again?.hit).toBe(false);
        expect(foe.stats.hp).toBe(after);
        expect(user.stats.lastMoveFailed).toBe(true);
    });

    it('Double Shock costs nothing when it hits nobody', () => {
        const user = body('user', 'Pawmot', { x: 5, y: 5 }, { isPlayer: true });
        use(user, 'Double Shock', typed([user]));
        expect(liveTypes(user)).toEqual(['Electric', 'Fighting']);
    });

    it('Double Shock fails on a user that is no Electric type, and hurts nobody', () => {
        const user = body('user', 'Machop', { x: 5, y: 5 }, { isPlayer: true });
        const foe = body('foe', 'Snorlax', { x: 6, y: 5 });
        const [result] = use(user, 'Double Shock', typed([user, foe]));
        expect(result?.hit).toBe(false);
        expect(foe.stats.hp).toBe(MAX_HP);
        expect(user.statuses).toEqual([]);
    });

    it('a new floor brings the Electric type back, and a leader switch on the same floor does not', () => {
        const user = body('user', 'Pawmot', { x: 5, y: 5 }, { isPlayer: true });
        use(user, 'Double Shock', typed([user, body('foe', 'Snorlax', { x: 6, y: 5 })]));
        // What the stairs carry is the stats, whose types were never changed;
        // the statuses travel only on a switch's `board` (`captureBoard`).
        const carry = { stats: user.stats } as unknown as PartyCarry;
        expect(liveTypes({ stats: statsAfterRebuild(carry), statuses: [] })).toEqual(['Electric', 'Fighting']);
        const switched = captureBoard(user).statuses;
        expect(liveTypes({ stats: user.stats, statuses: switched })).toEqual(['Fighting']);
    });

    it('Chloroblast pays half its max HP only when it deals damage', () => {
        const user = body('user', 'Venusaur', { x: 5, y: 5 }, { isPlayer: true });
        const foe = body('foe', 'Snorlax', { x: 6, y: 5 });
        use(user, 'Chloroblast', board([user, foe]));
        expect(user.stats.hp).toBe(MAX_HP / 2);

        const alone = body('alone', 'Venusaur', { x: 5, y: 5 }, { isPlayer: true });
        use(alone, 'Chloroblast', board([alone]));
        expect(alone.stats.hp).toBe(MAX_HP);
    });
});
