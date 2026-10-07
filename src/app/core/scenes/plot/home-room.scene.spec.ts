import { describe, expect, it, vi } from 'vitest';
import { homeCraftingOpening, resolveHomeInteract } from '../../../shared/lib/home/home-interact';
import type { RoomLayout } from '../../../shared/lib/home/placement';
import { PlotScene } from './plot.scene';
import { DistrictScene } from '../district/district.scene';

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


const staging = PlotScene.prototype as unknown as {
    mountRoom(): Promise<void>;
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
                stagingGeneration: 1,
                scene: { isActive: () => true },
                player: { inputLocked: false },
                suspendOutdoorLighting: vi.fn(),
                viewRoom: () => room,
                loadShadowArt: vi.fn(() => stage === 'shadow' ? wait.promise : Promise.resolve()),
                loadAnimatedProps: vi.fn(() => stage === 'props' ? wait.promise : Promise.resolve()),
                spawnResidents: vi.fn(() => stage === 'residents' ? wait.promise : Promise.resolve()),
                buildHouse: vi.fn(), home3d: { attachScene: vi.fn() },
                applyRoomEffects: vi.fn(), editor: { setInsideHouse: vi.fn() },
                visits: { readOnly: () => false },
                home3dWalk: { enterRoom: vi.fn() }, teardownInterior: vi.fn(),
                interiorOpen: false,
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

    it('does not tear down a new room when an outgoing atlas await rejects late', async () => {
        const wait = deferred();
        const subject = {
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
        const subject = {
            stagingGeneration: 1, scene: { isActive: () => true },
            loadShadowArt: () => wait.promise,
            loadGlintArt: vi.fn(), rollGardenDay: vi.fn(),
        };
        const pending = staging.onDistrictReady.call(subject);
        nextVisit(subject);
        wait.resolve();
        await pending;
        expect(subject.loadGlintArt).not.toHaveBeenCalled();
        expect(subject.rollGardenDay).not.toHaveBeenCalled();
    });

    it('does not stage a new plot after the outgoing layout read', async () => {
        const wait = deferred();
        const subject = {
            stagingGeneration: 1, scene: { isActive: () => true }, roomScene: false,
            resumeOutdoorLighting: vi.fn(), editor: { loadForView: () => wait.promise },
            refreshYardGeometry: vi.fn(),
        };
        const pending = staging.onDistrictCreate.call(subject);
        nextVisit(subject);
        wait.resolve();
        await pending;
        expect(subject.refreshYardGeometry).not.toHaveBeenCalled();
    });

    it('does not queue the next surface atlas after an old surface sheet completes', async () => {
        const wait = deferred();
        const subject = {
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
            stagingGeneration: 1, sheetLoader: { initFromCache: vi.fn() },
            cache: { json: { get: () => undefined } },
        };
        staging.resetVisitState.call(subject);
        expect(subject.stagingGeneration).toBe(2);
    });

    it('invalidates visit identity even when shutdown teardown fails', () => {
        const base = vi.spyOn(DistrictScene.prototype as unknown as { onShutdown(): void }, 'onShutdown')
            .mockImplementation(() => undefined);
        const subject = {
            stagingGeneration: 1, structureLoad: 0, suspendOutdoorLighting: vi.fn(),
            editor: { setInsideHouse: () => { throw new Error('teardown'); } },
        };
        try {
            expect(() => staging.onShutdown.call(subject)).toThrow('teardown');
            expect(subject.stagingGeneration).toBe(2);
            expect(base).toHaveBeenCalledOnce();
        } finally {
            base.mockRestore();
        }
    });

});
