import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TurnEngine } from '../turn-system/turn-engine';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import { CombatResolver } from '../turn-system/combat-resolver';
import { isSharedSelfMove, UNSHARED_SELF_MOVES } from '../turn-system/move-support';
import { replicatedHitsFromResults } from '../turn-system/replicated-hits';
import { throwerFlight, itemThrowPath } from '../turn-system/item-throw-path';
import type { PPTracker } from '../turn-system/pp-tracker';
import type { DungeonEntity, EntityAction, EntityStatus } from '../turn-system/entity-types';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { getItemDef } from '../../../../shared/config/item-registry';
import type { GridPosition } from '../../../../shared/types/grid';
import type { StatusType } from '../../../../shared/types/status';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { specFloorTileAt } from '../../../../../testing/spec-rooms';

/**
 * EX-6f's seven kinds in play (doc 88 §8 EX-6): the combat path and Long
 * Toss. A REAL turn engine stands a leader, a partner and a foe on one row,
 * its bag hook puts the items on the team, and then its own strike, throw,
 * explosion trap, Aftermath or turn end meets them, each against the same
 * floor without the item. Every number is Explorers of Sky's.
 */

const TUNING = BALANCE.exclusiveItems;
const HP = 400;

interface Setup {
    leader?: string;
    ally?: string;
    foe?: string;
    items?: readonly string[];
    /** What every draw on the seeded stream answers. */
    roll?: number;
}

function body(id: string, species: string, x: number, over: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 40);
    // No ability of its own may answer for an item.
    stats.ability = 'Run Away';
    delete stats.secondAbility;
    stats.iqSkills = [];
    stats.maxHp = stats.hp = HP;
    return {
        id, speciesName: species, pokemonId: '0000', position: { x, y: 2 }, direction: 'right', stats,
        moves: ['Tackle', 'Water Gun', 'Growl'], isPlayer: false, isAlly: false, heldItem: null,
        statuses: [] as EntityStatus[],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: () => undefined,
        setConfusionRedirect: () => undefined,
        destroy: () => undefined,
        ...over,
    } as unknown as DungeonEntity;
}

/** The row y = 2: the leader at x 2, its partner at 3 and a foe at 4, on a floor 40 tiles wide. */
function floor({ leader = 'Rattata', ally = 'Rattata', foe = 'Rattata', items = [], roll = 0.99 }: Setup = {}) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    for (const name of items) store.addToInventory(exclusiveItemId(name), 1);
    const stream = { draws: 0 };
    setGameplayRng(() => {
        stream.draws += 1;
        return roll;
    });
    const hero = body('hero', leader, 2, { isPlayer: true });
    const partner = body('partner', ally, 3, { isAlly: true });
    const enemy = body('enemy-1', foe, 4, { direction: 'left' });
    const grid = new EntityGrid();
    for (const entity of [hero, partner, enemy]) grid.add(entity);
    const engine = new TurnEngine(
        store, grid, { getTileAt: specFloorTileAt } as never, hero as never,
        {
            getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [],
            getBuriedItemLocations: () => [], getTileStateAt: () => undefined, setItemAt: () => undefined,
        } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(pos => pos.x >= 0 && pos.x < 40 && pos.y >= 0 && pos.y < 5);
    engine.setEnemies([enemy]);
    const inside = engine as unknown as {
        running: boolean;
        ppTracker: PPTracker;
        addMessage(key: unknown, params?: Record<string, unknown>): void;
        applyTrapBlast(center: GridPosition, blast: { radius: number; fraction: number; min: number }): Promise<boolean>;
        applyTrapDamage(target: DungeonEntity, amount: number): Promise<boolean>;
        processWorldPhase(scope?: 'personal'): Promise<void>;
    };
    inside.running = true;
    for (const entity of [hero, partner]) inside.ppTracker.initEntity(entity.id, entity.moves);
    engine.setExclusiveBag({ bindings: [], member: who => ({ rosterId: `${who.id}-roster` }) });
    engine.syncExclusiveGrants();
    const said: string[] = [];
    vi.spyOn(inside, 'addMessage').mockImplementation(key => {
        said.push(typeof key === 'string' ? key : (key as { key: string }).key);
    });
    return {
        engine, inside, store, stream, said, hero, partner, enemy,
        use: (attacker: DungeonEntity, moveName: string, over: Partial<EntityAction> = {}) =>
            CombatResolver.resolve(attacker, { type: 'attack', moveName, ...over }, engine),
        pp: (entity: DungeonEntity) => (inside.ppTracker.getMoveSlotsForEntity(entity.id) ?? []).map(slot => slot.currentPp),
        spend: (entity: DungeonEntity, move: string) => {
            for (let i = 0; i < 3; i++) inside.ppTracker.deductPP(entity.id, move);
        },
    };
}

const lay = (entity: DungeonEntity, type: StatusType) => entity.statuses!.push({ type, turnsLeft: 20 } as EntityStatus);
const has = (entity: DungeonEntity, type: StatusType) => entity.statuses!.some(status => status.type === type);
const lost = (entity: DungeonEntity) => HP - entity.stats.hp;

const SHIELDED = 'dungeon.log.item.exclusive-explosion';
const PP_BACK = 'dungeon.log.item.exclusive-pp';

afterEach(() => resetGameplayRng());

describe('explosionGuard: 1 damage, or half', () => {
    /** A foe blows up beside the partner, who is the holder. */
    const blown = (ally: string, items: string[]) => {
        const at = floor({ ally, items });
        at.use(at.enemy, 'Self-Destruct');
        return { taken: lost(at.partner), said: at.said, draws: at.stream.draws };
    };

    it('Rocky Torc: a foe\'s Self-Destruct does 1 damage to Golem', () => {
        expect(blown('Golem', []).taken).toBe(HP / 2);
        const torc = blown('Golem', ['Rocky Torc']);
        expect(torc.taken).toBe(1);
        expect(torc.said).toContain(SHIELDED);
        expect(torc.draws).toBe(blown('Golem', []).draws);
        expect(blown('Rattata', ['Rocky Torc']).taken).toBe(HP / 2);
    });

    it('BubbleBangle: half for Blastoise, and an ordinary hit is left alone', () => {
        expect(blown('Blastoise', ['BubbleBangle']).taken).toBe(HP / 4);
        const tackled = (items: string[]) => {
            const at = floor({ ally: 'Blastoise', items });
            at.use(at.enemy, 'Tackle');
            expect(at.said).not.toContain(SHIELDED);
            return lost(at.partner);
        };
        expect(tackled(['BubbleBangle'])).toBe(tackled([]));
        expect(tackled([])).toBeGreaterThan(0);
    });

    it('Ball Scarf: Electrode\'s own Self-Destruct, and so does an item whose text does not name it', () => {
        const own = (leader: string, items: string[]) => {
            const at = floor({ leader, items });
            at.use(at.hero, 'Self-Destruct');
            return lost(at.hero);
        };
        expect(own('Electrode', [])).toBe(HP / 2);
        expect(own('Electrode', ['Ball Scarf'])).toBe(HP / 4);
        expect(own('Golem', ['Rocky Torc'])).toBe(1);
        expect(own('Blastoise', ['BubbleBangle'])).toBe(HP / 4);
    });

    it('holds against an explosion trap and Aftermath, whatever body stands beside its holder', async () => {
        const trapped = async (items: string[]) => {
            const at = floor({ leader: 'Golem', items });
            await at.inside.applyTrapBlast({ x: 2, y: 2 }, { radius: 1, fraction: 0.5, min: 1 });
            return [lost(at.hero), lost(at.partner)];
        };
        expect(await trapped([])).toEqual([HP / 2, HP / 2]);
        expect(await trapped(['Rocky Torc'])).toEqual([1, HP / 2]);

        const aftermath = (items: string[]) => {
            const at = floor({ ally: 'Blastoise', items });
            at.enemy.stats.ability = 'Aftermath';
            const blast = at.engine.applyAftermath(at.enemy);
            return [blast, lost(at.partner)];
        };
        expect(aftermath([])).toEqual([HP / 4, HP / 4]);
        expect(aftermath(['BubbleBangle'])).toEqual([HP / 4, HP / 8]);
    });
});

describe('ppOnDamage: 1 PP back to one move, sometimes', () => {
    const FIRES = TUNING.ppOnDamageChance - 0.01;
    const struck = (roll: number, ally = 'Chansey', items = ['Lucky Scarf'], spent = ['Water Gun']) => {
        const at = floor({ ally, items, roll });
        const full = at.pp(at.partner);
        for (const move of spent) at.spend(at.partner, move);
        const before = at.stream.draws;
        at.use(at.enemy, 'Tackle');
        expect(lost(at.partner)).toBeGreaterThan(0);
        return { back: at.pp(at.partner).map((pp, i) => pp - full[i]), draws: at.stream.draws - before, said: at.said };
    };

    it('Lucky Scarf: a move that is missing PP gets 1 back under EoS\'s 30%, and nothing at it', () => {
        expect(TUNING.ppOnDamageChance).toBe(0.3);
        expect(struck(FIRES).back).toEqual([0, -2, 0]);
        expect(struck(FIRES).said).toContain(PP_BACK);
        expect(struck(TUNING.ppOnDamageChance).back).toEqual([0, -3, 0]);
        expect(struck(FIRES, 'Chansey', []).back).toEqual([0, -3, 0]);
    });

    it('Pulse Bow: one move only, when several are missing PP', () => {
        const { back } = struck(FIRES, 'Plusle', ['Pulse Bow'], ['Tackle', 'Water Gun', 'Growl']);
        expect(back.reduce((sum, pp) => sum + pp, 0)).toBe(-8);
    });

    it('draws only for a holder with a move to refill', () => {
        const bare = struck(FIRES, 'Chansey', []).draws;
        expect(struck(TUNING.ppOnDamageChance).draws).toBe(bare + 1);
        expect(struck(FIRES).draws).toBe(bare + 2);
        expect(struck(FIRES, 'Chansey', ['Lucky Scarf'], []).draws).toBe(bare);
    });

    it('answers a trap and a poison as well, on the bodies whose PP this client keeps', async () => {
        const hurt = async (how: 'trap' | 'poison', mirror = false) => {
            const at = floor({ leader: 'Chansey', ally: 'Chansey', items: ['Lucky Scarf'], roll: FIRES });
            const who = how === 'trap' ? at.partner : at.hero;
            const full = at.pp(who)[1];
            at.spend(who, 'Water Gun');
            if (mirror) Object.assign(who, { isRemotePeer: true });
            if (how === 'trap') await at.inside.applyTrapDamage(who, 10);
            else {
                who.statuses!.push({ type: 'poison', turnsLeft: 40 } as EntityStatus);
                for (let turn = 0; turn < 12 && lost(who) === 0; turn++) await at.inside.processWorldPhase('personal');
                expect(lost(who)).toBeGreaterThan(0);
            }
            return at.pp(who)[1] - full;
        };
        expect(await hurt('trap')).toBe(-2);
        expect(await hurt('trap', true)).toBe(-3);
        expect(await hurt('poison')).toBe(-2);
    });

    it('a hit the floor host resolved is rolled for on the owner\'s game, never on another\'s copy', () => {
        const told = (real: boolean) => {
            const at = floor({ leader: 'Chansey', items: ['Lucky Scarf'], roll: FIRES });
            const full = at.pp(at.hero)[1];
            at.spend(at.hero, 'Water Gun');
            CombatResolver.applyReplicatedHit(at.enemy, at.hero, 'Tackle', { damage: 7 }, real, at.engine);
            return at.pp(at.hero)[1] - full;
        };
        expect(told(true)).toBe(-2);
        expect(told(false)).toBe(-3);
    });
});

describe('drainFull: a draining move restores all the damage it dealt', () => {
    const drained = (items: string[], ability = 'Run Away') => {
        const at = floor({ ally: 'Venusaur', items });
        at.enemy.stats.ability = ability;
        at.partner.stats.hp = 100;
        at.use(at.partner, 'Giga Drain');
        return { dealt: lost(at.enemy), gained: at.partner.stats.hp - 100, draws: at.stream.draws };
    };

    it('Plant Torc: Venusaur\'s Giga Drain, all where it was half', () => {
        const bare = drained([]);
        const torc = drained(['Plant Torc']);
        expect(bare.dealt).toBeGreaterThan(10);
        expect(bare.gained).toBe(Math.floor(bare.dealt / 2));
        expect(torc).toEqual({ dealt: bare.dealt, gained: bare.dealt, draws: bare.draws });
    });

    it('costs no more against Liquid Ooze', () => {
        expect(drained(['Plant Torc'], 'Liquid Ooze').gained).toBe(drained([], 'Liquid Ooze').gained);
        expect(drained([], 'Liquid Ooze').gained).toBeLessThan(0);
    });
});

describe('longToss: a straight throw flies until something stops it', () => {
    /** Where the leader's throw of `itemKey` ends, down an empty row, and whom it reaches. */
    const thrown = (itemKey: string, leader: string, items: string[], foeAt = 30) => {
        const at = floor({ leader, items });
        at.partner.position = { x: 2, y: 4 };
        at.enemy.position = { x: foeAt, y: 2 };
        const { landing, targets } = itemThrowPath(
            getItemDef(itemKey)!, at.hero.position, 'right', at.hero.id,
            { isWalkable: pos => at.engine.isWalkable(pos), getEntityAt: pos => [at.enemy].find(e => e.position.x === pos.x && e.position.y === pos.y), getAllEnemies: () => [at.enemy] },
            false, throwerFlight(at.hero),
        );
        return { x: landing.x, hit: targets.map(target => target.id) };
    };

    it('Cubone Scarf: Marowak hits a foe past the ten tiles a throw flies, and stops at the first body', () => {
        expect(TUNING.longTossRange).toBe(99);
        expect(thrown('oran_berry', 'Marowak', [])).toEqual({ x: 2 + BALANCE.throwRange, hit: [] });
        expect(thrown('oran_berry', 'Marowak', ['Cubone Scarf'])).toEqual({ x: 30, hit: ['enemy-1'] });
        expect(thrown('oran_berry', 'Rattata', ['Cubone Scarf']).hit).toEqual([]);
        expect(thrown('oran_berry', 'Marowak', ['Cubone Scarf'], 1).x).toBe(39);
    });

    it('leaves a lob where it was', () => {
        expect(thrown('gravelerock', 'Marowak', ['Cubone Scarf'])).toEqual(thrown('gravelerock', 'Marowak', []));
    });

    it('never turns ammunition towards a foe beyond its own range', () => {
        const range = getItemDef('stick')!.throwable?.range ?? BALANCE.throwRange;
        const at = floor({ leader: 'Marowak', items: ['Cubone Scarf'] });
        at.enemy.position = { x: 2 + range + 4, y: 1 };
        const { targets } = itemThrowPath(
            getItemDef('stick')!, at.hero.position, 'right', at.hero.id,
            { isWalkable: () => true, getEntityAt: () => undefined, getAllEnemies: () => [at.enemy] },
            false, throwerFlight(at.hero),
        );
        expect(targets).toEqual([]);
    });
});

describe('allyPassThrough: a line and a harmful throw step past teammates', () => {
    it('Slip Scarf: Gengar\'s Ice Beam passes its partner to the foe behind, and Rattata\'s does not', () => {
        const shot = (leader: string, items: string[], over: Partial<EntityAction> = {}) => {
            const at = floor({ leader, items });
            at.use(at.hero, 'Ice Beam', over);
            return { partner: lost(at.partner), foe: lost(at.enemy) > 0 };
        };
        expect(shot('Gengar', [])).toEqual({ partner: 0, foe: false });
        expect(shot('Gengar', ['Slip Scarf'])).toEqual({ partner: 0, foe: true });
        expect(shot('Rattata', ['Slip Scarf'])).toEqual({ partner: 0, foe: false });
        // A confused shot lands on whoever is first, but for the Scarf.
        expect(shot('Gengar', [], { confused: true }).partner).toBeGreaterThan(0);
        expect(shot('Gengar', ['Slip Scarf'], { confused: true })).toEqual({ partner: 0, foe: true });
    });

    it('is a line\'s alone: an area still catches the partner, and a swing at its face reaches nobody new', () => {
        const at = floor({ leader: 'Gengar', items: ['Slip Scarf'] });
        at.use(at.hero, 'Earthquake');
        expect(lost(at.partner)).toBeGreaterThan(0);
        const swing = floor({ leader: 'Gengar', items: ['Slip Scarf'] });
        swing.use(swing.hero, 'Tackle');
        expect([lost(swing.partner), lost(swing.enemy)]).toEqual([0, 0]);
    });

    it('a thrown stick flies past the partner; an Oran Berry and an Apple still reach it', () => {
        const reached = (itemKey: string, items: string[]) => {
            const at = floor({ leader: 'Gengar', items });
            return itemThrowPath(
                getItemDef(itemKey)!, at.hero.position, 'right', at.hero.id, at.engine, false, throwerFlight(at.hero),
            ).targets.map(target => target.id);
        };
        expect(reached('stick', [])).toEqual(['partner']);
        expect(reached('stick', ['Slip Scarf'])).toEqual(['enemy-1']);
        expect(reached('sleep_seed', ['Slip Scarf'])).toEqual(['enemy-1']);
        expect(reached('oran_berry', ['Slip Scarf'])).toEqual(['partner']);
        expect(reached('big_apple', ['Slip Scarf'])).toEqual(['partner']);
    });
});

describe('absorbTeamPoison: Purify Veil', () => {
    const turnEnd = async (over: Setup, arrange: (at: ReturnType<typeof floor>) => void) => {
        const at = floor(over);
        at.hero.stats.hp = at.partner.stats.hp = 100;
        arrange(at);
        await at.inside.processWorldPhase('personal');
        return at;
    };

    it('draws both poisons out of the team, the holder\'s own included, before they bite, for 10 HP once', async () => {
        const poisoned = (at: ReturnType<typeof floor>) => {
            lay(at.hero, 'badPoison');
            lay(at.partner, 'poison');
        };
        const bare = await turnEnd({ ally: 'Shaymin' }, poisoned);
        expect(has(bare.hero, 'badPoison') && has(bare.partner, 'poison')).toBe(true);
        const veil = await turnEnd({ ally: 'Shaymin', items: ['Purify Veil'] }, poisoned);
        expect(veil.hero.statuses).toEqual([]);
        expect(veil.partner.statuses).toEqual([]);
        expect(veil.partner.stats.hp).toBe(110);
        expect(veil.hero.stats.hp).toBe(100);
        expect(veil.said.filter(key => key === 'dungeon.log.item.exclusive-absorb-poison')).toHaveLength(2);
        expect(veil.stream.draws).toBe(bare.stream.draws);
    });

    it('takes no other affliction, and pays nothing with no poison to take or under Heal Block', async () => {
        const burned = await turnEnd({ ally: 'Shaymin', items: ['Purify Veil'] }, at => lay(at.hero, 'burn'));
        expect(has(burned.hero, 'burn')).toBe(true);
        expect(burned.partner.stats.hp).toBeLessThan(110);
        const blocked = await turnEnd({ ally: 'Shaymin', items: ['Purify Veil'] }, at => {
            lay(at.hero, 'poison');
            lay(at.partner, 'healBlock');
        });
        expect(has(blocked.hero, 'poison')).toBe(false);
        expect(blocked.partner.stats.hp).toBe(100);
    });

    it('another player\'s Shaymin cures our bodies here, and is healed on nobody\'s copy of it', async () => {
        const at = await turnEnd({ ally: 'Shaymin', items: ['Purify Veil'] }, floorOf => {
            Object.assign(floorOf.partner, { isRemotePeer: true });
            lay(floorOf.hero, 'poison');
            lay(floorOf.partner, 'poison');
        });
        expect(has(at.hero, 'poison')).toBe(false);
        expect(has(at.partner, 'poison')).toBe(true);
        expect(at.partner.stats.hp).toBe(100);
    });
});

describe('statMovesShareParty: Lunar Veil', () => {
    const cast = (move: string, items: string[], roll?: number) => {
        const at = floor({ ally: 'Cresselia', items, roll });
        const results = at.use(at.partner, move);
        const { hero, partner, enemy } = at;
        return { hero, partner, enemy, results, draws: at.stream.draws };
    };

    it('Cresselia\'s Cosmic Power and Calm Mind raise the whole team, and never a foe', () => {
        for (const [move, stats] of [['Cosmic Power', ['def', 'spDef']], ['Calm Mind', ['spAtk', 'spDef']]] as const) {
            const bare = cast(move, []);
            const veil = cast(move, ['Lunar Veil']);
            for (const stat of stats) {
                expect(bare.hero.stats.statStages[stat], move).toBe(10);
                expect(veil.partner.stats.statStages[stat], move).toBe(bare.partner.stats.statStages[stat]);
                expect(veil.hero.stats.statStages[stat], move).toBe(bare.partner.stats.statStages[stat]);
                expect(veil.enemy.stats.statStages[stat], move).toBe(10);
            }
            expect(veil.results.map(result => result.targetId), move).toEqual(['partner', 'hero']);
            expect(Object.keys(veil.results[1].boostDeltas ?? {}).length, move).toBeGreaterThan(0);
            expect(veil.draws, move).toBe(bare.draws);
        }
    });

    it('shares Recover: every teammate is healed by its own half, and no foe', () => {
        const hurt = (items: string[]) => {
            const at = floor({ ally: 'Cresselia', items });
            for (const body of [at.hero, at.partner, at.enemy]) body.stats.hp = 20;
            const results = at.use(at.partner, 'Recover');
            return { ...at, results };
        };
        const bare = hurt([]);
        expect([bare.hero.stats.hp, bare.partner.stats.hp > 20]).toEqual([20, true]);
        const veil = hurt(['Lunar Veil']);
        expect(veil.hero.stats.hp).toBe(20 + Math.floor(veil.hero.stats.maxHp / 2));
        expect(veil.partner.stats.hp).toBe(bare.partner.stats.hp);
        expect(veil.enemy.stats.hp).toBe(20);
        expect(veil.results.map(result => [result.targetId, (result.healed ?? 0) > 0])).toEqual([['partner', true], ['hero', true]]);
        expect(veil.stream.draws).toBe(bare.stream.draws);
    });

    it('shares the states a move lays on its user: screens, guards, Rest', () => {
        for (const [move, state] of [['Reflect', 'reflect'], ['Light Screen', 'lightScreen'], ['Protect', 'protect'], ['Rest', 'napping']] as const) {
            // A roll of 0: a guard goes up on one roll, for everybody.
            const bare = cast(move, [], 0);
            const veil = cast(move, ['Lunar Veil'], 0);
            expect(has(bare.partner, state) && !has(bare.hero, state), move).toBe(true);
            expect(has(veil.partner, state) && has(veil.hero, state) && !has(veil.enemy, state), move).toBe(true);
            expect(veil.results.map(result => [result.targetId, result.statusApplied]), move)
                .toEqual([['partner', [state]], ['hero', [state]]]);
        }
    });

    it('says a screen failed only when nobody took it', () => {
        const at = floor({ ally: 'Cresselia', items: ['Lunar Veil'] });
        const failed = () => at.said.filter(key => key === 'dungeon.log.combat.failed').length;
        lay(at.partner, 'reflect');
        at.use(at.partner, 'Reflect');
        expect([has(at.hero, 'reflect'), failed()]).toEqual([true, 0]);
        at.use(at.partner, 'Reflect');
        expect(failed()).toBe(1);
    });

    it('shares Teleport: a warp for each Pokémon', () => {
        for (const [items, reached] of [[[], ['partner']], [['Lunar Veil'], ['partner', 'hero']]] as const) {
            const at = floor({ ally: 'Cresselia', items: [...items] });
            const calls = vi.spyOn(at.engine, 'warpEntity').mockReturnValue(true);
            const results = at.use(at.partner, 'Teleport');
            expect(calls.mock.calls.map(([body]) => body.id)).toEqual(reached);
            expect(results.map(result => result.targetId)).toEqual(reached);
        }
    });

    it('does not share Substitute, which Explorers of Sky aims at the Pokémon in front, nor Shed Tail', () => {
        for (const move of ['Substitute', 'Shed Tail']) {
            const at = floor({ ally: 'Cresselia', items: ['Lunar Veil'] });
            const decoys = vi.spyOn(at.engine, 'spawnDecoy');
            const results = at.use(at.partner, move);
            expect(decoys.mock.calls.map(([body]) => body.id), move).toEqual(['partner']);
            expect(results.map(result => result.targetId), move).toEqual(['partner']);
        }
    });

    it('leaves another player\'s Pokémon to its owner on a shared Teleport', () => {
        const at = floor({ ally: 'Cresselia', items: ['Lunar Veil'] });
        Object.assign(at.hero, { isRemotePeer: true, isPlayer: false, isAlly: true, peerId: 'friend' });
        const warp = vi.spyOn(at.engine, 'warpEntity').mockReturnValue(true);
        const results = at.use(at.partner, 'Teleport');
        expect(warp.mock.calls.map(([body]) => body.id)).toEqual(['partner']);
        const [hit] = replicatedHitsFromResults(results, { entityById: id => (id === 'hero' ? at.hero : at.partner) });
        expect(hit).toMatchObject({ targetPeerId: 'friend', warp: true });
        // Its owner's own game picks the tile.
        warp.mockClear();
        Object.assign(at.hero, { isRemotePeer: false, isPlayer: true });
        CombatResolver.applyReplicatedHit(at.partner, at.hero, 'Teleport', hit, true, at.engine);
        expect(warp.mock.calls.map(([body]) => body.id)).toEqual(['hero']);
    });

    it('shares every move on Explorers of Sky\'s list, and not the ones its code leaves out', () => {
        // waza_p.bin's moves with the plain "User" range line (19) and target,
        // those this game has on the user and performs.
        for (const move of [
            'Acid Armor', 'Amnesia', 'Aqua Ring', 'Barrier', 'Bulk Up', 'Calm Mind', 'Cosmic Power', 'Counter',
            'Defend Order', 'Defense Curl', 'Detect', 'Doom Desire', 'Double Team', 'Dragon Dance', 'Endure', 'Focus Energy',
            'Follow Me', 'Future Sight', 'Growth', 'Grudge', 'Harden', 'Heal Order', 'Howl', 'Ingrain', 'Iron Defense',
            'Light Screen', 'Lock-On', 'Magnet Rise', 'Meditate', 'Metal Burst', 'Mind Reader', 'Minimize', 'Mirror Coat',
            'Mist', 'Nasty Plot', 'Payback', 'Power Trick', 'Protect', 'Pursuit', 'Rage', 'Recover', 'Reflect', 'Rest',
            'Rock Polish', 'Roost', 'Sharpen', 'Slack Off', 'Stockpile', 'Swords Dance', 'Tail Glow', 'Teleport', 'Wish',
            'Withdraw',
        ]) expect(isSharedSelfMove(move), move).toBe(true);
        for (const move of ['Shore Up', 'Quiver Dance', 'Shell Smash', 'Spiky Shield']) {
            expect(isSharedSelfMove(move), move).toBe(true);
        }
        for (const move of [...UNSHARED_SELF_MOVES, 'Splash', 'Safeguard', 'Moonlight', 'Rain Dance', 'Metronome', 'Tackle', 'Avalanche']) {
            expect(isSharedSelfMove(move), move).toBe(false);
        }
    });

    it('lands every shared move on the teammate without a foe or an error', () => {
        const shared = [...pmdGenerations.get(9).moves].map(move => move.name).filter(isSharedSelfMove);
        expect(shared.length).toBeGreaterThan(75);
        for (const move of shared) {
            const at = cast(move, ['Lunar Veil'], 0);
            expect(at.results.map(result => result.targetId), move).toEqual(['partner', 'hero']);
        }
    });
});

it('every one of the 34 items is in the source table, and no Pokémon has two of a kind', () => {
    const kinds = {
        explosionGuard: 13, ppOnDamage: 9, drainFull: 5, longToss: 3, allyPassThrough: 2, absorbTeamPoison: 1, statMovesShareParty: 1,
    } as const;
    for (const [kind, count] of Object.entries(kinds)) {
        const rows = EXCLUSIVE_ITEMS_TABLE.filter(row => row.effect.kind === kind);
        expect(rows, kind).toHaveLength(count);
        const helped = rows.flatMap(row => ('species' in row.appliesTo ? row.appliesTo.species : []));
        expect(new Set(helped).size, kind).toBe(helped.length);
    }
});
