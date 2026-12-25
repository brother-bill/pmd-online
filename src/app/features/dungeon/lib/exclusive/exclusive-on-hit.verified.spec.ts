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
import { ItemUseHandler } from '../turn-system/item-use-handler';
import { StatusEngine } from '../turn-system/status-engine';
import type { CombatResult } from '../turn-system/combat-result';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from '../turn-system/entity-types';
import { replicatedHitsFromResults } from '../turn-system/replicated-hits';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { xpForLevel } from '../../../../shared/lib/xp-engine/xp-engine';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { StatusType } from '../../../../shared/types/status';
import { pushLog } from '../../../../../testing/log-text';
import { exclusiveItemOfKind, exclusiveTypeMatchups, exclusiveXpOnDamage } from './exclusive-mechanics';

/**
 * EX-6c's eleven kinds in play (doc 88 §8 EX-6): the chances and reactions on
 * a hit. A REAL turn engine's bag hook puts the item on the team leader, then
 * a real `CombatResolver` strike or a real `ItemUseHandler` throw meets it,
 * each against the same body without the item.
 */

const TUNING = BALANCE.exclusiveItems;
const ROSTER_ID = 'leader-roster-id';

/** The seeded stream, pinned to `value`; the returned counter is its draws. */
function pinned(value: number): { draws: number } {
    const stream = { draws: 0 };
    setGameplayRng(() => {
        stream.draws += 1;
        return value;
    });
    return stream;
}

/** A team leader at (1,1) with a harmless ability, given the bag's items by a real turn engine. */
function teamLeader(species: string, items: readonly string[] = [], bindings: readonly string[] = []): DungeonEntity {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    const leader = body('hero', species, { x: 1, y: 1 });
    leader.isPlayer = true;
    const engine = new TurnEngine(store, new EntityGrid(), { getTileAt: () => null } as never, leader as never, {
        getStairLocations: () => [],
        getItemLocations: () => [],
        getTrapLocations: () => [],
        getBuriedItemLocations: () => [],
        getTileStateAt: () => undefined,
        setItemAt: () => undefined,
    } as never);
    engine.setExclusiveBag({
        bindings: bindings.map(name => ({ itemId: exclusiveItemId(name), rosterId: ROSTER_ID })),
        member: () => ({ rosterId: ROSTER_ID }),
    });
    for (const name of items) store.addToInventory(exclusiveItemId(name), 1);
    engine.syncExclusiveGrants();
    return leader;
}

function body(id: string, species: string, position: { x: number; y: number }): DungeonEntity {
    const stats = createEntityStats(species, 40);
    stats.ability = 'Run Away';
    delete stats.secondAbility;
    stats.maxHp = stats.hp = 900;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position,
        direction: 'left',
        stats,
        moves: ['Tackle', 'Water Gun'],
        isPlayer: false,
        isAlly: false,
        heldItem: null,
        statuses: [] as EntityStatus[],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

/** A foe beside the leader, at (2,1), facing it. */
const foe = (species = 'Rattata', x = 2) => body('enemy-1', species, { x, y: 1 });

interface Struck {
    results: CombatResult[];
    log: string;
    warped: string[];
    damage: number;
}

/** `attacker` strikes the one body in front of it, through a real status engine. */
function strike(attacker: DungeonEntity, target: DungeonEntity, moveName = 'Tackle', over: Partial<TurnEngineContext> = {}): Struck {
    const messages: string[] = [];
    const warped: string[] = [];
    const statusEngine = new StatusEngine(() => 0);
    const context = {
        getEntityAt: (pos: { x: number; y: number }) =>
            [attacker, target].find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        getWeather: () => null,
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => [],
        getAllEnemies: () => [attacker],
        getTeamLeader: () => target,
        warpEntity: (who: DungeonEntity) => {
            warped.push(who.id);
            who.position = { x: 9, y: 9 };
            return true;
        },
        applyStatusToEntity: (who: DungeonEntity, status: StatusType, source?: DungeonEntity) =>
            statusEngine.apply(who, status, pushLog(messages), source),
        ...over,
    } as unknown as TurnEngineContext;
    const before = target.stats.hp;
    const results = CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
    return { results, log: messages.join(' '), warped, damage: before - target.stats.hp };
}

const typesOf = (entity: DungeonEntity) => (entity.statuses ?? []).map(status => status.type);

/** Draws a strike makes with the item and without it, on the same pinned stream. */
function extraDraws(run: (items: string[]) => void, item: string, value: number): number {
    const withItem = pinned(value);
    run([item]);
    const without = pinned(value);
    run([]);
    return withItem.draws - without.draws;
}

describe('the EX-6c items in play (doc 88 §8 EX-6)', () => {
    afterEach(() => resetGameplayRng());

    describe('typeMatchupUp', () => {
        const dealt = (species: string, items: string[], move: string, target: string) => {
            pinned(0.5);
            const leader = teamLeader(species, items);
            leader.direction = 'right';
            return strike(leader, foe(target), move).damage;
        };

        it('Emit Ring: Lucario hits a Ghost with Normal and Fighting as Scrappy does, twice as hard', () => {
            for (const move of ['Tackle', 'Brick Break']) {
                const bare = dealt('Lucario', [], move, 'Dusclops');
                const ring = dealt('Lucario', ['Emit Ring'], move, 'Dusclops');
                expect(ring / bare, move).toBeGreaterThan(1.8);
                expect(ring / bare, move).toBeLessThan(2.2);
            }
        });

        it('Metang Scarf: Psychic into Dark; nothing changes for another type or another target', () => {
            expect(dealt('Metang', ['Metang Scarf'], 'Psychic', 'Umbreon')).toBeGreaterThan(1.8 * dealt('Metang', [], 'Psychic', 'Umbreon'));
            expect(dealt('Metang', ['Metang Scarf'], 'Tackle', 'Dusclops')).toBe(dealt('Metang', [], 'Tackle', 'Dusclops'));
            expect(dealt('Metang', ['Metang Scarf'], 'Psychic', 'Rattata')).toBe(dealt('Metang', [], 'Psychic', 'Rattata'));
        });
    });

    describe('Pep Sash (xpOnDamage)', () => {
        /** What the holder has earned: its Lv 40 floor (`body`) and 100 on top. */
        const HELD = xpForLevel(40) + 100;

        const paid = (items: string[], over: Partial<TurnEngineContext> = {}, hp = 900) => {
            pinned(0.5);
            const leader = teamLeader('Tyrogue', items);
            leader.stats.hp = hp;
            leader.stats.xp = HELD;
            return { log: strike(foe(), leader, 'Tackle', over).log, xp: leader.stats.xp };
        };

        it('pays 5 Exp. Points for a hit it survives, and draws nothing', () => {
            expect(paid(['Pep Sash']).xp).toBe(HELD + 5);
            expect(paid(['Pep Sash']).log).toContain("Tyrogue's Pep Sash");
            expect(paid([]).xp).toBe(HELD);
            expect(extraDraws(items => void strike(foe(), teamLeader('Tyrogue', items)), 'Pep Sash', 0.5)).toBe(0);
        });

        it('pays a holder that has earned nothing yet from the start of its level', () => {
            pinned(0.5);
            const leader = teamLeader('Tyrogue', ['Pep Sash']);
            leader.stats.hp = 900;
            leader.stats.xp = undefined;
            strike(foe(), leader, 'Tackle');
            expect(leader.stats.xp).toBe(xpForLevel(leader.stats.level) + 5);
        });

        it('pays nothing for a knockout, or where nobody earns Exp. Points', () => {
            expect(paid(['Pep Sash'], {}, 1).xp).toBe(HELD);
            expect(paid(['Pep Sash'], { isXpDisabled: () => true }).xp).toBe(HELD);
        });

        it('leaves a teammate\'s mirror to its owner, whose own copy of the hit pays', () => {
            pinned(0.5);
            const mirror = teamLeader('Tyrogue', ['Pep Sash']);
            Object.assign(mirror, { isPlayer: false, isAlly: true, isRemotePeer: true });
            mirror.stats.xp = HELD;
            strike(foe(), mirror);
            expect(mirror.stats.xp).toBe(HELD);

            const owner = teamLeader('Tyrogue', ['Pep Sash']);
            owner.stats.xp = HELD;
            const quiet = { addMessage: () => undefined } as unknown as TurnEngineContext;
            CombatResolver.applyReplicatedHit(foe(), owner, 'Tackle', { damage: 7 }, true, quiet);
            expect(owner.stats.xp).toBe(HELD + 5);
            CombatResolver.applyReplicatedHit(foe(), owner, 'Tackle', { damage: 7 }, false, quiet);
            expect(owner.stats.xp).toBe(HELD + 5);
        });
    });

    describe('Freeze Veil (endureChance)', () => {
        const fatal = (items: string[], value: number, hp = 20) => {
            const stream = pinned(value);
            const leader = teamLeader('Articuno', items);
            leader.stats.hp = hp;
            const { log } = strike(foe('Tyranitar'), leader, 'Tackle');
            return { hp: leader.stats.hp, log, draws: stream.draws };
        };

        it('leaves 1 HP under the chance, from 1 HP too, and not at it', () => {
            const held = fatal(['Freeze Veil'], TUNING.endureChance - 0.01);
            expect(held.hp).toBe(1);
            expect(held.log).toContain('Freeze Veil');
            expect(fatal(['Freeze Veil'], TUNING.endureChance - 0.01, 1).hp).toBe(1);
            expect(fatal(['Freeze Veil'], TUNING.endureChance).hp).toBe(0);
            expect(fatal([], 0).hp).toBe(0);
        });

        it('draws only for a hit that would knock its holder out', () => {
            const hit = (hp: number) => fatal(['Freeze Veil'], 0.9, hp).draws - fatal([], 0.9, hp).draws;
            expect(hit(20)).toBe(1);
            expect(hit(900)).toBe(0);
        });
    });

    describe('the reactions to a hit', () => {
        const ANSWERS = TUNING.hitReactionChance - 0.01;

        it('Heart Brooch: Latias turns Invisible, and the other copies hear of it', () => {
            for (const move of ['Tackle', 'Water Gun']) {
                pinned(ANSWERS);
                const latias = teamLeader('Latias', ['Heart Brooch']);
                const { results, log } = strike(foe(), latias, move);
                expect(typesOf(latias), move).toEqual(['invisible']);
                expect(results[0].statusApplied).toEqual(['invisible']);
                expect(log).toContain("Latias's Heart Brooch");
                // Invisible already: nothing to roll for.
                const again = pinned(ANSWERS);
                strike(foe(), latias, move);
                const bare = pinned(ANSWERS);
                strike(foe(), teamLeader('Latias'), move);
                expect(again.draws).toBe(bare.draws);
            }
        });

        it('Eon Veil: Latios speeds up one level', () => {
            pinned(ANSWERS);
            const latios = teamLeader('Latios', ['Eon Veil']);
            const { results } = strike(foe(), latios);
            expect(latios.stats.travelSpeed).toBe(2);
            expect(results[0].boostDeltas).toMatchObject({ speed: 1 });
        });

        it('Spina-Scarf: the attacker slows down one level, and the host reports it', () => {
            pinned(ANSWERS);
            const attacker = foe();
            const reported: unknown[] = [];
            strike(attacker, teamLeader('Ariados', ['Spina-Scarf']), 'Tackle', {
                reportEnemyBoosts: (id: string, deltas: Record<string, number>) => void reported.push([id, deltas]),
            });
            expect(attacker.stats.travelSpeed).toBe(0.5);
            expect(reported).toEqual([['enemy-1', { speed: -1 }]]);
        });

        it('rolls once beside the attacker, never from range, and not for a holder that cannot act', () => {
            const near = (items: string[]) => void strike(foe(), teamLeader('Latios', items));
            const far = (items: string[]) => void strike(foe('Rattata', 3), teamLeader('Latios', items), 'Quick Attack');
            const asleep = (items: string[]) => {
                const latios = teamLeader('Latios', items);
                latios.statuses = [{ type: 'paralysis', turnsLeft: 5 } as unknown as EntityStatus];
                strike(foe(), latios);
            };
            expect(extraDraws(near, 'Eon Veil', TUNING.hitReactionChance)).toBe(1);
            expect(extraDraws(far, 'Eon Veil', ANSWERS)).toBe(0);
            expect(extraDraws(asleep, 'Eon Veil', ANSWERS)).toBe(0);
            pinned(TUNING.hitReactionChance);
            const latios = teamLeader('Latios', ['Eon Veil']);
            strike(foe(), latios);
            expect(latios.stats.travelSpeed ?? 1).toBe(1);
        });
    });

    describe('Edify Robe (lowHpWarp)', () => {
        const hurt = (items: string[], value: number, over: Partial<TurnEngineContext> = {}, hp = 200, move = 'Tackle') => {
            pinned(value);
            const uxie = teamLeader('Uxie', items);
            uxie.stats.hp = hp;
            return { uxie, ...strike(foe(), uxie, move, over) };
        };

        it('warps Uxie away under a quarter of its HP, half the time', () => {
            const gone = hurt(['Edify Robe'], TUNING.lowHpWarpChance - 0.01);
            expect(gone.warped).toEqual(['hero']);
            expect(gone.log).toContain("Uxie's Edify Robe sent it fleeing");
            // The hit's own numbers were taken where it stood.
            expect(gone.results[0].targetPosition).toEqual({ x: 1, y: 1 });
            expect(hurt(['Edify Robe'], TUNING.lowHpWarpChance).warped).toEqual([]);
            expect(hurt([], 0).warped).toEqual([]);
        });

        it('stays above the line without a draw, and says so when it is held in place', () => {
            const healthy = (items: string[]) => void strike(foe(), teamLeader('Uxie', items));
            expect(extraDraws(healthy, 'Edify Robe', 0)).toBe(0);
            expect(hurt(['Edify Robe'], 0.4, { warpEntity: () => false }).log).toContain('stayed where it was');
        });

        it('ends a multi-hit move on it: the rest of the hits have nobody there', () => {
            const once = hurt(['Edify Robe'], 0.4, {}, 200, 'Double Kick');
            expect(once.warped).toEqual(['hero']);
            expect(once.uxie.stats.hp).toBeGreaterThan(hurt([], 0.4, {}, 200, 'Double Kick').uxie.stats.hp);
        });

        it('only marks a teammate\'s mirror, and its owner warps from the replicated hit', () => {
            pinned(0.4);
            const mirror = teamLeader('Uxie', ['Edify Robe']);
            Object.assign(mirror, { isPlayer: false, isAlly: true, isRemotePeer: true, peerId: 'p2' });
            mirror.stats.hp = 200;
            const { warped, results } = strike(foe(), mirror);
            expect(warped).toEqual([]);
            const [hit] = replicatedHitsFromResults(results, { entityById: () => mirror });
            expect(hit).toMatchObject({ targetPeerId: 'p2', warp: true });

            const moved: string[] = [];
            const owned = (items: string[]) => {
                const owner = teamLeader('Uxie', items);
                CombatResolver.applyReplicatedHit(foe(), owner, 'Tackle', hit, true, {
                    addMessage: () => undefined,
                    warpEntity: (who: DungeonEntity) => moved.push(who.id) > 0,
                } as unknown as TurnEngineContext);
            };
            owned([]);
            expect(moved).toEqual([]);
            owned(['Edify Robe']);
            expect(moved).toEqual(['hero']);
        });
    });

    describe('Rainbow Veil (statusReflect)', () => {
        const aimed = (items: string[], value: number, move = 'Leer', x = 2) => {
            const stream = pinned(value);
            const attacker = foe('Rattata', x);
            const hoOh = teamLeader('Ho-Oh', items);
            const { log } = strike(attacker, hoOh, move);
            return { log, draws: stream.draws, holder: hoOh.stats.statStages.def, user: attacker.stats.statStages.def };
        };

        it('sends a status move back at its user, under the chance only', () => {
            const back = aimed(['Rainbow Veil'], TUNING.statusBounceChance - 0.01);
            expect(back.holder).toBe(10);
            expect(back.user).toBeLessThan(10);
            expect(back.log).toContain("Ho-Oh's Rainbow Veil bounced the Leer back");
            const through = aimed(['Rainbow Veil'], TUNING.statusBounceChance);
            expect(through.holder).toBeLessThan(10);
            expect(through.user).toBe(10);
        });

        it('leaves a damaging move alone, without a draw', () => {
            expect(extraDraws(items => void aimedNoPin(items), 'Rainbow Veil', 0.5)).toBe(0);
        });

        function aimedNoPin(items: string[]) {
            return strike(foe(), teamLeader('Ho-Oh', items), 'Water Gun');
        }
    });

    describe('Chatot Scarf (moveReflect)', () => {
        const BACK = TUNING.moveBounceChance - 0.01;

        /** A foe's Water Gun at Chatot, turned back: what the foe took. */
        const turnedBack = (holderSpAtk: number, userSpAtk: number) => {
            pinned(BACK);
            const attacker = foe();
            attacker.stats.spAtk = userSpAtk;
            const chatot = teamLeader('Chatot', ['Chatot Scarf']);
            chatot.stats.spAtk = holderSpAtk;
            const { log, results } = strike(attacker, chatot, 'Water Gun');
            expect(chatot.stats.hp).toBe(900);
            return { log, results, taken: 900 - attacker.stats.hp };
        };

        it('sends a foe\'s move back: it lands on its user, with the user\'s own numbers', () => {
            const back = turnedBack(50, 50);
            expect(back.taken).toBeGreaterThan(0);
            expect(back.results[0].targetId).toBe('enemy-1');
            expect(back.log).toContain("Chatot's Chatot Scarf bounced the Water Gun back");
            expect(turnedBack(250, 50).taken).toBe(back.taken);
            expect(turnedBack(50, 250).taken).toBeGreaterThan(back.taken);
        });

        it('lets through what is over the chance, the regular attack, a move from range and a two-turn move', () => {
            const taken = (value: number, move: string, x = 2) => {
                pinned(value);
                const chatot = teamLeader('Chatot', ['Chatot Scarf']);
                strike(foe('Rattata', x), chatot, move);
                return chatot.stats.hp;
            };
            expect(taken(TUNING.moveBounceChance, 'Water Gun')).toBeLessThan(900);
            expect(taken(BACK, 'Quick Attack', 3)).toBeLessThan(900);
            pinned(BACK);
            const chatot = teamLeader('Chatot', ['Chatot Scarf']);
            const attacker = foe();
            CombatResolver.resolve(attacker, { type: 'attack', direction: 'left' }, regularContext(attacker, chatot));
            expect(chatot.stats.hp).toBeLessThan(900);
        });

        it('sends no teammate\'s move back, and costs one draw for a foe\'s', () => {
            const hit = (side: 'foe' | 'friend') => (items: string[]) => {
                const attacker = foe();
                attacker.isAlly = side === 'friend';
                strike(attacker, teamLeader('Chatot', items), 'Water Gun');
            };
            expect(extraDraws(hit('foe'), 'Chatot Scarf', 0.9)).toBe(1);
            expect(extraDraws(hit('friend'), 'Chatot Scarf', 0.9)).toBe(0);
        });

        function regularContext(attacker: DungeonEntity, target: DungeonEntity): TurnEngineContext {
            return {
                getEntityAt: (pos: { x: number; y: number }) =>
                    [attacker, target].find(e => e.position.x === pos.x && e.position.y === pos.y),
                canMoveTo: () => true,
                isWalkable: () => true,
                getTurnNumber: () => 1,
                getPhase: () => 'enemy',
                getWeather: () => null,
                addMessage: () => undefined,
                removeEntity: () => undefined,
                getAllAllies: () => [],
                getAllEnemies: () => [attacker],
            } as unknown as TurnEngineContext;
        }
    });

    describe('thrown items', () => {
        /** A thrower at (0,1) facing right throws `itemKey` down a line of bodies; the bag and the floor after it. */
        async function throwAt(itemKey: string, line: DungeonEntity[]) {
            const messages: string[] = [];
            const thrower = body('thrower', 'Rattata', { x: 0, y: 1 });
            thrower.isAlly = true;
            thrower.direction = 'right';
            let count = 1;
            const floor: { x: number; y: number; itemKey: string }[] = [];
            const context = {
                getEntityAt: (pos: { x: number; y: number }) =>
                    [thrower, ...line].find(e => e.position.x === pos.x && e.position.y === pos.y),
                isWalkable: () => true,
                getAllEnemies: () => line.filter(e => !e.isPlayer && !e.isAlly),
                getAllAllies: () => [],
                getPhase: () => 'player',
                getTurnNumber: () => 1,
                addMessage: pushLog(messages),
                removeEntity: () => undefined,
            } as unknown as TurnEngineContext;
            const handler = new ItemUseHandler(
                {
                    inventory: () => [{ itemKey, count }],
                    downedTeammates: () => [],
                    removeFromInventory: () => void (count -= 1),
                } as unknown as DungeonTurnStore,
                undefined,
                new StatusEngine(() => 0),
                {
                    getTileStateAt: () => undefined,
                    setItemAt: (x: number, y: number, key: string) => void floor.push({ x, y, itemKey: key }),
                } as never,
            );
            await handler.throwItem(itemKey, thrower, context);
            const host = handler.resolveHostThrow(itemKey, thrower, context);
            return { log: messages.join(' '), floor, count, host };
        }

        it('Strike Ruff: the throw misses Scizor and lands at its feet', async () => {
            const bare = teamLeader('Scizor');
            const hit = await throwAt('stick', [bare]);
            expect(bare.stats.hp).toBeLessThan(900);
            expect(hit.floor).toEqual([]);

            const scizor = teamLeader('Scizor', ['Strike Ruff']);
            const missed = await throwAt('stick', [scizor]);
            expect(scizor.stats.hp).toBe(900);
            expect(missed.log).toContain("Scizor's Strike Ruff");
            expect(missed.floor).toEqual([{ x: 1, y: 1, itemKey: 'stick' }]);
        });

        it('Strike Ruff: a piercing throw passes on to the foe behind', async () => {
            const scizor = teamLeader('Scizor', ['Strike Ruff']);
            const behind = foe();
            const { floor, host } = await throwAt('iron_thorn', [scizor, behind]);
            expect(scizor.stats.hp).toBe(900);
            expect(behind.stats.hp).toBeLessThan(900);
            expect(floor).toEqual([]);
            expect(host.hits.map(hit => hit.targetEnemyId)).toEqual(['enemy-1']);
        });

        it('Speed Scarf: the throw comes back to its thrower, and a piercing one goes no further', async () => {
            const swampert = teamLeader('Swampert', ['Speed Scarf']);
            const back = await throwAt('stick', [swampert]);
            expect(swampert.stats.hp).toBe(900);
            expect(back.log).toContain("bounced off Swampert's Speed Scarf");
            expect(back.floor).toEqual([{ x: 0, y: 1, itemKey: 'stick' }]);

            const behind = foe();
            const pierced = await throwAt('iron_thorn', [teamLeader('Swampert', ['Speed Scarf']), behind]);
            expect(behind.stats.hp).toBe(900);
            expect(pierced.host.hits).toEqual([]);
            expect(pierced.host.flight.to).toEqual({ x: 0, y: 1 });
        });

        it('Egg Shard: for the Togepi it hatched with only, a friend\'s Oran Berry included, and a caught Apple still caught', async () => {
            const stranger = teamLeader('Togepi', ['Egg Shard']);
            await throwAt('stick', [stranger]);
            expect(stranger.stats.hp).toBeLessThan(900);

            const togepi = teamLeader('Togepi', ['Egg Shard'], ['Egg Shard']);
            togepi.stats.hp = 100;
            await throwAt('oran_berry', [togepi]);
            expect(togepi.stats.hp).toBe(100);
            const apple = await throwAt('big_apple', [togepi]);
            expect(apple.log).toContain('Togepi caught the');
        });

        it('a lobbed rock goes over a teammate, so their Speed Scarf has nothing to send back', async () => {
            const swampert = teamLeader('Swampert', ['Speed Scarf']);
            const behind = foe();
            const { floor, log } = await throwAt('gravelerock', [swampert, behind]);
            expect(swampert.stats.hp).toBe(900);
            expect(behind.stats.hp).toBeLessThan(900);
            expect(log).not.toContain('Speed Scarf');
            expect(floor).toEqual([]);
        });
    });

    it('every one of the 35 items is read off its holder, and no Pokémon has two of a kind', () => {
        const kinds = {
            typeMatchupUp: 8, xpOnDamage: 6, thrownBounce: 5, thrownGuard: 4, endureChance: 3, lowHpWarp: 3,
            attackerSlow: 2, invisibleWhenHit: 1, speedUpWhenHit: 1, statusReflect: 1, moveReflect: 1,
        } as const;
        for (const [kind, count] of Object.entries(kinds) as [keyof typeof kinds, number][]) {
            const rows = EXCLUSIVE_ITEMS_TABLE.filter(row => row.effect.kind === kind);
            expect(rows, kind).toHaveLength(count);
            const helped = rows.flatMap(row => {
                if (!('species' in row.appliesTo)) throw new Error(row.name);
                const stats = { exclusiveGrant: { mechanics: [exclusiveItemId(row.name)] } };
                const read =
                    kind === 'typeMatchupUp' ? exclusiveTypeMatchups(stats).length > 0
                    : kind === 'xpOnDamage' ? exclusiveXpOnDamage(stats)?.name === row.name
                    : exclusiveItemOfKind(stats, kind) === row.name;
                expect(read, row.name).toBe(true);
                return row.group === 'egg' ? [] : row.appliesTo.species;
            });
            expect(new Set(helped).size, kind).toBe(helped.length);
        }
    });
});
