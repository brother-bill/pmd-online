import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import type { Scene } from 'phaser';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { EnemyEntity } from './enemy-entity';
import { createEntityStats } from './entity-stats-factory';
import { pushLog } from '../../../../../testing/log-text';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';

/**
 * A partner that took one step idles with the leader (Discord report
 * 2026-12-19: "your partner pokemon stays in their walking animation
 * instead of switching back to idle like the leader", until the player
 * acted again).
 *
 * A partner's walk does not idle on landing, so a trailing partner walks on
 * with the leader. Two things were missing behind that:
 *
 * - the round settled only the foes (`returnToIdle` at the end of the enemy
 *   phase and of a speed sub-round), never the partners;
 * - `returnToIdle` waited on `animationcomplete`, which Phaser never sends
 *   for the walk's `repeat: -1` loop, so it settled nobody who was walking.
 *
 * The first half drives the real run loop (as `ally-swap-turn.spec.ts`
 * does); the second the real `EnemyEntity` over a sprite and a scene whose
 * frames the spec turns by hand.
 */

interface Recruit {
    ally: DungeonEntity;
    /** `turn:act` per action played, `turn:settle` per `returnToIdle`. */
    log: string[];
    /** The `holdWhile` each settle was given. */
    holds: (() => boolean)[];
}

function fixture(opts: {
    rounds: number;
    leader: EntityAction[];
    allies: { id: string; at: GridPosition; speed?: number; remote?: boolean; moves?: EntityAction[] }[];
    leaderSpeed?: number;
}) {
    let turns = 0;
    const store = {
        dungeonActive: () => turns < opts.rounds,
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
        },
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        allyTacticFor: () => undefined,
        addMessage: pushLog([]),
    };
    const inputs = [...opts.leader];
    const step = { current: null as { elapsedMs: number; totalMs: number } | null };
    const overshoot = { current: null as { carryMs: number; tile: GridPosition } | null };
    const leader = {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 1, y: 1 },
        direction: 'right' as const,
        stats: { ...createEntityStats('Charmander', 5), travelSpeed: opts.leaderSpeed ?? 1 },
        moves: ['Scratch'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => Promise.resolve<EntityAction>(inputs.shift() ?? { type: 'wait' }),
        executeAction: (action: EntityAction) => {
            if (action.type === 'move' && action.targetPosition) leader.position = { ...action.targetPosition };
            return Promise.resolve();
        },
        currentStep: () => step.current,
        landingOvershoot: () => overshoot.current,
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    const grid = new EntityGrid();
    grid.add(leader as unknown as DungeonEntity);
    const recruits = new Map<string, Recruit>();
    for (const spec of opts.allies) {
        const log: string[] = [];
        const holds: (() => boolean)[] = [];
        const moves = [...(spec.moves ?? [])];
        const ally: DungeonEntity = {
            id: spec.id,
            speciesName: 'Bulbasaur',
            pokemonId: '0001',
            position: { ...spec.at },
            direction: 'right',
            stats: { ...createEntityStats('Bulbasaur', 10), travelSpeed: spec.speed ?? 1 },
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: true,
            isRemotePeer: spec.remote,
            statuses: [],
            waitForAction: () => Promise.resolve<EntityAction>(moves.shift() ?? { type: 'wait' }),
            executeAction: action => {
                log.push(`${turns}:${action.type}`);
                if (action.type === 'move' && action.targetPosition) ally.position = { ...action.targetPosition };
                return Promise.resolve();
            },
            returnToIdle: (holdWhile?: () => boolean) => {
                log.push(`${turns}:settle`);
                if (holdWhile) holds.push(holdWhile);
            },
            destroy: vi.fn(),
        };
        grid.add(ally);
        recruits.set(spec.id, { ally, log, holds });
    }
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 2 }) } as never,
        leader as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
            getTileStateAt: () => undefined,
        } as never,
    );
    vi.spyOn(
        (engine as unknown as { tileHandler: { checkTile(): unknown } }).tileHandler,
        'checkTile',
    ).mockReturnValue({ type: 'none' });
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    return { engine, step, overshoot, recruit: (id: string) => recruits.get(id)! };
}

const stepTo = (x: number, y: number, direction: EntityAction['direction'] = 'right'): EntityAction => ({
    type: 'move',
    direction,
    targetPosition: { x, y },
});

describe('TurnEngine: partners settle at the end of the round', () => {
    it('a partner that stepped is settled in the same round, with no further input', async () => {
        const { engine, recruit } = fixture({
            rounds: 1,
            leader: [stepTo(2, 1)],
            allies: [{ id: 'partner', at: { x: 0, y: 1 }, moves: [stepTo(1, 1)] }],
        });

        await engine.run();

        // It walked, and the round that walked it settles it after.
        expect(recruit('partner').log).toEqual(['0:move', '0:settle']);
    });

    it('every round settles every partner, and never a peer\'s mirror (its own client animates it)', async () => {
        const { engine, recruit } = fixture({
            rounds: 2,
            leader: [stepTo(2, 1), { type: 'wait' }],
            allies: [
                { id: 'partner', at: { x: 0, y: 1 }, moves: [stepTo(1, 1)] },
                { id: 'second', at: { x: 0, y: 3 } },
                { id: 'mirror', at: { x: 4, y: 4 }, remote: true },
            ],
        });

        await engine.run();

        expect(recruit('partner').log).toEqual(['0:move', '0:settle', '1:wait', '1:settle']);
        expect(recruit('second').log).toEqual(['0:wait', '0:settle', '1:wait', '1:settle']);
        expect(recruit('mirror').log).toEqual([]);
    });

    it('a speed sub-round settles its partners too, as it settles its foes', async () => {
        const { engine, recruit } = fixture({
            rounds: 1,
            leaderSpeed: 2,
            leader: [stepTo(2, 1), stepTo(3, 1)],
            allies: [{ id: 'partner', at: { x: 0, y: 1 }, speed: 2, moves: [stepTo(1, 1), stepTo(2, 1)] }],
        });

        await engine.run();

        // The sub-round's step, its settle; the round's step, its settle.
        expect(recruit('partner').log).toEqual(['0:move', '0:settle', '0:move', '0:settle']);
    });

    it('holds the settle while the leader walks on: in a step, or on the landing frame of a held direction', async () => {
        const { engine, step, overshoot, recruit } = fixture({
            rounds: 1,
            leader: [stepTo(2, 1)],
            allies: [{ id: 'partner', at: { x: 0, y: 1 }, moves: [stepTo(1, 1)] }],
        });

        await engine.run();

        const [walkingOn] = recruit('partner').holds;
        expect(walkingOn).toBeTypeOf('function');
        expect(walkingOn()).toBe(false);
        step.current = { elapsedMs: 40, totalMs: 250 };
        expect(walkingOn()).toBe(true);
        step.current = null;
        overshoot.current = { carryMs: 6, tile: { x: 2, y: 1 } };
        expect(walkingOn()).toBe(true);
    });
});

/** The sprite manager's animation key for this body's `name` row (`getAnimationKey`). */
const anim = (name: string): { key: string } => ({ key: ['0001', 'normal', name, '2'].join('_') });

/** An emitter standing in for a Phaser sprite: its anims and its listeners. */
function stubSprite(scene: Scene) {
    const listeners = new Map<string, Set<() => void>>();
    const sprite = {
        x: 0,
        y: 0,
        scene,
        anims: { isPlaying: true, currentAnim: anim('Walk') as { key: string } | null },
        setPosition(x: number, y: number) {
            sprite.x = x;
            sprite.y = y;
        },
        on(event: string, fn: () => void) {
            if (!listeners.has(event)) listeners.set(event, new Set());
            listeners.get(event)!.add(fn);
            return sprite;
        },
        off(event: string, fn: () => void) {
            listeners.get(event)?.delete(fn);
            return sprite;
        },
        emit(event: string) {
            for (const fn of [...(listeners.get(event) ?? [])]) fn();
        },
        listenerCount: (event: string) => listeners.get(event)?.size ?? 0,
        destroy: () => undefined,
    };
    return sprite;
}

/** A body whose frames the spec turns: the walk cycle wraps, then the frame's update ends. */
function walkingPartner() {
    const post = new Set<() => void>();
    const scene = {
        cameras: { main: undefined },
        tweens: { add: vi.fn(), killTweensOf: () => undefined },
        events: {
            on: (event: string, fn: () => void) => void (event === 'postupdate' && post.add(fn)),
            off: (event: string, fn: () => void) => void (event === 'postupdate' && post.delete(fn)),
        },
        time: { delayedCall: () => ({ remove: vi.fn() }) },
    } as unknown as Scene;
    let sprite!: ReturnType<typeof stubSprite>;
    const setIdle = vi.fn(() => {
        sprite.anims.currentAnim = anim('Idle');
    });
    const driver = {
        initSprites: () => {
            sprite = stubSprite(scene);
            return { sprite, shadow: stubSprite(scene) };
        },
        ensureAnimations: () => undefined,
        setIdle,
        playWalk: vi.fn(),
    } as unknown as IDungeonAnimationDriver;
    const partner = new EnemyEntity('ally-1', 'Bulbasaur', '0001', { x: 1, y: 1 }, scene, driver, createEntityStats('Bulbasaur', 5), ['Tackle']);
    partner.isAlly = true;
    // The constructor stands it idle; from here it is mid-walk.
    sprite.anims.currentAnim = anim('Walk');
    setIdle.mockClear();
    /** One frame: the sprite's update (with the cycle wrapping when `wraps`), then `postupdate`. */
    const frame = (wraps: boolean) => {
        if (wraps) sprite.emit('animationrepeat');
        for (const fn of [...post]) fn();
    };
    return { partner, sprite, setIdle, frame, post };
}

describe('EnemyEntity.returnToIdle: a walking body idles when its walk cycle ends', () => {
    it('keeps walking mid-cycle and idles on the frame the looped cycle wraps (never waiting on animationcomplete)', () => {
        const { partner, setIdle, frame, sprite } = walkingPartner();

        partner.returnToIdle();
        expect(setIdle).not.toHaveBeenCalled();

        frame(false);
        frame(false);
        expect(setIdle).not.toHaveBeenCalled();

        frame(true);
        expect(setIdle).toHaveBeenCalledTimes(1);
        // Done: nothing left listening.
        expect(sprite.listenerCount('animationrepeat')).toBe(0);
        frame(true);
        expect(setIdle).toHaveBeenCalledTimes(1);
    });

    it('a body not walking idles at once', () => {
        const { partner, setIdle, sprite } = walkingPartner();
        sprite.anims.currentAnim = anim('Hurt');

        partner.returnToIdle();

        expect(setIdle).toHaveBeenCalledTimes(1);
        expect(sprite.listenerCount('animationrepeat')).toBe(0);
    });

    it('holds a held direction\'s walk across cycle ends, and idles at the first one after the leader stops', () => {
        const { partner, setIdle, frame } = walkingPartner();
        let leaderWalking = true;

        partner.returnToIdle(() => leaderWalking);
        frame(true);
        frame(true);
        expect(setIdle).not.toHaveBeenCalled();

        leaderWalking = false;
        frame(false);
        expect(setIdle).not.toHaveBeenCalled();
        frame(true);
        expect(setIdle).toHaveBeenCalledTimes(1);
    });

    it('the next turn takes a pending settle away, so it never idles a walk that round started', async () => {
        const { partner, setIdle, frame, sprite, post } = walkingPartner();
        partner.returnToIdle();

        await partner.executeAction({ type: 'wait' }, {} as TurnEngineContext);
        setIdle.mockClear();
        // Walking again (the round's own walk), with no settle asked for.
        sprite.anims.currentAnim = anim('Walk');
        frame(true);

        expect(setIdle).not.toHaveBeenCalled();
        expect(sprite.listenerCount('animationrepeat')).toBe(0);
        expect(post.size).toBe(0);
    });

    it('lets go of a cycle that something else took over (a swing, a hurt flash)', () => {
        const { partner, setIdle, frame, sprite, post } = walkingPartner();
        partner.returnToIdle();

        sprite.anims.currentAnim = anim('Hurt');
        frame(true);

        expect(setIdle).not.toHaveBeenCalled();
        expect(sprite.listenerCount('animationrepeat')).toBe(0);
        expect(post.size).toBe(0);
    });
});
