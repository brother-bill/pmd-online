import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import Phaser from 'phaser';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import type { BossEncounterContext } from './boss-cutscene';
import { StoryScript } from '../../story/lib/story-script';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { CutsceneDirector } from '../../../shared/lib/cutscene-stage/cutscene-director';
import { CutsceneCancelledError, SCENE_STATUS_SHUTDOWN } from '../../../shared/lib/cutscene-stage/cutscene-run';
import { CAMERA_FADE_EVENTS } from '../../../core/scenes/base/camera-fade-events';
import { sceneFloorSync } from '../../../../testing/scene-floor-sync.fake';
import { PartyVoteCancelledError } from '../../multiplayer/services/party-vote.service';

/**
 * The boss intro cut short by its scene shutting down (Sentry, 2026-11-29):
 * PMD-ONLINE-W "Cannot read properties of undefined (reading 'fadeEffect')"
 * and PMD-ONLINE-V "(reading 'once')" at fadeToWhite <
 * runBossIntroCinematic < initTurnSystem < enterBossFloor, and PMD-ONLINE-S
 * "Cannot read properties of null (reading 'sourceSize')" at displayHeight <
 * emote < exclaim, the reveal's "!" over the guardian (R11) once its texture
 * frame had gone.
 *
 * Played through the real `runBossIntroCinematic`, the real guardian
 * template (Tiny Woods' first visit) and a real `CutsceneDirector`, on a
 * stand-in dungeon whose engine (camera, clock, tweens) behaves as Phaser's
 * does, shutdown included: the status goes to SHUTDOWN, the camera manager
 * drops `main`, then the event. The harness follows
 * `co-op-cutscene-control.spec.ts`; the director's own paths are
 * `cutscene-run.spec.ts`.
 */

function invokeBoss<T>(boss: object, method: string, ...args: unknown[]): T {
    return (Object.getPrototypeOf(boss) as Record<string, (...a: unknown[]) => unknown>)[method].call(boss, ...args) as T;
}

function emitter() {
    const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
    const api = {
        on: (event: string, fn: (...args: unknown[]) => void) => {
            if (!handlers.has(event)) handlers.set(event, new Set());
            handlers.get(event)!.add(fn);
            return api;
        },
        once: (event: string, fn: (...args: unknown[]) => void) => {
            const once = (...args: unknown[]) => { api.off(event, once); fn(...args); };
            (once as { fn?: unknown }).fn = fn;
            return api.on(event, once);
        },
        off: (event: string, fn: (...args: unknown[]) => void) => {
            for (const h of [...(handlers.get(event) ?? [])]) {
                if (h === fn || (h as { fn?: unknown }).fn === fn) handlers.get(event)!.delete(h);
            }
            return api;
        },
        emit: (event: string, ...args: unknown[]) => {
            for (const fn of [...(handlers.get(event) ?? [])]) fn(...args);
        },
    };
    return api;
}

interface Options {
    /** Shut the scene down while the line with this key is open. */
    shutDownOnLine?: string;
    /** Shut the scene down instead of finishing the Nth whiteout (1-based). */
    shutDownOnWhiteout?: number;
    /** The lone guardian's texture is evicted before its reveal. */
    evictGuardian?: boolean;
}

function harness(options: Options = {}) {
    const definition = getDungeonById('tiny-woods')!;
    const events = emitter();
    const sys = { settings: { status: 5 } };
    const status = { inCutscene: 0 };
    const errors: unknown[] = [];
    let whiteouts = 0;
    const camera = {
        ...emitter(),
        flashEffect: { alpha: 1, progress: 0, isRunning: false },
        fadeEffect: { alpha: 0, progress: 0, isRunning: false, direction: true },
        worldView: { x: 0, y: 0, width: 320, height: 180, right: 320, centerX: 160 },
        flash: vi.fn(),
        fadeOut: vi.fn(() => {
            whiteouts++;
            if (whiteouts === options.shutDownOnWhiteout) {
                // FADE_OUT_COMPLETE never comes: the scene goes mid-fade.
                queueMicrotask(shutdown);
                return;
            }
            camera.emit(CAMERA_FADE_EVENTS.outComplete);
        }),
        fadeIn: vi.fn(() => camera.emit(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE)),
    };
    Object.assign(camera, { scene: { events } });
    const cameras: { main?: typeof camera } = { main: camera };
    const player = {
        destroy: vi.fn(),
        turnLocked: false,
        currentGridPosition: { x: 9, y: 12 },
        sprite: { x: 9, y: 12, displayHeight: 32 },
        face: vi.fn(),
        cinematicWalkTo: vi.fn(async (x: number, y: number) => { player.currentGridPosition = { x, y }; }),
    };
    const guardian = {
        x: 9, y: 4, scene: {}, isDestroyed: false, frame: { data: { sourceSize: { h: 40 } } as unknown },
        get displayHeight(): number {
            const data = guardian.frame.data as { sourceSize: { h: number } } | null;
            if (!data) throw new TypeError("Cannot read properties of null (reading 'sourceSize')");
            return data.sourceSize.h;
        },
    };
    const spoken: string[] = [];
    const speaker = { rosterId: 'hero', dexNo: 1, name: 'Bulbasaur', species: 'Bulbasaur' };
    const music = { play: vi.fn(), stop: vi.fn(async () => undefined), crossfadeTo: vi.fn(), preload: vi.fn() };
    const bosses = [{ id: 'boss-0' }];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        scene: { isActive: () => sys.settings.status < SCENE_STATUS_SHUTDOWN },
        sys,
        events,
        cameras,
        // Timers fire at once; the party-scene watch is a loop nobody here needs to tick.
        time: { delayedCall: (_ms: number, fn: () => void) => void fn(), addEvent: () => ({ remove: () => undefined }), now: 0 },
        tweens: { add: (config: { onComplete?: () => void }) => void config.onComplete?.() },
        add: {
            text: () => {
                const glyph = {
                    setText: () => glyph, setOrigin: () => glyph, setScale: () => glyph, setDepth: () => glyph,
                    once: () => undefined, destroy: () => undefined,
                };
                return glyph;
            },
            rectangle: () => ({ setDepth() { return this; }, destroy: () => undefined }),
        },
        dungeonActionService: { setInputGate: vi.fn(), setStairsOffer: vi.fn() },
        _cutsceneActive: false,
        bossIntroDone: false,
        run: {
            dungeon: () => definition, dl: () => 3, runSeed: () => 42, runInstanceId: () => 'run', partyVotesEnabled: () => true,
            setPartyVotesEnabled: vi.fn(), isRaid: () => false, isPit: () => false,
        },
        bossArena: {},
        enemies: [] as { id: string }[],
        player,
        session: {
            isActive: () => false,
            supportsPartyVotes: () => true,
            peersOnFloor: () => [],
            updateLocalStatus: (next: { inCutscene: number }) => { status.inCutscene = next.inCutscene; },
        },
        dungeonTurnStore: { floorNumber: () => 6, setCutsceneActive: vi.fn() },
        turnEngine: { setEnemies: vi.fn(), stop: vi.fn() },
        preloadCutscenePortraits: vi.fn(),
        refreshLeaderSwitchLock: vi.fn(),
        resyncPlayerGrid: vi.fn(),
        seedFloorSyncEnemies: vi.fn(),
        cutsceneStage: { destroyAll: vi.fn() },
        floorSync: sceneFloorSync(),
    });
    const director = new CutsceneDirector(scene as unknown as Phaser.Scene, {
        onExclaim: vi.fn(),
    });
    const ctx = {
        director,
        music,
        sfx: { play: vi.fn() },
        player,
        playerDexNo: 1,
        firstVisit: true,
        boss: definition.boss,
        dungeonId: 'tiny-woods',
        script: new StoryScript({ instant: (key: string) => key }, { hero: speaker, partner: speaker }),
        say: vi.fn(async (lines: { text: string }[]) => {
            spoken.push(...lines.map(line => line.text));
            if (options.shutDownOnLine && lines.some(line => line.text.includes(options.shutDownOnLine!))) shutdown();
            return {};
        }),
        spawnLoneBoss: vi.fn(async () => {
            if (options.evictGuardian) guardian.frame.data = null;
            return { sprite: guardian, driver: { setIdle: vi.fn() }, destroy: vi.fn() };
        }),
        walkAlliesTo: vi.fn(async () => undefined),
        bossTile: { x: 9, y: 4 },
        walkInTarget: { x: 9, y: 8 },
        scene,
        setGraypatch: vi.fn(),
        healGraypatch: vi.fn(async () => undefined),
    } as unknown as BossEncounterContext;
    const boss = Object.assign((scene as unknown as { bossFloor: BossFloor }).bossFloor as object, {
        bossVisit: Promise.resolve('first'),
        bossStandIns: [],
        buildBossCutsceneCtx: async () => ctx,
        settleBossFormation: vi.fn(),
        spawnBosses: vi.fn(async () => bosses),
        armBossScript: vi.fn(),
        openBossScene: vi.fn(),
        closeBossScene: vi.fn(async () => undefined),
    });
    /** Phaser's `Systems.shutdown`, as the intro sees it. */
    function shutdown(): void {
        sys.settings.status = SCENE_STATUS_SHUTDOWN;
        delete cameras.main;
        events.emit('shutdown');
    }
    const intro = async () => {
        try {
            await invokeBoss<Promise<void>>(boss, 'runBossIntroCinematic', []);
        } catch (error) {
            errors.push(error);
        }
    };
    return { scene, boss, ctx, director, camera, music, status, spoken, errors, intro, shutdown, bosses };
}

describe('the boss intro on a scene that shuts down under it', () => {
    it('PMD-ONLINE-W: the stripes and whiteout asked after the shutdown touch no camera, and the intro ends cleanly', async () => {
        const h = harness({ shutDownOnLine: 'snap.7' });
        await h.intro();

        expect(h.errors).toEqual([]);
        expect(h.director.cancelled).toBe(true);
        // The first whiteout (the guardian's arrival) ran on the live scene; nothing after the shutdown did.
        expect(h.camera.fadeOut).toHaveBeenCalledTimes(1);
        // No fight is built on the dead floor, and no fight theme is started over the next scene.
        expect(h.boss.spawnBosses).not.toHaveBeenCalled();
        expect((h.scene as { turnEngine: { setEnemies: unknown } }).turnEngine.setEnemies).not.toHaveBeenCalled();
        expect(h.camera.fadeIn).toHaveBeenCalledTimes(1);
    });

    it('PMD-ONLINE-V: the whiteout in flight when the scene goes settles, though FADE_OUT_COMPLETE never comes', async () => {
        // The second whiteout is the one after the stripe wipe, the last step of the intro.
        const h = harness({ shutDownOnWhiteout: 2 });
        await h.intro();

        expect(h.errors).toEqual([]);
        expect(h.camera.fadeOut).toHaveBeenCalledTimes(2);
        expect(h.boss.spawnBosses).not.toHaveBeenCalled();
    });

    it("a line open when the scene goes is the last: the real context's say ends the script there", async () => {
        const h = harness();
        let read!: () => void;
        const storySay = { say: vi.fn(() => new Promise<object>(resolve => { read = () => resolve({}); })), close: vi.fn() };
        Object.assign(h.scene, {
            storySay,
            bossArena: { playerSpawn: { x: 9, y: 12 }, bossSpawns: [{ x: 9, y: 4 }] },
            battleSfx: { play: vi.fn() },
            musicService: h.music,
            currentPokemonId: '1',
            progress: {},
            buildDungeonStoryScript: async () => h.ctx.script,
        });
        // The context the intro really gets, not the harness's: its say is the guard under test.
        const ctx = await invokeBoss<Promise<BossEncounterContext>>(h.boss, 'buildBossCutsceneCtx');
        const intro = ctx.say([{ text: 'intro.1' }]);
        await vi.waitFor(() => expect(storySay.say).toHaveBeenCalledOnce());
        h.shutdown();
        // The box closes with the scene (`DungeonScene.onShutdown`), and the line comes back answered.
        read();
        await expect(intro).rejects.toBeInstanceOf(CutsceneCancelledError);
        // So the template's next step, the fight theme and the "snap" lines, never runs; one asked anyway is refused unshown.
        await expect(ctx.say([{ text: 'snap.1' }])).rejects.toBeInstanceOf(CutsceneCancelledError);
        expect(storySay.say).toHaveBeenCalledOnce();
    });

    it('a visit lost while the scene lives (a new run) is still the vote\'s cancellation, as before', async () => {
        const h = harness();
        let runId = 'run';
        const storySay = { say: vi.fn(async () => ({})), close: vi.fn() };
        Object.assign(h.scene, {
            storySay,
            bossArena: { playerSpawn: { x: 9, y: 12 }, bossSpawns: [{ x: 9, y: 4 }] },
            battleSfx: { play: vi.fn() },
            musicService: h.music,
            currentPokemonId: '1',
            progress: {},
            buildDungeonStoryScript: async () => h.ctx.script,
        });
        Object.assign((h.scene as { run: object }).run, { runInstanceId: () => runId });
        const ctx = await invokeBoss<Promise<BossEncounterContext>>(h.boss, 'buildBossCutsceneCtx');
        runId = 'another-run';
        await expect(ctx.say([{ text: 'intro.1' }])).rejects.toBeInstanceOf(PartyVoteCancelledError);
    });

    it('a party vote cancelled because the visit was lost ends the intro quietly (Sentry 2026-12-02)', async () => {
        const h = harness();
        vi.mocked(h.ctx.say).mockImplementationOnce(async () => {
            // A new run while the question was open: the vote's cancellation, not a crash.
            Object.assign((h.scene as { run: object }).run, { runInstanceId: () => 'another-run' });
            throw new PartyVoteCancelledError();
        });
        await h.intro();
        expect(h.errors).toEqual([]);
        expect(h.boss.spawnBosses).not.toHaveBeenCalled();
    });

    it('a party vote cancelled on a visit that is still live is still a fault', async () => {
        const h = harness();
        vi.mocked(h.ctx.say).mockRejectedValueOnce(new PartyVoteCancelledError());
        await h.intro();
        expect(h.errors).toHaveLength(1);
        expect(h.errors[0]).toBeInstanceOf(PartyVoteCancelledError);
    });

    it('a cancellation is not swallowed when the scene is live: a real fault in the script still rejects', async () => {
        const h = harness();
        vi.mocked(h.ctx.say).mockRejectedValueOnce(new TypeError('a real bug'));
        await h.intro();
        expect(h.errors).toHaveLength(1);
        expect(h.errors[0]).toBeInstanceOf(TypeError);
        expect(h.errors[0]).not.toBeInstanceOf(CutsceneCancelledError);
    });
});

describe("PMD-ONLINE-S: the reveal's \"!\" over a guardian whose texture frame is gone", () => {
    it('is skipped on a live scene: no throw, and the fight still starts', async () => {
        const h = harness({ evictGuardian: true });
        await h.intro();

        expect(h.errors).toEqual([]);
        expect(h.boss.spawnBosses).toHaveBeenCalledOnce();
        expect((h.scene as { turnEngine: { setEnemies: unknown } }).turnEngine.setEnemies).toHaveBeenCalledWith(h.bosses);
        // The fight is on: the screen is back and the party's "in a scene" bit is down.
        expect(h.camera.fadeIn).toHaveBeenCalledTimes(2);
        expect(h.status.inCutscene).toBe(0);
    });

    it('the same intro with the texture in place plays the "!" over the guardian', async () => {
        const h = harness();
        const exclaim = vi.spyOn(h.director, 'exclaim');
        await h.intro();
        expect(h.errors).toEqual([]);
        expect(exclaim).toHaveBeenCalledWith(expect.objectContaining({ x: 9, y: 4 }));
        expect(h.boss.spawnBosses).toHaveBeenCalledOnce();
    });
});
