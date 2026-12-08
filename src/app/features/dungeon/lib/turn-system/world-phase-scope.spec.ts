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

/** Personal ticks the plain drain needs to take its first whole point. */
const TICKS_PER_BELLY_POINT = Math.ceil(1000 / BALANCE.bellyDrainPerTurnThousandths);

/**
 * The world phase is two clocks (doc 10 §3, 2026-07-27).
 *
 * `personal` — this body's upkeep (belly, its DoT, the weather's chip on the
 * party, its regen), driven by what THIS player does. `shared` — the floor's
 * clock (enemy ticks, weather duration and the enemies' chip, reinforcements),
 * which must stay round-locked so every client agrees.
 *
 * The bug this guards: in a party EVERY client ran full upkeep on every
 * completed round, and rounds are gated only on the ENGAGED peers. A player
 * standing still in an empty corridor therefore starved at the cadence of a
 * teammate's fight across the floor, with no action of their own involved.
 */

function makeEngine(
    opts: {
        belly?: number;
        hp?: number;
        iqSkills?: string[];
        weather?: string | null;
        turnNumber?: number;
    } = {},
) {
    const depleteBelly = vi.fn();
    const weather = opts.weather ?? null;
    const tickWeather = vi.fn(() => weather);
    let belly = opts.belly ?? 100;
    const store = {
        belly: () => belly,
        depleteBelly: (n: number) => {
            belly -= n;
            depleteBelly(n);
        },
        tickWeather,
        turnNumber: () => opts.turnNumber ?? 1,
        currentWeather: () => weather,
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
    };
    const grid = new EntityGrid();
    const playerStats = createEntityStats('Pikachu', 10);
    playerStats.hp = opts.hp ?? 30;
    if (opts.iqSkills) playerStats.iqSkills = opts.iqSkills;
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: playerStats,
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    const internals = engine as never as {
        processWorldPhase(scope?: WorldPhaseScope): Promise<void>;
        worldScopeForRoundTick(): WorldPhaseScope;
    };
    return { engine, playerAdapter, store, depleteBelly, tickWeather, internals, grid };
}

function body(id: string, species: string, flags: { isAlly?: boolean; isEnemy?: boolean }) {
    const stats = createEntityStats(species, 10);
    stats.hp = 20;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { x: 2, y: 1 },
        direction: 'down' as const,
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: flags.isAlly ?? false,
        isEnemy: flags.isEnemy ?? false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
}

describe('world-phase scope — the two clocks', () => {
    it('personal upkeep ages the body: belly drains on its own cadence', async () => {
        const { depleteBelly, internals } = makeEngine();
        // The drain is a fraction of a point a turn
        // (`BALANCE.bellyDrainPerTurnThousandths`): one tick short of a whole
        // point takes nothing, the next takes exactly one
        for (let i = 0; i < TICKS_PER_BELLY_POINT - 1; i++) await internals.processWorldPhase('personal');
        expect(depleteBelly).not.toHaveBeenCalled();
        await internals.processWorldPhase('personal');
        expect(depleteBelly).toHaveBeenCalledExactlyOnceWith(1);
    });

    it('the SHARED clock never touches belly — this is the reported bug', async () => {
        const { depleteBelly, internals } = makeEngine();
        // A teammate fighting across the floor advances rounds; a free-roaming
        // player gets the shared half only, and must not starve for it
        for (let i = 0; i < 30; i++) await internals.processWorldPhase('shared');
        expect(depleteBelly).not.toHaveBeenCalled();
    });

    it('the SHARED clock never applies starvation damage', async () => {
        const { playerAdapter, internals } = makeEngine({ belly: 0, hp: 20 });
        for (let i = 0; i < 15; i++) await internals.processWorldPhase('shared');
        // Standing still at 0 belly while a teammate fights used to bleed
        // 1 HP per round with no way to intervene
        expect(playerAdapter.stats.hp).toBe(20);
    });

    it('personal upkeep DOES apply starvation damage, once per own action', async () => {
        const { playerAdapter, internals } = makeEngine({ belly: 0, hp: 20 });
        await internals.processWorldPhase('personal');
        await internals.processWorldPhase('personal');
        expect(playerAdapter.stats.hp).toBe(18);
    });

    it("personal upkeep never runs the floor's clock", async () => {
        const { tickWeather, internals } = makeEngine();
        for (let i = 0; i < 5; i++) await internals.processWorldPhase('personal');
        expect(tickWeather).not.toHaveBeenCalled();
    });

    it("the shared half DOES run the floor's clock", async () => {
        const { tickWeather, internals } = makeEngine();
        await internals.processWorldPhase('shared');
        expect(tickWeather).toHaveBeenCalledTimes(1);
    });

    it("'all' runs both — solo behaviour is unchanged", async () => {
        const { depleteBelly, tickWeather, internals } = makeEngine({ belly: 0, hp: 20 });
        for (let i = 0; i < TICKS_PER_BELLY_POINT; i++) await internals.processWorldPhase('all');
        expect(depleteBelly).toHaveBeenCalled();
        expect(tickWeather).toHaveBeenCalledTimes(TICKS_PER_BELLY_POINT);
    });
});

/**
 * Explorers of Sky parity (#5509). EoS drains 0.1 belly a turn: pmdsky-debug,
 * `symbols/overlay29.yml`, `BELLY_LOST_PER_TURN` (raw 0x199A, "the closest
 * approximation to 0.1"). A player's report had EoS at about 85 after 100
 * turns and ours at 67 (1 every 3 turns). Energy Saver and a hearty meal are
 * scales on that rate (x3/4, the old 4-against-3), so neither can ever drain
 * faster than having neither.
 */
describe('belly drain over 100 personal turns, Explorers of Sky rate', () => {
    async function bellyAfter100(opts: { iqSkills?: string[]; hearty?: boolean; held?: string } = {}) {
        const { engine, store, internals, playerAdapter } = makeEngine({ iqSkills: opts.iqSkills });
        if (opts.hearty) engine.setCafeMeal({ bellyBonus: 0, buff: 'hearty' });
        if (opts.held) (playerAdapter as { heldItem?: string }).heldItem = opts.held;
        for (let i = 0; i < 100; i++) await internals.processWorldPhase('personal');
        return store.belly();
    }

    it('drains 10 with no modifiers: EoS 0.1 a turn', async () => {
        expect(BALANCE.bellyDrainPerTurnThousandths).toBe(100);
        expect(await bellyAfter100()).toBe(90);
    });

    it('drains 7 with Energy Saver: slower than plain, never faster', async () => {
        expect(BALANCE.energySaverBellyDrainScale).toBe(0.75);
        expect(await bellyAfter100({ iqSkills: ['Energy Saver'] })).toBe(93);
    });

    it('drains 7 with a hearty café meal: slower than plain, never faster', async () => {
        expect(BALANCE.cafeMeal.buffs.hearty.bellyDrainScale).toBe(0.75);
        expect(await bellyAfter100({ hearty: true })).toBe(93);
    });

    it('Energy Saver and hearty together are the larger slow-down, never both', async () => {
        expect(await bellyAfter100({ iqSkills: ['Energy Saver'], hearty: true })).toBe(93);
    });

    it('drains 5 with a held Stamina Band: half the rate (owner 2026-12-06)', async () => {
        expect(BALANCE.staminaBandBellyDrainScale).toBe(0.5);
        expect(await bellyAfter100({ held: 'stamina_band' })).toBe(95);
    });

    it('the Stamina Band with Energy Saver and hearty is still the band alone, never a product', async () => {
        expect(await bellyAfter100({ iqSkills: ['Energy Saver'], hearty: true, held: 'stamina_band' })).toBe(95);
    });

    it('another held item leaves the drain alone', async () => {
        expect(await bellyAfter100({ held: 'power_band' })).toBe(90);
    });

    it('every modifier scale slows the drain and never stops it', () => {
        for (const scale of [
            BALANCE.energySaverBellyDrainScale,
            BALANCE.cafeMeal.buffs.hearty.bellyDrainScale,
            BALANCE.staminaBandBellyDrainScale,
        ]) {
            expect(scale).toBeGreaterThan(0);
            expect(scale).toBeLessThan(1);
        }
    });
});

/**
 * Damaging weather's chip (#5509). The PARTY's chip is personal upkeep, on
 * the same clock as its regen, so a free-roamer standing still while a
 * teammate fights neither bleeds nor heals off rounds that are not its own.
 * The ENEMIES' chip and the weather's duration stay on the floor's clock.
 * Every shared tick here lands on a chip turn (`turnNumber` a multiple of
 * the cadence), so a party chip there could not hide behind the modulo.
 */
describe('damaging weather — which clock chips whom', () => {
    const every = BALANCE.damagingWeatherTickEvery;

    function sandstormEngine() {
        const made = makeEngine({ weather: 'sandstorm', turnNumber: every, hp: 20 });
        const ally = body('ally-1', 'Bulbasaur', { isAlly: true });
        made.grid.add(ally as never);
        const enemy = body('enemy-1', 'Rattata', { isEnemy: true });
        made.engine.setEnemies([enemy as never]);
        return { ...made, ally, enemy };
    }

    it('the SHARED clock never chips the party, however many rounds pass', async () => {
        const { playerAdapter, ally, internals } = sandstormEngine();
        // Two cadences' worth of chip turns (the enemy has 20 HP to give)
        for (let i = 0; i < every * 2; i++) await internals.processWorldPhase('shared');
        expect(playerAdapter.stats.hp).toBe(20);
        expect(ally.stats.hp).toBe(20);
    });

    it('the SHARED clock still chips the enemies, and runs the weather down', async () => {
        const { enemy, tickWeather, internals } = sandstormEngine();
        await internals.processWorldPhase('shared');
        expect(enemy.stats.hp).toBe(20 - BALANCE.damagingWeatherDamage);
        expect(tickWeather).toHaveBeenCalledTimes(1);
    });

    it('the PERSONAL clock chips the leader and its ally together, on its own count', async () => {
        const { playerAdapter, ally, enemy, internals } = sandstormEngine();
        // The regen pause is gone, so read the chip on bodies at full HP that
        // regen cannot touch until they have been chipped
        playerAdapter.stats.hp = playerAdapter.stats.maxHp;
        ally.stats.hp = ally.stats.maxHp;
        for (let i = 0; i < every - 1; i++) await internals.processWorldPhase('personal');
        expect(playerAdapter.stats.hp).toBe(playerAdapter.stats.maxHp);
        expect(ally.stats.hp).toBe(ally.stats.maxHp);
        await internals.processWorldPhase('personal');
        expect(playerAdapter.stats.hp).toBe(playerAdapter.stats.maxHp - BALANCE.damagingWeatherDamage);
        expect(ally.stats.hp).toBe(ally.stats.maxHp - BALANCE.damagingWeatherDamage);
        // ...and never the enemies: they are the floor's
        expect(enemy.stats.hp).toBe(20);
    });

    it("'all' chips the party once a cadence, not twice", async () => {
        const { playerAdapter, internals } = sandstormEngine();
        playerAdapter.stats.hp = playerAdapter.stats.maxHp;
        for (let i = 0; i < every; i++) await internals.processWorldPhase('all');
        expect(playerAdapter.stats.hp).toBe(playerAdapter.stats.maxHp - BALANCE.damagingWeatherDamage);
    });
});

describe('which clock the round tick brings us', () => {
    it('solo gets the whole world phase', () => {
        const { internals } = makeEngine();
        expect(internals.worldScopeForRoundTick()).toBe('all');
    });

    it('an ENGAGED player rides the shared round for everything', () => {
        const { engine, internals } = makeEngine();
        engine.mpRoundMode = () => true;
        engine.mpSelfEngaged = () => true;
        expect(internals.worldScopeForRoundTick()).toBe('all');
    });

    it('a FREE-ROAMING player takes only the floor clock from the round', () => {
        const { engine, internals } = makeEngine();
        engine.mpRoundMode = () => true;
        engine.mpSelfEngaged = () => false;
        // Their own upkeep already ran on their own steps — taking it here
        // too would age them twice
        expect(internals.worldScopeForRoundTick()).toBe('shared');
    });

    it('a party peer with no engagement hook is treated as engaged (safe default)', () => {
        const { engine, internals } = makeEngine();
        engine.mpRoundMode = () => true;
        expect(internals.worldScopeForRoundTick()).toBe('all');
    });
});
