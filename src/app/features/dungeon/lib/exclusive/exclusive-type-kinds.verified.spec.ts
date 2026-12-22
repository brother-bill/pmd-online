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
import { estimateStrike } from '../turn-system/ally-move-scoring';
import { StatusEngine, hasStatus } from '../turn-system/status-engine';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from '../turn-system/entity-types';
import type { WeatherType } from '../turn-system/weather-type';
import type { StatusType } from '../../../../shared/types/status';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';

/**
 * The type families' Gems and Globes in play (doc 88 §8 EX-3a). A REAL turn
 * engine's bag hook puts the item on the team leader (`syncExclusiveGrants`,
 * the one path the scene runs), over a real `DungeonTurnStore` whose weather
 * is set the way a floor sets it. Then the engine's own status engine ticks
 * its speed or lays a status on it, or a real `CombatResolver` strike meets
 * it, each against the same body without the item.
 *
 * `EXCLUSIVE_ITEMS_VERIFIED` names this spec for Grass Gem (sun), Sky Gem
 * and Morning Bow (Clear) (`weatherSpeed`), Aqua Gem (rain), Guard Gem
 * (Clear) and Fairy Gem (fog) (`weatherStatusGuard`), and Soothe Globe,
 * Pixie Globe and Defend Globe (`typeGuard`).
 */

/** Hits at accuracy 100, no crit at the base rate, one fixed damage roll. */
const PINNED_RANDOM = 0.5;

interface Leader {
    species: string;
    items?: readonly string[];
    weather?: WeatherType;
}

/** A team leader at (1,1), facing right, with only Run Away, given the bag's exclusive items by a real turn engine. */
function teamLeader(body: Leader) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    if (body.weather) store.setWeather(body.weather, 50);
    const stats = createEntityStats(body.species, 20);
    // No ability of its own can answer for the item.
    stats.ability = 'Run Away';
    delete stats.secondAbility;
    const leader = {
        id: 'hero',
        speciesName: body.species,
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right' as const,
        stats,
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        heldItem: null,
        statuses: [] as EntityStatus[],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
    const engine = new TurnEngine(store, new EntityGrid(), { getTileAt: () => null } as never, leader as never, {
        getStairLocations: () => [],
        getItemLocations: () => [],
        getTrapLocations: () => [],
        getBuriedItemLocations: () => [],
        getTileStateAt: () => undefined,
        setItemAt: () => undefined,
    } as never);
    // What the scene hands over for a dungeon run (`DungeonScene.exclusiveMember`).
    engine.setExclusiveBag({ bindings: [], member: () => ({ rosterId: 'leader-roster-id' }) });
    for (const name of body.items ?? []) store.addToInventory(exclusiveItemId(name), 1);
    engine.syncExclusiveGrants();
    const log: string[] = [];
    return {
        leader,
        engine,
        store,
        log,
        /** One of the leader's own world ticks, as the engine runs it: its speed level after. */
        tick(): number {
            engine.statusEngine.tick(leader, pushLog(log));
            return leader.stats.travelSpeed ?? 1;
        },
        /** Whether `status` lands under the floor's weather, through the engine's own status engine. */
        lands: (status: StatusType): boolean =>
            engine.statusEngine.apply(leader, status, pushLog(log), foe('Rattata')) && hasStatus(leader, status),
    };
}

/** A foe beside the leader at (2,1), facing it, with only `ability`. */
function foe(species: string, ability = 'Run Away'): DungeonEntity {
    const stats = createEntityStats(species, 20);
    stats.ability = ability;
    delete stats.secondAbility;
    return {
        id: 'enemy-1',
        speciesName: species,
        pokemonId: '0000',
        position: { x: 2, y: 1 },
        direction: 'left',
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [] as EntityStatus[],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

function makeContext(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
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
        applyStatusToEntity: (target, status, source) => statusEngine.apply(target, status, pushLog(messages), source),
    };
    return { context, messages };
}

/** A foe's `moveName` on a hurt `species` leader with `items`: the HP it lost (below 0: healed), and the log. */
function struck(species: string, items: readonly string[], moveName: string, attacker = foe('Rattata')) {
    const { leader } = teamLeader({ species, items });
    leader.stats.hp = leader.stats.maxHp - 20;
    return hit(leader, moveName, attacker);
}

function hit(leader: DungeonEntity, moveName: string, attacker = foe('Rattata')) {
    const { context, messages } = makeContext([attacker, leader]);
    const before = leader.stats.hp;
    CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
    return { lost: before - leader.stats.hp, log: messages.join(' ') };
}

describe('the type families\' Gems and Globes in the real engine (doc 88 §8 EX-3a)', () => {
    beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
    afterEach(() => resetGameplayRng());

    describe('weatherSpeed', () => {
        it('Grass Gem: Tangela is a level faster while the sun lasts, named by the item, and as fast as ever after', () => {
            const plain = teamLeader({ species: 'Tangela', weather: 'sunny' });
            expect(plain.tick()).toBe(1);

            const gem = teamLeader({ species: 'Tangela', items: ['Grass Gem'], weather: 'sunny' });
            expect(gem.tick()).toBe(2);
            expect(gem.log).toEqual(['Tangela\'s Grass Gem raised its movement speed!']);
            // Held: it does not wear off, or say so again, while the sun lasts.
            for (let turn = 0; turn < 30; turn++) expect(gem.tick()).toBe(2);
            expect(gem.log).toHaveLength(1);

            gem.store.setWeather('rain', 50);
            expect(gem.tick()).toBe(1);
            expect(gem.log[1]).toBe('Tangela\'s movement speed returned to normal!');
            gem.store.setWeather('sunny', 50);
            expect(gem.tick()).toBe(2);
            gem.store.clearWeather();
            expect(gem.tick()).toBe(1);
            expect(gem.leader.stats.travelSpeedChanges).toBeUndefined();
        });

        it('goes when the Gem leaves the bag, and a second copy adds nothing', () => {
            const gem = teamLeader({ species: 'Tangela', items: ['Grass Gem', 'Grass Gem'], weather: 'sunny' });
            expect(gem.tick()).toBe(2);
            gem.store.removeFromInventory('grass_gem', 1);
            gem.engine.syncExclusiveGrants();
            expect(gem.tick()).toBe(2);
            gem.store.removeFromInventory('grass_gem', 1);
            gem.engine.syncExclusiveGrants();
            expect(gem.tick()).toBe(1);
        });

        it('Sky Gem (Clear): on with no weather on the floor, off in the rain', () => {
            expect(teamLeader({ species: 'Pidgey' }).tick()).toBe(1);
            const gem = teamLeader({ species: 'Pidgey', items: ['Sky Gem'] });
            expect(gem.tick()).toBe(2);
            gem.store.setWeather('rain', 50);
            expect(gem.tick()).toBe(1);
        });

        it('gives nothing where nothing says what the weather is', () => {
            const { leader } = teamLeader({ species: 'Pidgey', items: ['Sky Gem'] });
            new StatusEngine(() => PINNED_RANDOM).tickTravelSpeed(leader);
            expect(leader.stats.travelSpeed ?? 1).toBe(1);
        });

        it('Morning Bow and Sky Gem add up on Ledian, a Bug and Flying type, and each comes off alone', () => {
            const both = teamLeader({ species: 'Ledian', items: ['Morning Bow', 'Sky Gem'] });
            expect(both.tick()).toBe(3);
            both.store.removeFromInventory('sky_gem', 1);
            both.engine.syncExclusiveGrants();
            expect(both.tick()).toBe(2);
        });

        it('sits over a slow: the Gem\'s level stays when the slow wears off', () => {
            const gem = teamLeader({ species: 'Tangela', items: ['Grass Gem'], weather: 'sunny' });
            gem.tick();
            gem.leader.stats.travelSpeedChanges = [...gem.leader.stats.travelSpeedChanges!, { stages: -1, turnsLeft: 2 }];
            expect(gem.tick()).toBe(1);
            expect(gem.tick()).toBe(2);
        });

        it('leaves a teammate\'s mirror to its owner, whose presence carries the speed', () => {
            const { leader, engine } = teamLeader({ species: 'Tangela', items: ['Grass Gem'], weather: 'sunny' });
            const mirror = { ...leader, isRemotePeer: true } as DungeonEntity;
            engine.statusEngine.tickTravelSpeed(mirror);
            expect(mirror.stats.travelSpeed ?? 1).toBe(1);
        });

        it('draws nothing from the seeded stream', () => {
            let draws = 0;
            setGameplayRng(() => {
                draws++;
                return PINNED_RANDOM;
            });
            const gem = teamLeader({ species: 'Tangela', items: ['Grass Gem'], weather: 'sunny' });
            draws = 0;
            expect(gem.tick()).toBe(2);
            gem.store.clearWeather();
            expect(gem.tick()).toBe(1);
            expect(draws).toBe(0);
        });
    });

    describe('weatherStatusGuard', () => {
        const AFFLICTIONS = ['poison', 'burn', 'sleep', 'confusion'] as const;

        it.each([
            ['Aqua Gem', 'Squirtle', 'rain', 'sunny'],
            ['Guard Gem', 'Caterpie', undefined, 'rain'],
            ['Fairy Gem', 'Clefairy', 'fog', undefined],
        ] as const)('%s: %s takes no affliction in its weather, and takes them in another or without the Gem', (item, species, own, other) => {
            for (const status of AFFLICTIONS) {
                expect(teamLeader({ species, weather: own }).lands(status), `${status} without the Gem`).toBe(true);
                expect(teamLeader({ species, items: [item], weather: own }).lands(status), status).toBe(false);
                expect(teamLeader({ species, items: [item], weather: other }).lands(status), `${status} in another weather`).toBe(true);
            }
        });

        it('still lets the holder\'s own boons land', () => {
            expect(teamLeader({ species: 'Clefairy', items: ['Fairy Gem'], weather: 'fog' }).lands('reflect')).toBe(true);
        });

        it('helps a dual type by either type: Marill, Water and Fairy, in the rain and in the fog', () => {
            const items = ['Aqua Gem', 'Fairy Gem'];
            expect(teamLeader({ species: 'Marill', items, weather: 'rain' }).lands('poison')).toBe(false);
            expect(teamLeader({ species: 'Marill', items, weather: 'fog' }).lands('poison')).toBe(false);
            expect(teamLeader({ species: 'Marill', items }).lands('poison')).toBe(true);
            expect(teamLeader({ species: 'Marill', items: ['Aqua Gem'], weather: 'fog' }).lands('poison')).toBe(true);
        });
    });

    describe('typeGuard', () => {
        it('Soothe Globe: a Fire move does nothing to Tangela, named by the item, and other types land as before', () => {
            expect(struck('Tangela', [], 'Ember').lost).toBeGreaterThan(0);
            const guarded = struck('Tangela', ['Soothe Globe'], 'Ember');
            expect(guarded.lost).toBe(0);
            expect(guarded.log).toContain('Tangela\'s Soothe Globe absorbed the attack!');

            const tackle = struck('Tangela', [], 'Tackle').lost;
            expect(tackle).toBeGreaterThan(0);
            expect(struck('Tangela', ['Soothe Globe'], 'Tackle').lost).toBe(tackle);
        });

        it('stops damage only: a Fire status move still burns Tangela through the Globe', () => {
            const { leader } = teamLeader({ species: 'Tangela', items: ['Soothe Globe'] });
            hit(leader, 'Will-O-Wisp');
            expect(hasStatus(leader, 'burn')).toBe(true);
        });

        it('Pixie Globe: a Poison move does nothing to Clefairy', () => {
            expect(struck('Clefairy', [], 'Sludge').lost).toBeGreaterThan(0);
            expect(struck('Clefairy', ['Pixie Globe'], 'Sludge').lost).toBe(0);
        });

        it('helps a dual type by either type: Bulbasaur\'s two Globes stop Fire and Ground', () => {
            const globes = ['Soothe Globe', 'Poison Globe'];
            for (const move of ['Ember', 'Mud Shot']) {
                expect(struck('Bulbasaur', [], move).lost, move).toBeGreaterThan(0);
                expect(struck('Bulbasaur', globes, move).lost, move).toBe(0);
            }
            expect(struck('Bulbasaur', ['Soothe Globe'], 'Mud Shot').lost).toBeGreaterThan(0);
        });

        it('Defend Globe stops a Flying move on Scizor, and Red Armlet beside it still heals', () => {
            expect(struck('Scizor', [], 'Wing Attack').lost).toBeGreaterThan(0);
            const globe = struck('Scizor', ['Defend Globe'], 'Wing Attack');
            expect(globe.lost).toBe(0);
            expect(globe.log).toContain('Defend Globe absorbed the attack!');

            const alone = struck('Scizor', ['Red Armlet'], 'Wing Attack');
            const both = struck('Scizor', ['Defend Globe', 'Red Armlet'], 'Wing Attack');
            expect(alone.lost).toBeLessThan(0);
            expect(both.lost).toBe(alone.lost);
            expect(both.log).toContain('Red Armlet absorbed the attack and restored');
        });

        it('keeps working under Gastro Acid and against Mold Breaker: an item is not an ability', () => {
            const { leader } = teamLeader({ species: 'Tangela', items: ['Soothe Globe'] });
            leader.statuses = [{ type: 'gastroAcid', turnsLeft: 10 }];
            expect(hit(leader, 'Ember').lost).toBe(0);
            expect(struck('Tangela', ['Soothe Globe'], 'Ember', foe('Rattata', 'Mold Breaker')).lost).toBe(0);
        });

        it('reads as immune to whoever picks a move against it', () => {
            const expected = (items: readonly string[]) => {
                const { leader } = teamLeader({ species: 'Tangela', items });
                const attacker = foe('Rattata');
                return estimateStrike(attacker, leader, 'Ember', makeContext([attacker, leader]).context)?.expected;
            };
            expect(expected([])).toBeGreaterThan(0);
            expect(expected(['Soothe Globe'])).toBe(0);
        });
    });
});
