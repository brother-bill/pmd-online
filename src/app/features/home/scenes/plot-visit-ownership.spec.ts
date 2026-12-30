import { Injector } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { HomeVisitStore } from '../services/home-visit.store';
import { PlotRefundsService } from '../services/plot-refunds.service';
import type { VisitTarget } from '../services/home-visit.store';
import { HomeService } from '../services/home.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { getModelHome } from '../config/model-homes';
import { terrainFor } from '../../../shared/config/terrain-registry';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import { SceneLoadCancelled } from '../../../core/scenes/base/scene-load-visit';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * A plot stage belongs to the visit operation it was reset under
 * (`HomeVisitStore.operation`), not just to its scene generation.
 *
 * The acceptance failure this guards: an own-plot stage still in its ready
 * hook when a visit began finished during the visit's fade, read the NEW
 * visit off the store and said its arrival line. Then the restarted plot
 * said it again, and the player had two arrival dialogs open at once.
 *
 * Everything here runs the scene's real staging methods against the real
 * visit store; only Phaser, the CDN and the save are stand-ins.
 */

const CHANSEY: VisitTarget = { kind: 'model', id: 'chansey', teamName: 'Chansey' }; // the garden
const BOARDED: VisitTarget = { kind: 'model', id: 'boarded', teamName: 'Boarded' }; // the forest, like us
const HOST = 'host-peer';

function deferred<T = void>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(yes => { resolve = yes; });
    return { promise, resolve };
}

/** Let every continuation queued so far run. */
async function settle(): Promise<void> {
    for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** How a stage ended — finished, or the error it stopped with — without awaiting a rejection early. */
function outcome(staging: Promise<void>): Promise<unknown> {
    return staging.then(() => 'finished', (error: unknown) => error);
}

function visitStore() {
    const session = {
        selfId: 'me',
        onHomeSnap: undefined as unknown,
        isActive: () => true,
        peers: () => [{ peerId: HOST }],
        visitorsOnMyPlot: () => [],
        updateLocalStatus: vi.fn(),
        sendHomeSnap: vi.fn(),
    };
    const injector = Injector.create({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: HomeService, useValue: { buildMine: async () => null, fetchHome: async () => null } },
            { provide: PlotRefundsService, useValue: { refresh: async () => undefined } },
            { provide: HomeVisitStore, useClass: HomeVisitStore, deps: [] },
        ],
    });
    const store = injector.get(HomeVisitStore);
    /** The host's targeted `homeSnap` arriving over the party link. */
    const receive = (body: unknown) => Reflect.get(store, 'receiveSnap').call(store, JSON.parse(JSON.stringify(body)), HOST);
    return { store, receive };
}

const scene = PlotScene.prototype as unknown as {
    resetVisitState(): void;
    resolveDescriptor(): Promise<{ key: string }>;
    onDistrictCreate(): Promise<void>;
    onDistrictReady(): Promise<void>;
    beginVisit(target: VisitTarget): Promise<void>;
    returnToOwnPlot(lineKey?: string): Promise<void>;
    sayLines(keys: string[]): Promise<void>;
};

/**
 * One plot, staged on our own forest. `yard` parks the ready hook's first
 * yard draw on its atlas load, and every story line waits on its own gate in
 * `sayGates`, the way a dialog waits for the player.
 */
function plot() {
    const { store, receive } = visitStore();
    const yard = deferred<boolean>();
    const said: string[][] = [];
    const sayGates: ReturnType<typeof deferred<void>>[] = [];
    let active = true;
    const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
        view2d: { camp: () => false, room: () => false },
        mapPreview: { active: () => false },
        roomScene: false,
        stagingGeneration: 0,
        visits: store,
        // The Escape menu's Friends list: no visit owed here.
        visitRequests: { setDoor: () => () => undefined, takeOwed: () => null },
        terrain: terrainFor('forest'),
        terrains: { load: vi.fn(async () => undefined), def: () => terrainFor('forest') },
        editor: {
            loadForView: vi.fn(async () => undefined),
            rooms: () => [{ id: EXTERIOR_ID, w: 5, h: 5, placed: [{ instanceId: 'bed', furnitureId: 'flower_bed', x: 1, y: 1, rot: 0, layer: 'object' }] }],
        },
        scene: { isActive: () => active, restart: vi.fn() },
        sheetLoader: { initFromCache: vi.fn() },
        cache: { json: { get: () => undefined } },
        cameras: { main: { once: vi.fn(), fadeIn: vi.fn() } },
        time: { addEvent: vi.fn() },
        input: { on: vi.fn(), keyboard: { on: vi.fn() } },
        events: { on: vi.fn(), once: vi.fn(), off: vi.fn() },
        trans: { instant: (key: string) => key },
        storySay: {
            say: vi.fn((lines: string[]) => {
                said.push(lines);
                const gate = deferred();
                sayGates.push(gate);
                return gate.promise;
            }),
        },
        player: { sprite: {}, inputLocked: false },
        arrivedFrom: 'hub',
        destroyGhosts: vi.fn(),
        fadeOut: vi.fn(async () => undefined),
        loadShadowArt: vi.fn(async () => undefined),
        loadSparkleArt: vi.fn(async () => undefined),
        rollGardenDay: vi.fn(async () => undefined),
        seedCampFlowers: vi.fn(async () => undefined),
        loadAnimatedProps: vi.fn(() => yard.promise),
        watchYard: vi.fn(),
        watchYardPieces: vi.fn(), watchGateBanner: vi.fn(),
        watchTable: vi.fn(),
        // Where the house and the shop stand (`plot-moved-house.spec.ts`).
        standSpots: vi.fn(async () => undefined),
        watchSpots: vi.fn(),
        watchYardDoor: vi.fn(),
        watchHomeSong: vi.fn(),
        createCampScenery: vi.fn(async () => undefined),
        plotRefunds: { refresh: async () => undefined },
        crashReports: { reportRejection: () => () => undefined },
        // The camp's 3D view (ticket #3303): the pilot is dark, so the stage attaches nothing.
        camp3dWalk: { pilots: () => false, attachSource: vi.fn(() => vi.fn()), leavePlot: vi.fn(async () => undefined), to3d: vi.fn() },
    }) as unknown as Record<string, unknown> & {
        stagingGeneration: number;
        stagingSettled: boolean;
        dialogBusy: boolean;
        yardSet: { refresh: ReturnType<typeof vi.fn> };
        watchYard: ReturnType<typeof vi.fn>;
        scene: { restart: ReturnType<typeof vi.fn> };
        fadeOut: ReturnType<typeof vi.fn>;
        loadAnimatedProps: ReturnType<typeof vi.fn>;
    };

    /** What `scene.restart` does to this instance: a shutdown, then a create. */
    const restart = () => {
        subject.stagingGeneration++;
        subject['dialogBusy'] = false;
        scene.resetVisitState.call(subject);
        // The new stage's yard is not held; its set has not been built yet.
        subject.loadAnimatedProps = vi.fn(async () => true);
        subject.yardSet = { refresh: vi.fn() };
    };
    /** A stage from the top of the ready hook, its yard draw parked. */
    const ready = () => scene.onDistrictReady.call(subject);
    const arrivals = () => said.filter(lines => lines.some(line => line.startsWith('story.home.visit.arrived')));
    scene.resetVisitState.call(subject);
    // A yard set already standing, so a draw is one observable `refresh`.
    subject.yardSet = { refresh: vi.fn() };
    return {
        subject, store, receive, yard, said, sayGates, arrivals, restart, ready,
        stop: () => { active = false; },
    };
}

describe('a plot stage is owned by the visit operation it was reset under', () => {
    describe('the early layout read', () => {
        const transitions = {
            'own plot → a visit': { before: [] as VisitTarget[], change: (store: HomeVisitStore) => void store.begin(CHANSEY), wanted: 'spring' },
            'a visit → own plot': { before: [CHANSEY], change: (store: HomeVisitStore) => store.end(), wanted: 'forest' },
            'a visit → the same house again': { before: [CHANSEY], change: (store: HomeVisitStore) => void store.begin(CHANSEY), wanted: 'spring' },
        };
        for (const [name, transition] of Object.entries(transitions)) {
            it(`${name}: the retired stage picks no layout, and the next stage picks the new owner's`, async () => {
                const f = plot();
                for (const target of transition.before) await f.store.begin(target);
                scene.resetVisitState.call(f.subject);
                const read = deferred();
                (f.subject['terrains'] as { load: () => Promise<void> }).load = () => read.promise;
                const staging = scene.resolveDescriptor.call(f.subject);
                transition.change(f.store);
                read.resolve();
                await expect(staging).rejects.toBeInstanceOf(SceneLoadCancelled);
                expect((f.subject['terrain'] as { id: string }).id).toBe('forest');

                f.restart();
                (f.subject['terrains'] as { load: () => Promise<void> }).load = async () => undefined;
                await settle();
                const descriptor = await scene.resolveDescriptor.call(f.subject);
                expect((f.subject['terrain'] as { id: string }).id).toBe(transition.wanted);
                expect(descriptor.key).toBe(terrainFor(transition.wanted as 'spring').descriptor.key);
            });
        }
    });

    it('the create stage publishes no structure for a visit begun during its sheet load', async () => {
        const f = plot();
        const sheet = deferred<boolean>();
        const sprite = vi.fn();
        Object.assign(f.subject, {
            resumeOutdoorLighting: vi.fn(),
            refreshYardGeometry: vi.fn(),
            createSignpost: vi.fn(),
            refreshPropColliders: vi.fn(),
            anchors: { door: { x: 100, y: 100 } },
            structureLoad: 0,
            viewStructure: () => ({ id: 'house', sheet: 'House', art: { w: 48, h: 48 } }),
            sheetLoader: { exists: () => true, ensureLoaded: () => sheet.promise, textureKey: () => 'objects-House' },
            textures: { exists: () => true },
            add: { sprite },
        });
        const creating = scene.onDistrictCreate.call(f.subject);
        await settle();
        void f.store.begin(CHANSEY);
        sheet.resolve(true);
        await creating;
        expect(sprite).not.toHaveBeenCalled();
        // …and the base class's next hook stops the stage silently.
        await expect(f.ready()).rejects.toBeInstanceOf(SceneLoadCancelled);
        expect(f.said).toEqual([]);
    });

    describe('the late ready refresh', () => {
        it('own plot → a visit: no yard, no watcher and no arrival from the retired stage; one from the next', async () => {
            const f = plot();
            const staging = f.ready();
            await settle();
            expect(f.subject.loadAnimatedProps).toHaveBeenCalledOnce();
            await f.store.begin(CHANSEY);
            const ended = outcome(staging);
            f.yard.resolve(true);
            await settle();
            expect(f.said).toEqual([]);
            expect(f.subject.watchYard).not.toHaveBeenCalled();
            expect(await ended).toBeInstanceOf(SceneLoadCancelled);
            expect(f.subject.stagingSettled).toBe(false);

            f.restart();
            await f.ready();
            expect(f.subject.stagingSettled).toBe(true);
            expect(f.arrivals()).toEqual([['story.home.visit.arrived.copy']]);
        });

        it('a visit → the same house again: the replaced visit stage says nothing', async () => {
            const f = plot();
            await f.store.begin(CHANSEY);
            f.restart();
            f.subject.loadAnimatedProps = vi.fn(() => f.yard.promise);
            const staging = f.ready();
            await settle();
            await f.store.begin(CHANSEY);
            const ended = outcome(staging);
            f.yard.resolve(true);
            await settle();
            expect(f.said).toEqual([]);
            expect(await ended).toBeInstanceOf(SceneLoadCancelled);
        });

        it('a visit → own plot: the ended visit stage neither draws nor narrates, and the return line is said once', async () => {
            const f = plot();
            await f.store.begin(CHANSEY);
            f.restart();
            f.subject.loadAnimatedProps = vi.fn(() => f.yard.promise);
            const staging = f.ready();
            await settle();
            f.store.end();
            Object.assign(f.subject, { pendingLineKey: 'story.home.visit.went-home' });
            const ended = outcome(staging);
            f.yard.resolve(true);
            await settle();
            expect(f.subject.yardSet.refresh).not.toHaveBeenCalled();
            expect(f.said).toEqual([]);
            expect(await ended).toBeInstanceOf(SceneLoadCancelled);

            f.restart();
            await f.ready();
            expect(f.said).toEqual([['story.home.visit.went-home']]);
        });

        it('a live host redecorating around us is the same visit: the stage finishes and arrives once', async () => {
            const f = plot();
            const room = getModelHome('chansey')!.snapshot;
            const pending = f.store.begin({ kind: 'live', peerId: HOST, teamName: 'Host' });
            f.receive(room);
            expect((await pending).status).toBe('ready');
            f.restart();
            f.subject.loadAnimatedProps = vi.fn(() => f.yard.promise);
            const staging = f.ready();
            await settle();
            f.receive({ ...room, tier: 1 });
            f.yard.resolve(true);
            await staging;
            expect(f.store.visit()?.snapshot?.tier).toBe(1);
            expect(f.subject.yardSet.refresh).toHaveBeenCalledOnce();
            expect(f.subject.watchYard).toHaveBeenCalledOnce();
            expect(f.arrivals()).toEqual([['story.home.visit.arrived.live']]);
        });

        it('a stopped scene just stops, without a cancellation to swallow', async () => {
            const f = plot();
            const staging = f.ready();
            await settle();
            f.stop();
            f.yard.resolve(true);
            await staging;
            expect(f.subject.yardSet.refresh).not.toHaveBeenCalled();
            expect(f.said).toEqual([]);
        });
    });
});

describe('the visit handler and the stage it begins under', () => {
    it('a visit to another camp begun under a stage in flight: one arrival, from the restarted stage', async () => {
        // The acceptance race: the outgoing stage's ready hook resumes DURING
        // the visit's fade, with the new visit already on the store.
        const f = plot();
        const fade = deferred();
        f.subject.fadeOut = vi.fn(() => fade.promise);
        const staging = f.ready();
        await settle();
        const visiting = scene.beginVisit.call(f.subject, CHANSEY);
        await settle();
        const ended = outcome(staging);
        f.yard.resolve(true);
        await settle();
        expect(f.said).toEqual([]);
        expect(await ended).toBeInstanceOf(SceneLoadCancelled);
        fade.resolve();
        await visiting;
        expect(f.subject.scene.restart).toHaveBeenCalledOnce();
        expect(f.said).toEqual([]);

        f.restart();
        await f.ready();
        expect(f.arrivals()).toEqual([['story.home.visit.arrived.copy']]);
    });

    it('a visit on the same ground begun under a stage in flight restarts it rather than leaving it unfinished', async () => {
        const f = plot();
        const staging = f.ready();
        await settle();
        const visiting = scene.beginVisit.call(f.subject, BOARDED);
        await settle();
        f.sayGates.forEach(gate => gate.resolve());
        await visiting;
        // Not narrated here: nothing would ever finish the stage it stands on.
        expect(f.said).toEqual([]);
        expect(f.subject.scene.restart).toHaveBeenCalledOnce();
        const ended = outcome(staging);
        f.yard.resolve(true);
        await settle();
        expect(f.said).toEqual([]);
        expect(await ended).toBeInstanceOf(SceneLoadCancelled);

        f.restart();
        await f.ready();
        expect(f.arrivals()).toEqual([['story.home.visit.arrived.copy']]);
    });

    it('a visit on the same ground to a settled plot still says its own arrival, once', async () => {
        const f = plot();
        f.yard.resolve(true);
        await f.ready();
        const visiting = scene.beginVisit.call(f.subject, BOARDED);
        await settle();
        f.sayGates.forEach(gate => gate.resolve());
        await visiting;
        expect(f.subject.scene.restart).not.toHaveBeenCalled();
        expect(f.arrivals()).toEqual([['story.home.visit.arrived.copy']]);
    });

    it('a visit replaced while its handler fades says nothing for the replaced visit', async () => {
        const f = plot();
        f.yard.resolve(true);
        await f.ready();
        const fade = deferred();
        f.subject.fadeOut = vi.fn(() => fade.promise);
        const first = scene.beginVisit.call(f.subject, BOARDED);
        await settle();
        // Another knock on the same door, while the first visit's fade runs.
        void f.store.begin(BOARDED);
        fade.resolve();
        await settle();
        f.sayGates.forEach(gate => gate.resolve());
        await first;
        expect(f.subject.scene.restart).not.toHaveBeenCalled();
        expect(f.said).toEqual([]);
    });

    it('a retired narration closing late does not unlock the dialog that replaced it', async () => {
        const f = plot();
        const old = scene.sayLines.call(f.subject, ['story.home.visit.arrived.copy']);
        expect(f.subject.dialogBusy).toBe(true);
        f.restart();
        const replacement = scene.sayLines.call(f.subject, ['story.home.visit.arrived.copy']);
        expect(f.subject.dialogBusy).toBe(true);
        f.sayGates[0].resolve();
        await old;
        expect(f.subject.dialogBusy).toBe(true);
        f.sayGates[1].resolve();
        await replacement;
        expect(f.subject.dialogBusy).toBe(false);
    });
});
