import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { TerrainPickerDialogComponent } from '../ui/dialog/terrain-picker-dialog/terrain-picker-dialog.component';

/**
 * The one free Change of Ground a save on an old ground is owed (owner
 * 2026-11-05: a base stands only on the seven camps).
 *
 * `HomeTerrainService` decides WHETHER it is owed (`stale`) and what leaving
 * it writes (`settleStale`); `home-terrain.service.spec.ts` pins both. This
 * is the plot's half: it asks only on the owner's own plot, asks with the
 * picker's free "moved" intro, and spends the offer however the picker
 * closes. `base-ground-migration.spec.ts` is the e2e for the whole visit.
 */
function setup(opts: { stale?: boolean; readOnly?: boolean; preview?: boolean; roomScene?: boolean; only2d?: boolean } = {}) {
    let stale = opts.stale ?? true;
    const closed = new Subject<string | undefined>();
    const open = vi.fn(() => ({ closed }));
    const settleStale = vi.fn(async () => { stale = false; });
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        view2d: { camp: () => opts.only2d ?? false, room: () => false },
        stagingGeneration: 1,
        scene: { isActive: () => true },
        roomScene: opts.roomScene ?? false,
        home3d: { isOpen: () => false }, home3dWalk: { isOpen: () => false },
        visits: { operation: () => 0, readOnly: () => opts.readOnly ?? false },
        mapPreview: { active: () => opts.preview ?? false },
        terrains: { stale: () => stale, settleStale },
        dialogService: { open },
    });
    const offer = () => (PlotScene.prototype as unknown as {
        maybeOfferNewGround(stage: { generation: number; owner: number }): Promise<void>;
    }).maybeOfferNewGround.call(scene, { generation: 1, owner: 0 });
    return {
        offer, open, settleStale, closed,
        pick: () => { stale = false; },
    };
}

describe('PlotScene: the free re-pick an old ground is owed', () => {
    it('opens the picker free, with the "moved" intro, and writes the camp it stood on when left', async () => {
        const { offer, open, settleStale, closed } = setup();
        const done = offer();
        await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
        expect(open).toHaveBeenCalledWith(TerrainPickerDialogComponent, expect.objectContaining({ data: { moved: true } }));
        expect(settleStale).not.toHaveBeenCalled();
        closed.next(undefined);
        closed.complete();
        await done;
        expect(settleStale).toHaveBeenCalledOnce();
    });

    it('a pick spends the offer itself: nothing more is written', async () => {
        const { offer, open, settleStale, closed, pick } = setup();
        const done = offer();
        await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
        pick();
        closed.next('garden');
        closed.complete();
        await done;
        expect(settleStale).not.toHaveBeenCalled();
    });

    it.each([
        ['a save already on a camp', { stale: false }],
        ['a visit to someone else\'s base', { readOnly: true }],
        ['a developer map preview', { preview: true }],
        ['the room inside the house', { roomScene: true }],
        ['a camp in 2D-only mode, where nothing is customizable (owner 2026-12-21)', { only2d: true }],
    ] as const)('asks nothing on %s', async (_, opts) => {
        const { offer, open, settleStale } = setup(opts);
        await offer();
        expect(open).not.toHaveBeenCalled();
        expect(settleStale).not.toHaveBeenCalled();
    });
});
