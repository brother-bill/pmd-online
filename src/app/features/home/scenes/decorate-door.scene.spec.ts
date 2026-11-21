import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { Scenes } from '../../../shared/enums/scenes';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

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
    enterInterior(opts?: { door?: boolean; decorate?: boolean }): Promise<void>;
    onInit(data?: object): void;
    roomDoor(edit?: { mayDecorate: boolean } | null): unknown;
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
            player: { sprite: {}, inputLocked: false },
            friendPlots: { lot: { set: vi.fn() } },
            enterInterior: vi.fn(async function (this: { departing: boolean }) {
                this.departing = true;
            }),
            ...over,
        });
        return subject as typeof subject & { enterInterior: ReturnType<typeof vi.fn>; friendPlots: { lot: { set: ReturnType<typeof vi.fn> } } };
    }

    it('the door, not a slot\'s sign: no slot view rides along, and the room is told to open on the Yard', async () => {
        const subject = pressable();
        await scene.decorateFromYard.call(subject);
        expect(subject.friendPlots.lot.set).toHaveBeenCalledWith(null);
        expect(subject.enterInterior).toHaveBeenCalledExactlyOnceWith({ decorate: true });
        // Walked in: the yard's door is not put back up behind the player.
        expect(subject.editor.setHouseDoor).not.toHaveBeenCalled();
    });

    it('a walk called off puts the yard\'s door back', async () => {
        const subject = pressable({ enterInterior: vi.fn(async () => undefined) });
        await scene.decorateFromYard.call(subject);
        expect(subject.editor.setHouseDoor).toHaveBeenCalledWith({ place: 'yard', access: 'open' }, subject, expect.any(Function));
    });

    it('nothing while the walker is not the player\'s: a dialog, a line, a visit in flight, a walk already going', async () => {
        for (const over of [
            { dialogBusy: true }, { visitBusy: true }, { departing: true }, { isUiCaptured: () => true },
            { player: { sprite: {}, inputLocked: true } }, { player: { inputLocked: false } },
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
        await scene.enterInterior.call(subject, { decorate: true });
        expect(transitionToLazy).toHaveBeenLastCalledWith(Scenes.HomeRoom, { decorate: 'yard' });
        Object.assign(subject, { departing: false });
        await scene.enterInterior.call(subject);
        expect(transitionToLazy).toHaveBeenLastCalledWith(Scenes.HomeRoom, undefined);
    });
});

describe('the room opens on the Yard once, after a walk-in', () => {
    function arrived(data: object | undefined, over: Record<string, unknown> = {}) {
        const editor = { insideHouse: () => true, openOnYard: vi.fn(async () => true) };
        const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
            roomScene: true,
            sceneService: { setCurrentScene: vi.fn() },
            crashReports: { reportRejection: () => () => undefined },
            editor,
            ...over,
        }) as Record<string, unknown> & { editor: typeof editor };
        scene.onInit.call(subject, data);
        return subject;
    }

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

    it('a door that does not open by the time the room stands (a lot frozen on the way) opens nothing', () => {
        const subject = arrived({ decorate: 'yard' });
        subject.editor.insideHouse = () => false;
        scene.decorateIfWalkedIn.call(subject);
        expect(subject.editor.openOnYard).not.toHaveBeenCalled();
    });
});

describe('the room publishes its Decorate door', () => {
    function inside(over: Record<string, unknown> = {}) {
        return Object.assign(Object.create(PlotScene.prototype) as object, {
            roomScene: true,
            interiorOpen: true,
            visits: { readOnly: () => false },
            mapPreview: { active: () => false },
            lotView: () => null,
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

    it('a lot: my deed opens or is frozen, a live re-read wins over the gate it was entered with, and anybody else\'s has none', () => {
        const lot = (edit: { mayDecorate: boolean } | null) => inside({ lotView: () => ({ slot: 1, edit }) });
        expect(scene.roomDoor.call(lot({ mayDecorate: true }))).toEqual({ place: 'room', access: 'open' });
        expect(scene.roomDoor.call(lot({ mayDecorate: false }))).toEqual({ place: 'room', access: 'frozen' });
        expect(scene.roomDoor.call(lot(null))).toBeNull();
        expect(scene.roomDoor.call(lot({ mayDecorate: true }), { mayDecorate: false })).toEqual({ place: 'room', access: 'frozen' });
        expect(scene.roomDoor.call(lot({ mayDecorate: true }), null)).toBeNull();
    });
});
