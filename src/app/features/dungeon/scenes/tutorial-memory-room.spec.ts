import { afterEach, describe, expect, it, vi } from 'vitest';
import { TutorialMemoryRoom, type TutorialMemoryRoomDeps } from './tutorial-memory-room';
import { buildMemoryRoom } from '../lib/tutorial/memory-room';
import type { StageActor } from '../../../shared/lib/cutscene-stage/cutscene-stage';
import { StoryScript } from '../../story/lib/story-script';
import { BALANCE } from '../../../shared/config/balance.config';
import { TUTORIAL_LINES } from '../../story/config/tutorial-lines';
import { CUTSCENE_WALK_ANIMATIONS } from '../../../shared/config/sprite-animation-sets';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

function setup() {
    const actor = {
        sprite: {}, shadow: {}, walkSpeed: 72,
        driver: { playWalk: vi.fn() },
        faceToward: vi.fn(),
        walkTo: vi.fn(async () => { /* the step back onto its tile */ }),
    };
    const circuit = { destroy: vi.fn() };
    const chain = vi.fn((_config: unknown) => circuit);
    const stage = {
        ensureLoaded: vi.fn(async () => { /* no CDN in unit specs */ }),
        spawn: vi.fn(async (): Promise<StageActor | null> => actor as unknown as StageActor),
        remove: vi.fn(),
    };
    const hero = { species: 'Pikachu', dexNo: 25, name: 'Hero' };
    const partner = { species: 'Eevee', dexNo: 133, name: 'Partner' };
    const script = new StoryScript({ instant: (key: string) => key }, { hero, partner });
    const say = vi.fn(async (_lines: (string | StoryLine)[]) => { /* dialog resolves on dismissal */ });
    const onFound = vi.fn(async () => { /* caller owns the ending */ });
    const deps: TutorialMemoryRoomDeps = {
        scene: { tweens: { chain } } as unknown as TutorialMemoryRoomDeps['scene'],
        stage: stage as unknown as TutorialMemoryRoomDeps['stage'],
        child: { species: 'Smeargle', dexNo: 235 }, script, say, onFound,
    };
    const floor = buildMemoryRoom(2943);
    return { room: new TutorialMemoryRoom(deps, floor), floor, deps, actor, stage, chain, circuit, say, onFound };
}

afterEach(() => vi.useRealTimers());

describe('TutorialMemoryRoom', () => {
    it('declares the walking role once and stages a tight looping circuit', async () => {
        const { room, floor, stage, chain, actor } = setup();
        await Promise.all([room.start(), room.start()]);
        expect(stage.ensureLoaded).toHaveBeenCalledExactlyOnceWith([
            { species: 'Smeargle', animations: CUTSCENE_WALK_ANIMATIONS },
        ]);
        const at = { x: tileToWorld(floor.childAt.x), y: tileToWorld(floor.childAt.y) };
        expect(stage.spawn).toHaveBeenCalledExactlyOnceWith('Smeargle', at);
        const config = chain.mock.calls[0]?.[0] as unknown as {
            targets: unknown[]; loop: number;
            tweens: { x: number; y: number; onStart(): void }[];
        };
        expect(config.targets).toEqual([actor.sprite, actor.shadow]);
        expect(config.loop).toBe(-1);
        const side = DungeonConfig.TILE.TILE_SIZE;
        expect(config.tweens.map(({ x, y }) => ({ x, y }))).toEqual([
            { x: at.x + side, y: at.y }, { x: at.x + side, y: at.y + side },
            { x: at.x, y: at.y + side }, at,
        ]);
        for (const leg of config.tweens) leg.onStart();
        expect(actor.driver.playWalk.mock.calls.map(([direction]) => direction))
            .toEqual(['right', 'down', 'left', 'up']);
        room.destroy();
    });

    it('starts once on arrival, stops walking, and uses only the room keys in order', async () => {
        const { room, floor, say, circuit, actor, onFound } = setup();
        const dialog = deferred<void>();
        say.mockImplementation(() => dialog.promise);
        await room.start();
        // From the spawn tile: no walking up to the child first
        const found = room.update(floor.spawn);
        await Promise.resolve();
        await room.update(floor.approachAt);
        await vi.waitFor(() => expect(say).toHaveBeenCalled());
        expect(circuit.destroy).toHaveBeenCalledOnce();
        expect(actor.faceToward).toHaveBeenCalledWith({
            x: tileToWorld(floor.spawn.x), y: tileToWorld(floor.spawn.y),
        });
        const lines = say.mock.calls[0]?.[0];
        expect(lines).toEqual([
            expect.objectContaining({ text: TUTORIAL_LINES.room.childFound, speaker: expect.objectContaining({ dexNo: 235 }) }),
            expect.objectContaining({ text: TUTORIAL_LINES.room.partnerQuestion, speaker: expect.objectContaining({ dexNo: 133 }) }),
            expect.objectContaining({ text: TUTORIAL_LINES.room.childTask }),
            expect.objectContaining({ text: TUTORIAL_LINES.room.childMemory }),
            expect.objectContaining({ text: TUTORIAL_LINES.room.hero, speaker: expect.objectContaining({ dexNo: 25 }) }),
            expect.objectContaining({ text: TUTORIAL_LINES.room.childHome }),
            expect.objectContaining({ text: TUTORIAL_LINES.room.partnerHome }),
        ]);
        expect(onFound).not.toHaveBeenCalled();
        dialog.resolve();
        await found;
        await room.update(floor.spawn);
        await room.update(floor.approachAt);
        expect(say).toHaveBeenCalledOnce();
        expect(onFound).toHaveBeenCalledOnce();
        room.destroy();
    });

    it('walks the leader to its mark and the child back to its tile before the first line', async () => {
        const { room, floor, deps, actor, say } = setup();
        const order: string[] = [];
        deps.takeMark = vi.fn(async at => { order.push('mark'); return at; });
        say.mockImplementation(async () => { order.push('say'); });
        await room.start();
        await room.update(floor.spawn);
        expect(deps.takeMark).toHaveBeenCalledExactlyOnceWith(floor.approachAt);
        expect(actor.walkTo).toHaveBeenCalledWith({ x: tileToWorld(floor.childAt.x), y: tileToWorld(floor.childAt.y) });
        expect(order).toEqual(['mark', 'say']);
        // The child faces where the leader ended up, one tile away
        expect(actor.faceToward).toHaveBeenCalledWith({ x: tileToWorld(floor.approachAt.x), y: tileToWorld(floor.approachAt.y) });
        room.destroy();
    });

    it('still starts the scene from where the leader stands when the walk fails', async () => {
        const { room, floor, deps, actor, say, onFound } = setup();
        deps.takeMark = vi.fn(async () => { throw new Error('no walk'); });
        await room.start();
        await room.update(floor.spawn);
        expect(actor.faceToward).toHaveBeenCalledWith({ x: tileToWorld(floor.spawn.x), y: tileToWorld(floor.spawn.y) });
        expect(say).toHaveBeenCalledOnce();
        expect(onFound).toHaveBeenCalledOnce();
        room.destroy();
    });

    it('destroy during dialog removes only its child and prevents the ending callback', async () => {
        const { room, floor, actor, stage, say, onFound, circuit } = setup();
        const dialog = deferred<void>();
        say.mockImplementation(() => dialog.promise);
        await room.start();
        const found = room.update(floor.approachAt);
        await Promise.resolve();
        room.destroy();
        room.destroy();
        dialog.resolve();
        await found;
        expect(stage.remove).toHaveBeenCalledExactlyOnceWith(actor);
        expect(circuit.destroy).toHaveBeenCalledOnce();
        expect(onFound).not.toHaveBeenCalled();
    });

    it('destroy during loading prevents spawning or presenting', async () => {
        const { room, floor, stage, say, onFound } = setup();
        const loaded = deferred<void>();
        stage.ensureLoaded.mockImplementation(() => loaded.promise);
        const found = room.update(floor.approachAt);
        room.destroy();
        loaded.resolve();
        await found;
        expect(stage.spawn).not.toHaveBeenCalled();
        expect(say).not.toHaveBeenCalled();
        expect(onFound).not.toHaveBeenCalled();
    });

    it('removes a child whose spawn completes after destruction', async () => {
        const { room, actor, stage, chain } = setup();
        const spawned = deferred<StageActor | null>();
        stage.spawn.mockImplementation(() => spawned.promise);
        const loading = room.start();
        await Promise.resolve();
        expect(stage.spawn).toHaveBeenCalledOnce();
        room.destroy();
        spawned.resolve(actor as unknown as StageActor);
        await loading;
        expect(stage.remove).toHaveBeenCalledExactlyOnceWith(actor);
        expect(chain).not.toHaveBeenCalled();
    });

    it('still presents the scene when the child atlas fails to load', async () => {
        const { room, floor, stage, chain, say, onFound } = setup();
        stage.spawn.mockResolvedValue(null);
        await room.update(floor.approachAt);
        expect(chain).not.toHaveBeenCalled();
        expect(say).toHaveBeenCalledOnce();
        expect(onFound).toHaveBeenCalledOnce();
    });

    it.each(['animations', 'spawn'] as const)(
        'bounds a stalled %s load, completes once as dialogue, and cleans up late arrival',
        async phase => {
            vi.useFakeTimers();
            const { room, floor, stage, say, onFound, actor, chain } = setup();
            const loaded = deferred<void>();
            const spawned = deferred<StageActor | null>();
            if (phase === 'animations') stage.ensureLoaded.mockImplementation(() => loaded.promise);
            else stage.spawn.mockImplementation(() => spawned.promise);
            const found = room.update(floor.approachAt);
            await vi.advanceTimersByTimeAsync(BALANCE.cutsceneBeatDeadlineMs - 1);
            expect(say).not.toHaveBeenCalled();
            expect(onFound).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            await found;
            expect(say).toHaveBeenCalledOnce();
            expect(onFound).toHaveBeenCalledOnce();
            await room.update(floor.approachAt);
            room.destroy();
            loaded.resolve();
            spawned.resolve(actor as unknown as StageActor);
            await vi.advanceTimersByTimeAsync(0);
            expect(chain).not.toHaveBeenCalled();
            expect(say).toHaveBeenCalledOnce();
            expect(onFound).toHaveBeenCalledOnce();
            if (phase === 'animations') expect(stage.spawn).not.toHaveBeenCalled();
            else expect(stage.remove).toHaveBeenCalledExactlyOnceWith(actor);
        },
    );

    it.each(['animations', 'spawn'] as const)('continues as dialogue after rejected %s loading', async phase => {
        const { room, floor, stage, say, onFound } = setup();
        if (phase === 'animations') stage.ensureLoaded.mockRejectedValue(new Error('atlas offline'));
        else stage.spawn.mockRejectedValue(new Error('sprite offline'));
        await room.update(floor.approachAt);
        await room.update(floor.approachAt);
        expect(say).toHaveBeenCalledOnce();
        expect(onFound).toHaveBeenCalledOnce();
        room.destroy();
    });

    it('propagates ending failures without triggering the scene again', async () => {
        const { room, floor, onFound, say } = setup();
        onFound.mockRejectedValue(new Error('ending failed'));
        await expect(room.update(floor.approachAt)).rejects.toThrow('ending failed');
        await room.update(floor.approachAt);
        expect(say).toHaveBeenCalledOnce();
        expect(onFound).toHaveBeenCalledOnce();
        room.destroy();
    });
});

describe('TutorialMemoryRoom — the memory room\'s soft graypatch', () => {
    /** The setup scene plus what the fallback wash draws through. */
    function washSetup() {
        const ctx = setup();
        const revealCue = vi.fn();
        ctx.deps.revealCue = revealCue;
        const rects: { alpha: number; destroyed: boolean }[] = [];
        const tweens: { value: number; onComplete?: () => void; targets: { value: number } }[] = [];
        Object.assign(ctx.deps.scene, {
            cameras: { main: { width: 320, height: 180 } },
            add: {
                rectangle: () => {
                    const rect = {
                        alpha: 1, destroyed: false,
                        setScrollFactor: () => rect, setDepth: () => rect,
                        setAlpha: (a: number) => ((rect.alpha = a), rect),
                        destroy: () => void (rect.destroyed = true),
                    };
                    rects.push(rect);
                    return rect;
                },
            },
            tweens: {
                ...(ctx.deps.scene as unknown as { tweens: object }).tweens,
                add: (cfg: (typeof tweens)[number]) => (tweens.push(cfg), { stop: vi.fn() }),
            },
        });
        const land = (i: number) => {
            const tw = tweens[i]!;
            tw.targets.value = tw.value;
            tw.onComplete?.();
        };
        return { ...ctx, rects, tweens, land, revealCue };
    }

    it('washes partway while the leader is inside, and gives it back outside, silently', () => {
        const { room, rects, tweens, land, revealCue } = washSetup();
        room.trackLeader(true);
        land(0);
        expect(room.roomWash?.amount).toBeGreaterThanOrEqual(0.5);
        expect(room.roomWash?.amount).toBeLessThanOrEqual(0.6);
        room.trackLeader(true); // no re-trigger while still inside
        expect(tweens).toHaveLength(1);
        room.trackLeader(false);
        land(1);
        expect(room.roomWash?.active).toBe(false);
        expect(rects[0]!.destroyed).toBe(true);
        // Walking out only steps the gray aside: nothing was healed
        expect(revealCue).not.toHaveBeenCalled();
        room.destroy();
    });

    it('heals over ~2s as the child agrees to go home, with the reveal cue, and stays healed', async () => {
        const { room, floor, say, tweens, land, revealCue } = washSetup();
        room.trackLeader(true);
        land(0);
        await room.start();
        await room.update(floor.approachAt);
        const lines = say.mock.calls[0]![0] as StoryLine[];
        const agree = lines.find(line => line.text === TUTORIAL_LINES.room.childHome)!;
        // Nothing heals until that line is on screen
        expect(tweens).toHaveLength(1);
        expect(revealCue).not.toHaveBeenCalled();
        agree.onShow?.();
        expect(tweens).toHaveLength(2);
        // The cue sounds as the color starts coming back, not when it lands
        expect(revealCue).toHaveBeenCalledOnce();
        expect((tweens[1] as unknown as { duration: number }).duration).toBe(2000);
        expect(tweens[1]!.value).toBe(0);
        land(1);
        await Promise.resolve();
        expect(room.roomWash).toBeUndefined();
        room.trackLeader(false);
        room.trackLeader(true); // healed for good: no new wash
        expect(room.roomWash).toBeUndefined();
        expect(revealCue).toHaveBeenCalledOnce();
        room.destroy();
    });

    it('destroy takes the wash down', () => {
        const { room, rects } = washSetup();
        room.trackLeader(true);
        room.destroy();
        expect(rects[0]!.destroyed).toBe(true);
        expect(room.roomWash).toBeUndefined();
    });
});
