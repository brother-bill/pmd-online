import type Phaser from 'phaser';
import { KITCHEN_SFX, KITCHEN_SFX_GAP_MS, type KitchenSfxRows } from '../../config/kitchen-sfx.config';
import { gridOf, initKitchen } from '../../lib/kitchen/kitchen-machine';
import type { KitchenLayerContext } from '../kitchen-layers';
import { FxLayer } from './fx-layer';

/**
 * Which key a kitchen sound plays under (ticket #6477): the stand-in of a row
 * that has not shipped, the row's own key once it has, both at the row's
 * volume. A knife stroke is the way in, because the layer plays it on the
 * press, with no state to diff.
 */
function layerWith(rows?: KitchenSfxRows) {
    const played: [string, number][] = [];
    const graphics = { setDepth: () => graphics, destroy: () => undefined };
    const clock = { now: 1000 };
    const scene = { add: { graphics: () => graphics }, time: clock } as unknown as Phaser.Scene;
    const state = initKitchen({
        seed: 20260923,
        blueprintId: 'diner',
        menu: ['apple_slices'],
        chefs: [{ peer: 'aaa', species: 'Pikachu' }],
        countdownSeconds: 0,
    });
    const context = { scene, grid: gridOf(state), self: 0, reducedMotion: true } as KitchenLayerContext;
    const layer = new FxLayer(context, (key, volume) => played.push([key, volume]), rows);
    return { layer, played, clock };
}

describe('FxLayer kitchen sounds', () => {
    it('plays an unshipped row under its stand-in, never under its own key', () => {
        const { layer, played } = layerWith();
        layer.submitted({ kind: 'st' } as Parameters<FxLayer['submitted']>[0]);
        expect(played).toEqual([['DUN_Cut', KITCHEN_SFX.chop.volume]]);
    });

    it('plays a shipped row under its own key, at the same volume', () => {
        const { volume } = KITCHEN_SFX.chop;
        const { layer, played } = layerWith({
            ...KITCHEN_SFX,
            chop: { key: 'EVT_Kitchen_Chop', shipped: true, volume },
        });
        layer.submitted({ kind: 'st' } as Parameters<FxLayer['submitted']>[0]);
        expect(played).toEqual([['EVT_Kitchen_Chop', volume]]);
    });

    it('turns held chopping into one stroke every gap', () => {
        const { layer, played, clock } = layerWith();
        for (let ms = 0; ms <= KITCHEN_SFX_GAP_MS; ms += 50) {
            clock.now = 1000 + ms;
            layer.submitted({ kind: 'st' } as Parameters<FxLayer['submitted']>[0]);
        }
        expect(played).toHaveLength(2);
    });
});
