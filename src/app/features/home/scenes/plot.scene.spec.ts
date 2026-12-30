import { NEVER } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CRAFTING_DIALOG } from '../../../core/dialogs/crafting.dialog';
import { PlotScene, padStandsUp } from './plot.scene';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import { GROUND_TIMBER } from '../../../core/scenes/district-kit/district-ground-surfaces';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

describe('PlotScene consumes only this visit mounted supports', () => {
    it('ignores planned metadata and cached texture success, including retired and other terrain visits', () => {
        const data = readDistrictMap({ width: 4, height: 4, tilewidth: 24, tileheight: 24, layers: [
            { name: 'Ground Surfaces', type: 'objectgroup', objects: [{ x: 0, y: 0, width: 24, height: 24, properties: { style: 'wood-deck', sheet: GROUND_TIMBER.sheet } }] },
        ] });
        const scene = Object.create(PlotScene.prototype) as PlotScene;
        Object.assign(scene, { view2d: { camp: () => false, room: () => false } });
        Object.assign(scene, { map: data, descriptor: { key: 'river' }, textures: { exists: () => true }, cache: { tilemap: { get: () => ({ data }) } } });
        const supports = (key: string) => Reflect.get(PlotScene.prototype, 'yardSupports').call(scene, { key });
        expect(supports('river')).toEqual([]);
        data.activeGroundSurfaces = data.groundSurfaces;
        expect(supports('river')).toBe(data.activeGroundSurfaces);
        expect(supports('other-terrain')).toEqual([]);
        data.activeGroundSurfaces = [];
        expect(supports('river')).toEqual([]);
    });
});

import { terrainFor, type TerrainId } from '../../../shared/config/terrain-registry';


import { signal } from '@angular/core';
import { DatabaseService } from '../../../core/services/database/database.service';
import { StoryScript } from '../../story/lib/story-script';
import { HOME_ARRIVAL_BEAT } from '../../story/lib/home-arrival';

function welcomeFixture(historic = false) {
    const epoch = signal(0);
    const db = Object.assign(Object.create(DatabaseService.prototype), { saveEpoch: epoch, saveOperations: Promise.resolve() }) as DatabaseService;
    const auth = { accountVersion: 1, signedIn: true, isSignedIn: () => auth.signedIn };
    const beats = new Set(['act1.tutorial', 'square.plot', ...(historic ? [HOME_ARRIVAL_BEAT] : [])]);
    const profile = { storyFlags: { 'tutorial-skip-home-pending': true, unrelated: true } };
    const visit = { operation: 1, foreign: false }, mode = { overlay: false, walk: false, camp: false };
    const script = new StoryScript({ instant: key => key }, { hero: { species: 'Charmander', dexNo: 4, name: 'Hero' }, partner: { species: 'Pikachu', dexNo: 25, name: 'Partner' } });
    const say = vi.fn(async (_lines: unknown[]) => ({}));
    const walkTo = vi.fn(async () => undefined);
    const markBeat = vi.fn(async (id: string, owned: () => boolean) => { if (owned()) beats.add(id); });
    const mutate = vi.fn(async (write: (p: typeof profile) => { patch: Partial<typeof profile>; result: boolean }) => {
        const mutation = write(profile); Object.assign(profile, mutation.patch); return mutation.result;
    });
    const scene = Object.assign(Object.create(PlotScene.prototype), {
        view2d: { camp: () => false, room: () => false },
        mapPreview: { active: () => false },
        interactionDb: db, interactionAuth: auth, roomScene: false, scene: { isActive: () => true },
        stagingGeneration: 1, visits: { operation: () => visit.operation, readOnly: () => visit.foreign },
        home3d: { isOpen: () => mode.overlay }, home3dWalk: { isOpen: () => mode.walk, to3d: vi.fn() },
        // The camp pilot ships empty: the real `onDistrictReady` asks and attaches nothing.
        terrain: terrainFor('forest'),
        // A save already on a camp: no free re-pick is owed after the welcome.
        terrains: { stale: () => false },
        camp3dWalk: { pilots: vi.fn(() => false), attachSource: vi.fn(), leavePlot: vi.fn(async () => {}), holdsOther: () => false, to3d: vi.fn(), isOpen: () => mode.camp },
        bindings: { actionFor: vi.fn(() => undefined), buttonsFor: () => [] },
        isUiCaptured: () => false,
        save: { getStoryFlag: async () => profile.storyFlags['tutorial-skip-home-pending'], getHome: async () => ({ tier: 0 }), mutateProfile: mutate },
        storyState: { hasBeat: async (id: string) => beats.has(id), markBeat },
        buildStoryScript: async () => script, homeDeeds: { healGrantedPlot: vi.fn() },
        exitRects: new Map([['hub', { x: 300, y: 120, w: 8, h: 32 }]]),
        player: { sprite: { x: 180, y: 180 } }, sayStory: say,
        sceneStage: { spawn: vi.fn(async () => ({ sprite: {}, walkTo, face: vi.fn() })) },
        sceneDirector: { panTo: vi.fn(async () => undefined), emote: vi.fn(async () => undefined) },
        runStoryScene: vi.fn(async (_s: unknown, _portraits: number[], present: () => Promise<void>) => present()),
    });
    return { scene, db, auth, epoch, beats, profile, visit, mode, say, walkTo, markBeat, mutate,
        play: () => Reflect.get(PlotScene.prototype, 'maybeWelcomeHome').call(scene, { generation: 1, owner: 1 }) as Promise<void> };
}

describe('the real unpaid 2D home welcome consumes only its owned pending presentation', () => {
    it.each([false, true])('plays Partner and the actual road even with historic arrival %s; clears pending once', async historic => {
        const f = welcomeFixture(historic); await f.play();
        expect(f.say).toHaveBeenCalledTimes(2); expect(f.walkTo).toHaveBeenCalledWith({ x: 284, y: 136 });
        expect(f.say.mock.calls[1][0]).toHaveLength(3);
        expect(f.profile.storyFlags).toEqual({ 'tutorial-skip-home-pending': false, unrelated: true });
        expect(f.beats.has(HOME_ARRIVAL_BEAT)).toBe(true);
        expect(f.markBeat).toHaveBeenCalledTimes(historic ? 0 : 1);
        await f.play(); expect(f.say).toHaveBeenCalledTimes(2);
    });
    it.each(['foreign', 'room', 'overlay', 'walk'])('cannot consume from a %s presentation', async reason => {
        const f = welcomeFixture();
        if (reason === 'foreign') f.visit.foreign = true; if (reason === 'room') f.scene.roomScene = true;
        if (reason === 'overlay') f.mode.overlay = true; if (reason === 'walk') f.mode.walk = true;
        await f.play(); expect(f.say).not.toHaveBeenCalled(); expect(f.mutate).not.toHaveBeenCalled();
    });
    it("plays with the camp's 3D view open, which draws its cast and its camera (B3D-12)", async () => {
        const f = welcomeFixture();
        f.mode.camp = true;
        await f.play();
        expect(f.say).toHaveBeenCalledTimes(2);
        expect(f.beats.has(HOME_ARRIVAL_BEAT)).toBe(true);
        expect(f.profile.storyFlags['tutorial-skip-home-pending']).toBe(false);
    });
    it.each(['overlay', 'walk'])("stops when a room's 3D view (%s) opens mid-welcome, even over the camp's", async reason => {
        const f = welcomeFixture(); let release!: () => void;
        f.mode.camp = true;
        const held = new Promise<void>(resolve => { release = resolve; });
        f.say.mockImplementationOnce(async () => { await held; return {}; });
        const work = f.play(); await vi.waitFor(() => expect(f.say).toHaveBeenCalled());
        if (reason === 'overlay') f.mode.overlay = true; else f.mode.walk = true;
        release(); await expect(work).rejects.toThrow('Scene load visit cancelled');
        expect(f.markBeat).not.toHaveBeenCalled(); expect(f.mutate).not.toHaveBeenCalled();
    });
    it.each(['visit', 'account', 'session', 'save', 'shutdown'])('leaves pending after %s interrupts actual welcome playback', async reason => {
        const f = welcomeFixture(); let release!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        f.say.mockImplementationOnce(async () => { await held; return {}; });
        const work = f.play(); await vi.waitFor(() => expect(f.say).toHaveBeenCalled());
        if (reason === 'visit') f.visit.operation++;
        if (reason === 'account') f.auth.accountVersion++;
        if (reason === 'session') f.auth.signedIn = false;
        if (reason === 'save') f.epoch.update(n => n + 1);
        if (reason === 'shutdown') f.scene.scene.isActive = () => false;
        release(); await expect(work).rejects.toThrow('Scene load visit cancelled');
        expect(f.profile.storyFlags['tutorial-skip-home-pending']).toBe(true);
        expect(f.markBeat).not.toHaveBeenCalled(); expect(f.mutate).not.toHaveBeenCalled();
    });
    it('leaves failed staging retryable instead of consuming its pending flag', async () => {
        const f = welcomeFixture(); f.scene.runStoryScene.mockRejectedValueOnce(new Error('cast load failed'));
        await expect(f.play()).rejects.toThrow('cast load failed'); expect(f.mutate).not.toHaveBeenCalled();
        await f.play(); expect(f.profile.storyFlags['tutorial-skip-home-pending']).toBe(false);
    });
    it('checks owner again inside the actual queued profile mutator', async () => {
        const f = welcomeFixture(); let release!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        f.mutate.mockImplementationOnce(async write => { await held; const mutation = write(f.profile); Object.assign(f.profile, mutation.patch); return mutation.result; });
        const work = f.play(); await vi.waitFor(() => expect(f.mutate).toHaveBeenCalled());
        f.auth.signedIn = false; release(); await work;
        expect(f.profile.storyFlags['tutorial-skip-home-pending']).toBe(true);
    });
});


it('does not let an old successful welcome clear pending in a replacement behind the real database queue', async () => {
    const f = welcomeFixture(true); let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const blocker = f.db.withSaveMutation(0, () => true, async () => held);
    const work = f.play(); await vi.waitFor(() => expect(f.say).toHaveBeenCalledTimes(2));
    f.epoch.update(n => n + 1); release(); await Promise.all([blocker, work]);
    expect(f.mutate).not.toHaveBeenCalled(); expect(f.profile.storyFlags['tutorial-skip-home-pending']).toBe(true);
});
it('singleflights the actual welcome while Partner is speaking', async () => {
    const f = welcomeFixture(true); let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    f.say.mockImplementationOnce(async () => { await held; return {}; });
    const work = f.play(); await vi.waitFor(() => expect(f.say).toHaveBeenCalled());
    await f.play(); expect(f.scene.runStoryScene).toHaveBeenCalledTimes(1);
    release(); await work; expect(f.profile.storyFlags['tutorial-skip-home-pending']).toBe(false);
});


describe('the installed Plot fade callback reports only unexpected welcome failures', () => {
    async function fadeFixture() {
        const f = welcomeFixture();
        const cameraOnce = vi.fn();
        const capture = vi.fn();
        const reportRejection = vi.fn((_context: string) => capture);
        Object.assign(f.scene, {
            stagingOwner: 1,
            cameras: { main: { once: cameraOnce } },
            crashReports: { reportRejection },
            // The arrival's last step (#4607); its own spec is plot-garden-verbs'.
            plantingGuide: { maybeShow: vi.fn(async () => false) },
            // Its camp is picked: `plot-ground-offer.spec.ts` asks.
            maybeAskForCamp: async () => true,
            loadShadowArt: vi.fn(async () => undefined),
            loadSparkleArt: vi.fn(async () => undefined),
            rollGardenDay: vi.fn(async () => undefined),
            seedCampFlowers: vi.fn(async () => undefined),
            refreshYard: vi.fn(async () => undefined),
            watchYard: vi.fn(),
            watchYardPieces: vi.fn(), watchGateBanner: vi.fn(),
            watchTable: vi.fn(),
            watchSpots: vi.fn(),
            watchYardDoor: vi.fn(),
            watchHomeSong: vi.fn(),
            createCampScenery: vi.fn(async () => undefined),
            plotRefunds: { refresh: vi.fn(async () => undefined) },
            saySettledLine: vi.fn(async () => undefined),
            // The Escape menu's Friends list: no visit owed here.
            visitRequests: { setDoor: () => () => undefined, takeOwed: () => null },
            time: { addEvent: vi.fn() },
            input: { on: vi.fn(), keyboard: { on: vi.fn() } },
            events: { on: vi.fn(), once: vi.fn(), off: vi.fn() },
        });
        await Reflect.get(PlotScene.prototype, 'onDistrictReady').call(f.scene);
        expect(cameraOnce).toHaveBeenCalledOnce();
        const fade = cameraOnce.mock.calls[0][1] as () => void;
        return { ...f, capture, reportRejection, fade };
    }

    it('tracks the home story as scene work until it settles, for a shared e2e page reset', async () => {
        const f = await fadeFixture();
        let release!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        f.say.mockImplementationOnce(async () => { await held; return {}; });
        f.fade();
        await vi.waitFor(() => expect(f.say).toHaveBeenCalledOnce());
        expect(Reflect.get(f.scene, 'debugLifecyclePending')).toBe(true);
        release();
        await vi.waitFor(() => expect(Reflect.get(f.scene, 'debugLifecyclePending')).toBe(false));
    });

    it('silently cancels the actual welcome when its session retires between dialogue batches', async () => {
        const f = await fadeFixture();
        let release!: () => void;
        const held = new Promise<void>(resolve => { release = resolve; });
        f.say.mockImplementationOnce(async () => { await held; return {}; });
        f.fade();
        await vi.waitFor(() => expect(f.say).toHaveBeenCalledOnce());
        f.auth.signedIn = false;
        release();
        await vi.waitFor(() => expect(Reflect.get(f.scene, 'homeWelcome')).toBeUndefined());
        // Flush the callback's rejection handler after the real welcome finally.
        await Promise.resolve();
        expect(f.capture).not.toHaveBeenCalled();
        expect(f.say).toHaveBeenCalledOnce();
        expect(f.markBeat).not.toHaveBeenCalled();
        expect(f.mutate).not.toHaveBeenCalled();
        expect(f.profile.storyFlags['tutorial-skip-home-pending']).toBe(true);
    });

    it.each([new Error('cast load failed'), 'unexpected playback rejection'])(
        'forwards an unexpected rejection unchanged through the home-arrival reporter: %s', async failure => {
            const f = await fadeFixture();
            f.scene.runStoryScene.mockRejectedValueOnce(failure);
            f.fade();
            await vi.waitFor(() => expect(f.capture).toHaveBeenCalledExactlyOnceWith(failure));
            expect(f.reportRejection).toHaveBeenCalledWith('PlotScene.homeArrival');
            expect(f.capture.mock.calls[0][0]).toBe(failure);
            expect(f.markBeat).not.toHaveBeenCalled();
            expect(f.mutate).not.toHaveBeenCalled();
            expect(f.profile.storyFlags['tutorial-skip-home-pending']).toBe(true);
        },
    );

    it('still completes a current welcome through the installed fade callback', async () => {
        const f = await fadeFixture();
        f.fade();
        await vi.waitFor(() => expect(f.profile.storyFlags['tutorial-skip-home-pending']).toBe(false));
        expect(f.say).toHaveBeenCalledTimes(2);
        expect(f.markBeat).toHaveBeenCalledExactlyOnceWith(HOME_ARRIVAL_BEAT, expect.any(Function));
        expect(f.capture).not.toHaveBeenCalled();
    });
});


// ─── the camp's 3D view (ticket #3303, step 2) ───
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';

describe('the outdoor plot and the camp 3D view', () => {
    function campFixture(opts: { roomScene?: boolean; terrain?: TerrainId; pilot?: readonly TerrainId[] } = {}) {
        const detach = vi.fn();
        const pilot = opts.pilot ?? ['forest'];
        const camp3dWalk = {
            pilots: vi.fn((id: TerrainId) => pilot.includes(id)),
            attachSource: vi.fn(() => detach),
            leavePlot: vi.fn(async () => {}), holdsOther: () => false,
            to3d: vi.fn(),
            isOpen: () => false,
            willShow: () => false,
            whenDrawn: async () => undefined,
        };
        const home3dWalk = { to3d: vi.fn(), leaveRoom: vi.fn(async () => {}), isOpen: () => false };
        const scene = Object.create(PlotScene.prototype) as PlotScene;
        Object.assign(scene, { view2d: { camp: () => false, room: () => false } });
        Object.assign(scene, {
            roomScene: opts.roomScene ?? false,
            terrain: terrainFor(opts.terrain ?? 'forest'),
            camp3dWalk, home3dWalk,
            isUiCaptured: () => false,
        });
        const attach = () => Reflect.get(PlotScene.prototype, 'attachCamp3d').call(scene);
        return { scene, camp3dWalk, home3dWalk, detach, attach };
    }

    it('attaches its source outdoors on a pilot camp only', () => {
        const forest = campFixture();
        forest.attach();
        expect(forest.camp3dWalk.pilots).toHaveBeenCalledWith('forest');
        expect(forest.camp3dWalk.attachSource).toHaveBeenCalledOnce();
        const [source] = forest.camp3dWalk.attachSource.mock.calls[0] as unknown as [{ facts: () => unknown; frame: () => unknown }];
        expect(typeof source.facts).toBe('function');
        expect(typeof source.frame).toBe('function');

        const offPilot = campFixture({ terrain: 'cavestop', pilot: ['forest'] });
        offPilot.attach();
        expect(offPilot.camp3dWalk.pilots).toHaveBeenCalledWith('cavestop');
        expect(offPilot.camp3dWalk.attachSource).not.toHaveBeenCalled();

        const room = campFixture({ roomScene: true });
        room.attach();
        expect(room.camp3dWalk.pilots).not.toHaveBeenCalled();
        expect(room.camp3dWalk.attachSource).not.toHaveBeenCalled();
    });

    describe("the walker's input yaw (doc 77 §6, W1)", () => {
        /** A camp whose 3D view is `open`, its camera at `yaw`; `others` is another scene's source holding it. */
        function yawFixture(open: boolean, opts: { others?: boolean; roomScene?: boolean } = {}) {
            const f = campFixture({ roomScene: opts.roomScene });
            const player = { inputYaw: 0.25 };
            const camp3dWalk = Object.assign(f.camp3dWalk, {
                isOpen: () => open,
                holdsOther: () => opts.others ?? false,
                inputYaw: vi.fn(() => 0.4),
            });
            Object.assign(f.scene, { player });
            const sync = () => Reflect.get(PlotScene.prototype, 'syncWalkerInputYaw').call(f.scene);
            return { ...f, camp3dWalk, player, sync };
        }

        it('passes 0 with the view closed, whatever the walker held before', () => {
            const f = yawFixture(false);
            f.attach();
            f.sync();
            expect(f.player.inputYaw).toBe(0);
            expect(f.camp3dWalk.inputYaw).not.toHaveBeenCalled();
        });

        it("passes 0 before it has attached anything, and while another scene's source holds the view", () => {
            const unattached = yawFixture(true);
            unattached.sync();
            expect(unattached.player.inputYaw).toBe(0);
            const replaced = yawFixture(true, { others: true });
            replaced.attach();
            replaced.sync();
            expect(replaced.player.inputYaw).toBe(0);
        });

        it("passes the camera's azimuth while its own camp's view is open", () => {
            const f = yawFixture(true);
            f.attach();
            f.sync();
            expect(f.player.inputYaw).toBe(0.4);
        });

        it('does nothing with no walker yet', () => {
            const f = yawFixture(true);
            Object.assign(f.scene, { player: undefined });
            f.attach();
            expect(() => f.sync()).not.toThrow();
        });
    });

    describe('taps in 3D walk mode (doc 77 §6, W2; click to walk, owner 2026-11-21)', () => {
        interface CampSource { tap?(at: { point: { x: number; y: number }; piece: string | null; table?: string } | null): void; pointsAt?(at: { point: { x: number; y: number }; piece: string | null; table?: string } | null): boolean; face?(at: { x: number; y: number }): void }
        interface RoomSource { tap?(at: { cell: { x: number; y: number }; point: { x: number; y: number }; piece: string | null } | null): void; face?(point: { x: number; y: number }): void }
        const CELL = 16;
        /** A room with a chair at (3, 2); the door is the bottom edge's middle, (3, 5). */
        const room = { id: 'main', w: 8, h: 6, placed: [{ instanceId: 'chair-1', furnitureId: 'chair_wood', x: 3, y: 2, rot: 0 as const }] };
        const yard = { id: 'exterior', w: 9, h: 9, placed: [{ instanceId: 'chair-9', furnitureId: 'chair_wood', x: 1, y: 1, rot: 0 as const }] };
        const YARD_ORIGIN = { x: 200, y: 300 };
        /**
         * The plot's prototype over stand-ins: a walker standing at (100, 100),
         * a ground that walks straight to wherever it is asked (`route`), and
         * a leader seated `ago` ms back (null: standing), past the grace window by default.
         */
        function tapFixture(opts: { seatedAgo?: number | null; visitor?: boolean; houseOpen?: boolean; roomScene?: boolean; uiCaptured?: boolean; rooms?: readonly { id: string; w: number; h: number; placed: unknown[] }[]; shown?: { id: string; w: number; h: number; placed: unknown[] } } = {}) {
            const f = campFixture({ roomScene: opts.roomScene });
            const ago = opts.seatedAgo === undefined ? null : opts.seatedAgo;
            const sprite = { x: 100, y: 100 };
            const player = { sprite, inputLocked: ago !== null, face: vi.fn(), autoWalk: undefined as unknown };
            const standUp = vi.fn(function (this: { sitting?: unknown }) {
                this.sitting = undefined;
                player.inputLocked = false;
            });
            const route = vi.fn((_from: { x: number; y: number }, to: { x: number; y: number }) => [to]);
            const dispatch = vi.fn(() => true);
            const interact = vi.fn();
            const onClickWalkEnd = vi.fn();
            const clickTargetAt = vi.fn((_at: { x: number; y: number }): { key: string; point: { x: number; y: number } } | null => null);
            Object.assign(f.scene, {
                player,
                standUp,
                sitting: ago === null ? undefined : { x: 0, y: 0, depth: 0, shadowDepth: 0, visible: true, at: Date.now() - ago },
                visits: { readOnly: () => opts.visitor ?? false, operation: () => 0, snapshot: () => null },
                interiorOpen: opts.houseOpen ?? false,
                houseSet: opts.houseOpen ? {} : undefined,
                viewRoom: () => opts.shown ?? room,
                houseOrigin: { x: 0, y: 0 },
                yardOrigin: YARD_ORIGIN,
                yardSet: {},
                yardRoom: () => yard,
                visitCursor: { x: 1, y: 1 },
                isUiCaptured: () => opts.uiCaptured ?? false,
                editor: { open: () => false, rooms: () => opts.rooms ?? [room] },
                stageGround: () => ({ route }),
                clickTargetAt,
                onClickWalkEnd,
                dispatch,
                interact,
                crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            });
            const walk = () => Reflect.get(f.scene, 'clickWalk') as {
                active: boolean;
                destination: { x: number; y: number } | null;
                targetKey: string | null;
                steer(at: { x: number; y: number }, step: number, now: number): unknown;
            };
            /** The walker stands at `at`, and the walk takes one step there (`HubWorldPlayer.update`). */
            const arriveAt = (at: { x: number; y: number }) => {
                Object.assign(sprite, at);
                walk().steer(at, 2, 0);
            };
            const visitCursor = () => Reflect.get(f.scene, 'visitCursor') as { x: number; y: number };
            return { ...f, player, sprite, standUp, route, dispatch, interact, onClickWalkEnd, clickTargetAt, walk, arriveAt, visitCursor };
        }
        function campSource(f: ReturnType<typeof tapFixture>): CampSource {
            f.attach();
            return (f.camp3dWalk.attachSource.mock.calls[0] as unknown as [CampSource])[0];
        }
        /** The room's source as `mountRoom` attaches it, read straight off the prototype's handlers. */
        function roomSource(f: ReturnType<typeof tapFixture>): RoomSource {
            return {
                tap: at => Reflect.get(PlotScene.prototype, 'roomWalkTap').call(f.scene, at),
                face: point => Reflect.get(PlotScene.prototype, 'walk3dFace').call(f.scene, { x: point.x * CELL, y: point.y * CELL }),
            };
        }

        it("a tap stands a seated leader up, and that press does nothing else; the next one walks", () => {
            const f = tapFixture({ seatedAgo: 10_000 });
            const source = campSource(f);
            source.tap?.({ point: { x: 160, y: 120 }, piece: null });
            expect(f.standUp).toHaveBeenCalledOnce();
            expect(f.walk().active).toBe(false);
            source.tap?.({ point: { x: 160, y: 120 }, piece: null });
            expect(f.walk().destination).toEqual({ x: 160, y: 120 });
            expect(f.player.autoWalk).toBe(f.walk());
            expect(f.route).toHaveBeenCalledWith({ x: 100, y: 100 }, { x: 160, y: 120 });
        });

        it('the press that sat the leader down does not stand them up again (the 2D grace window), nor walk them', () => {
            const f = tapFixture({ seatedAgo: 0 });
            campSource(f).tap?.({ point: { x: 160, y: 120 }, piece: null });
            expect(f.standUp).not.toHaveBeenCalled();
            expect(f.walk().active).toBe(false);
        });

        it('a tap off the ground, or one while a dialog or the editor owns input, walks nowhere', () => {
            const f = tapFixture();
            campSource(f).tap?.(null);
            expect(f.walk().active).toBe(false);
            const busy = tapFixture({ uiCaptured: true });
            campSource(busy).tap?.({ point: { x: 160, y: 120 }, piece: null });
            expect(busy.walk().active).toBe(false);
        });

        it('a tap on a Crafting Table of the packs walks up to it and opens the Crafting window from there', () => {
            const f = tapFixture();
            // Its middle at (100, 40) of the camp: a yard of 7 by 7 cells.
            const [x, z] = [(100 - YARD_ORIGIN.x) / CELL - yard.w / 2, (40 - YARD_ORIGIN.y) / CELL - yard.h / 2];
            const openDialog = vi.fn(() => ({ closed: NEVER }));
            Object.assign(f.scene, {
                yardPieces: { walls: () => [{ minX: x - 0.8, maxX: x + 0.8, minZ: z - 0.4, maxZ: z + 0.4, table: 'bench' }] },
                yardSize: () => ({ w: yard.w, h: yard.h }),
                dialogService: { openDialog, hasOpenDialogs: () => false },
            });
            const source = campSource(f);
            expect(source.pointsAt?.({ point: { x: 100, y: 20 }, piece: null, table: 'bench' })).toBe(true);
            source.tap?.({ point: { x: 100, y: 20 }, piece: null, table: 'bench' });
            expect(f.walk().destination).toEqual({ x: 100, y: 40 });
            expect(openDialog).not.toHaveBeenCalled();
            f.arriveAt({ x: 100, y: 62 });
            expect(openDialog).toHaveBeenCalledExactlyOnceWith(CRAFTING_DIALOG, expect.objectContaining({ data: { station: 'table' } }));
            // Put away meanwhile: the ground there, as anywhere.
            Object.assign(f.scene, { dialogBusy: false, yardPieces: { walls: () => [] } });
            source.tap?.({ point: { x: 160, y: 120 }, piece: null, table: 'bench' });
            expect(f.walk().destination).toEqual({ x: 160, y: 120 });
        });

        it('the key does the same from in front of it, for a visitor too, and takes the nearer of it and a seat', () => {
            const f = tapFixture({ visitor: true });
            const openDialog = vi.fn(() => ({ closed: NEVER }));
            const sitOutside = vi.fn();
            const table = { minX: -1, maxX: 1, minZ: -1, maxZ: 0, table: 'bench' };
            const bench = { minX: 2, maxX: 3, minZ: -1, maxZ: 0, seat: () => null };
            const middle = { x: YARD_ORIGIN.x + (yard.w * CELL) / 2, y: YARD_ORIGIN.y + (yard.h * CELL) / 2 };
            Object.assign(f.scene, { yardPieces: { walls: () => [bench, table] }, yardSize: () => ({ w: yard.w, h: yard.h }), dialogService: { openDialog, hasOpenDialogs: () => false }, sitOutside });
            const at = (x: number, z: number) => Reflect.get(PlotScene.prototype, 'yardUseAt').call(f.scene, middle.x + x * CELL, middle.y + z * CELL);
            const use = (piece: unknown) => Reflect.get(PlotScene.prototype, 'useOutside').call(f.scene, piece);
            expect(at(0, 0.5)).toBe(table);
            expect(at(1.7, 0.2)).toBe(bench);
            expect(at(0, 1)).toBeUndefined();
            use(at(1.7, 0.2));
            expect(sitOutside).toHaveBeenCalledExactlyOnceWith(bench);
            expect(openDialog).not.toHaveBeenCalled();
            use(at(0, 0.5));
            expect(openDialog).toHaveBeenCalledExactlyOnceWith(CRAFTING_DIALOG, expect.objectContaining({ data: { station: 'table' } }));
        });

        it("a tap on a walk-up the camp offers there walks up to it and uses it, as the 2D map's click does", () => {
            const f = tapFixture();
            const door = { key: 'door', point: { x: 140, y: 90 } };
            f.clickTargetAt.mockReturnValue(door);
            campSource(f).tap?.({ point: { x: 141, y: 80 }, piece: null });
            expect(f.clickTargetAt).toHaveBeenCalledWith({ x: 141, y: 80 });
            expect(f.walk().targetKey).toBe('door');
            f.arriveAt({ x: 138, y: 92 });
            expect(f.onClickWalkEnd).toHaveBeenCalledExactlyOnceWith(door, 'reached');
        });

        it("the pointing hand (owner report 2026-12-06) is up over what a tap walks up to, by the tap's own answer, and down over bare ground", () => {
            const f = tapFixture();
            const source = campSource(f);
            const road = { key: 'exit:hub', point: { x: 383, y: 312 } };
            f.clickTargetAt.mockImplementation(at => (at.x >= 343 ? road : null));
            // The road home (a click the 3D pick put on its patch) and a yard piece point; bare ground and the sky do not.
            expect(source.pointsAt?.({ point: { x: 360, y: 312 }, piece: null })).toBe(true);
            expect(source.pointsAt?.({ point: { x: 0, y: 0 }, piece: 'chair-9' })).toBe(true);
            expect(source.pointsAt?.({ point: { x: 160, y: 120 }, piece: null })).toBe(false);
            expect(source.pointsAt?.(null)).toBe(false);
            // Asking walks nobody anywhere.
            expect(f.walk().active).toBe(false);
            // A click where the hand pointed walks up to the road, as the hand said.
            source.tap?.({ point: { x: 360, y: 312 }, piece: null });
            expect(f.walk().targetKey).toBe('exit:hub');
        });

        it('no pointing hand while a dialog or the editor owns input, nor for a seated leader', () => {
            const busy = tapFixture({ uiCaptured: true });
            busy.clickTargetAt.mockReturnValue({ key: 'exit:hub', point: { x: 383, y: 312 } });
            expect(campSource(busy).pointsAt?.({ point: { x: 360, y: 312 }, piece: null })).toBe(false);
            const seated = tapFixture({ seatedAgo: 10_000 });
            seated.clickTargetAt.mockReturnValue({ key: 'exit:hub', point: { x: 383, y: 312 } });
            expect(campSource(seated).pointsAt?.({ point: { x: 360, y: 312 }, piece: null })).toBe(false);
        });

        it('a tap on a yard piece walks up beside it and uses it through the dispatcher, as [E] there would', () => {
            const f = tapFixture();
            campSource(f).tap?.({ point: { x: 0, y: 0 }, piece: 'chair-9' });
            // Aimed at the chair's middle, on the yard's grid.
            expect(f.walk().destination).toEqual({ x: YARD_ORIGIN.x + 1.5 * CELL, y: YARD_ORIGIN.y + 1.5 * CELL });
            expect(f.walk().targetKey).toBe('piece:chair-9');
            // The walk stops on the cell below the chair, in reach.
            f.arriveAt({ x: YARD_ORIGIN.x + 1.5 * CELL, y: YARD_ORIGIN.y + 2.5 * CELL });
            expect(f.player.face).toHaveBeenCalledWith('up');
            expect(f.dispatch).toHaveBeenCalledOnce();
            const [interaction, origin] = f.dispatch.mock.calls[0] as unknown as [{ kind: string; target: { item: { instanceId: string } } }, unknown];
            expect(interaction).toMatchObject({ kind: 'verb', target: { item: { instanceId: 'chair-9' } } });
            expect(origin).toBe(YARD_ORIGIN);
        });

        it("a walk to a piece that ends off the key's reach (on its corner) uses nothing", () => {
            const f = tapFixture();
            campSource(f).tap?.({ point: { x: 0, y: 0 }, piece: 'chair-9' });
            // Close enough to end the walk, but a diagonal is not in the interact key's reach.
            f.arriveAt({ x: YARD_ORIGIN.x + 2.5 * CELL, y: YARD_ORIGIN.y + 2.5 * CELL });
            expect(f.walk().active).toBe(false);
            expect(f.dispatch).not.toHaveBeenCalled();
        });

        it("in a room, a tap on the floor walks to the point under it, an owner's or a visitor's, and aims no cursor", () => {
            for (const visitor of [false, true]) {
                const f = tapFixture({ houseOpen: true, roomScene: true, visitor });
                roomSource(f).tap?.({ cell: { x: 5, y: 4 }, point: { x: 5.25, y: 4.5 }, piece: null });
                expect(f.walk().destination).toEqual({ x: 5.25 * CELL, y: 4.5 * CELL });
                expect(f.walk().targetKey).toBeNull();
                expect(f.visitCursor()).toEqual({ x: 1, y: 1 });
            }
        });

        it('in a room, a tap on the door walks to it and leaves by it, as [E] there does', () => {
            const f = tapFixture({ houseOpen: true, roomScene: true });
            Object.assign(f.scene, { atDoor: () => true });
            roomSource(f).tap?.({ cell: { x: 3, y: 5 }, point: { x: 3.4, y: 5.6 }, piece: null });
            expect(f.walk().destination).toEqual({ x: 3.5 * CELL, y: 5.5 * CELL });
            f.arriveAt({ x: 3.5 * CELL, y: 5.5 * CELL });
            expect(f.interact).toHaveBeenCalledOnce();
        });

        it('in the main room of a house with a back room, a tap on the back-wall door walks to its step and goes through it (owner playtest 2026-11-21)', () => {
            const main = { id: 'main', w: 12, h: 8, placed: [] };
            const back = { id: 'ext', w: 8, h: 6, placed: [] };
            for (const cell of [{ x: 9, y: 0 }, { x: 9, y: 1 }]) {
                const f = tapFixture({ houseOpen: true, roomScene: true, rooms: [main, back], shown: main });
                const through = vi.fn(async () => undefined);
                Object.assign(f.scene, { walkThroughInnerDoor: through, cursorCell: () => ({ x: 9, y: 1 }) });
                roomSource(f).tap?.({ cell, point: { x: cell.x + 0.5, y: cell.y + 0.5 }, piece: null });
                // To the step's middle, never into the wall.
                expect(f.walk().destination).toEqual({ x: 9.5 * CELL, y: 1.5 * CELL });
                expect(f.walk().targetKey).toBe('room-inner-door');
                f.arriveAt({ x: 9.5 * CELL, y: 1.5 * CELL });
                expect(through).toHaveBeenCalledOnce();
                expect(f.interact).not.toHaveBeenCalled();
            }
        });

        it('a walk through the inner door that fails from a tap is reported, never left unhandled (#6016)', async () => {
            const main = { id: 'main', w: 12, h: 8, placed: [] };
            const back = { id: 'ext', w: 8, h: 6, placed: [] };
            const f = tapFixture({ houseOpen: true, roomScene: true, rooms: [main, back], shown: main });
            const failure = new Error('curtain gone');
            const reported = vi.fn();
            const reportRejection = vi.fn((_where: string) => reported);
            Object.assign(f.scene, {
                walkThroughInnerDoor: vi.fn(async () => { throw failure; }),
                cursorCell: () => ({ x: 9, y: 1 }),
                crashReports: { reportRejection },
            });
            roomSource(f).tap?.({ cell: { x: 9, y: 1 }, point: { x: 9.5, y: 1.5 }, piece: null });
            f.arriveAt({ x: 9.5 * CELL, y: 1.5 * CELL });
            await vi.waitFor(() => expect(reported).toHaveBeenCalledWith(failure));
            expect(reportRejection).toHaveBeenCalledWith('PlotScene.walkThroughInnerDoor');
        });

        it('in the back room, a tap on its own door walks there and goes back through to the main room, never outside', () => {
            const main = { id: 'main', w: 12, h: 8, placed: [] };
            const back = { id: 'ext', w: 8, h: 6, placed: [] };
            const f = tapFixture({ houseOpen: true, roomScene: true, rooms: [main, back], shown: back });
            const through = vi.fn(async () => undefined);
            Object.assign(f.scene, { walkThroughInnerDoor: through, cursorCell: () => ({ x: 3, y: 5 }) });
            roomSource(f).tap?.({ cell: { x: 3, y: 5 }, point: { x: 3.5, y: 5.5 }, piece: null });
            expect(f.walk().targetKey).toBe('room-inner-door');
            f.arriveAt({ x: 3.5 * CELL, y: 5.5 * CELL });
            expect(through).toHaveBeenCalledOnce();
            expect(f.interact).not.toHaveBeenCalled();
        });

        it("in a room, a tap on a piece walks up to it and uses it, an owner's or a visitor's (a visitor may sit)", () => {
            for (const visitor of [false, true]) {
                const f = tapFixture({ houseOpen: true, roomScene: true, visitor });
                roomSource(f).tap?.({ cell: { x: 3, y: 2 }, point: { x: 3.5, y: 2.9 }, piece: 'chair-1' });
                f.arriveAt({ x: 4.5 * CELL, y: 2.5 * CELL });
                expect(f.player.face).toHaveBeenCalledWith('left');
                const [interaction, origin] = f.dispatch.mock.calls[0] as unknown as [{ kind: string; target: { verb: { verb: string } } }, unknown];
                expect(interaction).toMatchObject({ kind: 'verb', target: { verb: { verb: 'sit' } } });
                expect(origin).toEqual({ x: 0, y: 0 });
            }
        });

        it('the held right button turns the leader to the point without a step, and stops a walk under way', () => {
            const f = tapFixture();
            const source = campSource(f);
            source.tap?.({ point: { x: 300, y: 100 }, piece: null });
            expect(f.walk().active).toBe(true);
            source.face?.({ x: 100, y: 160 });
            expect(f.player.face).toHaveBeenLastCalledWith('down');
            expect(f.walk().active).toBe(false);
            // On the leader itself there is no direction to take: the facing stays.
            source.face?.({ x: 103, y: 98 });
            expect(f.player.face).toHaveBeenCalledOnce();
            // The room's face reads room tiles.
            const inRoom = tapFixture({ houseOpen: true, roomScene: true });
            roomSource(inRoom).face?.({ x: 1, y: 11.25 });
            expect(inRoom.player.face).toHaveBeenCalledWith('down-left');
        });

        it('a seated leader is not turned by the right button', () => {
            const f = tapFixture({ seatedAgo: 10_000 });
            campSource(f).face?.({ x: 300, y: 100 });
            expect(f.player.face).not.toHaveBeenCalled();
            expect(f.standUp).not.toHaveBeenCalled();
        });
    });

    it('a second attach (an exit that was cancelled) replaces the first', () => {
        const f = campFixture();
        f.attach();
        f.attach();
        expect(f.detach).toHaveBeenCalledOnce();
        expect(f.camp3dWalk.attachSource).toHaveBeenCalledTimes(2);
    });

    it('leaves the plot and detaches on shutdown, before anything that can throw', () => {
        const f = campFixture();
        f.attach();
        Object.assign(f.scene, { stagingGeneration: 0, structureLoad: 0 });
        // The rest of the plot's teardown has nothing to tear down on this bare scene and may throw.
        try {
            Reflect.get(PlotScene.prototype, 'onShutdown').call(f.scene);
        } catch { /* see above */ }
        expect(f.camp3dWalk.leavePlot).toHaveBeenCalledOnce();
        expect(f.home3dWalk.leaveRoom).not.toHaveBeenCalled();
        expect(f.detach).toHaveBeenCalledOnce();
        expect(Reflect.get(f.scene, 'detachCamp3d')).toBeUndefined();
    });

    it("the room scene's shutdown leaves the room, never the camp", () => {
        const f = campFixture({ roomScene: true });
        Object.assign(f.scene, { stagingGeneration: 0, structureLoad: 0 });
        try {
            Reflect.get(PlotScene.prototype, 'onShutdown').call(f.scene);
        } catch { /* as above */ }
        expect(f.home3dWalk.leaveRoom).toHaveBeenCalledOnce();
        expect(f.camp3dWalk.leavePlot).not.toHaveBeenCalled();
    });

    it("facts are the camp in plot-world px: painting, yard origin and room, the house on the map's door, the sign", () => {
        const f = campFixture();
        const yard = { id: 'yard', w: 5, h: 5, placed: [] };
        Object.assign(f.scene, {
            descriptor: { key: 'PlotScene', cacheKey: 'plot-forest', image: 'feature/district/forest.png' },
            // Its walk-up points (the house is the yard's) and the walker's arrival spot.
            map: {
                widthPx: 480, heightPx: 336,
                stations: [{ name: 'house', x: 260, y: 180, props: {} }, { name: 'sign', x: 300, y: 200, props: {} }, { name: 'campfire', x: 320, y: 372, props: {} }],
                anchors: new Map([['spawn', { x: 350, y: 304 }]]),
            },
            yardOrigin: { x: 200, y: 120 },
            anchors: { door: { x: 260, y: 180 }, sign: { x: 300, y: 200 } },
            spawnPoint: { x: 1, y: 1 },
            viewStructure: () => ({ id: 'tent', sheet: 'Tent.None', art: { w: 48, h: 48 } }),
            standingStructure: () => ({ id: 'tent', sheet: 'Tent.None', art: { w: 48, h: 48 } }),
            sheetLoader: { exists: (_kind: string, key: string) => key === 'Tent.None' },
            loadedHouseVisual: () => null,
            // The house's fit reads the camp's map (`fitHouseModel`): full size here.
            fittedHouse: () => ({ house: null, scale: 1 }),
            yardRoom: () => yard,
            yardSize: () => ({ w: 5, h: 5 }),
            dressingStanding: [],
            // The road home as the 2D map draws it (district-exit-signs.ts).
            exitSignsHere: [{
                name: 'hub', to: 'HubWorldScene', dir: 'right', placeKey: 'story.loading.place.hub',
                trigger: { x: 383, y: 304, w: 8, h: 16 }, path: { x: 343, y: 304, w: 40, h: 16 },
            }],
        });
        const facts = Reflect.get(PlotScene.prototype, 'campFacts').call(f.scene);
        expect(facts).toEqual({
            terrainId: 'forest',
            painting: { key: 'plot-forest-below', image: 'feature/district/forest.png', w: 480, h: 336 },
            yardOrigin: { x: 200, y: 120 },
            yard,
            dressing: [],
            // Its model's setback behind the door line rides along (`houseModelSetbackWorld`).
            house: { structure: 'tent', sheet: 'Tent.None', w: 48, h: 48, door: { x: 260, y: 180 }, modelSetbacks: { house_tent: houseModelSetbackWorld('house_tent') } },
            sign: { x: 300, y: 200 },
            exits: [{ dir: 'right', trigger: { x: 383, y: 304, w: 8, h: 16 }, path: { x: 343, y: 304, w: 40, h: 16 } }],
            // Every walk-up point but the house, and the arrival spot: no friend-plot
            // slot stands a sign of its own (owner 2026-11-24, the road sign's menu).
            stations: [{ x: 300, y: 200 }, { x: 320, y: 372 }, { x: 350, y: 304 }],
        });
        // Copies of the scene's points, so the view cannot move the yard.
        expect(facts.yardOrigin).not.toBe(Reflect.get(f.scene, 'yardOrigin'));
        // A themed house whose sheets are not up is drawn as the plain house, and the
        // camp is told which house it stands for, so it can ask that house's model (#2474).
        Object.assign(f.scene, {
            viewStructure: () => ({ id: 'house', sheet: 'House.None', art: { w: 112, h: 112 } }),
            standingStructure: () => ({ id: 'h1s10', sheet: 'House_Hero_Mudkip_V1.None', art: { w: 112, h: 112 } }),
            sheetLoader: { exists: (_kind: string, key: string) => key === 'House.None' },
        });
        expect(Reflect.get(PlotScene.prototype, 'campFacts').call(f.scene).house)
            .toEqual({
                structure: 'house', intended: 'h1s10', sheet: 'House.None', w: 112, h: 112, door: { x: 260, y: 180 },
                modelSetbacks: { house_h1s10: houseModelSetbackWorld('house_h1s10'), house_house: houseModelSetbackWorld('house_house') },
            });
        Object.assign(f.scene, { standingStructure: () => ({ id: 'tent', sheet: 'Tent.None', art: { w: 48, h: 48 } }) });
        // No sheet yet, no sign on this map, no yard: nulls, never a guess.
        Object.assign(f.scene, { sheetLoader: { exists: () => false }, anchors: {}, yardRoom: () => undefined });
        expect(Reflect.get(PlotScene.prototype, 'campFacts').call(f.scene)).toMatchObject({ house: null, sign: null, yard: null });
        // A new camp with no yard room yet still stands its campfire, on an empty yard of its tier's size.
        const fire = { instanceId: 'dressing:campfire', furnitureId: 'campfire', x: 4, y: 5, rot: 0, layer: 'object' };
        Object.assign(f.scene, { dressingStanding: [fire] });
        expect(Reflect.get(PlotScene.prototype, 'campFacts').call(f.scene)).toMatchObject({ yard: { id: 'yard', w: 5, h: 5, placed: [] }, dressing: [fire] });
    });

    describe("the docked editor's camp under the yard (doc 77 §2.2, A4)", () => {
        /** A room scene with its interior up; `open` is the editor, `room` its room, `facts` what `yardCampFacts` reads. */
        function yardCampFixture(opts: { pilot?: readonly TerrainId[]; facts?: unknown } = {}) {
            const f = campFixture({ roomScene: true, pilot: opts.pilot });
            const detachYard = vi.fn();
            const home3d = { attachYardCamp: vi.fn((_source: unknown) => detachYard), isOpen: () => false };
            const yard = { id: 'yard', w: 5, h: 5, placed: [] };
            const state = { open: true, room: yard as { id: string; w: number; h: number; placed: unknown[] } | undefined };
            const facts = 'facts' in opts ? opts.facts : { terrainId: 'forest', yard };
            Object.assign(f.scene, {
                home3d,
                editor: { open: () => state.open, room: () => state.room, tier: () => 1, forgetWhenClosed: vi.fn() },
                visits: { readOnly: () => false },
                viewTerrain: () => terrainFor('forest'),
                yardCampFacts: vi.fn(() => facts),
                gardenDay: '2026-11-20',
                departing: false,
                interiorOpen: true,
            });
            const sync = () => Reflect.get(PlotScene.prototype, 'syncYardCamp').call(f.scene, state.open);
            const attached = () => home3d.attachYardCamp.mock.calls.at(-1)?.[0] as {
                facts: () => unknown; frame: () => unknown; garden: () => unknown;
            };
            return { ...f, home3d, detachYard, yard, state, sync, attached };
        }

        it('hands the overlay the yard camp while the editor is open: its facts, no walker, the editor\'s yard as the garden', () => {
            const f = yardCampFixture();
            f.sync();
            expect(f.home3d.attachYardCamp).toHaveBeenCalledOnce();
            const source = f.attached();
            expect(source.facts()).toEqual({ terrainId: 'forest', yard: f.yard });
            expect(source.frame()).toBeNull();
            expect(source.garden()).toEqual({ yard: f.yard, day: '2026-11-20' });
            // A commit replaces the editor's room: the garden follows it by identity.
            const next = { id: 'yard', w: 5, h: 5, placed: [{}] };
            f.state.room = next;
            expect((source.garden() as { yard: unknown }).yard).toBe(next);
            // Once attached, a re-run (a room switch) attaches nothing more.
            f.sync();
            expect(f.home3d.attachYardCamp).toHaveBeenCalledOnce();
            expect(f.detachYard).not.toHaveBeenCalled();
        });

        it('takes it away when the editor closes, and hands it again when it reopens', () => {
            const f = yardCampFixture();
            f.sync();
            f.state.open = false;
            f.sync();
            expect(f.detachYard).toHaveBeenCalledOnce();
            expect(Reflect.get(f.scene, 'detachYardCamp')).toBeUndefined();
            f.state.open = true;
            f.sync();
            expect(f.home3d.attachYardCamp).toHaveBeenCalledTimes(2);
        });

        it('hands nothing on a camp the 3D view does not draw, and nothing while the map is not cached', () => {
            const offPilot = yardCampFixture({ pilot: [] });
            offPilot.sync();
            expect(offPilot.camp3dWalk.pilots).toHaveBeenCalledWith('forest');
            expect(offPilot.home3d.attachYardCamp).not.toHaveBeenCalled();

            const uncached = yardCampFixture({ facts: undefined });
            uncached.sync();
            expect(uncached.home3d.attachYardCamp).not.toHaveBeenCalled();
            // The map lands with the yard pane's art; the switch to the Yard tries again.
            Object.assign(uncached.scene, { yardCampFacts: () => ({ terrainId: 'forest' }) });
            uncached.sync();
            expect(uncached.home3d.attachYardCamp).toHaveBeenCalledOnce();
        });

        it("asks again when the yard pane's camp map lands after the switch (doc 77 A5: no camp, no 3D Yard)", async () => {
            const f = yardCampFixture({ facts: undefined });
            f.sync();
            expect(f.home3d.attachYardCamp).not.toHaveBeenCalled();
            // The yard pane's load, which is what caches the map: once it is in, the camp is handed over.
            Object.assign(f.scene, {
                stagingGeneration: 3,
                scene: { isActive: () => true },
                viewStructure: () => 'house',
                textures: { exists: () => true },
                yardHouseLevel: () => 1,
                loadYardHouse: async () => undefined,
                ensureDistrictAssets: vi.fn(async () => {
                    Object.assign(f.scene, { yardCampFacts: () => ({ terrainId: 'forest' }) });
                }),
            });
            await Reflect.get(PlotScene.prototype, 'loadYardArt').call(f.scene);
            expect(f.home3d.attachYardCamp).toHaveBeenCalledOnce();
        });

        it('hands nothing while the room is being left', () => {
            const f = yardCampFixture();
            Object.assign(f.scene, { departing: true });
            f.sync();
            expect(f.home3d.attachYardCamp).not.toHaveBeenCalled();
        });

        it('goes with the interior (teardownInterior: shutdown, a failed mount)', () => {
            const f = yardCampFixture();
            f.sync();
            const watcher = { destroy: vi.fn() };
            Object.assign(f.scene, {
                yardCampWatcher: watcher,
                adoptOutdoorLighting: vi.fn(),
                clearRoomEffects: vi.fn(),
                residentSprites: new Map(),
            });
            Reflect.get(PlotScene.prototype, 'teardownInterior').call(f.scene);
            expect(watcher.destroy).toHaveBeenCalledOnce();
            expect(Reflect.get(f.scene, 'yardCampWatcher')).toBeUndefined();
            expect(f.detachYard).toHaveBeenCalledOnce();
        });

        it('goes before the room is left (leaveInterior), and after a failed handoff', async () => {
            const f = yardCampFixture();
            f.sync();
            const failure = new Error('handoff failed');
            Object.assign(f.scene, {
                player: { inputLocked: false },
                scene: { isActive: () => true },
                cameras: { main: { fadeIn: vi.fn() } },
                houseSet: {},
                walkRoom: () => undefined,
                // The Decorate door's rules are decorate-entry.spec's.
                roomDoor: () => ({ place: 'room', access: 'open' }),
                coverBefore3dLeaves: vi.fn(async () => {}),
                fadeOut: vi.fn(async () => { throw failure; }),
                suspendOutdoorLighting: vi.fn(),
            });
            Object.assign(f.scene, {
                editor: { ...Reflect.get(f.scene, 'editor'), setHouseDoor: vi.fn() },
            });
            await expect(Reflect.get(PlotScene.prototype, 'leaveInterior').call(f.scene)).rejects.toBe(failure);
            expect(f.detachYard).toHaveBeenCalledOnce();
            expect(Reflect.get(f.scene, 'detachYardCamp')).toBeUndefined();
            // The room stayed up: the editor opening again hands the camp over again.
            f.sync();
            expect(f.home3d.attachYardCamp).toHaveBeenCalledTimes(2);
            // A handoff failing with the camp attached takes it away too.
            Object.assign(f.scene, { departing: false });
            await expect(Reflect.get(PlotScene.prototype, 'handoffInterior').call(f.scene,
                async () => { throw failure; }, () => undefined, async () => undefined)).rejects.toBe(failure);
            expect(f.detachYard).toHaveBeenCalledTimes(2);
        });
    });

    it('the frame is the walker, the ghosts on this plot, the prompt, the chat and the camera, in plot px', () => {
        const f = campFixture();
        const sprite = { x: 488, y: 336 };
        const yard = { id: 'yard', w: 6, h: 6, placed: [] };
        Object.assign(f.scene, {
            player: { sprite, direction: 'up', isMoving: true, running: true },
            leader: { species: 'Pikachu', shiny: true },
            sitting: undefined,
            residentSprites: new Map(),
            interactPrompt: { text: '[E] Sign', visible: true },
            promptAnchor: { x: 300, y: 200 },
            pickupSprites: new Map([['twig-pile', {
                node: { id: 'twig-pile', itemId: 'twigs', qty: 2, x: 160, y: 360 },
                sprite: {},
            }]]),
            session: { selfId: 'me', peers: () => [{
                peerId: 'mate', name: 'Mate', species: 'Eevee', badge: '', floor: 0, hp: 1, maxHp: 1,
                x: 340, y: 264, location: 'plot', homeOwner: 'owner', homeRoom: '', dir: 'left', mv: 1, lastSeen: 0,
            }, {
                peerId: 'indoors', name: 'In', species: 'Mew', badge: '', floor: 0, hp: 1, maxHp: 1,
                x: 1, y: 1, location: 'plot', homeOwner: 'owner', homeRoom: 'main', dir: 'left', mv: 0, lastSeen: 0,
            }] },
            visits: { plotKey: () => 'owner', snapshot: () => ({ rooms: [yard] }) },
            // The yard is held to its camp's limit (#6142), read off the ground on screen.
            terrains: { def: () => terrainFor('forest') },
            gardenDay: '2026-11-04',
            cameras: { main: { scrollX: 160, scrollY: 120, width: 640, height: 360, _follow: sprite } },
        });
        // `chatBubbles` is the district's getter over its chat layer.
        Object.defineProperty(f.scene, 'chatBubbles', { value: { describe: () => [{ speakerId: 'self', text: 'hello', metrics: null }] } });
        const frame = Reflect.get(PlotScene.prototype, 'campFrame').call(f.scene);
        expect(frame).toEqual({
            terrainId: 'forest',
            leader: { species: 'Pikachu', variant: { shiny: true }, x: 488, y: 336, dir: 'up', moving: true, running: true, sitting: false },
            ghosts: [{ id: 'mate', species: 'Eevee', variant: {}, x: 340, y: 264, dir: 'left', moving: true }],
            residents: [],
            prompt: { text: '[E] Sign', x: 300, y: 200, lift: 0.25 },
            chat: [{ speaker: 'self', text: 'hello' }],
            pickups: [{ id: 'twig-pile', itemId: 'twigs', x: 160, y: 360 }],
            stageActors: [],
            camera: { x: 480, y: 300, following: true },
            garden: { yard, day: '2026-11-04' },
        });
        // The yard rides by reference: its identity is what the 3D view restages on.
        expect(frame.garden.yard).toBe(yard);
        // A cutscene's pan: the camera has let go of the walker. Its centre is
        // read off the scroll the pan writes, not the `midPoint` only a
        // rendered frame updates, which a headless step never runs.
        Object.assign(f.scene, { cameras: { main: { midPoint: { x: 480, y: 300 }, scrollX: -220, scrollY: -90, width: 640, height: 360, _follow: null } } });
        expect(Reflect.get(PlotScene.prototype, 'campFrame').call(f.scene).camera).toEqual({ x: 100, y: 90, following: false });
        // Held for a sitter is no story's: the 3D view stays with the leader.
        Object.assign(f.scene, { sitting: { at: 0 } });
        expect(Reflect.get(PlotScene.prototype, 'campFrame').call(f.scene).camera.following).toBe(true);
        // A story's cast on the stage, as copies.
        const cast = { id: '1', species: 'Lopunny', variant: { shiny: false }, x: 200, y: 210, dir: 'left', moving: true, alpha: 0.5 };
        Object.assign(f.scene, { sceneStage: { actorFrames: () => [cast] } });
        const staged = Reflect.get(PlotScene.prototype, 'campFrame').call(f.scene).stageActors;
        expect(staged).toEqual([cast]);
        expect(staged[0]).not.toBe(cast);
        // No walker: no frame.
        Object.assign(f.scene, { player: undefined });
        expect(Reflect.get(PlotScene.prototype, 'campFrame').call(f.scene)).toBeNull();
    });

    it("J outdoors asks for the camp in 3D; in the room, the room; never while UI owns input", () => {
        const outdoors = campFixture();
        Reflect.get(PlotScene.prototype, 'try3dView').call(outdoors.scene);
        expect(outdoors.camp3dWalk.to3d).toHaveBeenCalledOnce();
        expect(outdoors.home3dWalk.to3d).not.toHaveBeenCalled();

        const room = campFixture({ roomScene: true });
        Reflect.get(PlotScene.prototype, 'try3dView').call(room.scene);
        expect(room.home3dWalk.to3d).toHaveBeenCalledOnce();
        expect(room.camp3dWalk.to3d).not.toHaveBeenCalled();

        const captured = campFixture();
        Object.assign(captured.scene, { isUiCaptured: () => true });
        Reflect.get(PlotScene.prototype, 'try3dView').call(captured.scene);
        expect(captured.camp3dWalk.to3d).not.toHaveBeenCalled();
    });

    it('the real keydown listener routes HOME_VIEW_3D outdoors to the camp in 3D, and not a key repeat', async () => {
        const f = welcomeFixture();
        const keydown = vi.fn();
        Object.assign(f.scene, {
            stagingOwner: 1,
            cameras: { main: { once: vi.fn() } },
            crashReports: { reportRejection: vi.fn(() => vi.fn()) },
            loadShadowArt: vi.fn(async () => undefined),
            loadSparkleArt: vi.fn(async () => undefined),
            rollGardenDay: vi.fn(async () => undefined),
            seedCampFlowers: vi.fn(async () => undefined),
            refreshYard: vi.fn(async () => undefined),
            watchYard: vi.fn(),
            watchYardPieces: vi.fn(), watchGateBanner: vi.fn(),
            watchTable: vi.fn(),
            watchSpots: vi.fn(),
            watchYardDoor: vi.fn(),
            watchHomeSong: vi.fn(),
            createCampScenery: vi.fn(async () => undefined),
            plotRefunds: { refresh: vi.fn(async () => undefined) },
            saySettledLine: vi.fn(async () => undefined),
            // The Escape menu's Friends list: no visit owed here.
            visitRequests: { setDoor: () => () => undefined, takeOwed: () => null },
            time: { addEvent: vi.fn() },
            input: { on: vi.fn(), keyboard: { on: keydown } },
            events: { on: vi.fn(), once: vi.fn(), off: vi.fn() },
            bindings: { actionFor: vi.fn(() => INPUT_ACTIONS.HOME_VIEW_3D), buttonsFor: () => [] },
            camp3dWalk: { pilots: vi.fn(() => true), attachSource: vi.fn(() => vi.fn()), leavePlot: vi.fn(async () => {}), holdsOther: () => false, to3d: vi.fn(), isOpen: () => false, willShow: () => false, whenDrawn: async () => undefined },
        });
        await Reflect.get(PlotScene.prototype, 'onDistrictReady').call(f.scene);
        const camp3dWalk = Reflect.get(f.scene, 'camp3dWalk') as { attachSource: ReturnType<typeof vi.fn>; to3d: ReturnType<typeof vi.fn> };
        // The plot stood on a pilot camp: attached once the yard was up.
        expect(camp3dWalk.attachSource).toHaveBeenCalledOnce();
        const handler = keydown.mock.calls.find(([event]) => event === 'keydown')?.[1] as (event: KeyboardEvent) => void;
        expect(handler).toBeTypeOf('function');
        handler({ repeat: false, target: null } as unknown as KeyboardEvent);
        expect(camp3dWalk.to3d).toHaveBeenCalledOnce();
        handler({ repeat: true, target: null } as unknown as KeyboardEvent);
        expect(camp3dWalk.to3d).toHaveBeenCalledOnce();
        expect((Reflect.get(f.scene, 'home3dWalk') as { to3d: ReturnType<typeof vi.fn> }).to3d).not.toHaveBeenCalled();

        // In-game report 2026.12.19 (item 3): "every time I decorate my base,
        // I can't leave the building". Decorate clicked with the mouse keeps
        // focus, and Done hands it back to that button: a home key the button
        // does not act on (E, J, R) is still the room's. Only the activation
        // keys are the button's (`domOwnsKey`), and a text field keeps all.
        const decorate = document.createElement('button');
        document.body.append(decorate);
        try {
            handler({ key: 'j', repeat: false, target: decorate } as unknown as KeyboardEvent);
            expect(camp3dWalk.to3d).toHaveBeenCalledTimes(2);
            handler({ key: 'Enter', repeat: false, target: decorate } as unknown as KeyboardEvent);
            handler({ key: ' ', repeat: false, target: decorate } as unknown as KeyboardEvent);
            const field = document.createElement('input');
            handler({ key: 'j', repeat: false, target: field } as unknown as KeyboardEvent);
            expect(camp3dWalk.to3d).toHaveBeenCalledTimes(2);

            // In-game report 2026-12-24 (a build without the fix above): a bench
            // placed, Done, and E did nothing at it nor at the door. The key
            // is let through before any piece is looked up, so this is every
            // piece with a verb, and the way out.
            const interact = vi.fn();
            Object.assign(f.scene, { interact });
            (Reflect.get(f.scene, 'bindings') as { actionFor: ReturnType<typeof vi.fn> }).actionFor
                .mockReturnValue(INPUT_ACTIONS.HOME_INTERACT);
            handler({ key: 'e', repeat: false, target: decorate } as unknown as KeyboardEvent);
            expect(interact).toHaveBeenCalledOnce();
        } finally {
            decorate.remove();
        }
    });

    it('every road off the camp awaits leavePlot first: the door, a Friend Area, an exit', async () => {
        const f = campFixture();
        const order: string[] = [];
        f.camp3dWalk.leavePlot.mockImplementation(async () => { order.push('leave'); });
        const player = { sprite: {}, inputLocked: false };
        Object.assign(f.scene, {
            player,
            departing: false,
            scene: { isActive: () => true },
            fadeOut: vi.fn(async () => { order.push('fade'); }),
            transitionToLazy: vi.fn(async () => { order.push('transition'); }),
            transitionToKey: vi.fn(() => { order.push('transition'); }),
        });
        await (f.scene as unknown as { visitCamp(slug: string): Promise<boolean> }).visitCamp('tiny-woods');
        expect(order).toEqual(['leave', 'fade', 'transition']);

        // A road out: leavePlot, then a handoff that constructs the square
        // if this visit never came through it (`transitionTo`, owner prod
        // 2026-11-28: a skipped tutorial reaches the camp without it).
        order.length = 0;
        const transitionTo = vi.fn(async () => { order.push('transition'); });
        Object.assign(f.scene, { departing: true, transitionTo });
        await Reflect.get(PlotScene.prototype, 'departTo').call(f.scene, { to: 'HubWorld', spawnOnArrival: 'plot' });
        expect(order).toEqual(['leave', 'transition']);
        expect(transitionTo).toHaveBeenCalledWith('HubWorld', { from: 'plot' });
        // Given back while leavePlot was still on its way (`runDeparture`'s
        // time limit): the late leavePlot must not walk out after all.
        order.length = 0;
        Object.assign(f.scene, { departing: false });
        await Reflect.get(PlotScene.prototype, 'departTo').call(f.scene, { to: 'HubWorld', spawnOnArrival: 'plot' });
        expect(order).toEqual(['leave']);

        // The door: a cancelled swing never leaves; an open one leaves before the fade and hand-off.
        order.length = 0;
        const visuals = { play: vi.fn(async () => { order.push('door'); return 'cancelled'; }), stage: vi.fn() };
        Object.assign(f.scene, {
            departing: false,
            stagingGeneration: 1,
            visits: { operation: () => 1 },
            houseVisuals: visuals,
            handoffInterior: vi.fn(async () => { order.push('handoff'); }),
        });
        await Reflect.get(PlotScene.prototype, 'enterInterior').call(f.scene);
        expect(order).toEqual(['door']);
        expect(Reflect.get(f.scene, 'departing')).toBe(false);
        order.length = 0;
        visuals.play.mockImplementation(async () => { order.push('door'); return 'open'; });
        await Reflect.get(PlotScene.prototype, 'enterInterior').call(f.scene);
        expect(order).toEqual(['door', 'leave', 'handoff']);
    });
});


// ─── ground pickups (ticket #3303, step 6) ───
import { TestBed } from '@angular/core/testing';
import { CampPickupsService } from '../services/camp-pickups.service';
import { GardenService } from '../services/garden.service';
import { HomeTerrainService } from '../services/home-terrain.service';
import { HomeVisitStore } from '../services/home-visit.store';
import { ItemGrantService } from '../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { campPickupsFor, CAMP_PICKUP_KEYS } from '../../../shared/config/camp/camp-pickups.config';
import { PICKUP_SFX } from '../../../shared/config/pickup-sfx.config';
import { getItemDef } from '../../../shared/config/item-registry';
import { HOME_INTERACT, VISITOR_REFUSAL_KEY } from '../lib/home-interact';
import { yardWalkerDepth } from './yard-set';
import type { HomeInteraction } from '../lib/home-interact';

describe('ground pickups on the plot (#3303 step 6)', () => {
    const forest = campPickupsFor('forest');
    const twigs = forest.find(node => node.itemId === 'twigs')!;
    const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

    /**
     * The scene over the REAL `CampPickupsService` and its real rules, with
     * the save, the garden's day and the grant faked: so "gone after the
     * take, back after the roll" is the service's own answer, not a stub's.
     */
    function pickupFixture() {
        let records: Record<string, unknown> = {};
        let day = '2026-11-02';
        let rolledDay = day;
        const visiting = signal(false);
        const grant = vi.fn(async () => 'bag' as const);
        const garden = {
            today: async () => day,
            rollToToday: vi.fn(async () => {
                const rolled = rolledDay !== day;
                rolledDay = day;
                return { rolled, dayKey: day, events: [], firstBlooms: [], tickets: 0, completed: [], rained: false };
            }),
        };
        const visits = { readOnly: visiting, plotKey: () => 'me' };
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [
            CampPickupsService,
            TownRecordsService,
            { provide: ServerClock, useValue: { now: () => new Date(`${day}T12:00:00Z`) } },
            { provide: SaveService, useValue: {
                getTownRecords: async () => copy(records),
                mutateTownRecords: async <T>(fn: (current: typeof records) => { patch: typeof records; result: T }) => {
                    const next = fn(copy(records));
                    records = { ...records, ...copy(next.patch) };
                    return next.result;
                },
            } },
            { provide: GardenService, useValue: garden },
            { provide: HomeTerrainService, useValue: { terrain: signal<TerrainId>('forest') } },
            { provide: HomeVisitStore, useValue: visits },
            { provide: ItemGrantService, useValue: { grant } },
        ] });
        const campPickups = TestBed.inject(CampPickupsService);

        const sprites: { x: number; y: number; texture: string; depth: number; destroy: ReturnType<typeof vi.fn> }[] = [];
        const image = vi.fn((x: number, y: number, texture: string) => {
            const sprite = { x, y, texture, depth: 0, destroy: vi.fn(), setDepth(depth: number) { sprite.depth = depth; return sprite; } };
            sprites.push(sprite);
            return sprite;
        });
        const say = vi.fn(async (_lines: string[]) => ({}));
        const play = vi.fn(async () => undefined);
        const scene = Object.create(PlotScene.prototype) as PlotScene;
        Object.assign(scene, { view2d: { camp: () => false, room: () => false } });
        Object.assign(scene, {
            roomScene: false,
            terrain: terrainFor('forest'),
            scene: { isActive: () => true },
            stagingGeneration: 1,
            mapPreview: { active: () => false },
            campPickups,
            garden,
            visits,
            pickupSprites: new Map(),
            pickupBusy: false,
            anchors: { door: { x: 260, y: 180 } },
            yardOrigin: { x: 200, y: 120 },
            add: { image, circle: vi.fn() },
            textures: { exists: () => true },
            trans: { instant: (key: string, params?: Record<string, string>) => (params ? `${key} ${JSON.stringify(params)}` : key) },
            storySay: { say },
            battleSfx: { play },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            refreshInterior: vi.fn(),
            refreshYard: vi.fn(async () => undefined),
        });
        const call = <T>(name: string, ...args: unknown[]): T => Reflect.get(PlotScene.prototype, name).call(scene, ...args) as T;
        const targets = () => call<{ key: string; x: number; y: number }[]>('promptTargets');
        const pickupKeys = () => targets().map(target => target.key).filter(key => key.startsWith('pickup:'));
        return {
            scene, call, targets, pickupKeys, sprites, image, say, play, grant, garden, visiting,
            records: () => records,
            nextDay: () => { day = '2026-11-03'; },
        };
    }

    afterEach(() => TestBed.resetTestingModule());

    it('draws every available node with its item sprite, and offers each as a walk-up anchor', async () => {
        const f = pickupFixture();
        await f.call('refreshPickups');

        expect(f.sprites.map(({ x, y, texture }) => ({ x, y, texture }))).toEqual(forest.map(node => ({
            x: node.x, y: node.y, texture: getItemDef(node.itemId)!.texture,
        })));
        // Y-sorted with the walker, just under one standing on the same row.
        expect(f.sprites[0].depth).toBeLessThan(yardWalkerDepth(120, forest[0].y));
        expect(f.sprites[0].depth).toBeCloseTo(yardWalkerDepth(120, forest[0].y) - 0.001, 6);
        // The camp's own anchors stay, and each node is one more at its own point.
        expect(f.targets()).toEqual([
            { key: 'door', x: 260, y: 180 },
            ...forest.map(node => ({ key: `pickup:${node.id}`, x: node.x, y: node.y })),
        ]);
        // A second read draws nothing twice.
        await f.call('refreshPickups');
        expect(f.image).toHaveBeenCalledTimes(forest.length);
    });

    it('draws a stand-in disc where the item sprite did not load, rather than nothing', async () => {
        const f = pickupFixture();
        const disc = { setDepth: () => disc, destroy: vi.fn() };
        const circle = vi.fn(() => disc);
        Object.assign(f.scene, { textures: { exists: () => false }, add: { image: f.image, circle } });
        await f.call('refreshPickups');
        expect(f.image).not.toHaveBeenCalled();
        expect(circle).toHaveBeenCalledTimes(forest.length);
        expect(f.pickupKeys()).toHaveLength(forest.length);
    });

    it("prompts with HOME_INTERACT.pickup's verb name", async () => {
        const f = pickupFixture();
        await f.call('refreshPickups');
        expect(f.call('promptLabel', `pickup:${twigs.id}`)).toBe(HOME_INTERACT.pickup.nameKey);
        expect(f.call('promptLabel', `pickup:${twigs.id}`)).toBe('story.home.interact.verb.pickup');
    });

    it('a press takes the node: the grant, its sound, the line, and the sprite goes', async () => {
        const f = pickupFixture();
        await f.call('refreshPickups');
        const drawn = f.sprites.find(sprite => sprite.x === twigs.x && sprite.y === twigs.y)!;

        const result = await f.call<Promise<unknown>>('debugTakePickup', twigs.id);

        expect(result).toMatchObject({ ok: true, node: twigs, dayKey: '2026-11-02', regrowsOn: '2026-11-03', grant: 'bag' });
        expect(f.grant).toHaveBeenCalledWith({
            id: `pickup:forest:${twigs.id}:2026-11-02`, itemId: 'twigs', qty: twigs.qty, source: 'pickup',
        });
        expect(f.play).toHaveBeenCalledExactlyOnceWith(PICKUP_SFX.item.key, { volume: PICKUP_SFX.item.volume });
        expect(f.say).toHaveBeenCalledOnce();
        expect(f.say.mock.calls[0][0]).toEqual([
            `${CAMP_PICKUP_KEYS.taken} ${JSON.stringify({ item: 'Twigs', qty: String(twigs.qty) })}`,
        ]);
        expect(drawn.destroy).toHaveBeenCalledOnce();
        expect(f.pickupKeys()).not.toContain(`pickup:${twigs.id}`);
        expect(f.pickupKeys()).toHaveLength(forest.length - 1);
        expect(f.call<{ id: string }[]>('debugPickups').map(node => node.id)).not.toContain(twigs.id);
    });

    it('the walk-up anchor is the same press, and a second one the same day says the node is regrowing', async () => {
        const f = pickupFixture();
        await f.call('refreshPickups');
        expect(f.call('openAnchor', `pickup:${twigs.id}`)).toBe(true);
        await vi.waitFor(() => expect(f.grant).toHaveBeenCalledOnce());
        await vi.waitFor(() => expect(f.say).toHaveBeenCalledOnce());

        const again = await f.call<Promise<unknown>>('debugTakePickup', twigs.id);
        expect(again).toEqual({ ok: false, reason: 'regrowing', regrowsOn: '2026-11-03' });
        expect(f.grant).toHaveBeenCalledOnce();
        expect(f.play).toHaveBeenCalledOnce();
        expect(f.say.mock.calls[1][0]).toEqual([CAMP_PICKUP_KEYS.regrowing]);
    });

    it('refuses a visitor OUT LOUD, takes nothing, and draws no pickup on somebody else\'s camp', async () => {
        const f = pickupFixture();
        await f.call('refreshPickups');
        f.visiting.set(true);
        // A visit begun on this same ground: the yard watcher re-syncs.
        f.call('syncPickups');
        expect(f.pickupKeys()).toEqual([]);
        expect(f.sprites.every(sprite => sprite.destroy.mock.calls.length === 1)).toBe(true);

        expect(f.call('openAnchor', `pickup:${twigs.id}`)).toBe(true);
        await vi.waitFor(() => expect(f.say).toHaveBeenCalledOnce());
        expect(f.say.mock.calls[0][0]).toEqual([VISITOR_REFUSAL_KEY]);
        await expect(f.call<Promise<unknown>>('debugTakePickup', twigs.id)).resolves.toBeNull();
        expect(f.grant).not.toHaveBeenCalled();
        expect(f.play).not.toHaveBeenCalled();
        expect(f.records()).toEqual({});
    });

    it('is gone after the take and back after the next day roll', async () => {
        const f = pickupFixture();
        await f.call('refreshPickups');
        await f.call('debugTakePickup', twigs.id);
        expect(f.pickupKeys()).not.toContain(`pickup:${twigs.id}`);

        // The day timer's roll on the same day: nothing moved, nothing re-read.
        await f.call('rollGardenDay');
        expect(f.pickupKeys()).not.toContain(`pickup:${twigs.id}`);

        f.nextDay();
        await f.call('rollGardenDay');
        expect(f.garden.rollToToday).toHaveBeenCalled();
        expect(f.pickupKeys()).toContain(`pickup:${twigs.id}`);
        expect(f.pickupKeys()).toHaveLength(forest.length);
        // Drawn again: a fresh sprite at the node, alongside the others' first.
        expect(f.image).toHaveBeenCalledTimes(forest.length + 1);
        expect(f.image).toHaveBeenLastCalledWith(twigs.x, twigs.y, getItemDef('twigs')!.texture);
    });

    it("the day timer's no-op roll keeps the record of the morning that rolled", async () => {
        const f = pickupFixture();
        const lastRoll = () => Reflect.get(f.scene, 'lastRoll') as { rolled: boolean; dayKey: string } | undefined;
        f.nextDay();
        await f.call('rollGardenDay');
        expect(lastRoll()).toMatchObject({ rolled: true, dayKey: '2026-11-03' });

        // The next tick on the same day finds the pointer already there.
        await f.call('rollGardenDay');
        expect(f.garden.rollToToday).toHaveBeenCalledTimes(2);
        expect(lastRoll()).toMatchObject({ rolled: true, dayKey: '2026-11-03' });
    });

    it('no furniture verb dispatches to pickup: the case exists and spends nothing', () => {
        const f = pickupFixture();
        const interaction = {
            kind: 'verb',
            target: { verb: HOME_INTERACT.pickup },
        } as unknown as HomeInteraction;
        expect(f.call('dispatch', interaction, { x: 0, y: 0 })).toBe(false);
        expect(f.say).not.toHaveBeenCalled();
    });
});

// ─── the pilot camp's prop colliders (ticket #3303, step 3) ───
import { terrainObstacles } from '../../../../testing/home-zone-maps';
import { getHouse } from '../../../shared/config/home/house-registry';
import { yardOrigin } from './base-ground';
import { houseColliderBoxes, plotPropColliders, yardPieceBox, type PlotHouse } from './plot-prop-colliders';
import { houseModelSetbackWorld } from '../lib/house-model-footprint';
import { exteriorSize } from '../../../shared/lib/home-layout/placement';
import type { YardBox } from '../view-3d/rooms/pack-yard-plot';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';

describe('the outdoor plot stands its props up as solid on a pilot camp', () => {
    function propFixture(opts: { terrain?: TerrainId; roomScene?: boolean; drawn?: boolean; placed?: PlacedItem[]; dressing?: PlacedItem[]; walls?: YardBox[] } = {}) {
        const terrain = opts.terrain ?? 'forest';
        const fixture = terrainObstacles(terrain);
        const at = (name: string) => {
            const point = fixture.stations!.find(station => station.name === name)!;
            return { x: point.x, y: point.y };
        };
        const door = at('house');
        const groups: { boxes: { x: number; y: number; w: number; h: number }[]; destroy: ReturnType<typeof vi.fn> }[] = [];
        const colliders: { world: object | null; active: boolean; destroy: ReturnType<typeof vi.fn> }[] = [];
        const add = {
            rectangle: (x: number, y: number, w: number, h: number) => ({ box: { x: x - w / 2, y: y - h / 2, w, h } }),
            circle: () => ({ body: { setCircle: () => {} } }),
            graphics: () => ({}),
        };
        const physics = {
            add: {
                staticGroup: () => {
                    const group = { boxes: [] as { x: number; y: number; w: number; h: number }[], destroy: vi.fn(), add: (shape: { box: { x: number; y: number; w: number; h: number } }) => { group.boxes.push(shape.box); } };
                    groups.push(group);
                    return group;
                },
                existing: () => {},
                collider: vi.fn(() => {
                    const collider = { world: {} as object | null, active: true, destroy: vi.fn(() => { collider.world = null; }) };
                    colliders.push(collider);
                    return collider;
                }),
            },
        };
        // The tier-1 default, the size `yardOrigin(door, 1)` below centres on the door.
        const room: RoomLayout = { id: 'exterior', ...exteriorSize(1), placed: opts.placed ?? [] };
        const house = getHouse('house')!;
        const scene = Object.create(PlotScene.prototype) as PlotScene;
        Object.assign(scene, { view2d: { camp: () => false, room: () => false } });
        Object.assign(scene, {
            roomScene: opts.roomScene ?? false,
            terrain: terrainFor(terrain),
            scene: { isActive: () => true },
            add,
            physics,
            player: { sprite: {} },
            anchors: { door, sign: at('sign') },
            yardOrigin: yardOrigin(door, 1),
            map: {
                colliders: fixture.colliders,
                widthPx: fixture.mapWidth,
                heightPx: fixture.mapHeight,
                anchors: new Map([['spawn', at('spawn')]]),
                stations: [{ name: 'sign', ...at('sign') }],
                exits: new Map([['hub', fixture.exits!.find(rect => rect.name === 'hub')!]]),
            },
            spawnPoint: at('spawn'),
            exitRects: new Map([['hub', fixture.exits!.find(rect => rect.name === 'hub')!]]),
            sheetLoader: { exists: () => opts.drawn ?? true },
            viewStructure: () => house,
            standingStructure: () => house,
            yardRoom: () => room,
            yardPieces: { walls: () => opts.walls ?? [] },
            yardSize: () => exteriorSize(1),
            // The camp's own pieces (the Forest's campfire): none unless a
            // test asks, and drawn by a spy rather than the yard's builder.
            campDressing: () => opts.dressing ?? [],
            drawDressing: vi.fn(),
        });
        const refresh = () => Reflect.get(PlotScene.prototype, 'refreshPropColliders').call(scene);
        const drawDressing = Reflect.get(scene, 'drawDressing') as ReturnType<typeof vi.fn>;
        // The house as the scene hands it to the colliders: its model's ground, fitted (`fittedHouse`).
        const fitted = (Reflect.get(PlotScene.prototype, 'fittedHouse') as (h: typeof house) => { house: PlotHouse }).call(scene, house).house;
        return { scene, groups, colliders, physics, refresh, door, house: fitted, room, drawDressing };
    }

    const crate = (x: number, y: number): PlacedItem => ({ instanceId: `crate-${x}-${y}`, furnitureId: 'crate', x, y, rot: 0, layer: 'object' });
    /** Boxes to a micro-px, since the fake stands each up by its centre and back (the model's ground is not whole px). */
    const near = (boxes: readonly ({ x: number; y: number; w: number; h: number } | null)[]) =>
        boxes.map(box => box && { x: Math.round(box.x * 1e6) / 1e6, y: Math.round(box.y * 1e6) / 1e6, w: Math.round(box.w * 1e6) / 1e6, h: Math.round(box.h * 1e6) / 1e6 });

    it('on Forest: the house foot box and each standing piece, collided against the walker', () => {
        const f = propFixture({ placed: [crate(0, 4), { instanceId: 'bed', furnitureId: 'flowers_town_3', x: 4, y: 4, rot: 0, layer: 'floor' }] });
        f.refresh();
        expect(f.groups).toHaveLength(1);
        expect(near(f.groups[0].boxes)).toEqual(near([
            ...houseColliderBoxes(f.door, f.house),
            yardPieceBox(crate(0, 4), Reflect.get(f.scene, 'yardOrigin')),
        ]));
        expect(f.physics.add.collider).toHaveBeenCalledExactlyOnceWith(Reflect.get(f.scene, 'player').sprite, f.groups[0]);
        expect(Reflect.get(f.scene, 'propCollider')).toBe(f.colliders[0]);
    });

    it('a piece of the packs out there is solid where it stands, meters from the yard’s middle', () => {
        const f = propFixture({ walls: [{ minX: -3.5, minZ: 0.5, maxX: -2.5, maxZ: 1.5 }] });
        f.refresh();
        const { x, y } = Reflect.get(f.scene, 'yardOrigin') as { x: number; y: number };
        expect(near(f.groups[0].boxes)).toEqual(near([...houseColliderBoxes(f.door, f.house), { x, y: y + 4 * 16, w: 16, h: 16 }]));
    });

    it('sits on the nearest seat of the packs’ within a step, as high as it is, and stands up where it came from', () => {
        const seat = vi.fn(() => ({ x: -3, z: 1, faceX: -1, faceZ: 0, lift: 0.22 }));
        const bench = { minX: -3.5, minZ: 0.5, maxX: -2.5, maxZ: 1.5, seat };
        const f = propFixture({ walls: [{ minX: -2.4, minZ: 0.5, maxX: -2, maxZ: 1.5 }, bench] });
        const { x, y } = Reflect.get(f.scene, 'yardOrigin') as { x: number; y: number };
        const at = (mx: number, mz: number) => ({ x: x + (mx + 3.5) * 16, y: y + (mz + 3.5) * 16 });
        const chain = { setDepth: vi.fn(() => chain), setVisible: vi.fn(() => chain), setPosition: vi.fn() };
        const sprite = Object.assign({ ...at(-3, 2), depth: 1, visible: true }, chain, {
            setPosition: (nx: number, ny: number) => Object.assign(sprite, { x: nx, y: ny }), setDepth: () => sprite, setVisible: () => sprite,
        });
        const face = vi.fn();
        Object.assign(f.scene, { player: { sprite, face, direction: 'down' }, cameras: { main: { stopFollow: vi.fn(), startFollow: vi.fn() } }, leader: null, bodyAnimation: () => null, roomAnnouncer: { announce: vi.fn(async () => undefined) }, inputDevice: { device: () => 'keyboard' }, storyText: (key: string) => key });
        const call = (name: string, ...args: unknown[]) => (Reflect.get(PlotScene.prototype, name) as (...all: unknown[]) => unknown).call(f.scene, ...args);
        const far = at(-3, 3.4);
        expect(call('yardUseAt', far.x, far.y)).toBeUndefined();
        expect(call('yardUseAt', sprite.x, sprite.y)).toBe(bench);

        call('sitOutside', bench);
        expect(seat).toHaveBeenCalledWith({ x: expect.closeTo(-3), z: expect.closeTo(2) });
        expect({ x: sprite.x, y: sprite.y }).toEqual(at(-3, 1));
        expect(face).toHaveBeenLastCalledWith('left');
        expect(call('leaderFrame')).toMatchObject({ sitting: false, lift: 0.22 });
        call('standUp');
        expect({ x: sprite.x, y: sprite.y }).toEqual(at(-3, 2));
        expect(call('leaderFrame')).not.toHaveProperty('lift');
    });

    it('hangs no prompt over whoever sits, says once how to get up, and offers the seat again the moment they stand', () => {
        for (const [device, words] of [['keyboard', 'packRooms.use.seated'], ['touch', 'packRooms.tap.seated'], ['gamepad', 'packRooms.pad.seated X button']] as const) {
            const bench = { minX: -3.5, minZ: 0.5, maxX: -2.5, maxZ: 1.5, seat: () => ({ x: -3, z: 1, faceX: 0, faceZ: 1, lift: 0.22 }) };
            const f = propFixture({ walls: [bench] });
            const { x, y } = Reflect.get(f.scene, 'yardOrigin') as { x: number; y: number };
            const sprite = { x: x + 0.5 * 16, y: y + 5.5 * 16, depth: 1, visible: true, setPosition: (nx: number, ny: number) => Object.assign(sprite, { x: nx, y: ny }), setDepth: () => sprite, setVisible: () => sprite };
            const prompt = { text: '', visible: false, setText: (text: string) => Object.assign(prompt, { text }), setVisible: (visible: boolean) => Object.assign(prompt, { visible }) };
            const announce = vi.fn(async () => undefined);
            Object.assign(f.scene, {
                player: { sprite, face: vi.fn(), direction: 'down' }, cameras: { main: { stopFollow: vi.fn(), startFollow: vi.fn() } },
                interactPrompt: prompt, roomAnnouncer: { announce }, promptTargets: () => [], nearestExitTarget: () => null, isUiCaptured: () => false, dialogBusy: false,
                storyText: (key: string, params?: { use: string }) => (params?.use ? `${key} ${params.use}` : key),
                inputDevice: { device: () => device, spokenBinding: () => 'X button', boundWorldPrompt: (label: string) => `[E] ${label}` },
            });
            const call = (name: string, ...args: unknown[]) => (Reflect.get(PlotScene.prototype, name) as (...all: unknown[]) => unknown).call(f.scene, ...args);
            call('updatePrompt');
            expect(prompt).toMatchObject({ visible: true, text: '[E] story.home.interact.verb.sit' });

            call('sitOutside', bench);
            for (let i = 0; i < 3; i++) call('updatePrompt');
            expect(prompt.visible).toBe(false);
            // The camp's and the room's 3D views draw what this says.
            expect(call('promptFrameInput')).toMatchObject({ visible: false });
            expect(announce).toHaveBeenCalledExactlyOnceWith(words, 'polite');

            call('standUp');
            call('updatePrompt');
            expect(prompt).toMatchObject({ visible: true, text: '[E] story.home.interact.verb.sit' });
        }
    });

    it('is exactly what the pure module answers for the same camp', () => {
        // The 7×7 yard's door cell is (3,3) and its porch (3,4).
        const f = propFixture({ placed: [crate(0, 4), crate(3, 3), crate(3, 4)] });
        f.refresh();
        const map = Reflect.get(f.scene, 'map') as { colliders: never; widthPx: number; heightPx: number; anchors: Map<string, { x: number; y: number }> };
        const expected = plotPropColliders({
            door: f.door,
            house: f.house,
            placed: f.room.placed,
            origin: Reflect.get(f.scene, 'yardOrigin'),
            map,
            spawn: map.anchors.get('spawn')!,
            stations: [Reflect.get(f.scene, 'anchors').sign],
            exit: (Reflect.get(f.scene, 'exitRects') as Map<string, never>).get('hub'),
        });
        // The doorway and porch crates yield; the corner one stands.
        expect(expected.skipped).toEqual(['crate-3-3', 'crate-3-4']);
        expect(near(f.groups[0].boxes)).toEqual(near(expected.colliders.map(({ x, y, w, h }) => ({ x, y, w, h }))));
    });

    it('the campfire is solid where it is drawn, and only the pieces that stand are drawn', () => {
        const fire: PlacedItem = { instanceId: 'dressing:campfire', furnitureId: 'campfire', x: 4, y: 4, rot: 0, layer: 'object' };
        const f = propFixture({ placed: [], dressing: [fire] });
        f.refresh();
        const map = Reflect.get(f.scene, 'map') as { colliders: never; widthPx: number; heightPx: number; anchors: Map<string, { x: number; y: number }> };
        const expected = plotPropColliders({
            door: f.door,
            house: f.house,
            placed: [],
            origin: Reflect.get(f.scene, 'yardOrigin'),
            map,
            spawn: map.anchors.get('spawn')!,
            stations: [Reflect.get(f.scene, 'anchors').sign],
            exit: (Reflect.get(f.scene, 'exitRects') as Map<string, never>).get('hub'),
            dressing: [fire],
        });
        expect(expected.dressing.map(piece => piece.instanceId)).toEqual(['dressing:campfire']);
        expect(near(f.groups[0].boxes)).toEqual(near(expected.colliders.map(({ x, y, w, h }) => ({ x, y, w, h }))));
        expect(f.drawDressing).toHaveBeenLastCalledWith([fire]);
    });

    it('rebuilds on every yard change, letting the old group and collider go first', () => {
        const f = propFixture({ placed: [crate(0, 4)] });
        f.refresh();
        f.room.placed = [crate(0, 4), crate(4, 4)];
        f.refresh();
        expect(f.groups).toHaveLength(2);
        expect(f.groups[0].destroy).toHaveBeenCalledExactlyOnceWith(true, true);
        expect(f.colliders[0].destroy).toHaveBeenCalledOnce();
        expect(f.groups[1].boxes).toHaveLength(houseColliderBoxes(f.door, f.house).length + 2);
        expect(Reflect.get(f.scene, 'propCollider')).toBe(f.colliders[1]);
    });

    it('no house box while the house is not drawn', () => {
        const f = propFixture({ drawn: false, placed: [crate(0, 4)] });
        f.refresh();
        expect(f.groups[0].boxes).toHaveLength(1);
    });

    it('nothing in the room', () => {
        for (const f of [propFixture({ roomScene: true, placed: [crate(0, 4)] })]) {
            f.refresh();
            expect(f.groups).toEqual([]);
            expect(f.physics.add.collider).not.toHaveBeenCalled();
            expect(Reflect.get(f.scene, 'propObstacles')).toBeUndefined();
        }
    });

    it('a walker sat on a yard bench is not pushed off it', () => {
        const f = propFixture({ placed: [crate(0, 4)] });
        Object.assign(f.scene, { sitting: { x: 0, y: 0, depth: 0, shadowDepth: 0, visible: true, at: 0 } });
        f.refresh();
        expect(f.colliders[0].active).toBe(false);
    });

    it('a rebuilt walker sprite is collided against the props again', () => {
        const f = propFixture({ placed: [crate(0, 4)] });
        f.refresh();
        const sprite = {};
        Object.assign(f.scene, { player: { sprite } });
        Reflect.get(PlotScene.prototype, 'attachPlayerCollider').call(f.scene);
        expect(f.colliders[0].destroy).toHaveBeenCalledOnce();
        expect(f.physics.add.collider).toHaveBeenLastCalledWith(sprite, f.groups[0]);
    });
});

describe('padStandsUp: what of a pad stands a seated leader up (Discord pass 2026-12-06)', () => {
    /** A pad at rest, then whatever the case changes. */
    function pad(change: { axes?: readonly number[]; pressed?: number } = {}): Gamepad {
        const buttons = Array.from({ length: 17 }, (_, index) => ({ pressed: index === change.pressed, touched: false, value: index === change.pressed ? 1 : 0 }));
        return { axes: change.axes ?? [0, 0, 0, 0], buttons, connected: true } as unknown as Gamepad;
    }

    it('no pad, or one at rest, leaves the leader seated', () => {
        expect(padStandsUp(null)).toBe(false);
        expect(padStandsUp(pad())).toBe(false);
        // Drift inside the deadzone is no press.
        expect(padStandsUp(pad({ axes: [0.1, -0.1, 0, 0] }))).toBe(false);
    });

    it('any button stands them up, as before', () => {
        expect(padStandsUp(pad({ pressed: 0 }))).toBe(true);
    });

    it("the stick does too: the touch deck's only way to walk, which kept a phone player in the chair after 3D sat them down", () => {
        expect(padStandsUp(pad({ axes: [0, 1, 0, 0] }))).toBe(true);
        expect(padStandsUp(pad({ axes: [-0.8, 0, 0, 0] }))).toBe(true);
    });
});

import { Scenes } from '../../../shared/enums/scenes';
import { HOME_3D_WALK } from '../config/home-3d-walk.config';
import { DoorHandoffRefused, DoorStepTimeout } from './room-input';

describe('leaving the house never strands a locked walker (Discord 2026-12-07, #6016)', () => {
    afterEach(() => vi.useRealTimers());

    /** What the cases read of the scene: its own fields are private, so not `PlotScene &`. */
    interface DoorScene {
        departing: boolean; restaging: boolean; stagingGeneration: number;
        player: { inputLocked: boolean }; leavingFor?: string;
    }

    /**
     * A room in 3D walk mode with the walker on its front door: every step of
     * the way out is the real one down to the services, whose stand-ins the
     * cases make fail.
     */
    function doorFixture() {
        const sceneLoading = { begin: vi.fn(), whenCoverPainted: vi.fn(async () => undefined), abandon: vi.fn() };
        const home3dWalk = {
            isOpen: () => true, leaveRoom: vi.fn(async (_endVisit?: boolean) => undefined), enterRoom: vi.fn(),
            willShow: () => false, whenDrawn: async () => undefined,
        };
        const camp3dWalk = { isOpen: () => false, leavePlot: vi.fn(async () => undefined) };
        const editor = { open: () => false, setHouseDoor: vi.fn() };
        const reported: unknown[] = [];
        const crashReports = {
            reportRejection: vi.fn((_where: string) => (error: unknown) => { reported.push(error); }),
            addBreadcrumb: vi.fn(),
        };
        const door = { place: 'room', access: 'open' };
        const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
            view2d: { camp: () => false, room: () => false },
            roomScene: true, interiorOpen: true, interiorEnteredAt: 0, houseSet: {},
            departing: false, restaging: false, dialogBusy: false, visitBusy: false, digging: undefined,
            stagingGeneration: 1,
            player: { inputLocked: false },
            scene: { isActive: () => true, key: Scenes.HomeRoom },
            sceneLoading, home3dWalk, camp3dWalk, editor, crashReports,
            home3d: { isOpen: () => false },
            isUiCaptured: () => false,
            atInnerDoor: () => null,
            atDoor: () => true,
            walkRoom: () => ({ id: 'main', w: 6, h: 6, placed: [] }),
            roomDoor: () => door,
            leaveYardCamp: vi.fn(),
            fadeOut: vi.fn(async () => undefined),
            suspendOutdoorLighting: vi.fn(),
            resumeOutdoorLighting: vi.fn(),
            cameras: { main: { fadeIn: vi.fn() } },
            // A handoff Phaser took: the room is on its way out (`BaseScene.handingOff`).
            transitionTo: vi.fn(async function (this: DoorScene, _key: Scenes, _data?: object) { this.leavingFor = Scenes.Plot; }),
        }) as DoorScene;
        const press = () => Reflect.get(PlotScene.prototype, 'interact').call(scene);
        const transitionTo = Reflect.get(scene, 'transitionTo') as ReturnType<typeof vi.fn>;
        return { scene, sceneLoading, home3dWalk, camp3dWalk, editor, crashReports, reported, door, press, transitionTo };
    }

    type Door = ReturnType<typeof doorFixture>;

    /** What a failed walk out must have given back, and that the door then works. */
    async function expectGivenBackThenLeaves(f: Door, failure: unknown): Promise<void> {
        expect(f.reported).toEqual([failure]);
        expect(f.crashReports.reportRejection).toHaveBeenCalledWith('PlotScene.leaveInterior');
        expect(f.scene.departing).toBe(false);
        expect(f.scene.player.inputLocked).toBe(false);
        expect(f.sceneLoading.abandon).toHaveBeenCalledWith(Scenes.Plot);
        expect(f.home3dWalk.enterRoom).toHaveBeenCalledOnce();
        expect(f.editor.setHouseDoor).toHaveBeenLastCalledWith(f.door, f.scene);
        expect(f.transitionTo).not.toHaveBeenCalled();
        // A second press goes out.
        f.press();
        await vi.waitFor(() => expect(f.transitionTo).toHaveBeenCalledExactlyOnceWith(Scenes.Plot, { from: 'room' }));
        expect(f.reported).toHaveLength(1);
    }

    it("the room's 3D view failing to go", async () => {
        const f = doorFixture();
        const failure = new Error('dispose threw');
        f.home3dWalk.leaveRoom.mockRejectedValueOnce(failure);
        f.press();
        await vi.waitFor(() => expect(f.reported).toHaveLength(1));
        expect(f.home3dWalk.leaveRoom).toHaveBeenCalledWith(true);
        await expectGivenBackThenLeaves(f, failure);
    });

    it('the curtain failing to cover the room', async () => {
        const f = doorFixture();
        const failure = new Error('curtain gone');
        f.sceneLoading.whenCoverPainted.mockRejectedValueOnce(failure);
        f.press();
        await vi.waitFor(() => expect(f.reported).toHaveLength(1));
        expect(f.sceneLoading.begin).toHaveBeenCalledWith(Scenes.Plot, { cover: true });
        expect(f.home3dWalk.leaveRoom).not.toHaveBeenCalled();
        await expectGivenBackThenLeaves(f, failure);
    });

    it('a handoff the scene manager refused gives the walker back too', async () => {
        const f = doorFixture();
        f.transitionTo.mockImplementationOnce(async () => undefined);
        f.press();
        await vi.waitFor(() => expect(f.reported).toHaveLength(1));
        expect(f.reported[0]).toBeInstanceOf(DoorHandoffRefused);
        // `handoffInterior` gave back the walker, the light and the walk mode; the curtain is lifted here.
        expect(f.scene.departing).toBe(false);
        expect(f.scene.restaging).toBe(false);
        expect(f.scene.player.inputLocked).toBe(false);
        expect(f.sceneLoading.abandon).toHaveBeenCalledWith(Scenes.Plot);
        expect(f.home3dWalk.enterRoom).toHaveBeenCalledOnce();
        f.press();
        await vi.waitFor(() => expect(f.transitionTo).toHaveBeenCalledTimes(2));
        expect(f.reported).toHaveLength(1);
    });

    it('a failure in a scene that has moved on gives nothing back: the scene is not this walk\'s any more', async () => {
        const f = doorFixture();
        const failure = new Error('dispose threw');
        f.home3dWalk.leaveRoom.mockImplementationOnce(async () => {
            f.scene.stagingGeneration++;
            throw failure;
        });
        f.press();
        await vi.waitFor(() => expect(f.reported).toEqual([failure]));
        expect(f.scene.departing).toBe(true);
        expect(f.sceneLoading.abandon).not.toHaveBeenCalled();
        expect(f.home3dWalk.enterRoom).not.toHaveBeenCalled();
    });

    it('the walk in from the camp gives the walker back when the camp\'s view never goes', async () => {
        vi.useFakeTimers();
        const visuals = { play: vi.fn(async () => 'skipped'), stage: vi.fn() };
        const camp3dWalk = {
            isOpen: () => false, leavePlot: vi.fn(() => new Promise<void>(() => undefined)),
            pilots: () => true, attachSource: vi.fn(() => vi.fn()), willShow: () => false, whenDrawn: async () => undefined,
        };
        const sceneLoading = { abandon: vi.fn() };
        const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
            view2d: { camp: () => false, room: () => false },
            roomScene: false, departing: false, restaging: false, stagingGeneration: 1,
            player: { sprite: {}, inputLocked: false },
            visits: { operation: () => 0 },
            scene: { isActive: () => true },
            houseVisuals: visuals,
            terrain: terrainFor('forest'),
            camp3dWalk,
            home3dWalk: { carryThroughDoor: vi.fn() },
            sceneLoading,
            cameras: { main: {} },
            transitionToLazy: vi.fn(async () => undefined),
        }) as DoorScene;
        const walking = Reflect.get(PlotScene.prototype, 'enterInterior').call(scene) as Promise<void>;
        const verdict = expect(walking).rejects.toBeInstanceOf(DoorStepTimeout);
        await vi.advanceTimersByTimeAsync(HOME_3D_WALK.leaveViewMs);
        await verdict;
        expect(scene.departing).toBe(false);
        expect(scene.player.inputLocked).toBe(false);
        expect(visuals.stage).toHaveBeenLastCalledWith('closed');
        expect(sceneLoading.abandon).toHaveBeenCalledWith(Scenes.HomeRoom);
        // The camp's 3D view it took down is back.
        expect(camp3dWalk.attachSource).toHaveBeenCalledOnce();
        expect(Reflect.get(scene, 'transitionToLazy')).not.toHaveBeenCalled();
    });

    describe('a refused press on the front door is recorded, once a room visit', () => {
        it('names the guard that refused it', () => {
            for (const [state, guard] of [
                [{ departing: true }, 'departing'],
                [{ dialogBusy: true }, 'dialogBusy'],
                [{ visitBusy: true }, 'visitBusy'],
                [{ editor: { open: () => true, setHouseDoor: vi.fn() } }, 'editorOpen'],
                [{ isUiCaptured: () => true }, 'uiCaptured'],
            ] as const) {
                const f = doorFixture();
                Object.assign(f.scene, state);
                f.press();
                expect(f.crashReports.addBreadcrumb).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
                    category: 'home.door', message: 'front door press refused', data: { guard },
                }));
                expect(f.transitionTo).not.toHaveBeenCalled();
            }
        });

        it('once per visit, and only on the front door inside', () => {
            const f = doorFixture();
            Object.assign(f.scene, { departing: true });
            f.press();
            f.press();
            expect(f.crashReports.addBreadcrumb).toHaveBeenCalledOnce();
            // A new visit records again.
            f.scene.stagingGeneration++;
            f.press();
            expect(f.crashReports.addBreadcrumb).toHaveBeenCalledTimes(2);
            // Off the door, or outdoors, nothing.
            f.scene.stagingGeneration++;
            Object.assign(f.scene, { atDoor: () => false });
            f.press();
            Object.assign(f.scene, { atDoor: () => true, interiorOpen: false });
            f.press();
            expect(f.crashReports.addBreadcrumb).toHaveBeenCalledTimes(2);
        });

        it('a seated leader standing up on the interact key is the seat refusing the door', () => {
            const f = doorFixture();
            Reflect.get(PlotScene.prototype, 'noteRefusedDoorPress').call(f.scene, 'sitting');
            expect(f.crashReports.addBreadcrumb).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ data: { guard: 'sitting' } }));
        });

        it('a press that goes through records nothing', async () => {
            const f = doorFixture();
            f.press();
            await vi.waitFor(() => expect(f.transitionTo).toHaveBeenCalledOnce());
            expect(f.crashReports.addBreadcrumb).not.toHaveBeenCalled();
        });
    });
});
