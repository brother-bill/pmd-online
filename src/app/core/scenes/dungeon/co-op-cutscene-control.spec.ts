import { describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import { StoryScript } from '../../../shared/lib/story/story-script';
import type { BossCutsceneContext, BossEncounterContext } from './boss-cutscene';
import { getDungeonById } from '../../../shared/config/dungeon-registry';

const proto = DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
function invoke<T>(scene: object, method: string, ...args: unknown[]): T {
    return proto[method].call(scene, ...args) as T;
}
function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    return { promise, resolve };
}

function harness(dungeonId = 'tiny-woods') {
    const definition = getDungeonById(dungeonId)!;
    const listeners = new Map<string, Set<() => void>>();
    const events = {
        on: (event: string, fn: () => void) => {
            if (!listeners.has(event)) listeners.set(event, new Set());
            listeners.get(event)!.add(fn);
        },
        once: (event: string, fn: () => void) => events.on(event, fn),
        off: (event: string, fn: () => void) => listeners.get(event)?.delete(fn),
        emit: (event: string) => { for (const fn of [...listeners.get(event) ?? []]) fn(); },
    };
    const liveActors = new Set<object>();
    const peers: { inCutscene: number }[] = [];
    const ready = deferred();
    const status = { inCutscene: 0 };
    const player = {
        turnLocked: false,
        currentGridPosition: { x: 9, y: 12 },
        sprite: { x: 9, y: 12 },
        face: vi.fn(),
        cinematicWalkTo: vi.fn((x: number, y: number) => {
            player.currentGridPosition = { x, y };
            return Promise.resolve();
        }),
    };
    const speaker = { rosterId: 'hero', dexNo: 1, name: 'Bulbasaur', species: 'Bulbasaur' };
    const ctx = {
        director: new Proxy({}, { get: () => vi.fn(() => Promise.resolve()) }),
        music: new Proxy({}, { get: () => vi.fn(() => Promise.resolve()) }),
        sfx: { play: vi.fn() },
        player,
        playerDexNo: 1,
        boss: definition.boss,
        dungeonId,
        script: new StoryScript({ instant: (key: string) => key }, { hero: speaker, partner: speaker }),
        say: vi.fn(async () => ({})),
        spawnLoneBoss: vi.fn(async () => {
            const actor = { sprite: {}, driver: { setIdle: vi.fn() }, destroy: () => liveActors.delete(actor) };
            liveActors.add(actor);
            return actor;
        }),
        walkAlliesTo: vi.fn(async () => undefined),
        bossTile: { x: 9, y: 4 },
        walkInTarget: { x: 9, y: 8 },
        scene: {},
        setGraypatch: vi.fn(),
        healGraypatch: vi.fn(async () => undefined),
    } as unknown as BossEncounterContext;
    const bosses = Array.from({ length: definition.boss.count ?? 1 }, (_, i) => ({ id: `boss-${i}` }));
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        _cutsceneActive: false,
        bossIntroDone: false,
        bossVisit: Promise.resolve('first'),
        run: { isRaid: () => false, isPit: () => false },
        bossArena: {},
        bossStandIns: [],
        enemies: [] as { id: string }[],
        player,
        events,
        session: {
            isActive: () => peers.length > 0,
            peersOnFloor: () => peers,
            updateLocalStatus: (next: { inCutscene: number }) => {
                status.inCutscene = next.inCutscene;
                if (!next.inCutscene) ready.resolve();
            },
        },
        dungeonTurnStore: { floorNumber: () => 3, setCutsceneActive: vi.fn() },
        turnEngine: { setEnemies: vi.fn() },
        buildBossCutsceneCtx: async () => ctx,
        preloadCutscenePortraits: vi.fn(),
        refreshLeaderSwitchLock: vi.fn(),
        resyncPlayerGrid: vi.fn(),
        settleBossFormation: vi.fn(),
        spawnBosses: vi.fn(async () => bosses),
        seedFloorSyncEnemies: vi.fn(),
        armBossScript: vi.fn(),
        cutsceneStage: { destroyAll: () => liveActors.clear() },
        // The boss scene's camera (boss-scene-camera.ts has its own spec).
        openBossScene: vi.fn(),
        closeBossScene: vi.fn(async () => undefined),
    });
    return { scene, ctx, peers, player, status, ready, events, liveActors, bosses };
}

describe('local boss cutscenes', () => {
    it.each(['tiny-woods', 'western-cave', 'surrounded-sea'])('%s removes presentation actors before the defined combat spawn', async id => {
        const h = harness(id);
        await invoke<Promise<void>>(h.scene, 'runBossIntroCinematic', []);
        expect(h.liveActors.size).toBe(0);
        expect(h.scene.turnEngine.setEnemies).toHaveBeenCalledWith(h.bosses);
        expect(h.scene.enemies).toHaveLength(h.bosses.length);
        expect(h.scene.enemies.length + h.liveActors.size).toBe(h.bosses.length);
        expect(h.player.cinematicWalkTo).toHaveBeenCalledWith(9, 8, 72);
    });

    it('lets the early reader finish every line while the later reader stays in place, then releases combat', async () => {
        const early = harness();
        const late = harness();
        early.peers.push(late.status);
        late.peers.push(early.status);
        const reading = deferred();
        vi.mocked(late.ctx.say).mockImplementationOnce(async () => { await reading.promise; return {}; });
        const later = invoke<Promise<void>>(late.scene, 'runBossIntroCinematic', []);
        const earlier = invoke<Promise<void>>(early.scene, 'runBossIntroCinematic', []);
        let enteredFight = false;
        void earlier.then(() => { enteredFight = true; });
        await early.ready.promise;
        expect(early.ctx.say).toHaveBeenCalledTimes(5);
        expect(late.ctx.say).toHaveBeenCalledTimes(1);
        expect(late.player.currentGridPosition).toEqual({ x: 9, y: 8 });
        expect(early.liveActors.size).toBe(0);
        expect(early.player.turnLocked).toBe(true);
        expect(enteredFight).toBe(false);
        reading.resolve();
        await later;
        early.events.emit('update');
        await earlier;
        expect(enteredFight).toBe(true);
        expect(late.player.currentGridPosition).toEqual({ x: 9, y: 8 });
        for (const h of [early, late]) expect(h.scene.enemies.length + h.liveActors.size).toBe(h.bosses.length);
    });

    it('awaits a slow stand-in load before the script can finish and cleans it with the boss', async () => {
        const h = harness();
        const loading = deferred();
        const started = deferred();
        vi.mocked(h.ctx.walkAlliesTo).mockImplementationOnce(async () => {
            started.resolve();
            await loading.promise;
            h.liveActors.add({});
        });
        const run = invoke<Promise<void>>(h.scene, 'runBossIntroCinematic', []);
        await started.promise;
        expect(h.ctx.say).not.toHaveBeenCalled();
        loading.resolve();
        await run;
        expect(h.liveActors.size).toBe(0);
        expect(h.scene.enemies).toHaveLength(h.bosses.length);
    });

    it('cleans actors and presence when a dialogue fails', async () => {
        const h = harness();
        vi.mocked(h.ctx.say).mockRejectedValueOnce(new Error('dialog closed'));
        await expect(invoke<Promise<void>>(h.scene, 'runBossIntroCinematic', [])).rejects.toThrow('dialog closed');
        expect(h.liveActors.size).toBe(0);
        expect(h.status.inCutscene).toBe(0);
        // …and cuts the camera home rather than leaving it framed.
        expect(h.scene.closeBossScene).toHaveBeenCalledWith(true);
    });

    it('frames the walk-in for the whole scene and eases home once the bosses stand', async () => {
        const h = harness();
        h.peers.push({ inCutscene: 0 }, { inCutscene: 0 });
        await invoke<Promise<void>>(h.scene, 'runBossIntroCinematic', []);
        expect(h.scene.openBossScene).toHaveBeenCalledTimes(1);
        const [ctx, planned] = vi.mocked(h.scene.openBossScene).mock.calls[0] as [unknown, { x: number; y: number }[]];
        expect(ctx).toBe(h.ctx);
        // The walk-in target, then one flank per teammate it stages.
        expect(planned).toEqual([{ x: 9, y: 8 }, { x: 8, y: 9 }, { x: 10, y: 9 }]);
        expect(h.scene.closeBossScene).toHaveBeenCalledWith();
        const opened = vi.mocked(h.scene.openBossScene).mock.invocationCallOrder[0];
        const spawned = vi.mocked(h.scene.spawnBosses).mock.invocationCallOrder[0];
        const homed = vi.mocked(h.scene.closeBossScene).mock.invocationCallOrder[0];
        expect(opened).toBeLessThan(spawned);
        expect(spawned).toBeLessThan(homed);
    });

    it('does not publish scripted movement, auto-pass, reconcile, roll back or swap a reader', () => {
        const scene = { _cutsceneActive: true, selfDriftStrikes: 14 };
        Object.setPrototypeOf(scene, DungeonScene.prototype);
        // No networking/grid dependencies: none may be reached while reading.
        invoke(scene, 'syncFloorProtocol', { x: 9, y: 8 });
        invoke(scene, 'reconcileSelfPosition');
        expect(invoke(scene, 'rollbackPlayerTo', { x: 1, y: 1 })).toBe(false);
        invoke(scene, 'displacePlayerTo', { x: 1, y: 1 });
        expect(scene.selfDriftStrikes).toBe(0);
    });

    it('releases the waiting reader on disconnect or scene shutdown', async () => {
        for (const event of ['update', 'shutdown']) {
            const h = harness();
            h.peers.push({ inCutscene: 1 });
            const waiting = invoke<Promise<void>>(h.scene, 'waitForBossReaders');
            if (event === 'update') h.peers.length = 0;
            h.events.emit(event);
            await waiting;
        }
    });

    it('frames the guardian above the local hero, regardless of multiplayer combat rank', async () => {
        const h = harness();
        Object.assign(h.scene, {
            run: { dungeon: () => ({ id: 'tiny-woods', boss: h.ctx.boss }) },
            bossArena: { playerSpawn: { x: 9, y: 12 }, bossSpawns: [{ x: 9, y: 4 }] },
            leaderEntry: { dexNo: 1 },
            buildDungeonStoryScript: async () => h.ctx.script,
            bossFormation: () => new Map([['self', { x: 15, y: 15 }]]),
        });
        const ctx = await invoke<Promise<BossCutsceneContext>>(h.scene, 'buildBossCutsceneCtx');
        expect(ctx.bossTile).toEqual({ x: 9, y: 4 });
        expect(ctx.walkInTarget).toEqual({ x: 9, y: 8 });
    });
});
