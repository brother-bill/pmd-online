import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import type { Scene } from 'phaser';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLogKeys } from '../../../../../testing/log-text';
import { HIT_BLINK_COUNT, HIT_BLINK_INTERVAL_MS } from '../hit-flash';
import { EnemyEntity } from './enemy-entity';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { EntityAction } from './entity-types';
import type { RoundReport } from './round-trace';
import { TurnEngine } from './turn-engine';

/**
 * How long one strike that fells a room of foes holds the round (Sentry
 * PMD-ONLINE-HK: `player-strike` 10 s, `defeat` 9 s, the faint it was in
 * 87 ms, in a Monster House). The engine's loop, strike and defeat pipeline
 * and the foes' own flash and faint are the real ones; the leader's swing is
 * a stand-in, and the scene's clock is the fake timers'.
 *
 * The foes flash together, 80 ms apart, and faint together the same way
 * (`strike-faints.ts`): eight cost 0.81 s of faints, where one after another
 * they cost 2 s (a house's wave is five, `BALANCE.monsterHouseWaveSize`).
 * What each defeat does (its EXP, removal, recruit question, drops) still
 * comes one foe at a time, in order, after that foe's own faint.
 */

const FAINT_MS = 250;
const FLASH_MS = (2 * HIT_BLINK_COUNT - 1) * HIT_BLINK_INTERVAL_MS;
const HIT_FRAME_MS = 250;
const SWING_MS = 500;
const AROUND = [[4, 4], [5, 4], [6, 4], [4, 5], [6, 5], [4, 6], [5, 6], [6, 6]] as const;

/** One room, 1 to 9 each way: with no edge the engine would look for its end forever. */
const roomTile = (x: number, y: number) => (x > 0 && x < 10 && y > 0 && y < 10 ? { type: 1, roomIndex: 0 } : null);

/** One leader turn, an Earthquake over `foes` foes at 1 HP. `slow` stretches the scene's clock. */
async function strike(opts: {
    foes: number;
    slow?: number;
    askMs?: number;
    /** How every foe's faint plays, when not the usual way: off camera it takes no time, stuck it never ends. */
    faint?: 'unseen' | 'stuck';
    /** Each foe falls only once the one before it is settled, as before they fell together: what to compare with. */
    oneByOne?: boolean;
}) {
    const slow = opts.slow ?? 1;
    const after = (ms: number, run: () => void) => void setTimeout(run, ms * slow);
    const scene = {
        time: { delayedCall: after },
        tweens: {
            add: (config: { duration: number; onComplete?: () => void }) => after(config.duration, () => config.onComplete?.()),
            killTweensOf: () => undefined,
        },
        cameras: { main: { worldView: { contains: () => true } } },
    } as unknown as Scene;
    const part = () => ({
        x: 0, y: 0, scene, visible: true,
        setPosition: () => undefined, setAlpha: () => undefined, setVisible: () => undefined, destroy: () => undefined,
    });
    const driver = {
        initSprites: () => ({ sprite: part(), shadow: part() }),
        ensureAnimations: () => undefined, setIdle: () => undefined, playNamed: () => undefined,
        playEmote: () => undefined, endEmote: () => undefined,
        hasAnimation: (name: string) => name === 'Rotate',
        getAnimDurationMs: () => 300,
    } as unknown as IDungeonAnimationDriver;

    const began = performance.now();
    const seen: { what: string; at: number }[] = [];
    const note = (what: string) => void seen.push({ what, at: Math.round(performance.now() - began) });
    let turns = 0;
    const keys: string[] = [];
    const store = {
        dungeonActive: () => turns < 1, turnNumber: () => turns, advanceTurn: () => void turns++,
        belly: () => 100, depleteBelly: vi.fn(), currentWeather: () => null, tickWeather: () => null,
        inventory: () => [], setMaxBelly: vi.fn(), markExplored: vi.fn(), setMinimapPois: vi.fn(),
        syncEntities: vi.fn(), setPhase: vi.fn(), phase: () => 'player', maxBelly: () => 100, floorNumber: () => 1, addDamageTrace: vi.fn(), terrainData: () => null,
        addMessage: pushLogKeys(keys),
    };
    const stats = createEntityStats('Pikachu', 60);
    const leader = {
        id: 'player', speciesName: 'Pikachu', pokemonId: '0025', position: { x: 5, y: 5 }, direction: 'right' as const,
        stats, moves: ['Earthquake'], isPlayer: true, isAlly: false, statuses: [],
        setConfusionRedirect: vi.fn(), tickIdleWait: () => false, lockInput: vi.fn(), beginChainedAttack: vi.fn(),
        waitForAction: () => Promise.resolve<EntityAction>({ type: 'attack', direction: 'right', moveName: 'Earthquake' }),
        executeAction: () => new Promise<void>(resolve => after(SWING_MS, resolve)),
        getAttackHitDelayMs: () => HIT_FRAME_MS * slow,
    };
    const grid = new EntityGrid();
    grid.add(leader as never);
    const foes = AROUND.slice(0, opts.foes).map(([x, y], i) => {
        const foe = new EnemyEntity(`wild-${i}`, 'Rattata', '0019', { x, y }, scene, driver, createEntityStats('Rattata', 5), ['Tackle']);
        foe.stats.hp = 1;
        foe.stats.ability = 'Run Away';
        delete foe.stats.secondAbility;
        const playFaint = foe.playFaint.bind(foe);
        foe.playFaint = pace => {
            note(`falls ${i}`);
            if (opts.faint === 'stuck') return new Promise(() => undefined);
            return opts.faint === 'unseen' ? Promise.resolve() : playFaint(pace);
        };
        const flash = foe.playDamageFlash.bind(foe);
        foe.playDamageFlash = pace => {
            note(`flashes ${i}`);
            return flash(pace);
        };
        grid.add(foe);
        return foe;
    });
    const engine = new TurnEngine(
        store as never, grid, { getTileAt: roomTile } as never, leader as never,
        {
            getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [],
            getBuriedItemLocations: () => [], getTileStateAt: () => undefined, monsterHouseArmed: () => false,
        } as never,
    );
    if (opts.oneByOne) Object.assign(engine, { strikeFaints: () => undefined });
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    engine.setEnemies(foes);
    engine.onEnemyLeftBoard = foe => note(`leaves ${foe.id.slice('wild-'.length)}`);

    let asking = false;
    engine.waitsOnPlayer = () => asking;
    if (opts.askMs !== undefined) {
        engine.onlyShiniesJoin = false;
        engine.onWildRecruit = async () => {
            note('question');
            asking = true;
            engine.samplePlayerWait();
            await new Promise(resolve => setTimeout(resolve, opts.askMs));
            asking = false;
            engine.samplePlayerWait();
            return null;
        };
    }
    const reported: RoundReport[] = [];
    engine.onRoundHeld = () => reported.push(engine.loopDiagnostics().round!);
    let last: RoundReport | null = null;
    engine.onRoundCompleted = () => void (last = engine.loopDiagnostics().round);
    const run = engine.run();
    await vi.advanceTimersByTimeAsync(120_000);
    await run;
    const round = last as RoundReport | null;
    if (!round) throw new Error('the round never ended');
    const spent = (name: string) => round.steps.find(({ path }) => path.endsWith(` > ${name}`));
    return { round, reported, keys, left: engine.getAllEnemies().length, spent, seen, order: (what: string) => seen.filter(entry => entry.what.startsWith(what)).map(entry => entry.what.slice(what.length + 1)) };
}

describe('a strike that fells a Monster House', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0);
    });
    afterEach(() => {
        vi.useRealTimers();
        resetGameplayRng();
    });

    it.each([1, 4, 8])('fells %i: they flash together, then faint together', async foes => {
        const { round, reported, left, spent } = await strike({ foes });
        const staggers = (foes - 1) * BALANCE.aoeHitStaggerMs;
        expect(left).toBe(0);
        expect(spent('damage-flash')).toMatchObject({ count: 1, ms: FLASH_MS + staggers });
        expect(spent('faint')).toMatchObject({ count: foes, ms: FAINT_MS + staggers });
        // Nothing else in the round takes time: the swing's tail is behind the flash.
        expect(round.ms).toBe(HIT_FRAME_MS + FLASH_MS + FAINT_MS + 2 * staggers);
        expect(reported).toEqual([]);
    });

    it('starts each faint 80 ms after the last, in the order they were hit, and takes each off the board once its own is done', async () => {
        const { seen, order } = await strike({ foes: 4 });
        const times = (what: string) => seen.filter(entry => entry.what.startsWith(what)).map(({ at }) => at);
        const first = times('falls')[0];
        expect(times('falls')).toEqual([0, 1, 2, 3].map(i => first + i * BALANCE.aoeHitStaggerMs));
        expect(times('leaves')).toEqual(times('falls').map(at => at + FAINT_MS));
        expect(order('falls')).toEqual(order('flashes'));
        expect(order('leaves')).toEqual(order('flashes'));
    });

    it('settles them in the same order, with the same lines and seeded draws, as when they fell one by one', async () => {
        const settle = async (oneByOne: boolean) => {
            const random = mulberry32(0xfa1);
            const draws: number[] = [];
            setGameplayRng(() => {
                draws.push(random());
                return draws.at(-1)!;
            });
            const { keys, order, spent } = await strike({ foes: 8, oneByOne });
            expect(spent('faint')?.ms).toBe(oneByOne ? 8 * FAINT_MS : FAINT_MS + 7 * BALANCE.aoeHitStaggerMs);
            return { keys, draws, left: order('leaves') };
        };
        const together = await settle(false);
        expect(together.draws.length).toBeGreaterThan(8);
        expect(together).toEqual(await settle(true));
    });

    it('is not reported on a scene clock five times slow, where one after another they took ten seconds', async () => {
        const { round, reported, spent } = await strike({ foes: 8, slow: 5 });
        expect(spent('faint')).toMatchObject({ count: 8, ms: FAINT_MS * 5 + 7 * BALANCE.aoeHitStaggerMs });
        expect(round.ms).toBeLessThan(BALANCE.roundHoldReportMs);
        expect(reported).toEqual([]);
    });

    it('does not wait on faints off screen', async () => {
        const { left, round, spent } = await strike({ foes: 8, faint: 'unseen' });
        expect(left).toBe(0);
        expect(spent('faint')).toMatchObject({ count: 8, ms: 0 });
        expect(round.ms).toBe(HIT_FRAME_MS + FLASH_MS + 7 * BALANCE.aoeHitStaggerMs);
    });

    it('gives up on faints that never end after one bound, not one each', async () => {
        const { left, spent } = await strike({ foes: 8, faint: 'stuck' });
        expect(left).toBe(0);
        expect(spent('faint')).toMatchObject({ count: 8, ms: 2000 + 7 * BALANCE.aoeHitStaggerMs });
    });

    it('does not count the player reading eight recruit questions, each after its own foe has fainted', async () => {
        const { round, reported, seen } = await strike({ foes: 8, askMs: 3000 });
        expect(round.playerMs).toBe(24_000);
        expect(round.ms).toBeLessThan(5000);
        expect(reported).toEqual([]);
        // One foe is settled, question and all, before the next leaves the board.
        expect(seen.map(({ what }) => what.split(' ')[0]).filter(what => what === 'leaves' || what === 'question'))
            .toEqual(Array.from({ length: 8 }, () => ['leaves', 'question']).flat());
        const firstAt = (what: string) => seen.find(entry => entry.what.startsWith(what))!.at;
        expect(firstAt('question')).toBe(firstAt('falls') + FAINT_MS);
    });
});
