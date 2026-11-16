import type { KitchenLayer, KitchenLayerContext } from '../kitchen-layers';
import { FxLayer } from './fx-layer';
import type { FxSound } from './fx-layer';

export type { FxSound } from './fx-layer';
export { PATIENCE_SIGNALS, VESSEL_SIGNALS, kitchenFxCues, stoveNumbers } from './fx-cues';
export { kitchenSoundCues } from './kitchen-sound-cues';

/**
 * The FX slot (doc 45 R8): steam, sizzle, the combo flourish, a burn's
 * shake, the stove's sounds and the kitchen's — see `fx-layer.ts`. Takes the
 * scene's sound player the way the radio takes its `MusicService`.
 */
export function createFxLayer(context: KitchenLayerContext, sound: FxSound): KitchenLayer {
    return new FxLayer(context, sound);
}
