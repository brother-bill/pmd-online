import type { KitchenLayer, KitchenLayerFactory } from '../kitchen-layers';
import { ModifiersView } from './modifiers-view';

/**
 * R15's layer slot (doc 45 §14, §17): what the day's rule looks like in the
 * room. The machine runs every modifier; this layer only draws them, from the
 * same state every client applies (`modifier-cues.ts`).
 */
export const createModifiersLayer: KitchenLayerFactory = (context): KitchenLayer => {
    const view = new ModifiersView(context);
    return {
        render: (state, prev, alpha) => view.render(state, prev, alpha),
        destroy: () => view.destroy(),
    };
};
