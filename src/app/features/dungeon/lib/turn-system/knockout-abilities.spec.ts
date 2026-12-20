import { vi } from 'vitest';

// Same reason as ability-behaviour.spec.ts: EventBus wraps a Phaser emitter
// and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { abilityFaintStages, abilityInnardsOut, abilityKnockoutStages } from './ability-engine';
import { strikeDamageContext } from './strike-inputs';
import { resolvePartyStrike } from './party-strike-resolver';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { calculatePMDDamage } from '../../../../shared/lib/pokemon-data/pmd-damage';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { logLine } from '../../../../shared/lib/log-line/log-line';
import { pushLog, pushLogKeys } from '../../../../../testing/log-text';
import { FLOOR_SEED, SHEET, partyStrikeWorld } from '../../../../../testing/party-strike.harness';

/**
 * Knockouts (#6486, part 9): Moxie, Chilling Neigh, Grim Neigh and Beast
 * Boost raise a stat of the holder whose strike knocked a Pokémon out
 * (the faint handler, and the floor host's resolution of a party member's
 * strike); Soul-Heart rises and Supreme Overlord counts as a fainted body
 * leaves the board; Innards Out hurts the attacker that knocked it out.
 */

/** Math.random pinned to 0.5: the moves hit, no crit at the base rate. */
const PINNED_RANDOM = 0.5;

/** One main-series stage on the engine's 0–20 scale. */
const STAGE = BALANCE.pmdStagesPerMainlineStage;

type Side = 'player' | 'ally' | 'foe';

function body(id: string, speciesName: string, x: number, side: Side, ability = 'Synchronize', y = 5): DungeonEntity {
    const stats = createEntityStats(speciesName, 30);
    stats.ability = ability;
    delete stats.secondAbility;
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

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('the knockout rules (ability-engine)', () => {
    it.each([
        ['Moxie', { atk: 1 }],
        ['Chilling Neigh', { atk: 1 }],
        ['Grim Neigh', { spa: 1 }],
    ] as const)('%s earns its stat one stage', (ability, stages) => {
        const knocker = body('player', 'Krookodile', 1, 'player', ability);
        const fallen = body('enemy-0', 'Rattata', 2, 'foe');
        fallen.stats.hp = 0;
        expect(abilityKnockoutStages(knocker, fallen)).toEqual([{ ability, stages }]);
    });

    it('Beast Boost raises the highest of its five stats as they stand, the first on a tie', () => {
        const knocker = body('player', 'Kartana', 1, 'player', 'Beast Boost');
        const fallen = body('enemy-0', 'Rattata', 2, 'foe');
        Object.assign(knocker.stats, { atk: 50, def: 60, spAtk: 40, spDef: 40, speed: 55 });
        expect(abilityKnockoutStages(knocker, fallen)).toEqual([{ ability: 'Beast Boost', stages: { def: 1 } }]);
        Object.assign(knocker.stats, { atk: 60, def: 60, speed: 60 });
        expect(abilityKnockoutStages(knocker, fallen)[0].stages).toEqual({ atk: 1 });
        Object.assign(knocker.stats, { atk: 10, def: 10, spAtk: 10, spDef: 10, speed: 11 });
        expect(abilityKnockoutStages(knocker, fallen)[0].stages).toEqual({ spe: 1 });
    });

    it('earns nothing for a holder that is down, or that knocked itself out', () => {
        const knocker = body('player', 'Krookodile', 1, 'player', 'Moxie');
        expect(abilityKnockoutStages(knocker, knocker)).toEqual([]);
        knocker.stats.hp = 0;
        expect(abilityKnockoutStages(knocker, body('enemy-0', 'Rattata', 2, 'foe'))).toEqual([]);
    });

    it('Soul-Heart rises for any other body, never its own fall', () => {
        const holder = body('enemy-0', 'Magearna', 2, 'foe', 'Soul-Heart');
        expect(abilityFaintStages(holder, body('enemy-1', 'Rattata', 3, 'foe'))).toEqual([
            { ability: 'Soul-Heart', stages: { spa: 1 } },
        ]);
        expect(abilityFaintStages(holder, body('ally-1', 'Pikachu', 3, 'ally'))).toHaveLength(1);
        expect(abilityFaintStages(holder, holder)).toEqual([]);
    });

    it('Innards Out: the HP the knockout took, unless Magic Guard keeps it', () => {
        const holder = body('enemy-0', 'Pyukumuku', 2, 'foe', 'Innards Out');
        const attacker = body('player', 'Mew', 1, 'player');
        holder.stats.hp = 0;
        expect(abilityInnardsOut(holder, attacker, 23)).toEqual({ ability: 'Innards Out', damage: 23 });
        attacker.stats.ability = 'Magic Guard';
        expect(abilityInnardsOut(holder, attacker, 23)).toBeUndefined();
        attacker.stats.ability = 'Synchronize';
        holder.stats.hp = 1;
        expect(abilityInnardsOut(holder, attacker, 23)).toBeUndefined();
    });
});

/** A bare engine on one floor: the leader, a grid, enough for the faint handler. */
function makeEngine(leaderAbility = 'Synchronize') {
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
    };
    const grid = new EntityGrid();
    const leader = body('player', 'Krookodile', 1, 'player', leaderAbility);
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => null } as never, leader as never, {} as never);
    engine.isXpDisabled = () => true;
    grid.add(leader);
    const internals = engine as unknown as { enemies: DungeonEntity[] };
    const addEnemy = (enemy: DungeonEntity) => {
        grid.add(enemy);
        internals.enemies = [...internals.enemies, enemy];
    };
    const reported: { id: string; boosts: Record<string, number> }[] = [];
    engine.onEnemyEffectApplied = (id, _statuses, boosts) => reported.push({ id, boosts });
    return { engine, grid, leader, messages, keys, addEnemy, reported };
}

describe('Moxie and its kin: the faint handler credits the knocker-out (TurnEngine.defeatEntity)', () => {
    it('a strike that knocks a wild out raises the leader’s Attack a stage, once', async () => {
        const { engine, leader, keys, addEnemy } = makeEngine('Moxie');
        const wild = body('enemy-0', 'Rattata', 2, 'foe');
        addEnemy(wild);
        wild.stats.hp = 0;
        await engine.defeatEntity(wild, leader, undefined, true);
        // A second report of the same faint finds it gone, and earns nothing.
        await engine.defeatEntity(wild, leader, undefined, true);
        expect(leader.stats.statStages.atk).toBe(10 + STAGE);
        expect(keys.filter(key => key === 'dungeon.log.ability.knockout-stats')).toHaveLength(1);
    });

    it('a knockout that was not a strike (a thrown item, a trap) earns nothing', async () => {
        const { engine, leader, addEnemy } = makeEngine('Moxie');
        const wild = body('enemy-0', 'Rattata', 2, 'foe');
        addEnemy(wild);
        wild.stats.hp = 0;
        await engine.defeatEntity(wild, leader);
        expect(leader.stats.statStages.atk).toBe(10);
    });

    it('a wild holder that knocks out a partner rises, and the host tells its party', async () => {
        const { engine, grid, addEnemy, reported } = makeEngine();
        const wild = body('enemy-0', 'Spectrier', 3, 'foe', 'Grim Neigh');
        const partner = body('ally-1', 'Pikachu', 2, 'ally');
        addEnemy(wild);
        grid.add(partner);
        partner.stats.hp = 0;
        await engine.defeatEntity(partner, wild, undefined, true);
        expect(wild.stats.statStages.spAtk).toBe(10 + STAGE);
        expect(reported).toEqual([{ id: 'enemy-0', boosts: { spAtk: STAGE } }]);
    });

    it('a puppet leaves a wild knocker’s stages to the floor host', async () => {
        const { engine, grid, addEnemy } = makeEngine();
        engine.puppetEnemyPhase = () => true;
        const wild = body('enemy-0', 'Glastrier', 3, 'foe', 'Chilling Neigh');
        const partner = body('ally-1', 'Pikachu', 2, 'ally');
        addEnemy(wild);
        grid.add(partner);
        partner.stats.hp = 0;
        engine.creditKnockout(wild, partner);
        expect(wild.stats.statStages.atk).toBe(10);
    });

    it('Contrary turns the rise round, as it does a move’s', () => {
        const { engine, leader } = makeEngine('Moxie');
        leader.stats.secondAbility = 'Contrary';
        engine.creditKnockout(leader, body('enemy-0', 'Rattata', 2, 'foe'));
        expect(leader.stats.statStages.atk).toBe(10 - STAGE);
    });
});

describe('Soul-Heart and Supreme Overlord’s count: a faint leaving the board (TurnEngine.removeEntity)', () => {
    it('raises every other holder on the floor, either side, and tells the party of a wild one', () => {
        const { engine, leader, addEnemy, keys, reported } = makeEngine('Soul-Heart');
        const fallen = body('enemy-0', 'Rattata', 2, 'foe');
        const wild = body('enemy-1', 'Magearna', 4, 'foe', 'Soul-Heart');
        addEnemy(fallen);
        addEnemy(wild);
        fallen.stats.hp = 0;
        engine.removeEntity(fallen);
        expect(leader.stats.statStages.spAtk).toBe(10 + STAGE);
        expect(wild.stats.statStages.spAtk).toBe(10 + STAGE);
        expect(keys.filter(key => key === 'dungeon.log.ability.faint-stats')).toHaveLength(2);
        expect(reported).toEqual([{ id: 'enemy-1', boosts: { spAtk: STAGE } }]);
    });

    it('hears nothing from a body that leaves standing, or twice from one faint', () => {
        const { engine, leader, addEnemy } = makeEngine('Soul-Heart');
        const walker = body('enemy-0', 'Rattata', 2, 'foe');
        const fallen = body('enemy-1', 'Rattata', 3, 'foe');
        addEnemy(walker);
        addEnemy(fallen);
        engine.removeEntity(walker);
        expect(leader.stats.statStages.spAtk).toBe(10);
        fallen.stats.hp = 0;
        engine.removeEntity(fallen);
        engine.removeEntity(fallen);
        expect(leader.stats.statStages.spAtk).toBe(10 + STAGE);
    });

    it('a puppet raises no wild holder; its own leader still rises', () => {
        const { engine, leader, addEnemy } = makeEngine('Soul-Heart');
        engine.puppetEnemyPhase = () => true;
        const fallen = body('enemy-0', 'Rattata', 2, 'foe');
        const wild = body('enemy-1', 'Magearna', 4, 'foe', 'Soul-Heart');
        addEnemy(fallen);
        addEnemy(wild);
        fallen.stats.hp = 0;
        engine.removeEntity(fallen);
        expect(wild.stats.statStages.spAtk).toBe(10);
        expect(leader.stats.statStages.spAtk).toBe(10 + STAGE);
    });

    it('counts each side’s fallen on this floor; a body that walks off is not one', () => {
        const { engine, grid, leader, addEnemy } = makeEngine();
        const wild = body('enemy-0', 'Rattata', 2, 'foe');
        const other = body('enemy-1', 'Rattata', 3, 'foe');
        const partner = body('ally-1', 'Pikachu', 1, 'ally', 'Synchronize', 6);
        addEnemy(wild);
        addEnemy(other);
        grid.add(partner);
        wild.stats.hp = 0;
        engine.removeEntity(wild);
        engine.removeEntity(other);
        partner.stats.hp = 0;
        engine.removeEntity(partner);
        expect(engine.faintedTeammates(body('enemy-9', 'Kingambit', 9, 'foe'))).toBe(1);
        expect(engine.faintedTeammates(leader)).toBe(1);
    });
});

describe('Supreme Overlord: a damage step off the floor’s count', () => {
    const iron = (fainted: number, abilities = ['Defiant', 'Supreme Overlord']) =>
        calculatePMDDamage('Kingambit', 'Snorlax', 'Iron Head', {
            attackerLevel: 50,
            defenderLevel: 50,
            attackerAbilities: abilities,
            ...(fainted > 0 ? { attackerFaintedTeammates: fainted } : {}),
        }).damage[1];

    it('a tenth more for each fallen teammate, up to five', () => {
        const base = iron(0);
        const step = BALANCE.abilities.supremeOverlordStep;
        expect(iron(2) / base).toBeCloseTo(1 + 2 * step, 1);
        expect(iron(BALANCE.abilities.supremeOverlordMaxFainted) / base).toBeCloseTo(1 + 5 * step, 1);
        expect(iron(9)).toBe(iron(BALANCE.abilities.supremeOverlordMaxFainted));
    });

    it('nothing without the ability, whatever the count', () => {
        expect(iron(3, ['Defiant', 'Pressure'])).toBe(iron(0, ['Defiant', 'Pressure']));
    });

    it('the strike passes the count for a holder only, and only when there is one', () => {
        const holder = body('enemy-0', 'Kingambit', 2, 'foe', 'Supreme Overlord');
        const plain = body('enemy-1', 'Kingambit', 2, 'foe', 'Defiant');
        const target = body('player', 'Mew', 1, 'player');
        const ctx = (fallen: number) =>
            ({ getEntityAt: () => undefined, faintedTeammates: () => fallen }) as unknown as TurnEngineContext;
        const read = (attacker: DungeonEntity, fallen: number) =>
            strikeDamageContext(attacker, target, 'Iron Head', {}, ctx(fallen), false).attackerFaintedTeammates;
        expect(read(holder, 3)).toBe(3);
        expect(read(holder, 0)).toBeUndefined();
        expect(read(plain, 3)).toBeUndefined();
    });
});

function strikeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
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
    };
    return { context, messages };
}

const regularAttack: EntityAction = { type: 'attack', direction: 'right' };

describe('Innards Out: the strike that knocks it out costs its user that HP', () => {
    function knockOut(attackerAbility = 'Synchronize', holderHp = 9, extra: DungeonEntity[] = []) {
        const leader = body('player', 'Mew', 1, 'player', attackerAbility);
        const holder = body('enemy-0', 'Pyukumuku', 2, 'foe', 'Innards Out');
        holder.stats.hp = holderHp;
        const { context, messages } = strikeContext([leader, holder, ...extra]);
        const hpBefore = leader.stats.hp;
        const [result] = CombatResolver.resolve(leader, regularAttack, context);
        return { leader, holder, result, messages, lost: hpBefore - leader.stats.hp };
    }

    it('takes the HP the holder had left', () => {
        const { result, lost, messages } = knockOut();
        expect(result?.targetDefeated).toBe(true);
        expect(lost).toBe(9);
        expect(messages.join('\n')).toContain('Innards Out');
    });

    it('Magic Guard keeps the HP', () => {
        expect(knockOut('Magic Guard').lost).toBe(0);
    });

    it('Damp on the floor does not stop it', () => {
        const damp = body('enemy-1', 'Quagsire', 6, 'foe', 'Damp', 7);
        expect(knockOut('Synchronize', 9, [damp]).lost).toBe(9);
    });

    it('Mold Breaker does not stop it either: it is read once the strike is over', () => {
        expect(knockOut('Mold Breaker').lost).toBe(9);
    });

    it('a hit the holder survives costs nothing', () => {
        const { result, lost } = knockOut('Synchronize', 400);
        expect(result?.targetDefeated).toBe(false);
        expect(lost).toBe(0);
    });

    it('can fell the attacker, which says so', () => {
        const leader = body('player', 'Mew', 1, 'player');
        leader.stats.hp = 5;
        const holder = body('enemy-0', 'Pyukumuku', 2, 'foe', 'Innards Out');
        holder.stats.hp = 9;
        const { context, messages } = strikeContext([leader, holder]);
        CombatResolver.resolve(leader, regularAttack, context);
        expect(leader.stats.hp).toBe(0);
        expect(messages.join('\n')).toMatch(/fainted/);
    });
});

describe('a party member’s knockout still credits it (resolvePartyStrike)', () => {
    /** The first seq whose regular attack knocks the Rattata out on the action's stream. */
    function knockout(sheetAbility: string, credit: boolean) {
        for (let seq = 1; seq < 40; seq++) {
            const world = partyStrikeWorld({ ...SHEET, ability: sheetAbility, moveLinks: [false, false, false] });
            world.enemies[0].stats.hp = 1;
            const ctx = credit
                ? Object.assign(world.ctx, {
                      // The engine's own rule (`TurnEngine.creditKnockout`), run
                      // through whatever context the resolver hands it.
                      creditKnockout(this: TurnEngineContext, knocker: DungeonEntity, defeated: DungeonEntity) {
                          for (const change of abilityKnockoutStages(knocker, defeated)) {
                              CombatResolver.applyAbilityStages(
                                  this,
                                  knocker,
                                  change.stages,
                                  logLine('dungeon.log.ability.knockout-stats', { name: knocker.speciesName, ability: change.ability }),
                              );
                          }
                      },
                  })
                : world.ctx;
            const outcome = resolvePartyStrike(ctx, world.mirror, { direction: 'right' }, { floorSeed: FLOOR_SEED, seq });
            if (outcome.defeats.includes('enemy-0')) return { outcome, world };
        }
        throw new Error('no seq knocked the Rattata out');
    }

    it('the rise rides the strike’s self back to its owner, its line in the outcome’s log', () => {
        const { outcome, world } = knockout('Moxie', true);
        expect(outcome.self.boosts).toEqual({ atk: STAGE });
        expect(outcome.log.map(line => line.key)).toContain('dungeon.log.ability.knockout-stats');
        expect(world.hostLog.map(line => line.key)).not.toContain('dungeon.log.ability.knockout-stats');
    });

    it('a mirror without one earns nothing', () => {
        expect(knockout('Static', true).outcome.self.boosts).toBeUndefined();
    });
});
