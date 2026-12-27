import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { usePacks, useYardPieces } from '../../../shared/config/pack-assets';
import type { YardSpot } from '../lib/yard-spot';
import { CELL_PX } from './interior-set';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => {
    vi.restoreAllMocks();
    usePacks(false);
    useYardPieces(false);
});

/**
 * The plot scene's half of the Decorate entry (decorate-entry.ts): which door
 * the camp publishes, what a press opens, and the spot a camp staged anew
 * stands the walker on. The rule itself is `decorate-entry.spec.ts`; the dock
 * and the keys are `home-entry.component.spec.ts`; the store's door is
 * `home-editor.store.spec.ts`.
 */

const scene = PlotScene.prototype as unknown as {
    publishYardDoor(): void;
    decorateFromYard(): Promise<void>;
    onInit(data?: object): void;
    onDistrictCreate(): Promise<void>;
    shutDoorAfterReveal(stage: unknown): void;
    settleReturnSpot(reaches?: (spot: { x: number; y: number }) => boolean): void;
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
    beforeEach(() => {
        usePacks();
        useYardPieces();
    });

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

    it('a build without the yard\'s pieces: no door', () => {
        useYardPieces(false);
        const subject = outdoors();
        scene.publishYardDoor.call(subject);
        expect(subject.editor.setHouseDoor).toHaveBeenCalledWith(null, subject, expect.any(Function));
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

describe('the yard\'s Decorate opens the yard\'s furnishing', () => {
    function pressable(over: Record<string, unknown> = {}) {
        usePacks();
        useYardPieces();
        const enterPackHome = vi.fn(async () => undefined);
        const stage = vi.fn<() => unknown>(() => ({}));
        const subject = outdoors({
            dialogBusy: false,
            visitBusy: false,
            isUiCaptured: () => false,
            player: { sprite: { x: 412, y: 268 }, inputLocked: false },
            livesInPacks: () => true,
            camp3dWalk: { stage },
            enterPackHome,
            ...over,
        });
        return { subject, enterPackHome, stage };
    }

    it('on the camp on screen, and nothing opens while that is still loading', async () => {
        const { subject, enterPackHome, stage } = pressable();
        stage.mockReturnValueOnce(null);
        await scene.decorateFromYard.call(subject);
        expect(enterPackHome).not.toHaveBeenCalled();
        await scene.decorateFromYard.call(subject);
        expect(enterPackHome).toHaveBeenCalledExactlyOnceWith('yard');
    });

    it('nothing while the walker is not the player\'s, nor where 3D cannot be drawn', async () => {
        for (const over of [
            { dialogBusy: true }, { visitBusy: true }, { departing: true }, { isUiCaptured: () => true },
            { player: { sprite: { x: 0, y: 0 }, inputLocked: true } }, { player: { inputLocked: false } }, { livesInPacks: () => false },
        ]) {
            const { subject, enterPackHome } = pressable(over);
            await scene.decorateFromYard.call(subject);
            expect(enterPackHome).not.toHaveBeenCalled();
        }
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
            editor: { loadForView: vi.fn(async () => undefined), room: () => ({ id: 'yard' }), selectRoom: vi.fn() },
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

