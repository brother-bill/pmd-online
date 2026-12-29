import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import type { WorldPhaseScope } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXPEDITION_REGEN, FLAT_REGEN, type NaturalRegenRule } from './natural-regen';

/**
 * Damaging weather against natural regen (#5509). Owner: "you should just
 * barely out-regen it."
 *
 * Explorers of Sky deals 3 HP every 10 turns in a sandstorm or hail
 * (pmdsky-debug: `BAD_WEATHER_DAMAGE`, the floor's `weather_damage_counter`)
 * and keeps natural regen running through it. Here regen keeps running too,
 * and the chip is 1 HP a cadence just slower than base regen, on the same
 * personal clock, so a walking party that is not immune ends a stretch of
 * weather a little ahead and never behind. Before this regen PAUSED in the
 * weather while the chip ran, which made it pure loss.
 */

const HP_BELOW_MAX = 10;

function makeEngine(opts: { weather: string | null; leader: string; ally: string; level?: number; rule?: NaturalRegenRule; heldItem?: string }) {
    const level = opts.level ?? 10;
    const below = opts.level ? Math.floor(createEntityStats(opts.leader, level).maxHp / 2) : HP_BELOW_MAX;
    let belly = 100;
    const messages: string[] = [];
    const store = {
        belly: () => belly,
        depleteBelly: (n: number) => {
            belly -= n;
        },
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
    const leaderStats = createEntityStats(opts.leader, level);
    leaderStats.hp = leaderStats.maxHp - below;
    const leader = {
        id: 'player',
        speciesName: opts.leader,
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: leaderStats,
        heldItem: opts.heldItem,
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const allyStats = createEntityStats(opts.ally, level);
    allyStats.hp = allyStats.maxHp - below;
    const ally = {
        id: 'ally-1',
        speciesName: opts.ally,
        pokemonId: '0000',
        position: { x: 2, y: 1 },
        direction: 'down' as const,
        stats: allyStats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    grid.add(ally as never);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        leader as never,
        {} as never,
    );
    if (opts.rule) engine.setNaturalRegenRule(opts.rule);
    const internals = engine as never as {
        processWorldPhase(scope?: WorldPhaseScope): Promise<void>;
    };
    const personalTurns = async (n: number) => {
        for (let i = 0; i < n; i++) await internals.processWorldPhase('personal');
    };
    return { leader, ally, messages, personalTurns };
}

/** One full lap of both cadences, twice: the chip and regen both land on it. */
const TURNS = 2 * BALANCE.naturalRegenEveryTurns * BALANCE.damagingWeatherTickEvery;

describe('damaging weather vs natural regen, over personal turns at base regen', () => {
    it('the chip is just under base regen, never at or over it', () => {
        expect(BALANCE.damagingWeatherTickEvery).toBeGreaterThan(BALANCE.naturalRegenEveryTurns);
        const regenPerTurn = 1 / BALANCE.naturalRegenEveryTurns;
        const chipPerTurn = BALANCE.damagingWeatherDamage / BALANCE.damagingWeatherTickEvery;
        expect(chipPerTurn).toBeLessThan(regenPerTurn);
        // "Just barely": less than one HP of margin over a whole sandstorm.
        expect((regenPerTurn - chipPerTurn) * BALANCE.damagingWeatherTurns).toBeLessThan(1);
    });

    for (const weather of ['sandstorm', 'hail', 'snow']) {
        it(`${weather}: a non-immune leader and ally net a small gain, never a loss`, async () => {
            const { leader, ally, messages, personalTurns } = makeEngine({
                weather,
                leader: 'Pikachu',
                ally: 'Bulbasaur',
            });
            const leaderStart = leader.stats.hp;
            const allyStart = ally.stats.hp;
            await personalTurns(TURNS);

            const expected =
                Math.floor(TURNS / BALANCE.naturalRegenEveryTurns) -
                Math.floor(TURNS / BALANCE.damagingWeatherTickEvery) * BALANCE.damagingWeatherDamage;
            expect(expected).toBeGreaterThan(0);
            expect(expected).toBeLessThanOrEqual(2);
            expect(leader.stats.hp - leaderStart).toBe(expected);
            expect(ally.stats.hp - allyStart).toBe(expected);
            // The weather did bite: both log lines, once a cadence each
            const chips = TURNS / BALANCE.damagingWeatherTickEvery;
            expect(messages.filter(k => k === 'dungeon.log.weather.buffets')).toHaveLength(chips);
            expect(messages.filter(k => k === 'dungeon.log.weather.buffets-ally')).toHaveLength(chips);
        });
    }

    it('a type the weather spares loses nothing: the same HP as on a clear floor', async () => {
        const cases: { weather: string; leader: string; ally: string }[] = [
            { weather: 'sandstorm', leader: 'Geodude', ally: 'Onix' },
            { weather: 'hail', leader: 'Snorunt', ally: 'Snorunt' },
        ];
        for (const { weather, leader: leaderSpecies, ally: allySpecies } of cases) {
            const stormy = makeEngine({ weather, leader: leaderSpecies, ally: allySpecies });
            const clear = makeEngine({ weather: null, leader: leaderSpecies, ally: allySpecies });
            await stormy.personalTurns(TURNS);
            await clear.personalTurns(TURNS);
            expect(stormy.leader.stats.hp, weather).toBeGreaterThanOrEqual(clear.leader.stats.hp);
            expect(stormy.ally.stats.hp, weather).toBeGreaterThanOrEqual(clear.ally.stats.hp);
            expect(stormy.messages.some(k => k.startsWith('dungeon.log.weather.buffets')), weather).toBe(false);
        }
    });
});

/** The share of max HP (owner 2026-12-29) must never turn a storm into free healing. */
describe('a storm against the share of max HP, a level 100 team over a whole storm', () => {
    const STORM = BALANCE.damagingWeatherTurns;
    const CHIPS = Math.floor(STORM / BALANCE.damagingWeatherTickEvery) * BALANCE.damagingWeatherDamage;
    const slow: NaturalRegenRule = { ...EXPEDITION_REGEN, storm: 'slow' };
    const none: NaturalRegenRule = { ...EXPEDITION_REGEN, storm: 'none' };

    async function net(weather: string | null, leader: string, rule: NaturalRegenRule, heldItem?: string) {
        const team = makeEngine({ weather, leader, ally: leader, level: 100, rule, heldItem });
        const [ownHp, allyHp] = [team.leader.stats.hp, team.ally.stats.hp];
        await team.personalTurns(STORM);
        return { leader: team.leader.stats.hp - ownHp, ally: team.ally.stats.hp - allyHp };
    }

    for (const weather of ['sandstorm', 'hail', 'snow']) {
        it(`${weather}: 'slow' is the flat rate to the HP, and 'none' heals nothing`, async () => {
            const flat = await net(weather, 'Charizard', FLAT_REGEN);
            expect(flat.leader).toBe(Math.floor(STORM / BALANCE.naturalRegenEveryTurns) - CHIPS);
            expect(await net(weather, 'Charizard', slow)).toEqual(flat);
            expect(await net(weather, 'Charizard', none)).toEqual({ leader: -CHIPS, ally: -CHIPS });
        });
    }

    it('whoever it spares, by type or by a held Weather Band, heals as on a clear floor', async () => {
        for (const rule of [slow, none]) {
            const golem = await net('sandstorm', 'Golem', rule);
            expect(golem).toEqual(await net(null, 'Golem', rule));
            expect(golem.leader).toBeGreaterThan(STORM / BALANCE.naturalRegenEveryTurns);
            const banded = await net('sandstorm', 'Charizard', rule, 'weather_band');
            expect(banded.leader).toBe((await net(null, 'Charizard', rule)).leader);
        }
    });
});
