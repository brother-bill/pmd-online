import { vi } from 'vitest';

// A real TurnEngine, whose EventBus wraps a Phaser emitter the real bundle
// can't boot under jsdom: the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';
import { DungeonScene } from '../../scenes/dungeon.scene';
import { parseCombatSheet } from '../../../multiplayer/lib/parse';
import { FLOOR_SEED, makeEnemy, partyStrikeWorld } from '../../../../../testing/party-strike.harness';
import { TurnEngine, type HostStrikeRequest } from './turn-engine';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EnemyEntity } from './enemy-entity';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { PlayerEntityAdapter } from './player-entity-adapter';
import { applyCombatSheet } from './remote-peer-entity';
import { STATUS_ACTIONS } from './status-engine';
import { resolvePartyStrike } from './party-strike-resolver';
import { RangeResolver } from './range-resolver';
import type { PPTracker } from './pp-tracker';
import { faceHeldAim, heldAim, restoreCharge, takeChargedRelease } from './held-aim';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { getMoveMechanics, getPMDMove, isStoringMove } from '../../../../shared/lib/pokemon-data';
import { PMD_MOVE_DATA } from '../../../../shared/lib/pokemon-data/pmd-move-data.generated';
import { PMD_MOVE_OVERRIDES } from '../../../../shared/lib/pokemon-data/pmd-move-overrides';
import { isHealBlockedMove, isSoundMove } from './move-support';
import { resetGameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, EntityAction, EntityStatus, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import type { DungeonPlayer } from '../dungeon-player/dungeon-player';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';

/**
 * A two-turn move keeps the aim it was charged with (owner 2026-12-30, doc 83
 * §3.8), through the real turn loop: for the leader, a partner, a wild
 * Pokémon and a guest of a two-client party, whatever turned the body
 * between the charge and the release.
 *
 * The charger stands at (3,3) and charges to the RIGHT, at the body on (4,3).
 * After the charge it is turned UP, to the body on (3,2). The release has to
 * hit the first and spare the second.
 */

const inRoom = (p: GridPosition) => p.x >= 0 && p.x < 8 && p.y >= 0 && p.y < 7;
const wait: EntityAction = { type: 'wait' };
const cast = (moveName: string, direction?: Direction8): EntityAction => ({ type: 'attack', moveName, direction });
/** Sure Shot, so nothing asserted here is a lucky miss. */
const SURE: EntityStatus = { type: 'sureShot', turnsLeft: 99 };

const AT = { x: 3, y: 3 };
const AIMED = { x: 4, y: 3 };
const TURNED = { x: 3, y: 2 };

/** The line a lost charge prints, after the one that says why the turn is lost. */
const LOST = 'dungeon.log.party.strike-lost';

type Role = 'leader' | 'ally' | 'foe';

/** A scripted body. An AI body faces the way it acts, as `EnemyEntity` does; the leader's walker does not. */
function body(id: string, role: Role, at: GridPosition, species: string, script: EntityAction[] = []): DungeonEntity {
    const it = {
        id, speciesName: species, pokemonId: '0001', position: { ...at }, direction: 'right' as Direction8,
        stats: createEntityStats(species, 40), moves: script.flatMap(action => action.moveName ?? []).concat('Tackle'),
        isPlayer: role === 'leader', isAlly: role === 'ally', statuses: [{ ...SURE }],
        waitForAction: () => Promise.resolve(script.shift() ?? wait),
        executeAction: (action: EntityAction) => {
            if (role !== 'leader' && action.direction) it.direction = action.direction;
            return Promise.resolve();
        },
        destroy: () => undefined,
    } as DungeonEntity;
    if (role === 'leader') Object.assign(it, { setConfusionRedirect: vi.fn(), tickIdleWait: () => false, lockInput: vi.fn(), beginChainedAttack: vi.fn() });
    return it;
}

/**
 * The real loop over `bodies`. `eachRound(n)` runs as the last foe decides:
 * the leader has acted by then and the partners have not, and no foe's
 * action has been carried out.
 */
async function floor(bodies: DungeonEntity[], rounds: number, eachRound: (round: number) => void, wire?: (engine: TurnEngine) => void) {
    TestBed.resetTestingModule();
    const store = TestBed.configureTestingModule({}).inject(DungeonTurnStore);
    store.startDungeon();
    const grid = new EntityGrid();
    // Out of everybody's reach: it only closes each round.
    const clock = body('clock', 'foe', { x: 7, y: 6 }, 'Snorlax');
    let round = 0;
    // The engine takes a throw here for a broken AI, so it is kept for the end.
    const failures: unknown[] = [];
    clock.waitForAction = () => {
        try {
            eachRound(++round);
        } catch (error) {
            failures.push(error);
        }
        if (round >= rounds) store.endDungeon();
        return Promise.resolve(wait);
    };
    const everyone = [...bodies, clock];
    for (const it of everyone) grid.add(it);
    const engine = new TurnEngine(
        store,
        grid,
        { getTileAt: (x: number, y: number) => (inRoom({ x, y }) ? { type: 2, roomIndex: 0 } : null) } as never,
        bodies.find(it => it.isPlayer) as never,
        {
            getTileStateAt: () => undefined, isShopTileAt: () => false, isMonsterHouseAt: () => false,
            getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [],
        } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(inRoom);
    const internals = engine as unknown as { yieldFrame(): Promise<void>; delayMs(ms: number): Promise<void> };
    vi.spyOn(internals, 'yieldFrame').mockResolvedValue();
    vi.spyOn(internals, 'delayMs').mockResolvedValue();
    engine.setEnemies(everyone.filter(it => !it.isPlayer && !it.isAlly));
    wire?.(engine);
    await engine.run();
    expect(failures).toEqual([]);
}

const hurt = (it: DungeonEntity) => it.stats.hp < it.stats.maxHp;

beforeEach(() => seedGameplayRng(20261230));
afterEach(() => resetGameplayRng());

describe('the release goes the way the move was charged', () => {
    it.each(['Solar Beam', 'Sky Attack', 'Fly', 'Dig', 'Focus Punch', 'Meteor Beam', 'Freeze Shock'])(
        'solo: a leader turned while it charges %s', async move => {
            const leader = body('player', 'leader', AT, 'Venusaur', [cast(move)]);
            const aimed = body('aimed', 'foe', AIMED, 'Blissey');
            const other = body('other', 'foe', TURNED, 'Blissey');
            await floor([leader, aimed, other], 2, round => {
                if (round === 1) {
                    expect(heldAim(leader)).toBe('right');
                    leader.direction = 'up';
                }
            });
            expect(hurt(aimed)).toBe(true);
            expect(hurt(other)).toBe(false);
            expect(leader.direction).toBe('right');
            expect(heldAim(leader)).toBeNull();
        });

    it('Bide\'s wait is the same charge: it pays back the way it was braced', async () => {
        const leader = body('player', 'leader', AT, 'Venusaur', [cast('Bide')]);
        const aimed = body('aimed', 'foe', AIMED, 'Blissey');
        const other = body('other', 'foe', TURNED, 'Blissey');
        await floor([leader, aimed, other], 2, round => {
            if (round !== 1) return;
            leader.stats.lastDamageTaken = { bide: 9 };
            leader.direction = 'up';
        });
        expect(hurt(aimed)).toBe(true);
        expect(hurt(other)).toBe(false);
    });

    it('a partner, turned between its two turns', async () => {
        const leader = body('player', 'leader', { x: 0, y: 6 }, 'Snorlax');
        const partner = body('mate', 'ally', AT, 'Venusaur', [cast('Solar Beam', 'right'), cast('Tackle', 'up')]);
        const aimed = body('aimed', 'foe', AIMED, 'Blissey');
        const other = body('other', 'foe', TURNED, 'Blissey');
        await floor([leader, partner, aimed, other], 3, () => {
            if (heldAim(partner)) partner.direction = 'up';
        });
        expect(hurt(aimed)).toBe(true);
        expect(hurt(other)).toBe(false);
        expect(partner.direction).toBe('right');
    });

    it('a wild Pokémon, turned and confused while it charges', async () => {
        const leader = body('player', 'leader', AIMED, 'Blissey');
        const partner = body('mate', 'ally', TURNED, 'Blissey');
        const wild = body('wild', 'foe', AT, 'Venusaur', [cast('Solar Beam', 'right'), cast('Tackle', 'up')]);
        const turned: (Direction8 | null)[] = [];
        leader.waitForAction = () => {
            // Before the foes decide: confusion would send this turn astray.
            if (heldAim(wild)) {
                wild.direction = 'up';
                wild.statuses = [{ ...SURE }, { type: 'confusion', turnsLeft: 9 }];
            }
            return Promise.resolve(wait);
        };
        const rolled: string[] = [];
        await floor([leader, partner, wild], 2, () => turned.push(heldAim(wild)), engine => {
            const internals = engine as unknown as { rollConfusedDirection(entity: DungeonEntity): Direction8 | null };
            vi.spyOn(internals, 'rollConfusedDirection').mockImplementation(entity => {
                if (!entity.statuses?.some(status => status.type === 'confusion')) return null;
                rolled.push(entity.id);
                return 'down';
            });
        });
        expect(turned).toEqual([null, 'right']);
        // The turn is the release's: confusion has nothing to send astray.
        expect(rolled).toEqual([]);
        expect(hurt(leader)).toBe(true);
        expect(hurt(partner)).toBe(false);
        expect(wild.direction).toBe('right');
    });
});

describe('a body that cannot act loses its charge (owner 2026-12-30, as in Explorers of Sky)', () => {
    /** Everything that takes a whole turn (`STATUS_ACTIONS`): `MonsterCannotAttack`'s list, as this game has it. */
    const HELD: StatusType[] = ['sleep', 'napping', 'nightmare', 'freeze', 'petrified', 'paused', 'cringe', 'recharging', 'paralysis', 'infatuation'];
    const WHO: [string, Role][] = [['the leader', 'leader'], ['a partner', 'ally'], ['a wild Pokémon', 'foe'], ['a boss', 'foe']];

    /** A real engine's log keys, its coin flips set: 0 always loses the turn, 1 never does. */
    const listen = (said: string[], roll = 0) => (engine: TurnEngine) => {
        Object.assign((engine as unknown as { statusEngine: object }).statusEngine, { rng: () => roll });
        vi.spyOn(engine, 'addMessage').mockImplementation(line => void said.push(typeof line === 'string' ? line : line.key));
    };

    it('the list is every state that takes a turn', () => {
        const takers = Object.entries(STATUS_ACTIONS).filter(([, rule]) => rule.turn).map(([type]) => type);
        expect([...HELD].sort()).toEqual(takers.sort());
    });

    it.each(HELD.flatMap(status => WHO.map(([name, role]) => [status, name, role] as const)))(
        '%s: %s', async (status, name, role) => {
            const charger = body('charger', role, AT, 'Venusaur');
            if (name === 'a boss') Object.assign(charger, { isBoss: true });
            const target = body('target', role === 'foe' ? 'leader' : 'foe', AIMED, 'Blissey');
            const everyone = role === 'ally' ? [body('player', 'leader', { x: 0, y: 6 }, 'Snorlax'), charger, target] : [charger, target];
            charger.stats.charging = { moveName: 'Solar Beam', direction: 'right' };
            charger.statuses = [{ ...SURE }, { type: status, turnsLeft: 9 }];
            const said: string[] = [];

            await floor(everyone, 1, () => undefined, listen(said));
            expect(said.filter(key => key === STATUS_ACTIONS[status].refusedKey || key === LOST)).toEqual([STATUS_ACTIONS[status].refusedKey, LOST]);
            expect(heldAim(charger)).toBeNull();

            // Free again: nothing is left to go off, and it is said once.
            charger.statuses = [{ ...SURE }];
            await floor(everyone, 1, () => undefined, listen(said));
            expect(said).not.toContain('dungeon.log.combat.unleashed');
            expect(said.filter(key => key === LOST)).toHaveLength(1);
            expect(hurt(target)).toBe(false);
        });

    it.each(['paralysis', 'infatuation'] as const)('%s: a turn it spares lets the move go off', async status => {
        const wild = body('wild', 'foe', AT, 'Venusaur');
        const leader = body('player', 'leader', AIMED, 'Blissey');
        wild.stats.charging = { moveName: 'Solar Beam', direction: 'right' };
        wild.statuses = [{ ...SURE }, { type: status, turnsLeft: 9 }];
        const said: string[] = [];
        await floor([leader, wild], 1, () => undefined, listen(said, 1));
        expect(said).toContain('dungeon.log.combat.unleashed');
        expect(said).not.toContain(LOST);
        expect(hurt(leader)).toBe(true);
    });

    it('a body held in place or confused can still attack, so its move goes off', async () => {
        for (const type of ['immobilized', 'confusion'] as const) {
            const leader = body('player', 'leader', AT, 'Venusaur');
            const target = body('target', 'foe', AIMED, 'Blissey');
            leader.stats.charging = { moveName: 'Solar Beam', direction: 'right' };
            leader.statuses = [{ ...SURE }, { type, turnsLeft: 9 }];
            const said: string[] = [];
            await floor([leader, target], 1, () => undefined, listen(said));
            expect([type, hurt(target), said.includes(LOST)]).toEqual([type, true, false]);
        }
    });

    it('a body with no charge loses its turn as before, and nothing is said of a move', async () => {
        const leader = body('player', 'leader', AT, 'Venusaur');
        leader.statuses = [{ type: 'sleep', turnsLeft: 9 }];
        const said: string[] = [];
        await floor([leader], 1, () => undefined, listen(said));
        expect(said).toContain('dungeon.log.status.sleep.blocked');
        expect(said).not.toContain(LOST);
    });

    it('a slow body sits a turn out awake, and keeps its charge', async () => {
        const wild = body('wild', 'foe', AT, 'Venusaur');
        wild.stats.travelSpeed = 0.5;
        wild.stats.charging = { moveName: 'Solar Beam', direction: 'right' };
        const said: string[] = [];
        const held: (Direction8 | null)[] = [];
        const leader = body('player', 'leader', AIMED, 'Blissey');
        await floor([leader, wild], 2, () => held.push(heldAim(wild)), listen(said));
        expect(held).toContain('right');
        expect(said).not.toContain(LOST);
        expect(hurt(leader)).toBe(true);
    });

    it('a fast foe, in the extra action its speed gives it', async () => {
        const leader = body('player', 'leader', AIMED, 'Blissey');
        const wild = body('wild', 'foe', AT, 'Venusaur');
        wild.stats.travelSpeed = 2;
        wild.stats.charging = { moveName: 'Solar Beam', direction: 'right' };
        wild.statuses = [{ ...SURE }, { type: 'freeze', turnsLeft: 9 }];
        const said: string[] = [];
        await floor([leader, wild], 1, () => undefined, listen(said));
        expect([hurt(leader), heldAim(wild)]).toEqual([false, null]);
        expect(said.filter(key => key === LOST)).toHaveLength(1);
    });

    it.each(['Fly', 'Dig'])('%s: the body is back in reach before the next foe strikes', async moveName => {
        const wild = body('wild', 'foe', AT, 'Venusaur');
        wild.stats.charging = { moveName, direction: 'right' };
        const reach = () => RangeResolver.findTargetsInRange(
            { ...body('player', 'leader', AIMED, 'Blissey'), direction: 'left' } as DungeonEntity, 'Tackle',
            { getEntityAt: (at: GridPosition) => (at.x === AT.x && at.y === AT.y ? wild : undefined), isWalkable: () => true } as unknown as TurnEngineContext,
        );
        expect(reach()).toEqual([]);
        wild.statuses = [{ type: 'cringe', turnsLeft: 1 }];
        await floor([body('player', 'leader', AIMED, 'Blissey'), wild], 1, () => undefined);
        expect(reach()).toEqual([wild]);
    });

    it('Bide drops what it stored, and the PP the charge cost stays spent', async () => {
        const leader = body('player', 'leader', AT, 'Venusaur', [cast('Bide')]);
        leader.stats.lastDamageTaken = { physical: 7 };
        let left = 0;
        let engine!: TurnEngine;
        const pp = () => (engine as unknown as { ppTracker: PPTracker }).ppTracker.getMoveSlotsForEntity('player')!.find(slot => slot.name === 'Bide')!;
        await floor([leader, body('target', 'foe', AIMED, 'Blissey')], 2, round => {
            if (round !== 1) return;
            left = pp().currentPp;
            expect(heldAim(leader)).toBe('right');
            leader.stats.lastDamageTaken = { physical: 7, bide: 30 };
            leader.statuses = [{ type: 'sleep', turnsLeft: 9 }];
        }, it => (engine = it));
        expect(heldAim(leader)).toBeNull();
        expect(leader.stats.lastDamageTaken).toEqual({ physical: 7 });
        expect(left).toBe(pp().maxPp - 1);
        expect(pp().currentPp).toBe(left);
    });
});

describe('a state that shuts the move takes the charge with it', () => {
    const WHO: [string, Role][] = [['the leader', 'leader'], ['a partner', 'ally'], ['a wild Pokémon', 'foe'], ['a boss', 'foe']];
    /** What shuts the charged move, and the line that says so. Throat Chop and Heal Block are not here (below). */
    const SHUT: [string, string, EntityStatus[], Partial<DungeonEntity['stats']>, string][] = [
        ['Terrified', 'Solar Beam', [{ type: 'terrified', turnsLeft: 9 }], {}, 'dungeon.log.status.terrified.blocked'],
        ['Disable', 'Fly', [{ type: 'disable', turnsLeft: 9, data: { moveName: 'Fly' } }], {}, 'dungeon.log.move.disabled'],
        ['Torment', 'Dig', [{ type: 'torment', turnsLeft: 9 }], { lastMoveUsed: 'Dig' }, 'dungeon.log.move.tormented'],
        ['Taunt', 'Geomancy', [{ type: 'taunt', turnsLeft: 9 }], {}, 'dungeon.log.move.taunted'],
        ['a seal', 'Solar Beam', [], { sealedMoves: ['Solar Beam'] }, 'dungeon.log.move.sealed'],
    ];

    it.each(SHUT.flatMap(shut => WHO.map(([name, role]) => [shut[0], name, role, shut] as const)))(
        '%s: %s', async (_state, name, role, [, moveName, statuses, stats, line]) => {
            const charger = body('charger', role, AT, 'Venusaur');
            if (name === 'a boss') Object.assign(charger, { isBoss: true });
            Object.assign(charger.stats, { charging: { moveName, direction: 'right' } }, stats);
            charger.statuses = [{ ...SURE }, ...statuses];
            const target = body('target', role === 'foe' ? 'leader' : 'foe', AIMED, 'Blissey');
            const everyone = role === 'ally' ? [body('player', 'leader', { x: 0, y: 6 }, 'Snorlax'), charger, target] : [charger, target];
            const said: string[] = [];
            const stages = { ...charger.stats.statStages };
            await floor(everyone, 1, () => undefined, engine => {
                // The stairs free a seal, and this floor starts with one.
                vi.spyOn(engine as unknown as { clearFloorScopedPartyState(): void }, 'clearFloorScopedPartyState').mockReturnValue();
                vi.spyOn(engine, 'addMessage').mockImplementation(text => void said.push(typeof text === 'string' ? text : text.key));
            });
            expect(said.filter(key => key === 'dungeon.log.combat.unleashed' || key === line)).toEqual(['dungeon.log.combat.unleashed', line]);
            expect(hurt(target)).toBe(false);
            expect(charger.stats.statStages).toEqual(stages);
            expect(heldAim(charger)).toBeNull();
        });

    it('no two-turn move is a sound move or a heal move, so Throat Chop and Heal Block never meet a charge', () => {
        const charging = [...Object.keys(PMD_MOVE_DATA), ...Object.keys(PMD_MOVE_OVERRIDES)]
            .map(id => getPMDMove(id).name)
            .filter(name => getMoveMechanics(name).charge || isStoringMove(name));
        expect(charging).toContain('Solar Beam');
        expect(charging.filter(name => isSoundMove(name) || isHealBlockedMove(name))).toEqual([]);
    });

    it('a move the player switched off mid-charge still goes off: the switch is the AI\'s, not a state', async () => {
        const partner = body('mate', 'ally', AT, 'Venusaur');
        partner.stats.charging = { moveName: 'Solar Beam', direction: 'right' };
        const target = body('target', 'foe', AIMED, 'Blissey');
        await floor([body('player', 'leader', { x: 0, y: 6 }, 'Snorlax'), partner, target], 1, () => undefined, engine => {
            vi.spyOn(engine, 'isMoveSwitchedOff').mockReturnValue(true);
            Object.assign(engine, { switchedOffFor: () => true });
        });
        expect(hurt(target)).toBe(true);
    });

    it('a party floor hears of a foe\'s refused release as a swing that reached nobody', async () => {
        const wild = body('wild', 'foe', AT, 'Venusaur');
        wild.stats.charging = { moveName: 'Solar Beam', direction: 'right' };
        wild.statuses = [{ type: 'terrified', turnsLeft: 9 }];
        const told: unknown[] = [];
        await floor([body('player', 'leader', AIMED, 'Blissey'), wild], 1, () => undefined, engine => {
            engine.onEnemyActed = (enemy, action, hits) => {
                if (enemy === wild) told.push([action.type, action.moveName, action.direction, hits]);
            };
        });
        expect(told).toEqual([['attack', undefined, 'right', []]]);
    });
});

describe('the leader swings when its charged move goes off', () => {
    /** The real adapter over a stand-in walker, and what the walker was told to play. */
    function leaderWithWalker() {
        const played: string[] = [];
        const walker = {
            currentGridPosition: { ...AT }, direction: 'right' as Direction8, turnLocked: false,
            onTurnActionComplete: undefined as (() => void) | undefined,
            releaseStaleActionLock: () => false, getAttackHitDelayMs: () => 0, getAttackAnimMs: () => 0,
            face: (way: Direction8) => void (walker.direction = way),
            useMove: (move: string) => {
                played.push(`${move} ${walker.direction}`);
                queueMicrotask(() => walker.onTurnActionComplete?.());
            },
        };
        const leader = new PlayerEntityAdapter(walker as unknown as DungeonPlayer, 'Venusaur', '0003', 40);
        Object.assign(leader, { moves: ['Solar Beam'], statuses: [{ ...SURE }], playDamageFlash: () => Promise.resolve() });
        leader.stats.charging = { moveName: 'Solar Beam', direction: 'up' };
        return { leader, played };
    }

    it('alone, and as a floor host: once, the way it was aimed', async () => {
        const { leader, played } = leaderWithWalker();
        const aimed = body('aimed', 'foe', TURNED, 'Blissey');
        await floor([leader, aimed], 1, () => undefined);
        expect(played).toEqual(['Solar Beam up']);
        expect(hurt(aimed)).toBe(true);
    });

    it('a guest, whose strike the floor host resolves', async () => {
        const { leader, played } = leaderWithWalker();
        const sent: string[] = [];
        await floor([leader, body('aimed', 'foe', TURNED, 'Blissey')], 1, () => undefined, engine => {
            engine.strikesViaHost = () => true;
            engine.onHostStrike = ({ action }: HostStrikeRequest) => {
                sent.push(`${action.moveName} ${action.direction} after ${played.length}`);
                return { settled: Promise.resolve(true), swungTo: () => undefined };
            };
        });
        expect(played).toEqual(['Solar Beam up']);
        expect(sent).toEqual(['Solar Beam up after 1']);
    });

    /** One turn of the real loop, the leader's prompt answered with `action`; the prompt starts the first swing, as the walker's keys do. */
    async function turn(action: EntityAction, set: (leader: PlayerEntityAdapter) => void, weather?: 'rain') {
        const { leader, played } = leaderWithWalker();
        leader.stats.charging = undefined;
        leader.stats.ability = 'Overgrow';
        leader.stats.secondAbility = undefined;
        leader.direction = 'up';
        set(leader);
        if (action.moveName) leader.moves = [action.moveName];
        leader.waitForAction = () => (leader.beginChainedAttack(action.moveName ?? 'Tackle'), Promise.resolve({ ...action, direction: 'up' }));
        const aimed = body('aimed', 'foe', TURNED, 'Blissey');
        let strikes = 0;
        aimed.playDamageFlash = () => (strikes++, Promise.resolve());
        await floor([leader, aimed], 1, () => undefined, engine => {
            if (weather) vi.spyOn(engine, 'getWeather').mockReturnValue(weather);
        });
        return { played, strikes };
    }
    const regular: EntityAction = { type: 'attack' };

    it.each<[string, EntityAction, (leader: PlayerEntityAdapter) => void, 'rain' | undefined]>([
        ['Quick Striker\'s second regular attack', regular, leader => void (leader.stats.iqSkills = ['Quick Striker']), undefined],
        ['Swift Swim\'s in the rain', cast('Pound'), leader => void (leader.stats.ability = 'Swift Swim'), 'rain'],
        ['Swift Swim\'s of the regular attack', regular, leader => void (leader.stats.ability = 'Swift Swim'), 'rain'],
        ['Parental Bond\'s', cast('Pound'), leader => void (leader.stats.ability = 'Parental Bond'), undefined],
    ])('a second swing in one turn too: %s', async (_name, action, set, weather) => {
        const name = action.moveName ?? 'Tackle';
        const { played, strikes } = await turn(action, set, weather);
        expect(strikes).toBe(2);
        expect(played).toEqual([`${name} up`, `${name} up`]);
    });

    it('and every strike of a move that hits more than once', async () => {
        const { played, strikes } = await turn(cast('Double Kick'), () => undefined);
        expect(strikes).toBe(2);
        expect(played).toEqual(['Double Kick up', 'Double Kick up']);
    });

    it('not while it is frozen', async () => {
        const { leader, played } = leaderWithWalker();
        leader.statuses = [{ type: 'freeze', turnsLeft: 9 }];
        await floor([leader, body('aimed', 'foe', TURNED, 'Blissey')], 1, () => undefined);
        expect(played).toEqual([]);
        expect(heldAim(leader)).toBeNull();
    });
});

it('holds the leader for a whole strike, every hit of a Rollout, and lets go after it', async () => {
    const leader = body('player', 'leader', AT, 'Venusaur', [cast('Rollout')]) as DungeonEntity & { striking?: boolean };
    const aimed = body('aimed', 'foe', AIMED, 'Blissey');
    const during: (boolean | undefined)[] = [];
    aimed.playDamageFlash = () => (during.push(leader.striking), Promise.resolve());
    await floor([leader, aimed], 1, () => during.push(leader.striking));
    expect(during).toEqual([true, true, true, true, true, undefined]);
});

it('a strike out of its own turn has its own aim, and the body turns back to its charge', async () => {
    const leader = body('player', 'leader', AIMED, 'Blissey');
    const partner = body('mate', 'ally', TURNED, 'Blissey');
    const dancer = body('dancer', 'foe', AT, 'Venusaur');
    let engine!: TurnEngine;
    await floor([leader, partner, dancer], 1, () => undefined, it => (engine = it));
    dancer.stats.charging = { moveName: 'Solar Beam', direction: 'right' };
    dancer.direction = 'up';
    const internals = engine as unknown as { strikeOutOfTurn(holder: DungeonEntity, action: EntityAction): Promise<void> };
    await internals.strikeOutOfTurn(dancer, { ...cast('Tackle', 'up'), calledMove: true });
    expect([hurt(partner), hurt(leader)]).toEqual([true, false]);
    expect([dancer.direction, heldAim(dancer)]).toEqual(['right', 'right']);
});

describe('a two-client party', () => {
    it('a guest turned while it charges sends, and the host resolves, the charged way', async () => {
        const guest = body('player', 'leader', AT, 'Venusaur', [cast('Solar Beam')]);
        // The host's screen: the guest's mirror at (2,2), a foe on its right and one above it.
        const host = partyStrikeWorld();
        const above = makeEnemy('above', 'Blissey', { x: 2, y: 1 }, 40);
        host.enemies.splice(1, 1, above);
        const beside = host.enemies[0];
        beside.stats = makeEnemy('beside', 'Blissey', { x: 3, y: 2 }, 40).stats;
        const sent: string[] = [];

        await floor([guest, body('far', 'foe', { x: 7, y: 0 }, 'Blissey')], 2, round => {
            if (round === 1) guest.direction = 'up';
        }, engine => {
            engine.strikesViaHost = () => true;
            engine.onHostStrike = (request: HostStrikeRequest) => {
                const { action } = request;
                sent.push(`${action.moveName} ${action.direction}`);
                // Over the wire, onto the mirror, through the host's own engine.
                applyCombatSheet(host.mirror, parseCombatSheet(JSON.parse(JSON.stringify(request.sheet)))!);
                const outcome = resolvePartyStrike(
                    host.ctx, host.mirror, { moveName: action.moveName, direction: action.direction! },
                    { floorSeed: FLOOR_SEED, seq: sent.length },
                );
                // …and back to the guest's own body (`DungeonScene.takeOwnStrikeSelf`).
                (DungeonScene.prototype as unknown as { takeOwnStrikeSelf(...args: unknown[]): void }).takeOwnStrikeSelf.call(
                    { playerAdapter: guest, turnEngine: { applyOwnStrikeSelf: vi.fn(), earnHostStrikeRanks: vi.fn() } },
                    { moveName: action.moveName, direction: outcome.direction, log: outcome.log }, action,
                );
                return { settled: Promise.resolve(true), swungTo: () => undefined };
            };
        });

        expect(sent).toEqual(['Solar Beam right', 'Solar Beam right']);
        // The guest's screen faces it, and so does its body on the host's.
        expect(guest.direction).toBe('right');
        expect(host.mirror.direction).toBe('right');
        expect(hurt(beside)).toBe(true);
        expect(hurt(above)).toBe(false);
    });

    it('a guest whose release is refused sends no strike, and the host\'s mirror of it lets the charge go', async () => {
        const guest = body('player', 'leader', AT, 'Venusaur');
        guest.stats.charging = { moveName: 'Fly', direction: 'right' };
        guest.statuses = [{ type: 'disable', turnsLeft: 9, data: { moveName: 'Fly' } }];
        const sent = vi.fn();
        const told: EntityAction[] = [];
        await floor([guest, body('aimed', 'foe', AIMED, 'Blissey')], 1, () => undefined, engine => {
            engine.strikesViaHost = () => true;
            engine.onHostStrike = sent;
            engine.onPlayerActionCommitted = action => void told.push(action as EntityAction);
        });
        expect(sent).not.toHaveBeenCalled();
        expect(heldAim(guest)).toBeNull();
        expect(told.map(action => [action.type, action.moveName])).toEqual([['attack', undefined]]);

        // That attack, as the floor host hears of it (`peerActed`).
        const { mirror } = partyStrikeWorld();
        mirror.stats.charging = { moveName: 'Fly', direction: 'right' };
        const renderPeerAttack = vi.fn();
        (DungeonScene.prototype as unknown as { takePeerAttack(...args: unknown[]): void }).takePeerAttack.call(
            { peerMirrors: new Map([['guest', mirror]]), renderPeerAttack }, { peerId: 'guest', direction: 'right' },
        );
        expect(heldAim(mirror)).toBeNull();
        expect(renderPeerAttack).toHaveBeenCalledOnce();
    });

    it('a guest that cannot act tells the host its charge is gone, and only then', async () => {
        const told = async (set: (guest: DungeonEntity, engine: TurnEngine) => void) => {
            const guest = body('player', 'leader', AT, 'Venusaur');
            guest.stats.charging = { moveName: 'Fly', direction: 'right' };
            const actions: EntityAction[] = [];
            await floor([guest], 1, () => undefined, engine => {
                set(guest, engine);
                engine.strikesViaHost = () => true;
                engine.onHostStrike = () => null;
                engine.onPlayerActionCommitted = action => void actions.push(action);
            });
            return [actions, heldAim(guest)];
        };
        expect(await told(guest => void (guest.statuses = [{ type: 'cringe', turnsLeft: 1 }]))).toEqual([[{ type: 'wait', chargeLost: true }], null]);
        // A slow guest's off turn is a wait too, and it is still in the air.
        expect(await told((guest, engine) => {
            vi.spyOn(engine as unknown as { actsThisTurn(entity: DungeonEntity): boolean }, 'actsThisTurn').mockImplementation(it => it !== guest);
        })).toEqual([[{ type: 'wait' }], 'right']);

        // What the scene sends for each, and what every other screen's body of it does.
        const submitIntent = vi.fn();
        const scene = DungeonScene.prototype as unknown as {
            mirrorActionToParty(action: EntityAction): void;
            takePeerChargeLoss(peerId: string): void;
        };
        const guestScene = {
            session: { isActive: () => true, selfId: 'guest' }, playerAdapter: body('player', 'leader', AT, 'Venusaur'),
            ownActionSpeed: () => 1,
            floorSync: { isAtStairsShared: () => false, submitIntent },
        };
        scene.mirrorActionToParty.call(guestScene, { type: 'wait', chargeLost: true });
        scene.mirrorActionToParty.call(guestScene, { type: 'wait' });
        expect(submitIntent.mock.calls).toEqual([[{ kind: 'wait', spd: 1, chargeLost: true }], [{ kind: 'wait', spd: 1 }]]);

        const { mirror } = partyStrikeWorld();
        mirror.stats.charging = { moveName: 'Bide', direction: 'right' };
        mirror.stats.lastDamageTaken = { physical: 4, bide: 12 };
        scene.takePeerChargeLoss.call({ peerMirrors: new Map([['guest', mirror]]) }, 'guest');
        expect([heldAim(mirror), mirror.stats.lastDamageTaken]).toEqual([null, { physical: 4 }]);
    });

    it('a guest that turned while the host was answering faces the charge once it holds it', () => {
        const guest = body('player', 'leader', AT, 'Venusaur');
        guest.direction = 'up';
        (DungeonScene.prototype as unknown as { takeOwnStrikeSelf(...args: unknown[]): void }).takeOwnStrikeSelf.call(
            { playerAdapter: guest, turnEngine: { applyOwnStrikeSelf: vi.fn(), earnHostStrikeRanks: vi.fn() } },
            { moveName: 'Solar Beam', direction: 'right', log: [{ key: 'dungeon.log.combat.charging' }] }, wait,
        );
        expect([heldAim(guest), guest.direction]).toEqual(['right', 'right']);
    });
});

describe('what moves a charging body without turning it', () => {
    function partner() {
        const part = () => ({ x: 0, y: 0, scene: {}, setPosition: vi.fn(), setAlpha: vi.fn(), on: vi.fn(), off: vi.fn() });
        const driver = { initSprites: () => ({ sprite: part(), shadow: part() }), ensureAnimations: vi.fn(), setIdle: vi.fn() };
        const scene = {
            tweens: { killTweensOf: vi.fn() }, cameras: { main: { worldView: { contains: () => false } } },
        } as unknown as Scene;
        const it = new EnemyEntity('mate', 'Venusaur', '0003', { ...AT }, scene,
            driver as unknown as IDungeonAnimationDriver, createEntityStats('Venusaur', 40), ['Solar Beam']);
        it.direction = 'right';
        return { it, driver };
    }
    const swap: EntityAction = { type: 'move', direction: 'up', targetPosition: TURNED };
    const context = { isRunning: () => false } as unknown as TurnEngineContext;

    it('the leader\'s place-swap and a warp, drawn facing the aim', async () => {
        const { it: mate, driver } = partner();
        mate.stats.charging = { moveName: 'Solar Beam', direction: 'right' };
        driver.setIdle.mockClear();
        await mate.executeAction(swap, context);
        mate.warpTo({ x: 1, y: 1 }, 'down');
        expect(mate.direction).toBe('right');
        expect(new Set(driver.setIdle.mock.calls.flat())).toEqual(new Set(['right']));
    });

    it('a body charging nothing turns as it always did', async () => {
        const { it: mate } = partner();
        await mate.executeAction(swap, context);
        expect(mate.direction).toBe('up');
        mate.warpTo({ x: 1, y: 1 }, 'down');
        expect(mate.direction).toBe('down');
        mate.warpTo({ x: 1, y: 2 });
        expect(mate.direction).toBe('down');
    });
});

describe('the charge itself', () => {
    it('is spent by its release, which faces the aim', () => {
        const leader = body('player', 'leader', AT, 'Venusaur');
        expect(takeChargedRelease(leader)).toBeNull();
        expect(faceHeldAim(leader)).toBe(false);
        leader.stats.charging = { moveName: 'Fly', direction: 'down-left' };
        expect(takeChargedRelease(leader)).toEqual({ type: 'attack', moveName: 'Fly', direction: 'down-left', chargedRelease: true });
        expect(leader.direction).toBe('down-left');
        expect(takeChargedRelease(leader)).toBeNull();
    });

    it('comes back from a saved run only as a move that charges, facing its aim', () => {
        const back = (saved: unknown) => {
            const leader = body('player', 'leader', AT, 'Venusaur');
            restoreCharge(leader, saved);
            return [leader.stats.charging, leader.direction];
        };
        expect(back({ move: 'Solar Beam', aim: 'up-left' })).toEqual([{ moveName: 'Solar Beam', direction: 'up-left' }, 'up-left']);
        expect(back({ move: 'Bide', aim: 'down' })).toEqual([{ moveName: 'Bide', direction: 'down' }, 'down']);
        for (const bad of [undefined, null, 'Solar Beam', { move: 'Tackle', aim: 'up' }, { move: 'Solar Beam', aim: 'sideways' }, { aim: 'up' }]) {
            expect(back(bad)).toEqual([undefined, 'right']);
        }
    });
});
