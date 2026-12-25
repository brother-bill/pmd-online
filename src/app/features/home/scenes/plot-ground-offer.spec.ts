import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { TerrainPickerDialogComponent } from '../ui/dialog/terrain-picker-dialog/terrain-picker-dialog.component';

/**
 * "Choose your camp" (owner 2026-12-25): every save is asked once, free,
 * which of the four camps it wants to live in.
 *
 * `HomeTerrainService` decides WHETHER a pick is owed (`pickOwed`) and what a
 * pick writes; `home-terrain.service.spec.ts` pins both. This is the plot's
 * half: only on the owner's own plot, in the right words, before the arrival
 * scenes, and again next time when it was closed without a pick.
 */
function setup(opts: {
    owed?: boolean; stale?: boolean; lived?: boolean; readOnly?: boolean; preview?: boolean; roomScene?: boolean; only2d?: boolean;
} = {}) {
    let owed = opts.owed ?? true;
    const windows: Subject<string | undefined>[] = [];
    const open = vi.fn((_component: unknown, _config: unknown) => {
        const closed = new Subject<string | undefined>();
        windows.push(closed);
        return { closed };
    });
    const db = { saveGeneration: 1 };
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        view2d: { camp: () => opts.only2d ?? false, room: () => false },
        stagingGeneration: 1,
        scene: { isActive: () => true },
        roomScene: opts.roomScene ?? false,
        terrain: { id: 'forest' },
        home3d: { isOpen: () => false }, home3dWalk: { isOpen: () => false },
        visits: { operation: () => 0, readOnly: () => opts.readOnly ?? false },
        mapPreview: { active: () => opts.preview ?? false },
        interactionDb: db,
        storyState: { hasBeat: async () => opts.lived ?? false },
        terrains: { stale: () => opts.stale ?? false, pickOwed: async () => owed },
        dialogService: { open },
    });
    const ask = () => (PlotScene.prototype as unknown as {
        maybeAskForCamp(stage: { generation: number; owner: number }): Promise<boolean>;
    }).maybeAskForCamp.call(scene, { generation: 1, owner: 0 });
    const close = (picked?: string) => {
        if (picked) owed = false;
        const closed = windows[windows.length - 1];
        closed.next(picked);
        closed.complete();
    };
    return { ask, open, close, db };
}

describe('PlotScene: choose your camp', () => {
    it.each([
        ['a new player', {}, { welcome: 'first', moved: false }],
        ['a player who already lived here', { lived: true }, { welcome: 'again', moved: false }],
        ['a base moved off a ground that is gone', { lived: true, stale: true }, { welcome: 'again', moved: true }],
    ] as const)('asks %s in their own words', async (_, opts, data) => {
        const { ask, open, close } = setup(opts);
        const done = ask();
        await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
        expect(open).toHaveBeenCalledWith(TerrainPickerDialogComponent, expect.objectContaining({ data }));
        close('forest');
        await done;
    });

    it('plays on where the camp was kept, and leaves the scenes to the new stage where it was not', async () => {
        for (const [picked, stays] of [['forest', true], ['cliff', false]] as const) {
            const { ask, open, close } = setup();
            const done = ask();
            await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
            close(picked);
            expect(await done, picked).toBe(stays);
            expect(await ask()).toBe(true);
            expect(open).toHaveBeenCalledOnce();
        }
    });

    it('closed without a pick, it waits for the next start of the game, or for another save', async () => {
        const { ask, open, close, db } = setup();
        const done = ask();
        await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
        close();
        expect(await done).toBe(true);
        expect(await ask()).toBe(true);
        expect(open).toHaveBeenCalledOnce();
        db.saveGeneration = 2;
        const other = ask();
        await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
        close('forest');
        await other;
    });

    it.each([
        ['a save that has picked', { owed: false }],
        ['a visit to someone else\'s base', { readOnly: true }],
        ['a developer map preview', { preview: true }],
        ['the room inside the house', { roomScene: true }],
        ['a camp in 2D-only mode, where nothing is customizable (owner 2026-12-21)', { only2d: true }],
    ] as const)('asks nothing on %s', async (_, opts) => {
        const { ask, open } = setup(opts);
        expect(await ask()).toBe(true);
        expect(open).not.toHaveBeenCalled();
    });
});
