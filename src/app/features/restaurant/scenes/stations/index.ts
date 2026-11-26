import type { KitchenLayer, KitchenLayerFactory } from '../kitchen-layers';
import { KitchenInputDriver } from '../input';
import type { AssetUrls } from './kitchen-item-art';
import { kitchenTextures, loadKitchenItemTextures } from './kitchen-item-art';
import { StationPrompts } from './prompts';
import { StationsView } from './stations-view';

/**
 * The STATIONS slot (doc 45 §4.1, R4): every station drawn from state with
 * what it holds, progress and burning, what each chef carries — and the
 * `input/` that turns the local player's presses into `ia` / `wk` / `st`,
 * and R13's `prompts/` (the stove's arcs, the board's notches, the glyph over
 * the station a press would hit).
 *
 * The input rides in this layer rather than in the scene (R4 was not to
 * edit the scene, and it is still the one place a press is read): it is
 * polled from `render`, once a frame, after the scene has stepped the
 * machine, so a press lands on the next tick the runner closes — the same
 * tick it would have landed on from an `update` listener. It reads the state the frame DREW, so the outline a
 * player sees is exactly what their press hits.
 */
export const createStationsLayer: KitchenLayerFactory = context => {
    // The scene is a district scene, which holds the app's `AssetService`;
    // the layer context does not carry it, so it is read structurally. A
    // scene without one simply draws primitives.
    const assets = (context.scene as unknown as { assetService?: AssetUrls }).assetService;
    const view = new StationsView(context);
    const input = new KitchenInputDriver(
        context.scene,
        context.self,
        context.submit,
        context.inputCaptured,
        context.grid.w,
        undefined,
        context.pointer,
    );
    const prompts = new StationPrompts(context);
    let texturesQueued = false;

    const layer: KitchenLayer = {
        render(state, prev, alpha) {
            if (!texturesQueued) {
                // The menu is in the state, not the grid: every ingredient and
                // each dish's icon, fetched once, drawn as primitives until then.
                texturesQueued = true;
                if (assets) loadKitchenItemTextures(context.scene, kitchenTextures(state.menu), assets);
            }
            const { target, reach } = input.poll(state, context.grid);
            // Prompts first: a doneness chip atop a stove decides where the
            // faced station's name goes over it (`labelsAbove`).
            prompts.render(state, { target, mode: input.mode, gripping: input.gripping() });
            view.render(state, prev, alpha, target, reach, cell => prompts.labelsAbove(cell), context.pointer?.hover ?? -1);
        },
        filterMove: dir => input.filterMove(dir),
        destroy() {
            prompts.destroy();
            input.destroy();
            view.destroy();
        },
    };
    return layer;
};
