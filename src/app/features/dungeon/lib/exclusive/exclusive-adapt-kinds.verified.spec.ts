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
import { StatusEngine, hasStatus, statusRefused } from '../turn-system/status-engine';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from '../turn-system/entity-types';
import type { WeatherType } from '../turn-system/weather-type';
import type { StatusType } from '../../../../shared/types/status';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';

/**
 * EX-6a's six `adapt` kinds in play (doc 88 §8 EX-6). A REAL turn engine's
 * bag hook puts the item on the team leader (`syncExclusiveGrants`, the one
 * path the scene runs). Then a real `CombatResolver` strike, a real
 * `StatusEngine.apply` or the engine's own weather chip meets it, each
 * against the same body without it.
 *
 * `EXCLUSIVE_ITEMS_VERIFIED` names this spec for Prism Ruff
 * (`weatherDamageImmunity`), Weather Cape (`weatherStatusImmunity`), Volt
 * Torc (`pierceScreens`), Rock Sash and Glowing Bow (`damageTakenScale`,
 * physical and special), Air Blade (`damageDealtScale`), and Counter Ruff
 * and Anger Scarf (`physicalCounter`, all of it and a quarter).
 */

/** Hits at accuracy 100, no crit at the base rate, one fixed damage roll. */
const PINNED_RANDOM = 0.5;

interface Leader {
    species: string;
    /** The body's only ability (a second could answer for the item). */
    ability: string;
    items?: readonly string[];
    weather?: WeatherType;
    level?: number;
}

/** A team leader at (1,1), facing right, given the bag's exclusive items by a real turn engine. */
function teamLeader(body: Leader) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    if (body.weather) store.setWeather(body.weather, 50);
    const stats = createEntityStats(body.species, body.level ?? 20);
    stats.ability = body.ability;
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
    return { leader, engine };
}

/** A foe beside the leader at (2,1), facing it, with only `ability`. */
function foe(species: string, level = 20, ability = 'Run Away'): DungeonEntity {
    const stats = createEntityStats(species, level);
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

/** `attacker` strikes `target` with `moveName`: the HP each lost, and the log. */
function strike(attacker: DungeonEntity, target: DungeonEntity, moveName: string) {
    const ctx = makeContext([attacker, target]);
    const targetBefore = target.stats.hp;
    const attackerBefore = attacker.stats.hp;
    CombatResolver.resolve(attacker, { type: 'attack', moveName }, ctx.context);
    return {
        lost: targetBefore - target.stats.hp,
        attackerLost: attackerBefore - attacker.stats.hp,
        log: ctx.messages.join(' '),
    };
}

describe('the EX-6a exclusive kinds in a real strike, status or weather chip (doc 88 §8 EX-6)', () => {
    beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
    afterEach(() => resetGameplayRng());

    describe('Prism Ruff (weatherDamageImmunity)', () => {
        /** One sandstorm chip, as the engine's own weather tick deals it. */
        async function chipped(items: readonly string[]): Promise<number> {
            const { leader, engine } = teamLeader({ species: 'Eevee', ability: 'Run Away', items, weather: 'sandstorm' });
            const internals = engine as never as { weatherChipCounter: number; applyPartyWeatherChip(): Promise<boolean> };
            internals.weatherChipCounter = BALANCE.damagingWeatherTickEvery - 1;
            const before = leader.stats.hp;
            await internals.applyPartyWeatherChip();
            return before - leader.stats.hp;
        }

        it('the sandstorm chips the plain Eevee and passes the one with the Ruff by', async () => {
            expect(await chipped([])).toBe(BALANCE.damagingWeatherDamage);
            expect(await chipped(['Prism Ruff'])).toBe(0);
        });
    });

    describe('Weather Cape (weatherStatusImmunity: Clear)', () => {
        /** Whether `status` lands on the leader under `weather` (`undefined`: a status engine told no weather). */
        function lands(items: readonly string[], status: StatusType, weather: string | null | undefined): boolean {
            const { leader } = teamLeader({ species: 'Castform', ability: 'Run Away', items });
            const engine = new StatusEngine(() => PINNED_RANDOM);
            if (weather !== undefined) engine.getWeather = () => weather;
            return engine.apply(leader, status, pushLog([]), foe('Pidgey')) && hasStatus(leader, status);
        }

        it('under a clear sky Castform takes no affliction with the Cape, and takes them without it', () => {
            for (const status of ['poison', 'burn', 'sleep', 'confusion'] as const) {
                expect(lands([], status, null), status).toBe(true);
                expect(lands(['Weather Cape'], status, null), status).toBe(false);
            }
        });

        it('holds in no other weather, and not where nothing says the sky is clear', () => {
            expect(lands(['Weather Cape'], 'poison', 'rain')).toBe(true);
            expect(lands(['Weather Cape'], 'poison', 'sunny')).toBe(true);
            expect(lands(['Weather Cape'], 'poison', undefined)).toBe(true);
        });

        it('still lets Castform\'s own boons land', () => {
            expect(lands(['Weather Cape'], 'reflect', null)).toBe(true);
        });
    });

    describe('Volt Torc (pierceScreens)', () => {
        it('Pikachu\'s Tackle with the Torc lands on a foe behind Reflect as on one without it', () => {
            const bare = strike(teamLeader({ species: 'Pikachu', ability: 'Static' }).leader, foe('Snorlax', 30), 'Tackle').lost;
            const screened = () => {
                const target = foe('Snorlax', 30);
                target.statuses = [{ type: 'reflect', turnsLeft: 10 }];
                return target;
            };
            const plain = strike(teamLeader({ species: 'Pikachu', ability: 'Static' }).leader, screened(), 'Tackle').lost;
            const torc = strike(teamLeader({ species: 'Pikachu', ability: 'Static', items: ['Volt Torc'] }).leader, screened(), 'Tackle').lost;
            expect(plain).toBeLessThan(bare);
            expect(torc).toBe(bare);
        });

        it('passes Light Screen too, and never Safeguard or Mist, which Infiltrator would', () => {
            const bare = strike(teamLeader({ species: 'Pikachu', ability: 'Static' }).leader, foe('Snorlax', 30), 'Thunder Shock').lost;
            const target = foe('Snorlax', 30);
            target.statuses = [{ type: 'lightScreen', turnsLeft: 10 }];
            const torc = teamLeader({ species: 'Pikachu', ability: 'Static', items: ['Volt Torc'] }).leader;
            expect(strike(torc, target, 'Thunder Shock').lost).toBe(bare);

            const guarded = foe('Snorlax', 30);
            guarded.statuses = [{ type: 'safeguard', turnsLeft: 10 }];
            expect(statusRefused(guarded, 'paralysis', torc)).toBe(true);
        });
    });

    describe('damageTakenScale', () => {
        it('Rock Sash: Regirock takes half of a physical hit, and all of a special one', () => {
            const plain = strike(foe('Machop', 30), teamLeader({ species: 'Regirock', ability: 'Clear Body' }).leader, 'Tackle').lost;
            const sash = strike(foe('Machop', 30), teamLeader({ species: 'Regirock', ability: 'Clear Body', items: ['Rock Sash'] }).leader, 'Tackle').lost;
            expect(plain).toBeGreaterThan(1);
            expect(sash).toBe(Math.max(1, Math.floor(plain * 0.5)));

            const special = strike(foe('Machop', 30), teamLeader({ species: 'Regirock', ability: 'Clear Body' }).leader, 'Water Gun').lost;
            expect(strike(foe('Machop', 30), teamLeader({ species: 'Regirock', ability: 'Clear Body', items: ['Rock Sash'] }).leader, 'Water Gun').lost).toBe(special);
        });

        it('Glowing Bow: Vulpix takes half of a special hit, and all of a physical one', () => {
            const vulpix = (items: readonly string[] = []) => teamLeader({ species: 'Vulpix', ability: 'Flash Fire', items, level: 40 }).leader;
            const plain = strike(foe('Psyduck', 30), vulpix(), 'Confusion').lost;
            expect(plain).toBeGreaterThan(1);
            expect(strike(foe('Psyduck', 30), vulpix(['Glowing Bow']), 'Confusion').lost).toBe(Math.max(1, Math.floor(plain * 0.5)));
            const physical = strike(foe('Psyduck', 30), vulpix(), 'Tackle').lost;
            expect(strike(foe('Psyduck', 30), vulpix(['Glowing Bow']), 'Tackle').lost).toBe(physical);
        });
    });

    describe('a halving item behind a screen (owner, 2026-12-29)', () => {
        const HALVING = EXCLUSIVE_ITEMS_TABLE.flatMap(row =>
            row.effect.kind === 'damageTakenScale' && 'species' in row.appliesTo
                ? [{ item: row.name, species: row.appliesTo.species[0], category: row.effect.category }]
                : [],
        );
        /** Aurora Veil lays both of these. */
        const SCREENS: StatusType[] = ['reflect', 'lightScreen'];

        /** What a foe's hit of the item's category takes off its holder. */
        function lost(row: typeof HALVING[number], items: readonly string[], screens: readonly StatusType[]): number {
            const { leader } = teamLeader({ species: row.species, ability: 'Run Away', items, level: 60 });
            leader.statuses = screens.map(type => ({ type, turnsLeft: 10 }));
            // Dragon Claw and Dragon Pulse: no holder is immune to either.
            return strike(foe('Machop', 40), leader, row.category === 'physical' ? 'Dragon Claw' : 'Dragon Pulse').lost;
        }

        it('covers all eight items', () => {
            expect(HALVING.map(row => row.item).sort()).toEqual([
                'Aqua Mantle', 'Fluffy Scarf', 'Glowing Bow', 'Ice Sash', 'King Cap', 'Rock Sash', 'Steel Sash', 'Time Shield',
            ]);
        });

        it.each(HALVING)('$item on $species: half a $category hit with a screen, without one, and with both', row => {
            const half = Math.floor(lost(row, [], []) * 0.5);
            // Enough that a quarter would read as a different number.
            expect(half).toBeGreaterThan(2);
            const own: StatusType = row.category === 'physical' ? 'reflect' : 'lightScreen';
            expect(lost(row, [row.item], []), 'the item alone').toBe(half);
            expect(lost(row, [], [own]), 'the screen alone').toBe(half);
            expect(lost(row, [row.item], [own]), 'the item and its screen').toBe(half);
            expect(lost(row, [row.item], SCREENS), 'the item and Aurora Veil').toBe(half);
        });
    });

    describe('Air Blade (damageDealtScale)', () => {
        it('Palkia\'s hit lands half again as hard with the Blade', () => {
            const plain = strike(teamLeader({ species: 'Palkia', ability: 'Pressure' }).leader, foe('Snorlax', 60), 'Tackle').lost;
            const blade = strike(teamLeader({ species: 'Palkia', ability: 'Pressure', items: ['Air Blade'] }).leader, foe('Snorlax', 60), 'Tackle').lost;
            expect(plain).toBeGreaterThan(1);
            expect(blade).toBe(Math.floor(plain * 1.5));
        });
    });

    describe('physicalCounter', () => {
        it('Counter Ruff: a foe\'s Tackle on Hitmonlee comes back whole, named by the item', () => {
            const plain = strike(foe('Rattata', 30), teamLeader({ species: 'Hitmonlee', ability: 'Limber' }).leader, 'Tackle');
            expect(plain.attackerLost).toBe(0);

            const ruff = strike(foe('Rattata', 30), teamLeader({ species: 'Hitmonlee', ability: 'Limber', items: ['Counter Ruff'] }).leader, 'Tackle');
            expect(ruff.lost).toBeGreaterThan(0);
            expect(ruff.attackerLost).toBe(ruff.lost);
            expect(ruff.log).toContain(`Hitmonlee's Counter Ruff struck back! Rattata took ${ruff.lost} damage!`);
        });

        it('leaves a special hit unanswered', () => {
            const ruff = strike(foe('Psyduck', 30), teamLeader({ species: 'Hitmonlee', ability: 'Limber', items: ['Counter Ruff'] }).leader, 'Water Gun');
            expect(ruff.lost).toBeGreaterThan(0);
            expect(ruff.attackerLost).toBe(0);
        });

        it('answers once beside a Counter status: the status answers, the item does not add', () => {
            const { leader } = teamLeader({ species: 'Hitmonlee', ability: 'Limber', items: ['Counter Ruff'] });
            leader.statuses = [{ type: 'counter', turnsLeft: 10 }];
            const hit = strike(foe('Rattata', 30), leader, 'Tackle');
            expect(hit.attackerLost).toBe(hit.lost);
            expect(hit.log).not.toContain('Counter Ruff');
        });

        it('Anger Scarf: a quarter of the hit goes back at a Totodile\'s attacker, floored, at least 1', () => {
            const scarf = strike(foe('Machop', 30), teamLeader({ species: 'Totodile', ability: 'Torrent', items: ['Anger Scarf'], level: 40 }).leader, 'Tackle');
            expect(scarf.lost).toBeGreaterThan(0);
            expect(scarf.attackerLost).toBe(Math.max(1, Math.floor(scarf.lost * 0.25)));
            expect(scarf.log).toContain('Anger Scarf struck back!');
        });
    });
});
