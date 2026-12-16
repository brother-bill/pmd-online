import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine } from './status-engine';
import { abilityLeaveHeal, abilityPinchWarp } from './ability-engine';
import { statsAfterRebuild } from './leader-switch';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import type { DungeonEntity, EntityAction, EntityStatus, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Leaving the fight (#6486, part 7): Regenerator, Emergency Exit and Wimp
 * Out. A dungeon has no switching out, so Regenerator heals as its holder
 * leaves a floor or hands over the lead (`TurnEngine.regenerateOnLeaving`),
 * and the two exits warp a holder a hit took to half its HP
 * (`CombatResolver`'s `pinchWarp`, through the context's `warpEntity`).
 */

const T = BALANCE.abilities;

/** Math.random pinned to 0.5: Tackle hits, no crit at the base rate. */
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

const healBlock = (): EntityStatus => ({ type: 'healBlock', turnsLeft: 5 });

/** A context whose warp lands its body on a far tile, and counts the warps. */
function makeContext(entities: DungeonEntity[], opts: { warp?: boolean | 'refuse' } = {}) {
    const messages: string[] = [];
    const warped: DungeonEntity[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    statusEngine.getFloorBodies = () => entities.filter(e => e.stats.hp > 0);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getWeather: () => null,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        getFloorBodies: () => entities.filter(e => e.stats.hp > 0),
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        ...(opts.warp === false
            ? {}
            : {
                  warpEntity: (entity: DungeonEntity) => {
                      warped.push(entity);
                      if (opts.warp === 'refuse') return false;
                      entity.position = { x: 15, y: 15 };
                      return true;
                  },
              }),
    };
    return { context, messages, warped };
}

const cast = (moveName: string | undefined, direction: EntityAction['direction'] = 'right'): EntityAction => ({
    type: 'attack',
    ...(moveName ? { moveName } : {}),
    direction,
});

/** Just over the line: any hit that leaves the body standing crosses it. */
function overHalf(entity: DungeonEntity): void {
    entity.stats.maxHp = 200;
    entity.stats.hp = 101;
}

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('Emergency Exit, Wimp Out: a hit to half HP warps the holder away', () => {
    it.each(['Emergency Exit', 'Wimp Out'])('%s warps a foe the hit took to half its HP, once a floor', ability => {
        const leader = body('player', 'Pikachu', 1, 'player');
        const holder = body('enemy-0', 'Golisopod', 2, 'foe', ability);
        overHalf(holder);
        const { context, messages, warped } = makeContext([leader, holder]);

        const [result] = CombatResolver.resolve(leader, cast(undefined), context);
        expect(result?.hit).toBe(true);
        expect(holder.stats.hp).toBeLessThanOrEqual(100);
        expect(holder.stats.hp).toBeGreaterThan(0);
        expect(warped).toEqual([holder]);
        expect(holder.stats.pinchWarped).toBe(true);
        expect(messages.join('\n')).toContain(ability);

        // Healed back over half and hit to under it again: the floor's one
        // exit is spent.
        holder.position = { x: 2, y: 5 };
        holder.stats.hp = 101;
        CombatResolver.resolve(leader, cast(undefined), context);
        expect(warped).toHaveLength(1);
    });

    it('needs the hit to cross the line: one landing on a holder already at half or less does nothing', () => {
        const leader = body('player', 'Pikachu', 1, 'player');
        const holder = body('enemy-0', 'Golisopod', 2, 'foe', 'Emergency Exit');
        holder.stats.maxHp = 200;
        holder.stats.hp = 100;
        const { context, warped } = makeContext([leader, holder]);
        CombatResolver.resolve(leader, cast(undefined), context);
        expect(warped).toEqual([]);
        expect(abilityPinchWarp(holder, 101)).toBe('Emergency Exit');
        expect(abilityPinchWarp(holder, 100)).toBeUndefined();
    });

    it("never moves a team's leader, nor a party member's", () => {
        const foe = body('enemy-0', 'Rattata', 2, 'foe');
        const leader = body('player', 'Golisopod', 1, 'player', 'Emergency Exit');
        overHalf(leader);
        const { context, warped } = makeContext([leader, foe]);
        CombatResolver.resolve(foe, cast(undefined, 'left'), context);
        expect(leader.stats.hp).toBeLessThanOrEqual(100);
        expect(warped).toEqual([]);

        const peer = { ...body('peer-a', 'Wimpod', 1, 'ally', 'Wimp Out'), isRemotePeer: true };
        peer.stats.maxHp = 200;
        peer.stats.hp = 90;
        expect(abilityPinchWarp(peer, 101)).toBeUndefined();
    });

    it('moves a teammate that is not the leader', () => {
        const foe = body('enemy-0', 'Rattata', 2, 'foe');
        const leader = body('player', 'Pikachu', 1, 'player', undefined, 9);
        const partner = body('partner', 'Wimpod', 1, 'ally', 'Wimp Out');
        overHalf(partner);
        const { context, warped } = makeContext([leader, partner, foe]);
        CombatResolver.resolve(foe, cast(undefined, 'left'), context);
        expect(warped).toEqual([partner]);
    });

    it('says the holder stayed when the warp could not move it (Suction Cups, Ingrain), and spends the exit', () => {
        const leader = body('player', 'Pikachu', 1, 'player');
        const holder = body('enemy-0', 'Golisopod', 2, 'foe', 'Emergency Exit');
        overHalf(holder);
        const { context, messages, warped } = makeContext([leader, holder], { warp: 'refuse' });
        CombatResolver.resolve(leader, cast(undefined), context);
        expect(warped).toEqual([holder]);
        expect(holder.position).toEqual({ x: 2, y: 5 });
        expect(holder.stats.pinchWarped).toBe(true);
        expect(messages.join('\n')).toMatch(/stayed where it was/);
    });

    it('stays a dungeon rule: with no warp on the context (the Colosseum) nothing fires or is marked', () => {
        const leader = body('player', 'Pikachu', 1, 'player');
        const holder = body('enemy-0', 'Golisopod', 2, 'foe', 'Emergency Exit');
        overHalf(holder);
        const { context, messages } = makeContext([leader, holder], { warp: false });
        CombatResolver.resolve(leader, cast(undefined), context);
        expect(holder.stats.pinchWarped).toBeUndefined();
        expect(messages.join('\n')).not.toContain('Emergency Exit');
    });

    it('fires against a Mold Breaker attacker, as in the main series', () => {
        const leader = body('player', 'Pinsir', 1, 'player', 'Mold Breaker');
        const holder = body('enemy-0', 'Golisopod', 2, 'foe', 'Emergency Exit');
        overHalf(holder);
        const { context, warped } = makeContext([leader, holder]);
        CombatResolver.resolve(leader, cast(undefined), context);
        expect(warped).toEqual([holder]);
    });

    it('a multi-strike move does not follow the holder across the floor', () => {
        const leader = body('player', 'Hitmonlee', 1, 'player');
        leader.moves = ['Double Kick'];
        const holder = body('enemy-0', 'Golisopod', 2, 'foe', 'Emergency Exit');
        overHalf(holder);
        const { context, warped } = makeContext([leader, holder]);
        const results = CombatResolver.resolve(leader, cast('Double Kick'), context);
        expect(warped).toEqual([holder]);
        expect(results.filter(result => result.targetId === holder.id && result.hit)).toHaveLength(1);
    });

    it('draws nothing for a body without the ability', () => {
        const leader = body('player', 'Pikachu', 1, 'player');
        const plain = body('enemy-0', 'Golisopod', 2, 'foe', 'Run Away');
        overHalf(plain);
        const { context, warped } = makeContext([leader, plain]);
        CombatResolver.resolve(leader, cast(undefined), context);
        expect(warped).toEqual([]);
        expect(plain.stats.pinchWarped).toBeUndefined();
    });

    it('is spent for the floor only: the stairs clear the mark, a leader switch keeps it', () => {
        const stats = { ...createEntityStats('Golisopod', 20), pinchWarped: true };
        expect(statsAfterRebuild({ stats, moves: [] }).pinchWarped).toBeUndefined();
        const board = { position: { x: 1, y: 1 }, direction: 'right' as const, statuses: [] };
        expect(statsAfterRebuild({ stats, moves: [], board }).pinchWarped).toBe(true);
    });
});

describe('Regenerator: HP back as the holder leaves the fight', () => {
    function makeEngine(leaderAbility = 'Regenerator') {
        const messages: string[] = [];
        const store = { syncEntities: () => undefined, addMessage: pushLog(messages) };
        const grid = new EntityGrid();
        const leader = body('player', 'Audino', 1, 'player', leaderAbility);
        const partner = body('partner', 'Mienfoo', 2, 'ally', 'Regenerator');
        const plain = body('plain', 'Pikachu', 3, 'ally', 'Static');
        for (const entity of [leader, partner, plain]) entity.stats.hp = Math.floor(entity.stats.maxHp / 2);
        grid.add(leader);
        grid.add(partner);
        grid.add(plain);
        const floor = { getTileAt: (x: number, y: number) => (x >= 0 && y >= 0 && x < 20 && y < 20 ? { type: 2 } : null) };
        const engine = new TurnEngine(store as never, grid, floor as never, leader as never, {} as never);
        return { engine, leader, partner, plain, messages };
    }

    const third = (entity: DungeonEntity) => Math.floor(entity.stats.maxHp * T.regeneratorHealFraction);

    it('heals every holder on the team leaving by the stairs, and nobody else', () => {
        const { engine, leader, partner, plain, messages } = makeEngine();
        const [leaderHp, partnerHp, plainHp] = [leader.stats.hp, partner.stats.hp, plain.stats.hp];
        expect(engine.regenerateOnLeaving('team')).toBe(2);
        expect(leader.stats.hp - leaderHp).toBe(third(leader));
        expect(partner.stats.hp - partnerHp).toBe(third(partner));
        expect(plain.stats.hp).toBe(plainHp);
        expect(messages.filter(line => /Regenerator restored/.test(line))).toHaveLength(2);
    });

    it('heals only the old leader when it hands over the lead', () => {
        const { engine, leader, partner } = makeEngine();
        const partnerHp = partner.stats.hp;
        expect(engine.regenerateOnLeaving('leader')).toBe(1);
        expect(leader.stats.hp).toBeGreaterThan(Math.floor(leader.stats.maxHp / 2));
        expect(partner.stats.hp).toBe(partnerHp);
    });

    it('stops at full HP, and does nothing under Heal Block, at full HP or fainted', () => {
        const { engine, leader, partner, messages } = makeEngine();
        leader.stats.hp = leader.stats.maxHp - 1;
        partner.statuses = [healBlock()];
        expect(engine.regenerateOnLeaving('team')).toBe(1);
        expect(leader.stats.hp).toBe(leader.stats.maxHp);
        expect(partner.stats.hp).toBe(Math.floor(partner.stats.maxHp / 2));
        expect(messages.join('\n')).toContain('restored 1 HP');

        const again = makeEngine();
        again.partner.stats.hp = 0;
        again.leader.stats.hp = again.leader.stats.maxHp;
        expect(again.engine.regenerateOnLeaving('team')).toBe(0);
        expect(again.partner.stats.hp).toBe(0);
    });

    it('reads the ability, and no other', () => {
        expect(abilityLeaveHeal(body('a', 'Audino', 1, 'ally', 'Regenerator'))).toEqual({
            ability: 'Regenerator',
            fraction: T.regeneratorHealFraction,
        });
        expect(abilityLeaveHeal(body('b', 'Audino', 1, 'ally', 'Healer'))).toBeUndefined();
    });
});
