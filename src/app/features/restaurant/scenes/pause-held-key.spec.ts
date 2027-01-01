import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
import type { KitchenLink } from './kitchen-link';
import { RestaurantScene } from './restaurant.scene';

/**
 * Escape pauses a solo service. The Escape that closes a dialog is the
 * dialog's and never reaches Phaser, so the scene's `Key` is still up when
 * that key's first repeat arrives, about half a second later: past the 250ms
 * the scene waits after a dialog. Held, Escape resumed the service and then
 * paused it again.
 */
function service() {
    const openPause = vi.fn(async () => undefined);
    const key = { _justDown: false, originalEvent: undefined as { repeat: boolean } | undefined };
    const scene = Object.assign(Object.create(RestaurantScene.prototype) as object, {
        pauseKey: key,
        padStartWasDown: false,
        pauseClosedAt: 0,
        holdRunner: false,
        dialogBusy: false,
        isUiCaptured: () => false,
        hud: { takeMenuRequest: () => false },
        openPause,
    }) as unknown as { readPause(kitchen: KitchenLink): void };
    return {
        openPause,
        /** What `Key.onDown` leaves for the next frame, then that frame. */
        escape(repeat: boolean) {
            Object.assign(key, { _justDown: true, originalEvent: { repeat } });
            scene.readPause({ solo: true, ended: false } as KitchenLink);
        },
    };
}

afterEach(() => vi.restoreAllMocks());

describe('the restaurant: a held Escape', () => {
    it('that closed a dialog does not pause the service, and a new press does', () => {
        vi.spyOn(performance, 'now').mockReturnValue(10_000);
        const { escape, openPause } = service();
        escape(true);
        expect(openPause).not.toHaveBeenCalled();
        escape(false);
        expect(openPause).toHaveBeenCalledOnce();
    });
});
