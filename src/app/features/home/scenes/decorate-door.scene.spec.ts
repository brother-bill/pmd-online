import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { Scenes } from '../../../shared/enums/scenes';
import { usePacks, useYardPieces } from '../../../shared/config/pack-assets';
import type { YardSpot } from '../lib/decorate-return';
import { CELL_PX } from './interior-set';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => {
    vi.restoreAllMocks();
    usePacks(false);
    useYardPieces(false);
});

/**
 * The plot scene's half of the Decorate entry (decorate-entry.ts): which
 * door each scene publishes, and the yard's walk in. The rule itself is
 * `decorate-entry.spec.ts`; the dock and the keys are
 * `home-editor.component.spec.ts`; the store's door is
 * `home-editor.store.spec.ts`.
 */

const scene = PlotScene.prototype as unknown as {
    publishYardDoor(): void;
    decorateFromYard(): Promise<void>;
    decorateIfWalkedIn(): void;
    enterInterior(opts?: { door?: boolean; decorate?: YardSpot }): Promise<void>;
    leaveInterior(opts?: { back?: YardSpot }): Promise<void>;
    onInit(data?: object): void;
    onDistrictCreate(): Promise<void>;
    shutDoorAfterReveal(stage: unknown): void;
    settleReturnSpot(reaches?: (spot: { x: number; y: number }) => boolean): void;
    roomDoor(): unknown;
};

/** An outdoor plot as `publishYardDoor` reads it: my own camp at tier 1 by default. */
function outdoors(over: Record<string, unknown> = {}) {
    const editor = { setHouseDoor: vi.fn(), rooms: () => [{ id: 'main' }, { id: 'yard' }] };
    return Object.assign(Object.create(PlotScene.prototype) as object, {
        roomScene: false,
        departing: false,
        scene: { isActive: () => true },
        visits: { readOnly: () => false },
        mapPreview: { active: () => false },
        crashReports: { reportRejection: () => () => undefined },
        editor,
    }, over) as Record<string, unknown> & { editor: typeof editor };
}

describe('the yard publishes its Decorate door', () => {
    it('my own camp: a walk-in door, with the scene\'s own way in', () => {
        const subject = outdoors();
        scene.publishYardDoor.call(subject);
        expect(subject.editor.setHouseDoor).toHaveBeenCalledExactlyOnceWith({ place: 'yard', access: 'open' }, subject, expect.any(Function));
    });

    it('outside a tent (no rooms at tier 0): blocked, with the reason', () => {
        const subject = outdoors();
        subject.editor.rooms = () => [];
        scene.publishYardDoor.call(subject);
        expect(subject.editor.setHouseDoor).toHaveBeenCalledWith({ place: 'yard', access: 'tent' }, subject, expect.any(Function));
    });

    it('somebody else\'s camp, or a dev preview: no door', () => {
        for (const over of [{ visits: { readOnly: () => true } }, { mapPreview: { active: () => true } }]) {
            const subject = outdoors(over);
            scene.publishYardDoor.call(subject);
            expect(subject.editor.setHouseDoor).toHaveBeenCalledWith(null, subject, expect.any(Function));
        }
    });

    it('never while walking into the house (the room owns the door then), from the room scene, or from a scene that is gone', () => {
        for (const over of [{ departing: true }, { roomScene: true }, { scene: { isActive: () => false } }]) {
            const subject = outdoors(over);
            scene.publishYardDoor.call(subject);
            expect(subject.editor.setHouseDoor).not.toHaveBeenCalled();
        }
    });
});

describe('the yard\'s Decorate walks in through the house\'s door', () => {
    function pressable(over: Record<string, unknown> = {}) {
        const subject = outdoors({
            dialogBusy: false,
            visitBusy: false,
            isUiCaptured: () => false,
            player: { sprite: { x: 412, y: 268 }, inputLocked: false, direction: 'up-left', heading: 140 },
            camp3dWalk: { framing: () => ({ az: 2.4, dist: 9.5 }) },
            enterInterior: vi.fn(async function (this: { departing: boolean }) {
                this.departing = true;
            }),
            ...over,
        });
        return subject as typeof subject & { enterInterior: ReturnType<typeof vi.fn> };
    }

    it('the room is told to open on the Yard', async () => {
        const subject = pressable();
        await scene.decorateFromYard.call(subject);
        // …with the spot it was pressed on, so the editor's close walks back to it.
        expect(subject.enterInterior).toHaveBeenCalledExactlyOnceWith({
            decorate: { x: 412, y: 268, facing: 'up-left', heading: 140, camera: { az: 2.4, dist: 9.5 } },
        });
        // Walked in: the yard's door is not put back up behind the player.
        expect(subject.editor.setHouseDoor).not.toHaveBeenCalled();
    });

    it('with packs, the yard\'s own editor opens from the camp on screen, and nothing opens while that is still loading', async () => {
        usePacks();
        useYardPieces();
        const enterPackHome = vi.fn(async () => undefined);
        const stage = vi.fn<() => unknown>(() => null);
        const subject = pressable({
            livesInPacks: () => true,
            camp3dWalk: { framing: () => null, stage },
            enterPackHome,
        });
        await scene.decorateFromYard.call(subject);
        expect(enterPackHome).not.toHaveBeenCalled();
        stage.mockReturnValue({});
        await scene.decorateFromYard.call(subject);
        expect(enterPackHome).toHaveBeenCalledExactlyOnceWith('yard');
        expect(subject.enterInterior).not.toHaveBeenCalled();
    });

    it('a walk called off puts the yard\'s door back', async () => {
        const subject = pressable({ enterInterior: vi.fn(async () => undefined) });
        await scene.decorateFromYard.call(subject);
        expect(subject.editor.setHouseDoor).toHaveBeenCalledWith({ place: 'yard', access: 'open' }, subject, expect.any(Function));
    });

    it('nothing while the walker is not the player\'s: a dialog, a line, a visit in flight, a walk already going', async () => {
        for (const over of [
            { dialogBusy: true }, { visitBusy: true }, { departing: true }, { isUiCaptured: () => true },
            { player: { sprite: { x: 0, y: 0 }, inputLocked: true } }, { player: { inputLocked: false } },
        ]) {
            const subject = pressable(over);
            await scene.decorateFromYard.call(subject);
            expect(subject.enterInterior).not.toHaveBeenCalled();
        }
    });

    it('the walk-in carries its wish in the room\'s scene data, so it belongs to that one walk', async () => {
        const transitionToLazy = vi.fn(async () => undefined);
        const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
            roomScene: false, departing: false, stagingGeneration: 1,
            player: { sprite: {}, inputLocked: false },
            visits: { operation: () => 0 },
            scene: { isActive: () => true },
            houseVisuals: undefined,
            camp3dWalk: { isOpen: () => false, leavePlot: vi.fn(async () => undefined) },
            home3dWalk: { carryThroughDoor: vi.fn() },
            coverBefore3dLeaves: vi.fn(async () => undefined),
            transitionToLazy,
            // The real handoff fades and suspends the lighting; only its transition matters here.
            handoffInterior: vi.fn(async (_fade: unknown, preserve: () => void, transition: () => Promise<void>) => {
                preserve();
                await transition();
            }),
        });
        const back: YardSpot = { x: 412, y: 268, facing: 'left', heading: 90, camera: null };
        await scene.enterInterior.call(subject, { decorate: back });
        expect(transitionToLazy).toHaveBeenLastCalledWith(Scenes.HomeRoom, { decorate: 'yard', back });
        Object.assign(subject, { departing: false });
        await scene.enterInterior.call(subject);
        expect(transitionToLazy).toHaveBeenLastCalledWith(Scenes.HomeRoom, undefined);
    });
});

describe('the room opens on the Yard once, after a walk-in', () => {
    function arrived(data: object | undefined, over: Record<string, unknown> = {}) {
        const editor = { insideHouse: () => true, openOnYard: vi.fn(async () => true), whenClosed: vi.fn() };
        const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
            roomScene: true,
            interiorOpen: true,
            departing: false,
            scene: { isActive: () => true },
            leaveInterior: vi.fn(async () => undefined),
            sceneService: { setCurrentScene: vi.fn() },
            crashReports: { reportRejection: () => () => undefined },
            editor,
            handover: { whenIncomingDrawn: vi.fn(async () => undefined) },
            hold3dReveal: vi.fn(),
            ...over,
        }) as Record<string, unknown> & {
            editor: typeof editor;
            leaveInterior: ReturnType<typeof vi.fn>;
            hold3dReveal: ReturnType<typeof vi.fn>;
            handover: { whenIncomingDrawn: ReturnType<typeof vi.fn> };
        };
        scene.onInit.call(subject, data);
        return subject;
    }
    const back: YardSpot = { x: 412, y: 268, facing: 'up', heading: 180, camera: { az: 0, dist: 8 } };

    it('the room walked into by the yard\'s Decorate opens the editor on the Yard, once', () => {
        const subject = arrived({ decorate: 'yard' });
        scene.decorateIfWalkedIn.call(subject);
        scene.decorateIfWalkedIn.call(subject);
        expect(subject.editor.openOnYard).toHaveBeenCalledOnce();
    });

    it('any other arrival opens nothing: the door, a restart for a visit, the plot itself', () => {
        for (const subject of [arrived(undefined), arrived({ from: 'room' }), arrived({ decorate: 'yard' }, { roomScene: false })]) {
            scene.decorateIfWalkedIn.call(subject);
            expect(subject.editor.openOnYard).not.toHaveBeenCalled();
        }
    });

    it('a door that does not open by the time the room stands (a lot frozen on the way) opens nothing, and walks straight back out', () => {
        const subject = arrived({ decorate: 'yard', back });
        subject.editor.insideHouse = () => false;
        scene.decorateIfWalkedIn.call(subject);
        expect(subject.editor.openOnYard).not.toHaveBeenCalled();
        expect(subject.leaveInterior).toHaveBeenCalledExactlyOnceWith({ back });
    });

    it('the editor it opened walks the player back out to the spot when it closes, and only once', async () => {
        const subject = arrived({ decorate: 'yard', back });
        scene.decorateIfWalkedIn.call(subject);
        await vi.waitFor(() => expect(subject.editor.whenClosed).toHaveBeenCalledOnce());
        const [then, owner] = subject.editor.whenClosed.mock.calls[0] as [() => void, object];
        expect(owner).toBe(subject);
        // Still in the house while the editor is up.
        expect(subject.leaveInterior).not.toHaveBeenCalled();
        then();
        then();
        expect(subject.leaveInterior).toHaveBeenCalledExactlyOnceWith({ back });
    });

    it('an editor that did not open (a save in flight) walks the player straight back out', async () => {
        const subject = arrived({ decorate: 'yard', back });
        subject.editor.openOnYard = vi.fn(async () => false);
        scene.decorateIfWalkedIn.call(subject);
        await vi.waitFor(() => expect(subject.leaveInterior).toHaveBeenCalledExactlyOnceWith({ back }));
        expect(subject.editor.whenClosed).not.toHaveBeenCalled();
    });

    it('Decorate pressed in the house, or a walk-in that carried no spot, stays in the house', async () => {
        const opened = arrived(undefined);
        await opened.editor.openOnYard();
        expect(opened.leaveInterior).not.toHaveBeenCalled();
        const spotless = arrived({ decorate: 'yard', back: { x: 'nowhere' } });
        const releaseWalk = vi.fn();
        spotless['releaseWalkForEditor'] = releaseWalk;
        scene.decorateIfWalkedIn.call(spotless);
        await vi.waitFor(() => expect(spotless.editor.whenClosed).toHaveBeenCalledOnce());
        const [then] = spotless.editor.whenClosed.mock.calls[0] as [() => void];
        then();
        expect(spotless.leaveInterior).not.toHaveBeenCalled();
        // A player who stays in the house gets the room's walk mode back.
        expect(releaseWalk).toHaveBeenCalledOnce();
    });

    it('the arrival\'s curtain lifts onto the editor\'s first 3D frame, never the 2D yard pane while it builds (owner playtest 2026-11-29)', async () => {
        const subject = arrived({ decorate: 'yard', back });
        scene.decorateIfWalkedIn.call(subject);
        expect(subject.hold3dReveal).toHaveBeenCalledOnce();
        const [until] = subject.hold3dReveal.mock.calls[0] as [Promise<void>];
        await until;
        expect(subject.handover.whenIncomingDrawn).toHaveBeenCalledOnce();

        // An editor that did not open lifts the curtain without waiting on a view.
        const refused = arrived({ decorate: 'yard', back });
        refused.editor.openOnYard = vi.fn(async () => false);
        scene.decorateIfWalkedIn.call(refused);
        await (refused.hold3dReveal.mock.calls[0] as [Promise<void>])[0];
        expect(refused.handover.whenIncomingDrawn).not.toHaveBeenCalled();
    });

    it('nothing walks out of a room already leaving, or a scene that is gone', () => {
        for (const over of [{ departing: true }, { scene: { isActive: () => false } }, { interiorOpen: false }]) {
            const subject = arrived({ decorate: 'yard', back }, over);
            subject.editor.insideHouse = () => false;
            scene.decorateIfWalkedIn.call(subject);
            expect(subject.leaveInterior).not.toHaveBeenCalled();
        }
    });
});

describe('the walk back out goes under the curtain, onto the spot it was pressed on', () => {
    function leaving(over: Record<string, unknown> = {}) {
        // A handoff Phaser took: the room is on its way out (`BaseScene.handingOff`),
        // so `leaveInterior` does not read it as refused (#6016).
        const transitionTo = vi.fn(async function (this: { leavingFor?: string }) { this.leavingFor = Scenes.Plot; });
        const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
            roomScene: true,
            departing: false,
            player: { inputLocked: false },
            scene: { isActive: () => true },
            home3d: { isOpen: () => false },
            home3dWalk: { isOpen: () => false, leaveRoom: vi.fn(async () => undefined) },
            camp3dWalk: { isOpen: () => false },
            editor: { setHouseDoor: vi.fn() },
            coverBefore3dLeaves: vi.fn(async () => undefined),
            leaveYardCamp: vi.fn(),
            transitionTo,
            handoffInterior: vi.fn(async (_fade: unknown, preserve: () => void, transition: () => Promise<void>) => {
                preserve();
                await transition();
            }),
            ...over,
        });
        return subject as typeof subject & { coverBefore3dLeaves: ReturnType<typeof vi.fn> };
    }
    const back: YardSpot = { x: 412, y: 268, facing: 'up', heading: 180, camera: null };

    it('the spot rides in the camp\'s scene data, and the curtain covers the room first even in 2D', async () => {
        const subject = leaving();
        await scene.leaveInterior.call(subject, { back });
        expect(subject.coverBefore3dLeaves).toHaveBeenCalledWith(Scenes.Plot, true);
        expect(subject.transitionTo).toHaveBeenLastCalledWith(Scenes.Plot, { from: 'room', back });
    });

    it('out by the door: no spot, and the curtain only over a 3D view (the docked editor\'s included)', async () => {
        const subject = leaving();
        await scene.leaveInterior.call(subject);
        expect(subject.coverBefore3dLeaves).toHaveBeenLastCalledWith(Scenes.Plot, false);
        expect(subject.transitionTo).toHaveBeenLastCalledWith(Scenes.Plot, { from: 'room' });
        const docked = leaving({ home3d: { isOpen: () => true } });
        await scene.leaveInterior.call(docked);
        expect(docked.coverBefore3dLeaves).toHaveBeenLastCalledWith(Scenes.Plot, true);
    });
});

describe('the camp stands the walker back on the spot', () => {
    function camp(data: object, over: Record<string, unknown> = {}) {
        const sprite = { x: 0, y: 0 };
        const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
            roomScene: false,
            sceneService: { setCurrentScene: vi.fn() },
            stagingTicket: () => ({}),
            stillStaging: () => true,
            resumeOutdoorLighting: vi.fn(),
            editor: { loadForView: vi.fn(async () => undefined), room: () => ({ id: 'yard' }), open: () => false, selectRoom: vi.fn() },
            standSpots: vi.fn(async () => undefined),
            refreshYardGeometry: vi.fn(),
            anchors: { door: { x: 400, y: 200 } },
            houseVisuals: { stage: vi.fn() },
            placeLeader: vi.fn((x: number, y: number) => Object.assign(sprite, { x, y })),
            player: { face: vi.fn(), sprite },
            camp3dWalk: { resumeFraming: vi.fn() },
            createSignpost: vi.fn(),
            refreshPropColliders: vi.fn(),
            createStructure: vi.fn(async () => undefined),
            physics: { overlap: vi.fn(() => false) },
            propObstacles: {},
            ...over,
        });
        scene.onInit.call(subject, data);
        return subject as typeof subject & {
            placeLeader: ReturnType<typeof vi.fn>;
            player: { face: ReturnType<typeof vi.fn> };
            camp3dWalk: { resumeFraming: ReturnType<typeof vi.fn> };
            houseVisuals: { stage: ReturnType<typeof vi.fn> };
            editor: { selectRoom: ReturnType<typeof vi.fn> };
            physics: { overlap: ReturnType<typeof vi.fn> };
            refreshPropColliders: ReturnType<typeof vi.fn>;
            createStructure: ReturnType<typeof vi.fn>;
        };
    }
    const back: YardSpot = { x: 412, y: 268, facing: 'up-left', heading: 140, camera: { az: 2.4, dist: 9.5 } };

    it('where they stood, facing as they were, the camera\'s framing handed on, the house shut and its own room next', async () => {
        const subject = camp({ from: 'room', back });
        Object.assign(subject, { arrivedFrom: 'room' });
        await scene.onDistrictCreate.call(subject);
        expect(subject.placeLeader).toHaveBeenCalledExactlyOnceWith(412, 268);
        expect(subject.player.face).toHaveBeenCalledExactlyOnceWith('up-left', 140);
        expect(subject.camp3dWalk.resumeFraming).toHaveBeenCalledExactlyOnceWith({ az: 2.4, dist: 9.5 });
        expect(subject.houseVisuals.stage).not.toHaveBeenCalled();
        expect(subject.editor.selectRoom).toHaveBeenCalledWith(0);
        // …and the door never shuts after the reveal: it never opened.
        const once = vi.fn();
        Object.assign(subject, { cameras: { main: { once } } });
        scene.shutDoorAfterReveal.call(subject, {});
        expect(once).not.toHaveBeenCalled();
    });

    it('the house and the yard\'s pieces stand in the create stage, once the walker is placed', async () => {
        // The walker takes input from the create stage on. The yard watcher's
        // first run is an Angular effect's, an app tick after the ready
        // stage's fetches, and a walker that leaned on the house before it
        // walked through the house on a slow page (walker-wall-clearance).
        const subject = camp({ from: 'room', back });
        Object.assign(subject, { arrivedFrom: 'room' });
        await scene.onDistrictCreate.call(subject);
        expect(subject.refreshPropColliders).toHaveBeenCalledOnce();
        // …against the spot the walker stands on (`settleReturnSpot` reads it), before the house's sheet is fetched.
        const placed = subject.placeLeader.mock.invocationCallOrder[0];
        const stood = subject.refreshPropColliders.mock.invocationCallOrder[0];
        expect(stood).toBeGreaterThan(placed);
        expect(stood).toBeLessThan(subject.createStructure.mock.invocationCallOrder[0]);
    });

    it('out by the door as ever: at the door, facing down, the door staged open to shut', async () => {
        const subject = camp({ from: 'room' });
        Object.assign(subject, { arrivedFrom: 'room' });
        await scene.onDistrictCreate.call(subject);
        expect(subject.placeLeader).toHaveBeenCalledExactlyOnceWith(400, 200 + CELL_PX);
        expect(subject.player.face).toHaveBeenCalledWith('down');
        expect(subject.camp3dWalk.resumeFraming).not.toHaveBeenCalled();
        expect(subject.houseVisuals.stage).toHaveBeenCalledWith('open');
    });

    it('a piece the editor stood on the spot: out at the door instead, checked once', () => {
        const subject = camp({ from: 'room', back });
        subject.physics.overlap.mockReturnValue(true);
        scene.settleReturnSpot.call(subject);
        scene.settleReturnSpot.call(subject);
        expect(subject.placeLeader).toHaveBeenCalledExactlyOnceWith(400, 200 + CELL_PX);
        expect(subject.player.face).toHaveBeenCalledExactlyOnceWith('down');
        expect(subject.physics.overlap).toHaveBeenCalledOnce();
    });

    it('walled in by several: out at the door too', () => {
        const subject = camp({ from: 'room', back });
        scene.settleReturnSpot.call(subject, () => false);
        expect(subject.placeLeader).toHaveBeenCalledExactlyOnceWith(400, 200 + CELL_PX);
    });

    it('a clear spot stays where it is', () => {
        const subject = camp({ from: 'room', back });
        scene.settleReturnSpot.call(subject);
        expect(subject.placeLeader).not.toHaveBeenCalled();
    });
});

describe('the room publishes its Decorate door', () => {
    function inside(over: Record<string, unknown> = {}) {
        return Object.assign(Object.create(PlotScene.prototype) as object, {
            roomScene: true,
            interiorOpen: true,
            visits: { readOnly: () => false },
            mapPreview: { active: () => false },
            viewRoom: () => ({ id: 'main', w: 8, h: 6, placed: [] }),
            ...over,
        });
    }

    it('my own room opens; my tent is blocked; a visited room has none; nothing before the interior stands', () => {
        expect(scene.roomDoor.call(inside())).toEqual({ place: 'room', access: 'open' });
        expect(scene.roomDoor.call(inside({ viewRoom: () => undefined }))).toEqual({ place: 'room', access: 'tent' });
        expect(scene.roomDoor.call(inside({ visits: { readOnly: () => true } }))).toBeNull();
        expect(scene.roomDoor.call(inside({ interiorOpen: false }))).toBeNull();
    });
});
