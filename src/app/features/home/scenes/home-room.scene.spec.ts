import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { homeCraftingOpening, resolveHomeInteract } from '../lib/home-interact';
import { EXTERIOR_ID, type RoomLayout } from '../../../shared/lib/home-layout/placement';
import { PlotScene } from './plot.scene';
import { HomeRoomScene } from './home-room.scene';
import { DistrictScene } from '../../town/scenes/district/district.scene';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { atRoomDoor } from './room-map';
import { handoffRoom, interactInRoom, roomInteractionCell } from './room-input';

const room: RoomLayout = { id: 'main', w: 8, h: 6, placed: [{
    instanceId: 'chair-1', furnitureId: 'chair_wood', x: 2, y: 2, rot: 0, layer: 'object',
}] };

// Exercise the scene's actual input/handoff helpers without importing the
// Angular scene graph and Trystero into Vitest's shared module cache.
describe('dedicated base room input', () => {
    it('preserves the visit after fading and before transitioning', async () => {
        const order: string[] = [];
        await handoffRoom(
            async () => { order.push('fade'); },
            () => { order.push('preserve'); },
            async () => { order.push('transition'); },
        );
        expect(order).toEqual(['fade', 'preserve', 'transition']);
    });

    it('uses the walker for reach and reserves the cursor for decoration', () => {
        const origin = { x: 0, y: 0 };
        const cursor = { x: 6, y: 3 };
        const cell = roomInteractionCell({ x: 24, y: 40 }, origin, cursor);
        expect(cell).toEqual({ x: 1, y: 2 });
        expect(resolveHomeInteract(room, cell, { readOnly: false })).toMatchObject({
            kind: 'verb', target: { verb: { verb: 'sit' } },
        });
        expect(roomInteractionCell(undefined, origin, cursor)).toEqual(cursor);
    });

    it('does not leave on empty floor and dispatches nearby furniture', () => {
        const leave = vi.fn();
        const use = vi.fn();
        for (const cell of [{ x: 1, y: 1 }, { x: 1, y: 2 }]) {
            interactInRoom({ atDoor: atRoomDoor(room, cell), leave, talk: () => false,
                useFurniture: () => {
                    const interaction = resolveHomeInteract(room, cell, { readOnly: false });
                    if (interaction) use(interaction);
                },
            });
        }
        expect(leave).not.toHaveBeenCalled();
        expect(use).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'verb' }));
    });

    it('leaves only at the actual threshold before resolving other actions', () => {
        const leave = vi.fn();
        const talk = vi.fn();
        const useFurniture = vi.fn();
        interactInRoom({ atDoor: atRoomDoor(room, { x: 3, y: 5 }), leave, talk, useFurniture });
        expect(leave).toHaveBeenCalledOnce();
        expect(talk).not.toHaveBeenCalled();
        expect(useFurniture).not.toHaveBeenCalled();
    });

    it('prioritizes a nearby resident over furniture', () => {
        const useFurniture = vi.fn();
        interactInRoom({ atDoor: false, leave: vi.fn(), talk: () => true, useFurniture });
        expect(useFurniture).not.toHaveBeenCalled();
    });

    it('dispatches a walk-up to the Crafting Table as the craft verb, opening on its tab', () => {
        // What `PlotScene.dispatch`'s `craft` case hands `CraftingDialogComponent`:
        // the pressed station selected among every station on the plot.
        const workshop: RoomLayout = { id: 'main', w: 8, h: 6, placed: [
            { instanceId: 'bench-1', furnitureId: 'crafting_table', x: 3, y: 2, rot: 0, layer: 'object' },
            { instanceId: 'loom-1', furnitureId: 'loom', x: 0, y: 0, rot: 0, layer: 'object' },
        ] };
        const use = vi.fn();
        interactInRoom({ atDoor: atRoomDoor(workshop, { x: 4, y: 3 }), leave: vi.fn(), talk: () => false,
            useFurniture: () => {
                const interaction = resolveHomeInteract(workshop, { x: 4, y: 3 }, { readOnly: false });
                if (interaction?.kind === 'verb' && interaction.target.verb.verb === 'craft') {
                    use(homeCraftingOpening(interaction.target.def, [workshop]));
                }
            },
        });
        expect(use).toHaveBeenCalledExactlyOnceWith({ station: 'table', stations: ['table', 'loom'] });
    });
});


/** The walk helpers the door's 3D hand-off calls (owner 2026-11-04), off the real prototype for the plain subjects below. */
const WALK_HELPERS = {
    ...Object.fromEntries(['walkRoom', 'enterWalk', 'hold3dReveal', 'coverBefore3dLeaves', 'attachLotCamp3d', 'leaveLotCamp3d', 'leaveYardCamp', 'roomDoor']
        .map(name => [name, Reflect.get(PlotScene.prototype, name) as unknown])),
    // The Decorate door's rule reads it (`roomDoor`): no dev preview here.
    mapPreview: { active: () => false },
    // The docked editor's camp watcher is an Angular effect: its rules are plot.scene.spec's.
    watchYardCamp: () => undefined,
};

const staging = PlotScene.prototype as unknown as {
    mountRoom(): Promise<void>;
    leaveInterior(): Promise<void>;
    handoffInterior(fade: () => Promise<void>, preserve: () => void, transition: () => Promise<void>): Promise<void>;
    onDistrictCreate(): Promise<void>;
    onDistrictReady(): Promise<void>;
    loadAnimatedProps(room: RoomLayout): Promise<boolean>;
    resetVisitState(): void;
    onShutdown(): void;
};

function deferred() {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}

/** A bare plot carrying the real staging checks, owned by visit operation 0. */
function staged<T extends object>(fields: T): T & { stagingGeneration: number } {
    return Object.assign(Object.create(PlotScene.prototype) as object, {
        stagingGeneration: 1, stagingOwner: 0, scene: { isActive: () => true },
        visits: { operation: () => 0 }, mapPreview: { active: () => false },
    }, fields);
}

/** A restarted Phaser scene is the SAME object and already active again. */
function nextVisit(subject: { stagingGeneration: number }) {
    // These are the identity changes made by shutdown and resetVisitState.
    subject.stagingGeneration += 2;
}

describe('Plot/HomeRoom staging belongs to one visit', () => {
    for (const stage of ['shadow', 'props', 'residents'] as const) {
        it(`awaits owned ${stage} work but does not continue or unlock the restarted room`, async () => {
            const wait = deferred();
            const subject = {
                ...WALK_HELPERS,
                stagingGeneration: 1,
                scene: { isActive: () => true },
                player: { inputLocked: false },
                suspendOutdoorLighting: vi.fn(),
                viewRoom: () => room,
                loadShadowArt: vi.fn(() => stage === 'shadow' ? wait.promise : Promise.resolve()),
                loadAnimatedProps: vi.fn(() => stage === 'props' ? wait.promise : Promise.resolve()),
                spawnResidents: vi.fn(() => stage === 'residents' ? wait.promise : Promise.resolve()),
                buildHouse: vi.fn(), home3d: { attachScene: vi.fn() },
                applyRoomEffects: vi.fn(), editor: { setHouseDoor: vi.fn(), setPlotTarget: vi.fn() },
                visits: { readOnly: () => false },
                home3dWalk: { enterRoom: vi.fn(), willShow: () => false, whenDrawn: async () => undefined }, teardownInterior: vi.fn(),
                interiorOpen: false, lotView: () => null,
            };
            let settled = false;
            const pending = staging.mountRoom.call(subject).then(() => { settled = true; });
            // Drain only the known synchronous stages preceding the held await.
            for (let i = 0; i < 3; i++) await Promise.resolve();
            nextVisit(subject);
            subject.player.inputLocked = true;
            expect(settled).toBe(false);
            wait.resolve();
            await pending;
            expect(subject.player.inputLocked).toBe(true);
            expect(subject.home3dWalk.enterRoom).not.toHaveBeenCalled();
            if (stage === 'shadow') expect(subject.loadAnimatedProps).not.toHaveBeenCalled();
            if (stage !== 'residents') expect(subject.buildHouse).not.toHaveBeenCalled();
        });
    }

    it("a friend-plot slot's view is drawn in 3D too, read-only: walk is armed, the editor is not", async () => {
        const lotRoom: RoomLayout = { id: EXTERIOR_ID, w: 9, h: 9, placed: [] };
        const lot = { slot: 1, room: lotRoom, sold: true, operation: 0 };
        const attachScene = vi.fn((_source: { lot?(): unknown; room(): unknown }) => () => undefined);
        const subject = staged({
            player: { inputLocked: false }, suspendOutdoorLighting: vi.fn(),
            viewRoom: () => lotRoom, lotView: () => lot,
            loadShadowArt: async () => undefined, loadAnimatedProps: async () => true,
            spawnResidents: async () => undefined, buildHouse: vi.fn(), applyRoomEffects: vi.fn(),
            home3d: { attachScene }, editor: { setHouseDoor: vi.fn(), setPlotTarget: vi.fn() },
            visits: { readOnly: () => true, operation: () => 0 },
            home3dWalk: { enterRoom: vi.fn(), willShow: () => false, whenDrawn: async () => undefined }, teardownInterior: vi.fn(), interiorOpen: false,
            lotHolder: signal<{ lot: object; name: string | null } | null>(null),
            loadLotHolder: vi.fn(async () => undefined),
            crashReports: { reportRejection: () => () => undefined },
        });
        await staging.mountRoom.call(subject);
        expect(attachScene).toHaveBeenCalledOnce();
        const source = attachScene.mock.calls[0][0];
        expect(source.room()).toBe(lotRoom);
        // A sold slot reads its holder for the sign; the sign follows it.
        expect(subject.loadLotHolder).toHaveBeenCalledExactlyOnceWith(lot);
        expect(source.lot?.()).toEqual({ slot: 1, sold: true, holder: null });
        subject.lotHolder.set({ lot, name: 'Team Five' });
        expect(source.lot?.()).toEqual({ slot: 1, sold: true, holder: 'Team Five' });
        // A name read for another slot's view is never this one's.
        subject.lotHolder.set({ lot: { ...lot }, name: 'Team Six' });
        expect(source.lot?.()).toEqual({ slot: 1, sold: true, holder: null });
        expect(subject.home3dWalk.enterRoom).toHaveBeenCalledOnce();
        expect(subject.editor.setHouseDoor).toHaveBeenCalledExactlyOnceWith(null, subject);
        // Walk mode's taps and its held right button reach the scene's own handlers (doc 77 §6, W2; owner 2026-11-21).
        const roomWalkTap = vi.fn();
        const walk3dFace = vi.fn();
        Object.assign(subject, { roomWalkTap, walk3dFace, houseOrigin: { x: 0, y: 32 } });
        const at = { cell: { x: 2, y: 3 }, point: { x: 2.5, y: 3.5 }, piece: null };
        const walkSource = source as { tap?(tapped: typeof at): void; face?(point: { x: number; y: number }): void };
        walkSource.tap?.(at);
        expect(roomWalkTap).toHaveBeenCalledExactlyOnceWith(at);
        walkSource.face?.({ x: 2, y: 1 });
        expect(walk3dFace).toHaveBeenCalledExactlyOnceWith({ x: 32, y: 48 });
    });

    it("a slot lent a camp is walked in that camp's own 3D view, not the room's plain one (owner 2026-11-05)", async () => {
        const lotRoom: RoomLayout = { id: EXTERIOR_ID, w: 9, h: 9, placed: [] };
        const camp = { terrainId: 'snow', painting: { key: 'below-snow', image: 'maps/snow.png', w: 640, h: 480 }, door: { x: 312, y: 200 } };
        const lot = { slot: 1, room: lotRoom, sold: true, operation: 0, camp };
        const attachSource = vi.fn((_source: { facts(): { terrainId: string; yard: unknown; house: unknown } }) => vi.fn());
        const subject = staged({
            player: { inputLocked: false }, suspendOutdoorLighting: vi.fn(),
            viewRoom: () => lotRoom, lotView: () => lot, lotRoom: () => lotRoom,
            loadShadowArt: async () => undefined, loadAnimatedProps: async () => true,
            spawnResidents: async () => undefined, buildHouse: vi.fn(), applyRoomEffects: vi.fn(),
            home3d: { attachScene: vi.fn(() => () => undefined) }, editor: { setHouseDoor: vi.fn(), setPlotTarget: vi.fn() },
            visits: { readOnly: () => true, operation: () => 0 },
            home3dWalk: { enterRoom: vi.fn(), willShow: () => false, whenDrawn: async () => undefined }, teardownInterior: vi.fn(), interiorOpen: false,
            camp3dWalk: { pilots: (id: string) => id === 'snow', attachSource, willShow: () => true, whenDrawn: async () => undefined },
            sceneLoading: { holdReveal: vi.fn() }, scene: { isActive: () => true, key: 'HomeRoomScene' },
            lotHolder: signal<{ lot: object; name: string | null } | null>(null),
            loadLotHolder: vi.fn(async () => undefined),
            crashReports: { reportRejection: () => () => undefined },
        });
        await staging.mountRoom.call(subject);
        expect(subject.home3dWalk.enterRoom).not.toHaveBeenCalled();
        expect(attachSource).toHaveBeenCalledOnce();
        const facts = attachSource.mock.calls[0][0].facts();
        expect(facts).toMatchObject({ terrainId: 'snow', yard: lotRoom, house: null });
        // The curtain waits for the camp's first frame, as on the camp itself.
        expect(subject.sceneLoading.holdReveal).toHaveBeenCalledOnce();
    });

    it('does not tear down a new room when an outgoing atlas await rejects late', async () => {
        const wait = deferred();
        const subject = {
            ...WALK_HELPERS,
            stagingGeneration: 1, scene: { isActive: () => true },
            player: { inputLocked: false }, suspendOutdoorLighting: vi.fn(),
            viewRoom: () => room, loadShadowArt: () => wait.promise,
            teardownInterior: vi.fn(), interiorOpen: true,
        };
        const pending = staging.mountRoom.call(subject);
        nextVisit(subject);
        wait.reject(new Error('old atlas'));
        await expect(pending).rejects.toThrow('old atlas');
        expect(subject.teardownInterior).not.toHaveBeenCalled();
        expect(subject.interiorOpen).toBe(true);
        expect(subject.player.inputLocked).toBe(true);
    });

    it('does not queue the glint or day roll after a cancelled shadow stage', async () => {
        const wait = deferred();
        const subject = staged({
            loadShadowArt: () => wait.promise,
            loadGlintArt: vi.fn(), rollGardenDay: vi.fn(),
        });
        const pending = staging.onDistrictReady.call(subject);
        nextVisit(subject);
        wait.resolve();
        await pending;
        expect(subject.loadGlintArt).not.toHaveBeenCalled();
        expect(subject.rollGardenDay).not.toHaveBeenCalled();
    });

    it('does not stage a new plot after the outgoing layout read', async () => {
        const wait = deferred();
        const subject = staged({
            roomScene: false,
            resumeOutdoorLighting: vi.fn(), editor: { loadForView: () => wait.promise },
            refreshYardGeometry: vi.fn(),
        });
        const pending = staging.onDistrictCreate.call(subject);
        nextVisit(subject);
        wait.resolve();
        await pending;
        expect(subject.refreshYardGeometry).not.toHaveBeenCalled();
    });

    it('does not queue the next surface atlas after an old surface sheet completes', async () => {
        const wait = deferred();
        const subject = {
            ...WALK_HELPERS,
            stagingGeneration: 1, scene: { isActive: () => true },
            loadSwatchSheets: () => wait.promise.then(() => true),
            loadSwatchAtlases: vi.fn(), loadYardArt: vi.fn(),
        };
        const pending = staging.loadAnimatedProps.call(subject, { ...room, placed: [] });
        nextVisit(subject);
        wait.resolve();
        await expect(pending).resolves.toBe(true);
        expect(subject.loadSwatchAtlases).not.toHaveBeenCalled();
        expect(subject.loadYardArt).not.toHaveBeenCalled();
    });

    it('invalidates visit identity when resetting the plot staging state', () => {
        const subject = {
            ...WALK_HELPERS,
            stagingGeneration: 1, sheetLoader: { initFromCache: vi.fn() },
            cache: { json: { get: () => undefined } }, visits: { operation: () => 0 },
        };
        staging.resetVisitState.call(subject);
        expect(subject.stagingGeneration).toBe(2);
    });

    it("a plot shut down after the room it walked into opened its door leaves that door open (owner 2026-11-20: no Decorate, no Residents, a dead F)", () => {
        // Phaser starts the incoming scene before it shuts the outgoing one
        // down, and a 3D view parking the loop can put the shutdown after the
        // room has staged. The plot asks to close only its own door.
        const base = vi.spyOn(DistrictScene.prototype as unknown as { onShutdown(): void }, 'onShutdown')
            .mockImplementation(() => undefined);
        const doors: { owner: object | null; inside: boolean } = { owner: null, inside: false };
        const editor = {
            setInsideHouse: vi.fn((inside: boolean, owner: object | null = null) => Object.assign(doors, { inside, owner })),
            leaveHouse: vi.fn((owner: object) => {
                if (doors.owner === null || doors.owner === owner) Object.assign(doors, { inside: false, owner: null });
            }),
            setBlockedGround: vi.fn(),
        };
        const room = {};
        const outdoors = {
            ...WALK_HELPERS,
            stagingGeneration: 1, structureLoad: 0, suspendOutdoorLighting: vi.fn(), restaging: true, editor,
            camp3dWalk: { pilots: () => false, attachSource: vi.fn(() => vi.fn()), leavePlot: vi.fn(async () => undefined), holdsOther: () => false, toggle: vi.fn(), isOpen: () => false, willShow: () => false, whenDrawn: async () => undefined },
        };
        try {
            editor.setInsideHouse(true, room);
            try {
                staging.onShutdown.call(outdoors);
            } catch { /* the rest of the teardown has nothing to tear down here */ }
            expect(editor.leaveHouse).toHaveBeenCalledExactlyOnceWith(outdoors);
            expect(editor.setInsideHouse).toHaveBeenCalledOnce();
            expect(doors.inside).toBe(true);
        } finally {
            base.mockRestore();
        }
    });

    it('a room shut down any way but its door ends the visit, so a renderer carried in through the camp door does not outlive it (decorate-entry e2e, 2026-11-21)', () => {
        // A warp, a run or the test reset shuts the room down without
        // `leaveInterior`: the next visit, through a 2D camp's door, opened
        // in 3D over a stored 2D, and J and Decorate disagreed with it.
        const base = vi.spyOn(DistrictScene.prototype as unknown as { onShutdown(): void }, 'onShutdown')
            .mockImplementation(() => undefined);
        const leaveRoom = vi.fn(async (_endVisit?: boolean) => undefined);
        const subject = {
            ...WALK_HELPERS,
            roomScene: true, stagingGeneration: 1, structureLoad: 0, suspendOutdoorLighting: vi.fn(),
            editor: { leaveHouse: vi.fn(), setBlockedGround: vi.fn(), setHouseDoor: vi.fn() },
            home3dWalk: { leaveRoom, isOpen: () => false },
            camp3dWalk: { pilots: () => false, attachSource: vi.fn(() => vi.fn()), leavePlot: vi.fn(async () => undefined), holdsOther: () => false, toggle: vi.fn(), isOpen: () => false, willShow: () => false, whenDrawn: async () => undefined },
        };
        try {
            try {
                staging.onShutdown.call(subject);
            } catch { /* the rest of the teardown has nothing to tear down here */ }
            expect(leaveRoom).toHaveBeenCalledExactlyOnceWith(true);
        } finally {
            base.mockRestore();
        }
    });

    it('invalidates visit identity even when shutdown teardown fails', () => {
        const base = vi.spyOn(DistrictScene.prototype as unknown as { onShutdown(): void }, 'onShutdown')
            .mockImplementation(() => undefined);
        const subject = {
            ...WALK_HELPERS,
            stagingGeneration: 1, structureLoad: 0, suspendOutdoorLighting: vi.fn(),
            editor: { leaveHouse: () => { throw new Error('teardown'); } },
            camp3dWalk: { pilots: () => false, attachSource: vi.fn(() => vi.fn()), leavePlot: vi.fn(async () => undefined), holdsOther: () => false, toggle: vi.fn(), isOpen: () => false, willShow: () => false, whenDrawn: async () => undefined },
        };
        try {
            expect(() => staging.onShutdown.call(subject)).toThrow('teardown');
            expect(subject.stagingGeneration).toBe(2);
            expect(base).toHaveBeenCalledOnce();
        } finally {
            base.mockRestore();
        }
    });


    describe('a failed exit from the room re-arms walk', () => {
        function exiting(opts: { active?: boolean; room?: RoomLayout; lot?: object } = {}) {
            const order: string[] = [];
            const subject = {
                ...WALK_HELPERS,
                roomScene: true, departing: false, restaging: false, houseOpen: true, interiorOpen: true,
                scene: { isActive: () => opts.active ?? true },
                player: { inputLocked: false },
                suspendOutdoorLighting: vi.fn(), resumeOutdoorLighting: vi.fn(),
                camp3dWalk: { pilots: () => false, isOpen: () => false, leavePlot: vi.fn(async () => undefined) },
                home3d: { isOpen: () => false },
                home3dWalk: {
                    isOpen: () => false,
                    leaveRoom: vi.fn(() => { order.push('leave'); return Promise.resolve(); }),
                    enterRoom: vi.fn(() => order.push('enter')),
                },
                editor: { setHouseDoor: vi.fn(), setPlotTarget: vi.fn() },
                visits: { readOnly: () => false },
                viewRoom: () => opts.room ?? room,
                lotView: () => opts.lot ?? null,
                fadeOut: () => Promise.resolve(),
                transitionTo: vi.fn(() => Promise.reject(new Error('transition failed'))),
                cameras: { main: { fadeIn: vi.fn() } },
                // The real handoff: its catch is the subject.
                handoffInterior: staging.handoffInterior,
            };
            return { subject, order };
        }

        it('walk comes back after leaveRoom took it down, and the walker is free again', async () => {
            const { subject, order } = exiting();
            await expect(staging.leaveInterior.call(subject)).rejects.toThrow('transition failed');
            expect(order).toEqual(['leave', 'enter']);
            expect(subject.home3dWalk.enterRoom).toHaveBeenCalledOnce();
            expect(subject.departing).toBe(false);
            expect(subject.player.inputLocked).toBe(false);
            expect(subject.editor.setHouseDoor).toHaveBeenLastCalledWith({ place: 'room', access: 'open' }, subject);
            expect(subject.resumeOutdoorLighting).not.toHaveBeenCalled();
        });

        it('not for a scene that is gone, nor for the yard, which never armed walk', async () => {
            const gone = exiting({ active: false });
            await expect(staging.leaveInterior.call(gone.subject)).rejects.toThrow('transition failed');
            expect(gone.subject.home3dWalk.enterRoom).not.toHaveBeenCalled();
            const yard = exiting({ room: { id: EXTERIOR_ID, w: 8, h: 6, placed: [] } });
            await expect(staging.leaveInterior.call(yard.subject)).rejects.toThrow('transition failed');
            expect(yard.subject.home3dWalk.enterRoom).not.toHaveBeenCalled();
        });

        it("a slot walked in its camp's view leaves it, and gets it back when the exit fails", async () => {
            const slot = exiting({ room: { id: EXTERIOR_ID, w: 9, h: 9, placed: [] }, lot: { slot: 1, sold: true, camp: { terrainId: 'snow' } } });
            const detach = vi.fn();
            const attachSource = vi.fn(() => vi.fn());
            Object.assign(slot.subject, {
                detachCamp3d: detach,
                lotRoom: () => ({ id: EXTERIOR_ID, w: 9, h: 9, placed: [] }),
                camp3dWalk: { pilots: () => true, isOpen: () => false, leavePlot: vi.fn(async () => undefined), holdsOther: () => false, attachSource, willShow: () => false },
            });
            await expect(staging.leaveInterior.call(slot.subject)).rejects.toThrow('transition failed');
            expect(detach).toHaveBeenCalledOnce();
            expect(slot.subject.camp3dWalk.leavePlot).toHaveBeenCalledOnce();
            expect(attachSource).toHaveBeenCalledOnce();
            expect(slot.subject.home3dWalk.enterRoom).not.toHaveBeenCalled();
        });

        it("a friend-plot slot's view is yard-shaped and armed walk, so it comes back too", async () => {
            const slot = exiting({ room: { id: EXTERIOR_ID, w: 9, h: 9, placed: [] }, lot: { slot: 1 } });
            await expect(staging.leaveInterior.call(slot.subject)).rejects.toThrow('transition failed');
            expect(slot.order).toEqual(['leave', 'enter']);
            // …and still without the editor: a slot is never the house's to edit.
            expect(slot.subject.editor.setHouseDoor).toHaveBeenLastCalledWith(null, slot.subject);
        });
    });
});


// ─── the room scene and the camp's 3D view (ticket #3303) ───
describe('the dedicated room scene never touches the camp view', () => {
    it('toggles the room walk on J, and its facts are never asked for the camp', () => {
        const camp3dWalk = { pilots: vi.fn(() => true), attachSource: vi.fn(), toggle: vi.fn(), leavePlot: vi.fn(async () => {}) };
        const home3dWalk = { toggle: vi.fn() };
        const scene = Object.create(HomeRoomScene.prototype) as HomeRoomScene;
        Object.assign(scene, { roomScene: true, camp3dWalk, home3dWalk, isUiCaptured: () => false });
        Reflect.get(PlotScene.prototype, 'attachCamp3d').call(scene);
        Reflect.get(PlotScene.prototype, 'toggle3dView').call(scene);
        expect(camp3dWalk.attachSource).not.toHaveBeenCalled();
        expect(camp3dWalk.toggle).not.toHaveBeenCalled();
        expect(home3dWalk.toggle).toHaveBeenCalledOnce();
    });
});
