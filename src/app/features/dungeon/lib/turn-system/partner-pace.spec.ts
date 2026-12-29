import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; the shared factory stubs the package
// with real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../../shared/config/balance.config';
import { AppEvents, EventBus } from '../../../../shared/events';
import { mulberry32 } from '@singularity/pmd-contracts';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { specFloorTileAt } from '../../../../../testing/spec-rooms';
import { AreaHitPlayback } from './area-hit-playback';
import { aoeHitStaggerMs } from './attack-timeline';
import { impactDelayMs } from './combat-resolver';
import { strikeSfxAtPace } from './combat-vfx';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import { PartnerPhasePace } from './partner-pace';
import type { PPTracker } from './pp-tracker';
import { TurnEngine } from './turn-engine';

/**
 * A long partner phase (owner 2026-12-29): past `fullSpeedMs` the rest of
 * its hits play `rate` times as fast. A whole sub-round of three partners
 * with linked and multi-hit moves runs through the real engine on a fake
 * clock, then again with the pacing off: only the clock may differ.
 */

const { fullSpeedMs, rate } = BALANCE.partnerPhasePace;
const HIT_FRAME_MS = 100;
const SWING_MS = 400;
const FLASH_MS = 300;
const FAINT_MS = 250;

const after = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

describe('PartnerPhasePace', () => {
    it('is the usual speed until the phase has run its time, and again once it ends', () => {
        let now = 500;
        const pace = new PartnerPhasePace(() => now);
        expect(pace.rate()).toBe(1);
        pace.begin();
        now += fullSpeedMs - 1;
        expect(pace.rate()).toBe(1);
        now += 1;
        expect(pace.rate()).toBe(rate);
        pace.end();
        expect(pace.rate()).toBe(1);
        pace.begin();
        expect(pace.rate()).toBe(1);
    });
});

interface Swing { who: string; at: number; pace: number; move?: string }

function phase(opts: { lastStruckHp?: number; moves?: string[][] } = {}) {
    const started = performance.now();
    const at = () => Math.round(performance.now() - started);
    const swings: Swing[] = [];
    const flashes: { who: string; at: number; pace: number }[] = [];
    const faints: { who: string; at: number; pace: number }[] = [];
    const numbers: { who: string; damage: number; delay: number; pace?: unknown }[] = [];
    const shots: (number | undefined)[] = [];
    const log: LogLine[] = [];
    let draws = 0;
    const random = mulberry32(0xbead);
    setGameplayRng(() => {
        draws++;
        return random();
    });

    const body = (id: string, species: string, position: GridPosition, moves: string[], isAlly: boolean): DungeonEntity => ({
        id, speciesName: species, pokemonId: '0019', isPlayer: id === 'player', isAlly,
        position: { ...position }, direction: 'right',
        stats: { ...createEntityStats(species, 20), hp: 5000, maxHp: 5000, travelSpeed: isAlly || !moves.length ? 2 : 1 },
        moves, statuses: [],
        waitForAction: async () => ({ type: 'attack', moveName: moves[0], direction: 'right' }),
        executeAction: vi.fn((action: EntityAction) => {
            swings.push({ who: id, at: at(), pace: action.pace ?? 1, move: action.moveName });
            return after(SWING_MS / (action.pace ?? 1));
        }),
        getAttackHitDelayMs: () => HIT_FRAME_MS,
        playDamageFlash: vi.fn((pace = 1) => {
            flashes.push({ who: id, at: at(), pace });
            return after(FLASH_MS / pace);
        }),
        ...(isAlly || id === 'player' ? {} : {
            playFaint: vi.fn((pace = 1) => {
                faints.push({ who: id, at: at(), pace });
                return after(FAINT_MS / pace);
            }),
        }),
        updateStatusIndicator: vi.fn(),
        showStatStageChange: vi.fn(),
        showStatStages: vi.fn(),
        destroy: vi.fn(),
    } as unknown as DungeonEntity);

    const player = body('player', 'Pikachu', { x: 2, y: 8 }, ['Tackle'], false);
    player.stats.travelSpeed = 1;
    const movesets = opts.moves ?? [['Tackle', 'Scratch', 'Pound'], ['Double Kick', 'Tackle'], ['Fury Swipes', 'Scratch']];
    const partners = movesets.map((moves, i) => body(`p${i}`, 'Bulbasaur', { x: 4, y: 3 + 2 * i }, moves, true));
    // The partner nearest the leader strikes first, so foe0 is struck last.
    const foes = movesets.map((_, i) => {
        const foe = body(`foe${i}`, 'Rattata', { x: 5, y: 3 + 2 * i }, ['Tackle'], false);
        if (i === 0) foe.stats.hp = opts.lastStruckHp ?? 5000;
        return foe;
    });
    const grid = new EntityGrid();
    for (const each of [player, ...partners, ...foes]) grid.add(each);
    const store = {
        inventory: () => [], currentWeather: () => null, turnNumber: () => 1, floorNumber: () => 1, belly: () => 100,
        phase: () => 'ally', setPhase: vi.fn(), addDamageTrace: vi.fn(), syncEntities: vi.fn(),
        isAllyMoveOff: () => false, allyTacticFor: () => 'together', setEndReason: vi.fn(), endDungeon: vi.fn(),
        addMessage: vi.fn((key: string | LogLine, params?: LogLine['params']) => {
            log.push(typeof key === 'string' ? { key, params } : key);
        }),
    };
    const engine = new TurnEngine(store as never, grid, { getTileAt: specFloorTileAt } as never, player as never, {} as never);
    engine.setEnemies(foes);
    const internal = engine as unknown as {
        running: boolean;
        ppTracker: PPTracker;
        runSpeedSubRound(threshold: number, walks: Promise<void>[]): Promise<void>;
        runEnemyAttack(enemy: DungeonEntity, action: EntityAction): Promise<boolean>;
        handleDefeatedEntities(...args: unknown[]): Promise<void>;
    };
    internal.running = true;
    for (const each of [player, ...partners, ...foes]) internal.ppTracker.initEntity(each.id, each.moves);
    for (const each of partners) engine.setMoveLinks(each.id, each.moves.slice(1).map(() => true));

    vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, data: Record<string, unknown>) => {
        if (event === AppEvents.ENTITY_DAMAGED) {
            numbers.push({ who: String(data['entityId']), damage: Number(data['damage']), delay: Number(data['visualDelayMs'] ?? 0), pace: data['pace'] });
        }
        if (event === AppEvents.PLAY_PARTICLE && data['mode'] === 'to') shots.push(data['pace'] as number | undefined);
        return true;
    }) as never);

    const run = async () => {
        let ended = 0;
        const from = at();
        const pending = internal.runSpeedSubRound(2, []).then(() => void (ended = at() - from));
        await vi.runAllTimersAsync();
        await pending;
        return ended;
    };
    /** Everything the round did that is not a time: what every screen of a party must agree on. */
    const outcome = () => ({
        draws,
        hp: [...partners, ...foes].map(each => each.stats.hp),
        standing: grid.getAllAllies().map(each => each.id).concat(foes.filter(foe => foe.stats.hp > 0).map(foe => foe.id)),
        pp: partners.map(each => internal.ppTracker.getMoveSlotsForEntity(each.id)?.map(slot => slot.currentPp)),
        swings: swings.map(({ who, move }) => `${who}:${move}`),
        flashes: flashes.map(({ who }) => who),
        faints: faints.map(({ who }) => who),
        numbers: numbers.map(({ who, damage }) => `${who}:${damage}`),
        log,
    });
    return { engine, internal, partners, foes, swings, flashes, faints, numbers, shots, run, outcome, at };
}

describe('a long partner phase', () => {
    const pacing = BALANCE.partnerPhasePace as { fullSpeedMs: number; rate: number };

    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => {
        pacing.rate = rate;
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.clearAllTimers();
        vi.useRealTimers();
    });

    it('plays every hit that starts past its time faster, one after another still', async () => {
        const h = phase();
        await h.run();
        expect(h.swings.length).toBeGreaterThan(8);
        for (const swing of h.swings) expect(swing.pace, `${swing.who} ${swing.at}`).toBe(swing.at < fullSpeedMs ? 1 : rate);
        for (const flash of h.flashes) expect(flash.pace, `${flash.who} ${flash.at}`).toBe(flash.at < fullSpeedMs ? 1 : rate);
        const quick = h.swings.filter(swing => swing.pace === rate);
        expect(quick.length).toBeGreaterThan(3);
        // A quick swing connects at its own hit frame, and the next waits it out.
        const beat = Math.max(SWING_MS, HIT_FRAME_MS + FLASH_MS) / rate;
        for (const [i, swing] of quick.slice(0, -1).entries()) expect(quick[i + 1]!.at - swing.at).toBeGreaterThanOrEqual(beat);
    });

    it('changes nothing but the clock: same damage, order, draws, PP and log', async () => {
        const quick = phase();
        const quickMs = await quick.run();
        const paced = quick.outcome();
        vi.restoreAllMocks();

        pacing.rate = 1;
        const usual = phase();
        const usualMs = await usual.run();
        expect(usual.swings.every(swing => swing.pace === 1)).toBe(true);
        expect(paced).toEqual(usual.outcome());
        expect(paced.draws).toBeGreaterThan(0);
        // Past the first two seconds the wait is about halved.
        expect(usualMs).toBeGreaterThan(3000);
        expect(quickMs).toBeLessThan(usualMs);
        expect(Math.abs(quickMs - (fullSpeedMs + (usualMs - fullSpeedMs) / rate))).toBeLessThan(SWING_MS);
    });

    it('waits less on a faint, too, and still plays one for each', async () => {
        const h = phase({ lastStruckHp: 5 });
        await h.run();
        expect(h.faints).toMatchObject([{ who: 'foe0', pace: rate }]);
    });

    it('does not count the time a window waits on the player', async () => {
        const WINDOW_MS = 10_000;
        const h = phase();
        let open = false;
        h.engine.waitsOnPlayer = () => open;
        // The first strike's faints are where a question comes up (a Reviver Seed): it is read for ten seconds.
        const defeats = h.internal.handleDefeatedEntities.bind(h.engine);
        let asked = false;
        h.internal.handleDefeatedEntities = async (...args) => {
            if (!asked) {
                asked = true;
                open = true;
                h.engine.samplePlayerWait();
                await after(WINDOW_MS);
                open = false;
            }
            return defeats(...args);
        };
        await h.run();
        for (const { who, at, pace } of h.swings.slice(1)) {
            expect(pace, `${who} ${at}`).toBe(at - WINDOW_MS < fullSpeedMs ? 1 : rate);
        }
        expect(h.swings.filter(swing => swing.at > WINDOW_MS && swing.pace === 1).length).toBeGreaterThan(1);
        expect(h.swings.at(-1)?.pace).toBe(rate);
    });

    it('starts over with the next phase, and a foe swings at the usual speed', async () => {
        const h = phase();
        await h.run();
        h.swings.length = 0;
        const pending = h.internal.runEnemyAttack(h.foes[0]!, { type: 'attack', moveName: 'Tackle', direction: 'left' });
        await vi.runAllTimersAsync();
        await pending;
        expect(h.swings).toMatchObject([{ who: 'foe0', pace: 1 }]);
        h.swings.length = 0;
        const again = h.at();
        await h.run();
        expect(h.swings.filter(swing => swing.at - again < fullSpeedMs).every(swing => swing.pace === 1)).toBe(true);
        expect(h.swings.at(-1)?.pace).toBe(rate);
    });

    it('a shot, its number and its flash still land together', async () => {
        const ember = ['Ember', 'Ember', 'Ember', 'Ember'];
        const h = phase({ moves: [ember, ember, ember] });
        await h.run();
        const flight = impactDelayMs('projectile', h.partners[0]!.position, h.foes[0]!.position);
        expect(flight).toBeGreaterThan(0);
        expect(h.shots).toContain(undefined);
        expect(h.shots).toContain(rate);
        expect(new Set(h.numbers.map(number => number.delay))).toEqual(new Set([flight, flight / rate]));
        for (const { delay, pace } of h.numbers) expect(pace).toBe(delay === flight ? undefined : rate);
        expect(h.numbers.at(-1)?.delay).toBe(flight / rate);
        expect(strikeSfxAtPace({ outcome: 'hit', impactMs: flight, critMs: flight }, rate))
            .toEqual({ outcome: 'hit', impactMs: flight / rate, critMs: flight / rate });
        expect(strikeSfxAtPace({ outcome: 'miss' }, rate)).toEqual({ outcome: 'miss' });
    });

    it('an area move keeps its order at the faster stagger, and another screen\'s swing is not touched', () => {
        const playback = new AreaHitPlayback({ after: () => undefined }, { log: () => undefined, sync: () => undefined });
        playback.beginStrike(true, rate);
        playback.beginHit(2, []);
        expect(playback.staggerMs()).toBe(aoeHitStaggerMs(2) / rate);
        expect(playback.hitPace()).toBe(rate);
        void playback.endStrike([]);
        expect(playback.hitPace()).toBe(1);
        playback.beginStrike(false);
        playback.beginHit(1, [], 700);
        expect(playback.staggerMs()).toBe(700 + aoeHitStaggerMs(1));
        expect(playback.hitPace()).toBe(1);
    });
});
