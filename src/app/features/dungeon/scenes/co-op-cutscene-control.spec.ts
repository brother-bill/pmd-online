import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { createEnvironmentInjector, EnvironmentInjector, runInInjectionContext } from '@angular/core';
import { DungeonScene } from './dungeon.scene';
import type { BossFloor } from './boss-floor';
import { StoryScript } from '../../story/lib/story-script';
import type { BossEncounterContext } from './boss-cutscene';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { bossEncounter, GUARDIAN_TEMPLATE_SHORT } from '../config/boss-encounters.config';
import { PartyVoteService, PartyVoteCancelledError, PartyVoteUnsupportedError } from '../../multiplayer/services/party-vote.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { PartyVoteMessage } from '../../multiplayer/lib/party-vote';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { sceneFloorSync } from '../../../../testing/scene-floor-sync.fake';

const proto = DungeonScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
function invoke<T>(scene: object, method: string, ...args: unknown[]): T {
    return proto[method].call(scene, ...args) as T;
}
/** The stand-in's boss floor: a real `BossFloor` over the stand-in's own fields. */
const bossFloorOf = (scene: object) => (scene as unknown as { bossFloor: BossFloor }).bossFloor as object;
/** A `BossFloor` method, called past any stub the spec put on the instance. */
function invokeBoss<T>(boss: object, method: string, ...args: unknown[]): T {
    return (Object.getPrototypeOf(boss) as Record<string, (...a: unknown[]) => unknown>)[method].call(boss, ...args) as T;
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
        destroy: vi.fn(),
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
        firstVisit: true,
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
        scene: { isActive: () => true },
        dungeonActionService: { setInputGate: vi.fn(), setStairsOffer: vi.fn() },
        fishingSpot: { setHere: vi.fn() },
        _cutsceneActive: false,
        bossIntroDone: false,
        run: { dungeon: () => definition, dl: () => 3, runSeed: () => 42, runInstanceId: () => 'shared-run', partyVotesEnabled: () => true, setPartyVotesEnabled: vi.fn(), isRaid: () => false, isPit: () => false },
        bossArena: {},
        enemies: [] as { id: string }[],
        player,
        events,
        session: {
            isActive: () => peers.length > 0,
            supportsPartyVotes: () => true,
            peersOnFloor: () => peers,
            updateLocalStatus: (next: { inCutscene: number }) => {
                status.inCutscene = next.inCutscene;
                if (!next.inCutscene) ready.resolve();
            },
        },
        dungeonTurnStore: { floorNumber: () => 3, setCutsceneActive: vi.fn() },
        turnEngine: { setEnemies: vi.fn(), stop: vi.fn() },
        preloadCutscenePortraits: vi.fn(),
        refreshLeaderSwitchLock: vi.fn(),
        resyncPlayerGrid: vi.fn(),
        seedFloorSyncEnemies: vi.fn(),
        cutsceneStage: { destroyAll: () => liveActors.clear() },
        floorSync: sceneFloorSync(),
        // A story row (Western Cave's since Mewtwo's pay-off, #6489) asks
        // whether its beat has played before choosing a scene.
        storyState: { hasBeat: vi.fn(async () => false), getChoice: vi.fn(async () => null), setChoice: vi.fn() },
        saveService: { getStoryFlag: vi.fn(async () => false), setStoryFlag: vi.fn(async () => undefined) },
    });
    const boss = Object.assign(bossFloorOf(scene), {
        bossVisit: Promise.resolve('first'),
        bossStandIns: [],
        buildBossCutsceneCtx: async () => ctx,
        settleBossFormation: vi.fn(),
        spawnBosses: vi.fn(async () => bosses),
        armBossScript: vi.fn(),
        // The boss scene's camera (boss-scene-camera.ts has its own spec).
        openBossScene: vi.fn(),
        closeBossScene: vi.fn(async () => undefined),
    });
    return { scene, boss, ctx, peers, player, status, ready, events, liveActors, bosses };
}

describe('local boss cutscenes', () => {
    it.each(['tiny-woods', 'western-cave', 'surrounded-sea'])('%s removes presentation actors before the defined combat spawn', async id => {
        const h = harness(id);
        await invokeBoss<Promise<void>>(h.boss, 'runBossIntroCinematic', []);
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
        const later = invokeBoss<Promise<void>>(late.boss, 'runBossIntroCinematic', []);
        const earlier = invokeBoss<Promise<void>>(early.boss, 'runBossIntroCinematic', []);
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
        const run = invokeBoss<Promise<void>>(h.boss, 'runBossIntroCinematic', []);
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
        await expect(invokeBoss<Promise<void>>(h.boss, 'runBossIntroCinematic', [])).rejects.toThrow('dialog closed');
        expect(h.liveActors.size).toBe(0);
        expect(h.status.inCutscene).toBe(0);
        // …and cuts the camera home rather than leaving it framed.
        expect(h.boss.closeBossScene).toHaveBeenCalledWith(true);
    });

    it('frames the walk-in for the whole scene and eases home once the bosses stand', async () => {
        const h = harness();
        h.peers.push({ inCutscene: 0 }, { inCutscene: 0 });
        await invokeBoss<Promise<void>>(h.boss, 'runBossIntroCinematic', []);
        expect(h.boss.openBossScene).toHaveBeenCalledTimes(1);
        const [ctx, planned] = vi.mocked(h.boss.openBossScene).mock.calls[0] as [unknown, { x: number; y: number }[]];
        expect(ctx).toBe(h.ctx);
        // The walk-in target, then one flank per teammate it stages.
        expect(planned).toEqual([{ x: 9, y: 8 }, { x: 8, y: 9 }, { x: 10, y: 9 }]);
        expect(h.boss.closeBossScene).toHaveBeenCalledWith();
        const opened = vi.mocked(h.boss.openBossScene).mock.invocationCallOrder[0];
        const spawned = vi.mocked(h.boss.spawnBosses).mock.invocationCallOrder[0];
        const homed = vi.mocked(h.boss.closeBossScene).mock.invocationCallOrder[0];
        expect(opened).toBeLessThan(spawned);
        expect(spawned).toBeLessThan(homed);
    });

    it.each(['fight', 'pass'] as const)('two clients follow the host %s result and release an AFK open choice', async outcome => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({});
        const clients = [harness(), harness()];
        const injectors: EnvironmentInjector[] = [];
        const sessions = clients.map((h, index) => Object.assign(h.scene.session, {
            selfId: `peer-${index}`,
            isActive: () => true,
            onVoteMessage: undefined as ((message: PartyVoteMessage, from: string) => void) | undefined,
            onVotePeerLeave: undefined as ((peerId: string) => void) | undefined,
            sendVote: vi.fn((message: PartyVoteMessage) => {
                for (const other of sessions) {
                    if (other.selfId !== `peer-${index}`) other.onVoteMessage?.(message, `peer-${index}`);
                }
            }),
        }));
        const intro = vi.spyOn(bossEncounter('tiny-woods').first, 'intro');
        try {
            for (const [index, h] of clients.entries()) {
                const injector = createEnvironmentInjector([
                    { provide: PartySessionService, useValue: sessions[index] },
                ], TestBed.inject(EnvironmentInjector));
                injectors.push(injector);
                const partyVote = runInInjectionContext(injector, () => new PartyVoteService());
                Object.assign(h.scene, {
                    partyVote,
                    floorSync: sceneFloorSync({
                        floorHostCandidates: vi.fn(() => ['peer-0', 'peer-1']),
                        currentHostId: () => 'peer-0',
                    }),
                    buildDungeonStoryScript: async () => h.ctx.script,
                    saveService: { setStoryFlag: vi.fn(async () => undefined) },
                    storySay: { say: vi.fn(async (lines: StoryLine[]) => {
                        const party = lines[0].choice!.party!;
                        // The second reader remains AFK. The dialog closes on the
                        // result promise even when its local ballot never resolves.
                        if (index === 0) party.choose(outcome);
                        await party.result;
                        return {};
                    }) },
                });
                Object.assign(h.scene.dungeonTurnStore, { addMessage: vi.fn(), setEndReason: vi.fn() });
                Object.assign(h.boss, { recordBossStoryBeat: vi.fn(async () => undefined) });
            }
            intro.mockImplementation(async ctx => {
                const h = clients.find(client => client.ctx === ctx)!;
                const choice = await invokeBoss<Promise<string>>(h.boss, 'bossPartyChoice', {
                    step: 'greeting', promptKey: 'story.test.prompt', optionKeys: ['fight', 'pass'], tieBreak: 'fight',
                });
                if (choice === 'pass') await invokeBoss(h.boss, 'passBossWithoutFight');
            });
            const runs = clients.map(h => invokeBoss<Promise<void>>(h.boss, 'runBossIntroCinematic', []));
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs);
            await Promise.all(runs);
            for (const h of clients) {
                const scene = h.scene as typeof h.scene & {
                    storySay: { say: ReturnType<typeof vi.fn> };
                };
                const boss = h.boss as typeof h.boss & {
                    bossEncounterState: { step: string; openChoice: boolean; outcome: string };
                };
                expect(boss.bossEncounterState).toMatchObject({ step: 'greeting', openChoice: false, outcome });
                const lines = scene.storySay.say.mock.calls[0][0] as StoryLine[];
                expect(lines[0].choice!.id).toBe('boss:shared-run:tiny-woods:greeting');
                expect(await lines[0].choice!.party!.result).toBe(outcome);
                expect(boss.spawnBosses).toHaveBeenCalledTimes(outcome === 'fight' ? 1 : 0);
                expect(scene.seedFloorSyncEnemies).toHaveBeenCalledTimes(outcome === 'fight' ? 1 : 0);
                expect((scene.dungeonTurnStore as typeof scene.dungeonTurnStore & { setEndReason: ReturnType<typeof vi.fn> }).setEndReason).toHaveBeenCalledTimes(outcome === 'pass' ? 1 : 0);
            }
        } finally {
            intro.mockRestore();
            for (const injector of injectors) injector.destroy();
            TestBed.resetTestingModule();
            vi.useRealTimers();
        }
    });

    // Player reports 2026-12-06/07: the question froze until a reload, and a
    // friend stayed in the cutscene so nobody could move. The floor host
    // never opened the vote here (it never got the scene), and one guest
    // never answers: the guests settle it by timeout and both leave the scene.
    it('releases every guest from the scene when the host never opens the vote and one voter never answers', async () => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({});
        const clients = [harness(), harness(), harness()];
        const injectors: EnvironmentInjector[] = [];
        const sessions = clients.map((h, index) => Object.assign(h.scene.session, {
            selfId: `peer-${index}`,
            isActive: () => true,
            onVoteMessage: undefined as ((message: PartyVoteMessage, from: string) => void) | undefined,
            onVotePeerLeave: undefined as ((peerId: string) => void) | undefined,
            sendVote: vi.fn((message: PartyVoteMessage) => {
                for (const other of sessions) {
                    if (other.selfId !== `peer-${index}`) other.onVoteMessage?.(message, `peer-${index}`);
                }
            }),
        }));
        const intro = vi.spyOn(bossEncounter('tiny-woods').first, 'intro');
        try {
            for (const [index, h] of clients.entries()) {
                const injector = createEnvironmentInjector([
                    { provide: PartySessionService, useValue: sessions[index] },
                ], TestBed.inject(EnvironmentInjector));
                injectors.push(injector);
                Object.assign(h.scene, {
                    partyVote: runInInjectionContext(injector, () => new PartyVoteService()),
                    floorSync: sceneFloorSync({
                        floorHostCandidates: vi.fn(() => ['peer-0', 'peer-1', 'peer-2']),
                        currentHostId: () => 'peer-0',
                    }),
                    buildDungeonStoryScript: async () => h.ctx.script,
                    storySay: { say: vi.fn(async (lines: StoryLine[]) => {
                        const party = lines[0].choice!.party!;
                        // peer-2 is AFK: it never picks.
                        if (index === 1) party.choose('fight');
                        await party.result;
                        return {};
                    }) },
                });
            }
            intro.mockImplementation(async ctx => {
                const h = clients.find(client => client.ctx === ctx)!;
                await invokeBoss<Promise<string>>(h.boss, 'bossPartyChoice', {
                    step: 'greeting', promptKey: 'story.test.prompt', optionKeys: ['fight', 'pass'], tieBreak: 'pass',
                });
            });
            const guests = clients.slice(1);
            let finished = 0;
            const runs = guests.map(h => invokeBoss<Promise<void>>(h.boss, 'runBossIntroCinematic', []).then(() => finished++));
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteTimeoutMs);
            // The host's verdict gets its grace first: nobody settles at the deadline itself.
            expect(finished).toBe(0);
            expect(guests.every(h => h.status.inCutscene === 1)).toBe(true);
            await vi.advanceTimersByTimeAsync(BALANCE.partyVoteHostGraceMs);
            await Promise.all(runs);
            for (const h of guests) {
                const boss = h.boss as typeof h.boss & { bossEncounterState: { openChoice: boolean; outcome: string } };
                expect(boss.bossEncounterState).toMatchObject({ openChoice: false, outcome: 'fight' });
                expect(h.status.inCutscene).toBe(0);
                expect((h.scene as unknown as { _cutsceneActive: boolean })._cutsceneActive).toBe(false);
                expect(h.boss.spawnBosses).toHaveBeenCalledTimes(1);
            }
        } finally {
            intro.mockRestore();
            for (const injector of injectors) injector.destroy();
            TestBed.resetTestingModule();
            vi.useRealTimers();
        }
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
            const waiting = invokeBoss<Promise<void>>(h.boss, 'waitForBossReaders');
            if (event === 'update') h.peers.length = 0;
            h.events.emit(event);
            await waiting;
        }
    });

    it('says nothing over our own lines: the readers hold shows, and counts, once our part of the scene is over', async () => {
        const h = harness();
        h.peers.push({ inCutscene: 1 });
        const show = vi.fn();
        Object.assign(h.scene, { sceneWait: { show, clear: vi.fn() } });
        // Our engine asked for its first turn while our own intro is up.
        Object.assign(h.boss, { scenePhase: 'intro' });
        const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
        try {
            const waiting = invokeBoss<Promise<void>>(h.boss, 'waitForBossReaders');
            now.mockReturnValue(1_000 + BALANCE.partySceneWait.readerHoldMs * 2);
            h.events.emit('update');
            expect(show, 'no "waiting for" over our own intro').not.toHaveBeenCalled();

            // Our fight is on and the teammate still reads: now we wait, and
            // the bound starts here, not when the engine first asked.
            Object.assign(h.boss, { scenePhase: 'battle' });
            h.events.emit('update');
            expect(show).toHaveBeenCalledWith(
                expect.anything(),
                expect.objectContaining({ messageKey: 'story.party.scene-wait.readers', canLeave: false }),
                expect.any(Function),
            );
            now.mockReturnValue(1_000 + BALANCE.partySceneWait.readerHoldMs * 3);
            h.events.emit('update');
            await waiting;
        } finally {
            now.mockRestore();
        }
    });

    it.each([false, true])('does not attach a late combat body to a replacement engine (classic fallback=%s)', async classic => {
        const h = harness();
        const loading = deferred();
        const body = { id: 'late-boss', destroy: vi.fn() };
        const oldGrid = { remove: vi.fn(), getAllAllies: () => [] };
        const oldEngine = h.scene.turnEngine;
        const nextEngine = { setEnemies: vi.fn() };
        const nextEnemies = [{ id: 'new-visit-boss' }];
        Object.assign(h.scene, { entityGrid: oldGrid });
        Object.assign(h.boss, {
            bossEncounterFor: async () => ({ script: { intro: async () => undefined } }),
            buildBossCutsceneCtx: async () => classic ? null : h.ctx,
        });
        h.boss.spawnBosses.mockImplementation(async () => { await loading.promise; return [body]; });
        const intro = invokeBoss<Promise<void>>(h.boss, 'runBossIntroCinematic', []);
        await vi.waitFor(() => expect(h.boss.spawnBosses).toHaveBeenCalledOnce());
        Object.assign(h.scene, { turnEngine: nextEngine, entityGrid: { remove: vi.fn() }, enemies: nextEnemies });
        loading.resolve();
        await intro;
        expect(body.destroy).toHaveBeenCalledOnce();
        expect(oldGrid.remove).toHaveBeenCalledWith(body);
        expect(nextEngine.setEnemies).not.toHaveBeenCalled();
        expect(oldEngine.setEnemies).not.toHaveBeenCalled();
        expect(h.scene.enemies).toBe(nextEnemies);
        expect(h.scene.seedFloorSyncEnemies).not.toHaveBeenCalled();
    });

    it('does not publish the old cutscene status or wait on new readers after a late combat fade', async () => {
        const h = harness();
        const fading = deferred();
        const fade = vi.fn(() => fading.promise);
        const readers = vi.fn(async () => undefined);
        Object.assign(h.ctx, { director: { fadeFromWhite: fade } });
        Object.assign(h.boss, {
            bossEncounterFor: async () => ({ script: { intro: async () => undefined } }),
            waitForBossReaders: readers,
        });
        const intro = invokeBoss<Promise<void>>(h.boss, 'runBossIntroCinematic', []);
        await vi.waitFor(() => expect(fade).toHaveBeenCalledOnce());
        Object.assign(h.scene, { turnEngine: { setEnemies: vi.fn() } });
        fading.resolve();
        await intro;
        expect(readers).not.toHaveBeenCalled();
        expect(h.status.inCutscene).toBe(1);
    });

    it('binds the real Mt. Blaze outro to the saved quarrel choice', async () => {
        const h = harness('mt-blaze');
        const storyState = { getChoice: vi.fn(async () => 'moltres'), setChoice: vi.fn() };
        Object.assign(h.scene, { storyState });
        Object.assign(h.ctx, { awardMoney: vi.fn() });
        const { script } = await invokeBoss<Promise<{ script: { outro(ctx: BossEncounterContext): Promise<void> } }>>(h.boss, 'bossEncounterFor', h.ctx);
        await script.outro(h.ctx);
        expect(storyState.getChoice).toHaveBeenCalledWith('mt-blaze-quarrel');
        expect(h.ctx.say).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ text: 'story.act1.moltres.outro.moltres' })]));
    });

    it('restarts the original guardian encounter when a legacy peer arrives during a party choice', async () => {
        const h = harness();
        h.peers.push({ inCutscene: 0 });
        Object.assign(h.scene, {
            storySay: { close: vi.fn() },
            run: { ...h.scene.run, setPartyVotesEnabled: vi.fn() },
        });
        const intro = vi.spyOn(bossEncounter('tiny-woods').first, 'intro').mockRejectedValue(new PartyVoteUnsupportedError());
        const fallback = vi.spyOn(GUARDIAN_TEMPLATE_SHORT, 'intro').mockResolvedValue();
        try {
            await invokeBoss(h.boss, 'runBossIntroCinematic', []);
            expect(fallback).toHaveBeenCalledWith(h.ctx);
            expect(h.scene.run.setPartyVotesEnabled).toHaveBeenCalledWith(false);
            expect(h.scene.turnEngine.setEnemies).toHaveBeenCalledWith(h.bosses);
            expect((h.boss as unknown as { bossPassedWithoutFight: boolean }).bossPassedWithoutFight).toBe(false);
        } finally { intro.mockRestore(); fallback.mockRestore(); }
    });

    it('frames the guardian above the local hero, regardless of multiplayer combat rank', async () => {
        const h = harness();
        Object.assign(h.scene, {
            run: { dungeon: () => ({ id: 'tiny-woods', boss: h.ctx.boss }), runInstanceId: () => 'shared-run', partyVotesEnabled: () => true, runSeed: () => 42, dl: () => 3 },
            progress: { whenLoaded: vi.fn(), isCleared: vi.fn() },
            bossArena: { playerSpawn: { x: 9, y: 12 }, bossSpawns: [{ x: 9, y: 4 }] },
            leaderEntry: { dexNo: 1 },
            buildDungeonStoryScript: async () => h.ctx.script,
        });
        Object.assign(h.boss, { bossFormation: () => new Map([['self', { x: 15, y: 15 }]]) });
        const ctx = await invokeBoss<Promise<BossEncounterContext>>(h.boss, 'buildBossCutsceneCtx');
        expect(ctx.runSeed).toBe(42);
        expect(ctx.runId).toBe('shared-run');
        expect(ctx.progress).toBe((h.scene as unknown as { progress: unknown }).progress);
        expect(ctx.isActive?.()).toBe(true);
        Object.assign(h.boss, { bossEncounterState: { dungeonId: 'tiny-woods', step: null } });
        ctx.setEncounterStep?.('articuno.greeting');
        expect((h.boss as unknown as { bossEncounterState: { step: string } }).bossEncounterState.step).toBe('articuno.greeting');
        const dialog = deferred();
        const say = vi.fn(() => dialog.promise.then(() => ({})));
        Object.assign(h.scene, { storySay: { say } });
        Object.assign(h.boss, { measureBossSceneBoxSoon: vi.fn() });
        const pending = ctx.say(['current visit']);
        expect(say).toHaveBeenCalledTimes(1);
        Object.assign(h.scene.run, { runInstanceId: () => 'next-visit' });
        dialog.resolve();
        await expect(pending).rejects.toBeInstanceOf(PartyVoteCancelledError);
        await expect(ctx.say(['old visit'])).rejects.toBeInstanceOf(PartyVoteCancelledError);
        expect(say).toHaveBeenCalledTimes(1);
        expect(ctx.isActive?.()).toBe(false);
        ctx.setEncounterStep?.('stale-update');
        expect((h.boss as unknown as { bossEncounterState: { step: string } }).bossEncounterState.step).toBe('articuno.greeting');
        expect(ctx.bossTile).toEqual({ x: 9, y: 4 });
        expect(ctx.walkInTarget).toEqual({ x: 9, y: 8 });
    });
});


describe('boss vote lifecycle', () => {
    const injectors: EnvironmentInjector[] = [];
    beforeEach(() => { vi.useFakeTimers(); TestBed.configureTestingModule({}); });
    afterEach(() => {
        for (const injector of injectors.splice(0)) injector.destroy();
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    function client(index: number) {
        const h = harness();
        let active = true;
        const session = Object.assign(h.scene.session, {
            selfId: `peer-${index}`, isActive: () => active,
            sendVote: vi.fn(),
            onVoteMessage: undefined as ((message: PartyVoteMessage, from: string) => void) | undefined,
            onVotePeerLeave: undefined as ((id: string) => void) | undefined,
            onVoteSessionLeave: undefined as (() => void) | undefined,
        });
        const injector = createEnvironmentInjector([{ provide: PartySessionService, useValue: session }], TestBed.inject(EnvironmentInjector));
        injectors.push(injector);
        Object.assign(h.scene, {
            partyVote: runInInjectionContext(injector, () => new PartyVoteService()),
            buildDungeonStoryScript: async () => h.ctx.script,
            floorSync: sceneFloorSync({ floorHostCandidates: () => ['peer-0', 'peer-1'], currentHostId: () => 'peer-0' }),
            scene: { isActive: () => true },
        });
        return { ...h, session, leave: () => { active = false; session.onVoteSessionLeave?.(); } };
    }
    const choice = { step: 'greeting', promptKey: 'story.test.prompt', optionKeys: ['fight', 'pass'], tieBreak: 'fight' };

    it('uses another shared instance for the same seeded run, so both clients vote again', async () => {
        const clients = [client(0), client(1)];
        for (const sender of clients) sender.session.sendVote.mockImplementation(message => {
            for (const other of clients) if (other !== sender) other.session.onVoteMessage?.(message, sender.session.selfId);
        });
        for (const [instance, outcome] of [['first-instance', 'fight'], ['next-instance', 'pass']]) {
            for (const h of clients) Object.assign(h.scene, {
                run: { ...h.scene.run, runInstanceId: () => instance },
                storySay: { say: vi.fn(async (lines: StoryLine[]) => {
                    const party = lines[0].choice!.party!;
                    party.choose(outcome);
                    await party.result;
                    return {};
                }) },
            });
            const results = await Promise.all(clients.map(h => invokeBoss<Promise<string>>(h.boss, 'bossPartyChoice', choice)));
            expect(results).toEqual([outcome, outcome]);
        }
    });

    it('reoffers a cancelled party choice locally after leaving without inventing an outcome', async () => {
        const h = client(0);
        const say = vi.fn(async (lines: StoryLine[]) => {
            const party = lines[0].choice!.party!;
            if (say.mock.calls.length === 2) party.choose('pass');
            await party.result;
            return {};
        });
        Object.assign(h.scene, { storySay: { say } });
        const pending = invokeBoss<Promise<string>>(h.boss, 'bossPartyChoice', choice);
        await vi.advanceTimersByTimeAsync(0);
        expect(say).toHaveBeenCalledOnce();
        h.leave();
        expect(await pending).toBe('pass');
        expect(say).toHaveBeenCalledTimes(2);
        const retry = say.mock.calls[1][0][0].choice!.party!;
        expect(retry.progress().deadlineAt).toBeNull();
    });

    it('resolves fully qualified Mew answer labels through the real runtime and reports the prompt', async () => {
        const h = client(0);
        h.leave();
        h.ctx.script = new StoryScript({ instant: (key: string) => key === 'story.act1.mew.offer.quiz' ? 'Take the quiz.' : key }, h.ctx.script.cast);
        const say = vi.fn(async (lines: StoryLine[]) => {
            expect(lines[0].choice!.options[0].label).toBe('Take the quiz.');
            expect(lines[0].choice!.options[0].label).not.toContain('-opt.');
            lines[0].choice!.party!.choose('story.act1.mew.offer.quiz');
            await lines[0].choice!.party!.result;
            return {};
        });
        Object.assign(h.scene, { storySay: { say } });
        Object.assign(h.boss, {
            bossEncounterState: { dungeonId: 'tiny-woods', firstVisit: true, step: null, promptKey: null, openChoice: false, outcome: null },
        });
        expect(await invokeBoss(h.boss, 'bossPartyChoice', {
            step: 'offer', promptKey: 'story.act1.mew.offer.prompt',
            optionKeys: ['story.act1.mew.offer.quiz', 'story.act1.mew.offer.fight'], tieBreak: 'story.act1.mew.offer.fight',
        })).toBe('story.act1.mew.offer.quiz');
        expect((h.boss as unknown as { bossEncounterState: { promptKey: string } }).bossEncounterState.promptKey)
            .toBe('story.act1.mew.offer.prompt');
    });

    // Mew's quiz (e2e on two pinned CPUs, 2026-11-30): the answer came while
    // the question's box was still growing, the growth was measured on the
    // reply line, and the camera moved on it. The answer now waits, with the
    // box held open, until the box rests and the camera has landed.
    it('hands the answer back only once the question box rests and the camera has landed', async () => {
        const h = client(0);
        h.leave();
        let camMoving = true;
        let landed!: () => void;
        const camera = {
            get moving() { return camMoving; },
            whenStill: vi.fn(() => new Promise<void>(resolve => { landed = () => { camMoving = false; resolve(); }; })),
            refresh: vi.fn(),
        };
        const say = vi.fn(async (lines: StoryLine[]) => {
            lines[0].choice!.party!.choose('fight');
            await lines[0].choice!.party!.result;
            return {};
        });
        const hold = vi.fn(<T>(work: () => Promise<T>) => work());
        // The vote's own box poll is the game clock's; this is about the page's.
        Object.assign(h.scene, { storySay: { say, hold }, time: { delayedCall: vi.fn() } });
        Object.assign(h.boss, { bossScene: { camera } });
        const box = document.createElement('app-story-text-dialog');
        const frame = document.createElement('app-pmd-dialog-frame');
        frame.setAttribute('data-settling', '');
        box.appendChild(frame);
        document.body.appendChild(box);
        try {
            let answer: string | null = null;
            void invokeBoss<Promise<string>>(h.boss, 'bossPartyChoice', choice).then(option => (answer = option));
            await vi.advanceTimersByTimeAsync(200);
            expect(say).toHaveBeenCalledTimes(1);
            expect(hold).toHaveBeenCalledTimes(1);
            expect(camera.whenStill).not.toHaveBeenCalled();
            expect(answer).toBeNull();
            // The box rests: the scene measures it, then waits for the camera.
            frame.removeAttribute('data-settling');
            await vi.advanceTimersByTimeAsync(50);
            expect(camera.whenStill).toHaveBeenCalledTimes(1);
            expect(answer).toBeNull();
            landed();
            await vi.advanceTimersByTimeAsync(0);
            expect(answer).toBe('fight');
        } finally {
            box.remove();
        }
    });

    it('waits on nothing, and takes no hold, when the box is still and the camera at rest', async () => {
        const h = client(0);
        h.leave();
        const camera = { moving: false, whenStill: vi.fn(async () => undefined), refresh: vi.fn() };
        const hold = vi.fn(<T>(work: () => Promise<T>) => work());
        const say = vi.fn(async (lines: StoryLine[]) => {
            lines[0].choice!.party!.choose('pass');
            await lines[0].choice!.party!.result;
            return {};
        });
        // The vote's own box poll is the game clock's; this is about the page's.
        Object.assign(h.scene, { storySay: { say, hold }, time: { delayedCall: vi.fn() } });
        Object.assign(h.boss, { bossScene: { camera } });
        expect(await invokeBoss(h.boss, 'bossPartyChoice', choice)).toBe('pass');
        expect(hold).not.toHaveBeenCalled();
        expect(camera.whenStill).not.toHaveBeenCalled();
    });

    it('shutdown rejects the waiting vote and removes its retry timer', async () => {
        const h = client(0);
        Object.assign(h.scene, {
            storySay: { say: async (lines: StoryLine[]) => { await lines[0].choice!.party!.result; return {}; } },
            floorEntry: { clear: vi.fn() }, cutsceneCue: { clear: vi.fn() }, setGraypatch: vi.fn(), cleanupTurnSystem: vi.fn(),
        });
        Object.assign(h.scene.dungeonTurnStore, { endDungeon: vi.fn() });
        const pending = invokeBoss<Promise<string>>(h.boss, 'bossPartyChoice', choice);
        const rejection = expect(pending).rejects.toBeInstanceOf(PartyVoteCancelledError);
        await vi.advanceTimersByTimeAsync(0);
        invoke(h.scene, 'onShutdown');
        await rejection;
        const sends = h.session.sendVote.mock.calls.length;
        await vi.advanceTimersByTimeAsync(BALANCE.partyVoteRetryMs * 2);
        expect(h.session.sendVote).toHaveBeenCalledTimes(sends);
    });
});

/**
 * The party's scene is the floor host's to move (owner report 2026-11-28,
 * `scene-sync.ts`). The reported case: two players at Bidoof, the GUEST
 * skips the lines while the host is still reading. The guest built the
 * fight on its own, a snapshot with no enemies emptied its board, and its
 * engine played the outro while the host was in the fight.
 */
describe('the party scene, ordered by the floor host', () => {
    interface Scene { sceneId: string; phase: 'intro' | 'battle' | 'outro' | 'done'; step: number }

    function guest(shared: { current: Scene | null }, build: 'new' | 'old' = 'new') {
        const h = harness();
        h.peers.push({ inCutscene: 0 });
        const notices: unknown[] = [];
        const resync = vi.fn(async () => true);
        const recheck = vi.fn();
        Object.assign(h.scene, {
            floorSync: sceneFloorSync({
                isSyncing: () => true,
                isHosting: () => false,
                scene: () => shared.current,
                currentHostId: () => 'host-id',
                partySpeaksScene: () => build === 'new',
                resync,
            }),
            sceneWait: { show: vi.fn((_owner: object, notice: unknown) => void notices.push(notice)), clear: vi.fn() },
            turnEngine: { ...h.scene.turnEngine, recheckAnnihilation: recheck },
        });
        Object.assign(h.scene.session, { peers: () => [{ peerId: 'host-id', name: 'Ana' }] });
        return { ...h, notices, resync, recheck };
    }

    it('holds a guest who skipped the lines until the host’s stream starts the fight, and says why', async () => {
        const shared = { current: { sceneId: 'boss:3', phase: 'intro', step: 2 } as Scene | null };
        const h = guest(shared);
        const run = invokeBoss<Promise<void>>(h.boss, 'runBossIntroCinematic', []);
        await vi.waitFor(() => expect(h.notices.length).toBeGreaterThan(0));
        // Done reading, so the host is not held for it; but no fight of its own.
        expect(h.status.inCutscene).toBe(0);
        expect(h.boss.spawnBosses).not.toHaveBeenCalled();
        expect(h.scene.turnEngine.setEnemies).not.toHaveBeenCalled();
        expect(h.notices[0]).toEqual({ messageKey: 'story.party.scene-wait.host', names: 'Ana', canLeave: false });
        expect(invokeBoss<{ local: string }>(h.boss, 'sceneSnapshot').local).toBe('intro');

        shared.current = { sceneId: 'boss:3', phase: 'battle', step: 0 };
        await run;
        // The same actors as the host: the defined swarm, no cutscene body left.
        expect(h.boss.spawnBosses).toHaveBeenCalledOnce();
        expect(h.scene.enemies).toEqual(h.bosses);
        expect(h.liveActors.size).toBe(0);
        expect(invokeBoss<{ local: string }>(h.boss, 'sceneSnapshot').local).toBe('battle');
        // A guest never orders the scene.
        expect(h.scene.floorSync.hostAnnounceScenePhase).not.toHaveBeenCalled();
    });

    it('lets the host lead: it orders every phase it enters, and each closed line batch', async () => {
        const h = harness();
        h.peers.push({ inCutscene: 0 });
        const announce = vi.fn(() => true);
        Object.assign(h.scene, {
            floorSync: sceneFloorSync({ isSyncing: () => true, isHosting: () => true, hostAnnounceScenePhase: announce }),
        });
        await invokeBoss<Promise<void>>(h.boss, 'runBossIntroCinematic', []);
        expect(announce).toHaveBeenNthCalledWith(1, 'boss:3', 'intro', 0);
        expect(announce).toHaveBeenLastCalledWith('boss:3', 'battle', 0);
        // The battle is ordered only once the swarm is on the host's board.
        const spawned = vi.mocked(h.boss.spawnBosses).mock.invocationCallOrder[0];
        expect(spawned).toBeLessThan(announce.mock.invocationCallOrder[announce.mock.calls.length - 1]);
    });

    it('ends a guest’s fight only once the host’s stream orders the outro', () => {
        const shared = { current: { sceneId: 'boss:3', phase: 'battle', step: 0 } as Scene | null };
        const h = guest(shared);
        Object.assign(h.boss, { scenePhase: 'battle' });
        expect(invokeBoss<boolean>(h.boss, 'mayEndFight')).toBe(false);

        shared.current = { sceneId: 'boss:3', phase: 'outro', step: 0 };
        invokeBoss(h.boss, 'onSharedScene', shared.current);
        expect(h.recheck).toHaveBeenCalledOnce();
        expect(invokeBoss<boolean>(h.boss, 'mayEndFight')).toBe(true);
    });

    it('resyncs a guest found in a phase the host never ordered, once, after a delivery’s grace', () => {
        const shared = { current: { sceneId: 'boss:3', phase: 'battle', step: 0 } as Scene | null };
        const h = guest(shared);
        Object.assign(h.boss, { scenePhase: 'outro' });
        invokeBoss(h.boss, 'checkScenePhase', 1_000);
        expect(h.resync).not.toHaveBeenCalled();
        invokeBoss(h.boss, 'checkScenePhase', 1_000 + BALANCE.partySceneWait.aheadGraceMs);
        expect(h.resync).toHaveBeenCalledOnce();
        invokeBoss(h.boss, 'checkScenePhase', 1_000 + BALANCE.partySceneWait.aheadGraceMs * 3);
        expect(h.resync).toHaveBeenCalledOnce();
    });

    it('goes on at once, unordered, under a host whose build predates the ordered scene', async () => {
        const h = guest({ current: null }, 'old');
        await invokeBoss<Promise<void>>(h.boss, 'runBossIntroCinematic', []);
        // No wait for an order that cannot come, and the fight starts as before.
        expect(h.notices).toEqual([]);
        expect(h.boss.spawnBosses).toHaveBeenCalledOnce();
        expect(h.scene.enemies).toEqual(h.bosses);
        expect(invokeBoss<{ legacy: boolean; local: string }>(h.boss, 'sceneSnapshot')).toMatchObject({ legacy: true, local: 'battle' });
        // …ends its own fight as before, and never resyncs over a phase nobody ordered.
        expect(invokeBoss<boolean>(h.boss, 'mayEndFight')).toBe(true);
        invokeBoss(h.boss, 'checkScenePhase', 1_000);
        invokeBoss(h.boss, 'checkScenePhase', 1_000 + BALANCE.partySceneWait.aheadGraceMs * 2);
        expect(h.resync).not.toHaveBeenCalled();
    });

    it('holds nothing for a host from before the ordered scene: no order at all lets the guest on', () => {
        const h = guest({ current: null });
        Object.assign(h.boss, { scenePhase: 'battle' });
        expect(invokeBoss<boolean>(h.boss, 'mayEndFight')).toBe(true);
    });
});
