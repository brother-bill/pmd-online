import type { KitchenLayer, KitchenLayerContext } from '../kitchen-layers';
import { FxLayer } from './fx-layer';
import type { FxSound } from './fx-layer';

export type { FxSound } from './fx-layer';
export { PATIENCE_SIGNALS, VESSEL_SIGNALS, kitchenFxCues, stoveNumbers } from './fx-cues';

/**
 * The FX slot (doc 45 R8): steam, sizzle, the combo flourish, a burn's
 * shake and the stove's sounds — see `fx-layer.ts`. Takes the scene's UI
 * blip player the way the radio takes its `MusicService`.
 */
export function createFxLayer(context: KitchenLayerContext, sound: FxSound): KitchenLayer {
    return new FxLayer(context, sound);
}
