import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine } from './status-engine';
import { TurnEngine } from './turn-engine';
import type { WorldPhaseScope } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import { describeItem, getItemDef } from '../../../../shared/config/item-registry';
import { describeStatus } from '../status/describe-status';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Two held items from Discord's held-item pass (doc 06 §3.14, owner
 * 2026-12-19), both read through `heldBonuses()`, so Klutz turns both off:
 *
 * - Scope Lens: `BALANCE.scopeLensCritBonus` on the holder's crit chance.
 *   It moves the one crit draw's threshold and draws nothing more.
 * - Weather Band: the weather chip (sandstorm, hail, snow) passes the
 *   holder by, as a Rock type's sandstorm does.
 */

afterEach(() => resetGameplayRng());

// ── Scope Lens ────────────────────────────────────────────────────────────

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    ability: string,
): DungeonEntity {
    const entity: DungeonEntity = {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 30),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
    // No Super Luck, no armor: the base rate and the lens alone decide.
    entity.stats.ability = ability;
    entity.stats.secondAbility = undefined;
    entity.stats.iqSkills = [];
    return entity;
}

function duel(heldItem?: string, ability = 'Static') {
    const leader = makeEntity(
        { id: 'leader', speciesName: 'Pikachu', isPlayer: true, position: { x: 2, y: 2 }, heldItem },
        ability,
    );
    const foe = makeEntity({ id: 'foe', speciesName: 'Rattata', position: { x: 3, y: 2 }, direction: 'left' }, 'Run Away');
    const entities = [leader, foe];
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => 0.5);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: () => 1,
        getWeather: () => null,
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status, source, data) =>
            statusEngine.apply(target, status, pushLog(messages), source, data),
        cureAfflictions: (target, addMessage) => statusEngine.cureAfflictions(target, addMessage ?? pushLog(messages)),
        cureStatusOnEntity: (target, status) => statusEngine.cure(target, status, pushLog(messages)),
    };
    return { leader, foe, context };
}

function tackle(leader: DungeonEntity, foe: DungeonEntity, context: TurnEngineContext) {
    foe.stats.hp = foe.stats.maxHp;
    leader.moves = ['Tackle'];
    return CombatResolver.resolve(leader, { type: 'attack', moveName: 'Tackle', direction: 'right' }, context);
}

/** Every gameplay draw returns `value`; counts them. */
function pinRolls(value: number): { draws: number } {
    const counter = { draws: 0 };
    setGameplayRng(() => {
        counter.draws++;
        return value;
    });
    return counter;
}

describe('Scope Lens', () => {
    const between = BALANCE.critRate + BALANCE.scopeLensCritBonus / 2;

    it('the row carries the bonus and says so', () => {
        expect(getItemDef('scope_lens')?.held?.critBonus).toBe(BALANCE.scopeLensCritBonus);
        expect(BALANCE.scopeLensCritBonus).toBeGreaterThan(0);
        expect(describeItem('scope_lens')).toBe(
            'Give it to a team member to carry. Held: lands critical hits more often.',
        );
    });

    it('a roll between the base rate and the raised one crits only with the lens', () => {
        pinRolls(between);
        const bare = duel();
        expect(tackle(bare.leader, bare.foe, bare.context)[0].isCritical).toBe(false);
        const lens = duel('scope_lens');
        expect(tackle(lens.leader, lens.foe, lens.context)[0].isCritical).toBe(true);
        // At the raised threshold itself, no crit: the bonus is exactly the BALANCE number.
        pinRolls(BALANCE.critRate + BALANCE.scopeLensCritBonus);
        expect(tackle(lens.leader, lens.foe, lens.context)[0].isCritical).toBe(false);
    });

    it('a Klutz holder crits at the base rate', () => {
        pinRolls(between);
        const klutz = duel('scope_lens', 'Klutz');
        expect(tackle(klutz.leader, klutz.foe, klutz.context)[0].isCritical).toBe(false);
    });

    it('costs no extra draw: the seeded stream keeps its shape', () => {
        for (const value of [0.05, between, 0.9]) {
            const bare = duel();
            let counter = pinRolls(value);
            tackle(bare.leader, bare.foe, bare.context);
            const without = counter.draws;
            const lens = duel('scope_lens');
            counter = pinRolls(value);
            tackle(lens.leader, lens.foe, lens.context);
            expect(counter.draws, `at ${value}`).toBe(without);
        }
    });

    it('the status panel names the bonus', () => {
        const { modifiers: rows } = describeStatus({
            speciesName: 'Pikachu',
            stats: createEntityStats('Pikachu', 10),
            heldItem: 'scope_lens',
        });
        expect(rows).toContainEqual(
            expect.objectContaining({
                id: 'item.crit',
                effect: expect.objectContaining({
                    key: 'story.status.item.crit',
                    params: { percent: BALANCE.scopeLensCritBonus * 100 },
                }),
            }),
        );
    });
});

// ── Weather Band ──────────────────────────────────────────────────────────

const HP_BELOW_MAX = 10;

function stormEngine(opts: { weather: string; leaderItem?: string; allyItem?: string; leaderAbility?: string }) {
    const messages: string[] = [];
    const store = {
        belly: () => 100,
        depleteBelly: () => undefined,
        tickWeather: () => opts.weather,
        turnNumber: () => 1,
        currentWeather: () => opts.weather,
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        addMessage: (key: string) => messages.push(key),
        syncEntities: () => undefined,
        setPhase: () => undefined,
    };
    const grid = new EntityGrid();
    // Pikachu and Bulbasaur: neither type is spared by sandstorm or hail.
    const leaderStats = createEntityStats('Pikachu', 10);
    leaderStats.hp = leaderStats.maxHp - HP_BELOW_MAX;
    if (opts.leaderAbility) {
        leaderStats.ability = opts.leaderAbility;
        leaderStats.secondAbility = undefined;
    }
    const leader = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: leaderStats,
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        heldItem: opts.leaderItem,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const allyStats = createEntityStats('Bulbasaur', 10);
    allyStats.hp = allyStats.maxHp - HP_BELOW_MAX;
    const ally = {
        id: 'ally-1',
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { x: 2, y: 1 },
        direction: 'down' as const,
        stats: allyStats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        heldItem: opts.allyItem,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    grid.add(ally as never);
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => null } as never, leader as never, {} as never);
    const internals = engine as never as { processWorldPhase(scope?: WorldPhaseScope): Promise<void> };
    return {
        messages,
        /** Enough personal turns for the chip to land twice. */
        weatherLaps: async () => {
            for (let i = 0; i < 2 * BALANCE.damagingWeatherTickEvery; i++) await internals.processWorldPhase('personal');
        },
        chips: (key: string) => messages.filter(k => k === key).length,
    };
}

describe('Weather Band', () => {
    it('the row says what it does', () => {
        expect(getItemDef('weather_band')?.held?.weatherProof).toBe(true);
        expect(describeItem('weather_band')).toBe(
            'Give it to a team member to carry. Held: sandstorm, hail and snow do not hurt it.',
        );
    });

    for (const weather of ['sandstorm', 'hail', 'snow']) {
        it(`${weather}: the holder takes no chip, its teammate still does`, async () => {
            const leaderBand = stormEngine({ weather, leaderItem: 'weather_band' });
            await leaderBand.weatherLaps();
            expect(leaderBand.chips('dungeon.log.weather.buffets')).toBe(0);
            expect(leaderBand.chips('dungeon.log.weather.buffets-ally')).toBe(2);

            const allyBand = stormEngine({ weather, allyItem: 'weather_band' });
            await allyBand.weatherLaps();
            expect(allyBand.chips('dungeon.log.weather.buffets')).toBe(2);
            expect(allyBand.chips('dungeon.log.weather.buffets-ally')).toBe(0);
        });
    }

    it('a Klutz holder is chipped like anyone else', async () => {
        const klutz = stormEngine({ weather: 'sandstorm', leaderItem: 'weather_band', leaderAbility: 'Klutz' });
        await klutz.weatherLaps();
        expect(klutz.chips('dungeon.log.weather.buffets')).toBe(2);
    });

    it('the status panel says the weather does not hurt it', () => {
        const { modifiers: rows } = describeStatus({
            speciesName: 'Pikachu',
            stats: createEntityStats('Pikachu', 10),
            heldItem: 'weather_band',
        });
        expect(rows).toContainEqual(
            expect.objectContaining({ id: 'item.weather', effect: expect.objectContaining({ key: 'story.status.item.weather' }) }),
        );
    });
});
