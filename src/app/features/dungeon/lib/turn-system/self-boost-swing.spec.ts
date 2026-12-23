import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine, type HostStrikeTicket } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { PlayerEntityAdapter } from './player-entity-adapter';
import { resolvePartyStrike } from './party-strike-resolver';
import type { DungeonEntity } from './entity-types';
import { DungeonPlayer } from '../dungeon-player/dungeon-player';
import { DungeonActionService } from '../../services/dungeon-action.service';
import { getMoveMechanics } from '../../../../shared/lib/pokemon-data/pmd-move-mechanics';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { FLOOR_SEED, SHEET, partyStrikeWorld } from '../../../../../testing/party-strike.harness';

/**
 * A move that changes its user's stats, and the user's own swing (player
 * report 2026-12-23, #7664: "after defeating a pokemon using trailblaze my
 * pokemon freezes and I need to reload my browser").
 *
 * The change lands at the swing's hit frame. A Speed raise played its
 * `Double` pose there, over the swing, and Phaser sends no
 * `animationcomplete` for an animation another one replaces. `Double` could
 * not end the swing in its place either: it runs 600ms and
 * `playSpeedUpAnim` idles over it at 500ms. So the swing never reported its
 * end, and the turn waited out the engine's whole 2s bound.
 *
 * The body, its adapter and the turn loop are the real ones here. Only the
 * sprite is a stand-in, and it keeps the two Phaser rules that matter: the
 * animation played LAST is the current one, and only that one completes.
 */

/** SpriteCollab's durations: Pikachu's swing, and the `Double` every species has. */
const ANIM_MS: Record<string, number> = { Attack: 350, Double: 600, Hurt: 200 };
const HIT_MS = 117;
/** The co-op host's rounds queued behind the knockout. */
const ROUNDS = 3;

type Seat = 'solo' | 'host' | 'guest';

/** A real `DungeonPlayer` on a sprite whose animations take their real time. */
function leaderBody(): DungeonPlayer {
    const listeners = new Set<() => void>();
    const anims = { isPlaying: false, currentAnim: null as { key: string } | null };
    let ending: ReturnType<typeof setTimeout> | undefined;
    const play = (name: string) => {
        clearTimeout(ending); // replaced: it never completes
        anims.isPlaying = true;
        anims.currentAnim = { key: `0025_${name}_right` };
        if (name === 'Idle') return; // loops
        ending = setTimeout(() => {
            anims.isPlaying = false;
            for (const listener of [...listeners]) listener();
        }, ANIM_MS[name] ?? ANIM_MS['Attack']);
    };
    const sprite = {
        anims,
        setAlpha: vi.fn(),
        on: (_event: string, listener: () => void) => void listeners.add(listener),
        off: (_event: string, listener: () => void) => void listeners.delete(listener),
    };
    const body = Object.assign(Object.create(DungeonPlayer.prototype) as object, {
        sprite,
        shadow: { setAlpha: vi.fn() },
        scene: { time: { delayedCall: (ms: number, run: () => void) => setTimeout(run, ms) } },
        animationDriver: {
            hasAnimation: (name: string) => name in ANIM_MS,
            resolveAttackAnim: () => 'Attack',
            playNamed: play,
            playAttack: () => play('Attack'),
            setIdle: () => play('Idle'),
            setAsleep: vi.fn(),
            getAttackHitDelayMs: () => HIT_MS,
        },
        currentGridPosition: { x: 1, y: 1 },
        currentDirection: 'right',
        isMoving: false,
        isAttacking: false,
        currentActionName: null,
        turnLocked: false,
    }) as unknown as DungeonPlayer;
    listeners.add(() => (body as unknown as { onAnimationComplete(): void }).onAnimationComplete());
    return body;
}

function foe(hp: number): DungeonEntity {
    const stats = createEntityStats('Spearow', 5);
    stats.hp = hp;
    return {
        id: 'enemy-0', speciesName: 'Spearow', pokemonId: '0021',
        position: { x: 2, y: 1 }, direction: 'left', stats, moves: ['Peck'],
        isPlayer: false, isAlly: false, statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        updateStatusIndicator: vi.fn(),
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

/** One leader at an open prompt beside a foe with `foeHp` HP left. */
async function floor(move: string, seat: Seat, foeHp = 1) {
    const body = leaderBody();
    const actions = new DungeonActionService();
    const leader = new PlayerEntityAdapter(body, 'Pikachu', '0025', 50, actions);
    leader.moves = [move];
    const quarry = foe(foeHp);
    const grid = new EntityGrid();
    grid.add(leader);
    grid.add(quarry);
    let active = true;
    let turns = 0;
    const store = {
        dungeonActive: () => active,
        turnNumber: () => turns,
        advanceTurn: () => void turns++,
        belly: () => 100, maxBelly: () => 100, setMaxBelly: vi.fn(), depleteBelly: vi.fn(),
        currentWeather: () => null, tickWeather: () => null, phase: () => 'player', setPhase: vi.fn(),
        inventory: () => [], markExplored: vi.fn(), setMinimapPois: vi.fn(), syncEntities: vi.fn(),
        addMessage: vi.fn(), addDamageTrace: vi.fn(), setEndReason: vi.fn(), endDungeon: vi.fn(),
        allyTacticFor: () => 'normal' as const,
    };
    const engine = new TurnEngine(
        store as never, grid, { getTileAt: () => null } as never, leader as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [], getTileStateAt: () => undefined } as never,
    );
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    engine.setEnemies([quarry]);
    if (seat !== 'solo') {
        engine.mpRoundMode = () => true;
        engine.externalTurnGate = () => true;
        engine.puppetEnemyPhase = () => seat === 'guest';
        // The knockout ended the fight, so a partner walking on completes
        // rounds that wait for nobody here.
        engine.onPlayerActionCommitted = () => queueRounds();
    }
    let round = 0;
    const queueRounds = () => {
        for (let i = 0; i < ROUNDS; i++) void engine.requestExternalTick(++round).catch(() => undefined);
    };
    if (seat === 'guest') {
        engine.strikesViaHost = () => true;
        engine.onHostStrike = (): HostStrikeTicket => {
            const settled = new Promise<boolean>(resolve => setTimeout(() => {
                // `DungeonScene.landOwnStrike`: the host's answer lands on the swing.
                engine.applyOwnStrikeSelf({ boosts: { speed: 1 } });
                quarry.stats.hp = 0;
                engine.removeEntity(quarry);
                queueRounds();
                resolve(true);
            }, HIT_MS + 50));
            return { settled, swungTo: () => undefined };
        };
    }
    const run = engine.run();
    await vi.advanceTimersByTimeAsync(50);
    expect(leader.promptOpen).toBe(true);
    return {
        engine, leader, body, quarry,
        ticks: () => turns,
        cast: () => void actions.submitAction({ type: 'attack', moveName: move, direction: 'right' }),
        /** Fake milliseconds until the leader is asked for its next action, with every queued round played. */
        async promptedAfter(): Promise<number> {
            const rounds = seat === 'solo' ? 1 : ROUNDS;
            for (let ms = 0; ms < 15_000; ms += 10) {
                if (leader.promptOpen && turns >= rounds) return ms;
                await vi.advanceTimersByTimeAsync(10);
            }
            return Infinity;
        },
        stop: async () => {
            active = false;
            engine.halt();
            await vi.runOnlyPendingTimersAsync();
            await run;
        },
    };
}

/** Every damaging move whose own effect moves its user's stages, a knockout's included. */
const SELF_STAT_MOVES = [...pmdGenerations.get(9).moves]
    .filter(move => move.category !== 'Status')
    .filter(move => {
        const { selfBoosts, effects, stageRider } = getMoveMechanics(move.name);
        return !!selfBoosts || stageRider?.kind === 'knockout-boost' || effects.some(effect => effect.selfBoosts);
    })
    .map(move => move.name)
    .sort();

describe('a self stat change never costs the leader the end of its swing (#7664)', () => {
    let stop: (() => Promise<void>) | undefined;

    beforeEach(() => {
        vi.useFakeTimers();
        // Every hit lands and every chance effect goes off.
        setGameplayRng(() => 0);
        vi.spyOn(console, 'log').mockReturnValue(undefined);
    });
    afterEach(async () => {
        await stop?.();
        stop = undefined;
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    /** Cast `move` and wait for the next prompt. */
    async function cast(move: string, seat: Seat, foeHp = 1, ability?: string) {
        const f = await floor(move, seat, foeHp);
        stop = f.stop;
        if (ability) f.leader.stats.ability = ability;
        const stages = () => JSON.stringify([f.leader.stats.statStages, f.leader.stats.travelSpeed]);
        const before = stages();
        f.cast();
        const ms = await f.promptedAfter();
        return { ...f, ms, statsMoved: stages() !== before };
    }

    function expectNoStall({ engine, ms }: { engine: TurnEngine; ms: number }): void {
        const { stallsByLabel, boundMs } = engine.getPacingReport();
        expect(stallsByLabel).toEqual({});
        expect(ms).toBeLessThan(boundMs);
    }

    it('the table holds the reported move and the moves of its shape', () => {
        expect(SELF_STAT_MOVES).toEqual(expect.arrayContaining(
            ['Trailblaze', 'Flame Charge', 'Aqua Step', 'Ancient Power', 'Fell Stinger', 'Close Combat', 'Hammer Arm'],
        ));
    });

    describe.each(['solo', 'host'] as const)('%s', seat => {
        it.each(SELF_STAT_MOVES)('%s, knocking its target out', async move => {
            const f = await cast(move, seat);
            expect(f.quarry.stats.hp).toBe(0);
            expect(f.statsMoved).toBe(true);
            expectNoStall(f);
        });
    });

    it('guest: the host’s answer raises Speed on the swing, with rounds queued behind it', async () => {
        // What the host answers a guest's knockout with.
        const { ctx, mirror, enemies } = partyStrikeWorld({ ...SHEET, moves: ['Trailblaze'], moveLinks: [] });
        enemies[0].stats.hp = 1;
        const { self, defeats } = resolvePartyStrike(
            ctx, mirror, { moveName: 'Trailblaze', direction: 'right' }, { floorSeed: FLOOR_SEED, seq: 1 },
        );
        expect(defeats).toEqual(['enemy-0']);
        expect(self?.boosts).toEqual({ speed: 1 });

        const f = await cast('Trailblaze', 'guest');
        expect(f.leader.stats.travelSpeed).toBe(2);
        expect(f.ticks()).toBe(ROUNDS);
        expectNoStall(f);
    });

    it('a knockout ability that raises Speed (Beast Boost)', async () => {
        const f = await cast('Tackle', 'solo', 1, 'Beast Boost');
        expect(f.leader.stats.travelSpeed).toBe(2);
        expectNoStall(f);
    });

    it('no knockout is needed: a hit that leaves the target standing, and a status move', async () => {
        const hit = await cast('Trailblaze', 'solo', 5_000);
        expect(hit.quarry.stats.hp).toBeGreaterThan(0);
        expect(hit.leader.stats.travelSpeed).toBe(2);
        expectNoStall(hit);
        await hit.stop();

        const agility = await cast('Agility', 'solo', 5_000);
        expect(agility.leader.stats.travelSpeed).toBe(2);
        expectNoStall(agility);
    });
});
