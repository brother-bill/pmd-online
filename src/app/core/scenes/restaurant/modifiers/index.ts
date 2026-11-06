import type { RestaurantTutorialCoachStore } from '../../../../shared/components/overlays/restaurant/tutorial-coach/restaurant-tutorial-coach.store';
import type { DayModifierKind } from '../../../../shared/config/restaurant/days.config';
import type { KitchenLayer, KitchenLayerContext, KitchenLayerFactory } from '../kitchen-layers';
import { createCoachCardLayer } from '../tutorial/tutorial-layer';
import { DayCoach, dayCoachKey } from './day-coach';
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

/**
 * A run's coach marks (`day-coach.ts`): one short card for each mechanic the
 * day brings new to the run, at the moment it first happens — on the card,
 * store and dismiss path of Spinda's tutorial coach.
 */
export function createDayCoachLayer(context: KitchenLayerContext, store: RestaurantTutorialCoachStore): KitchenLayer {
    const coach = new DayCoach();
    return createCoachCardLayer(context, store, {
        get current() {
            return coach.current;
        },
        update: state => {
            coach.update(state);
        },
        dismiss: () => coach.dismiss(),
        line: kind => ({ key: dayCoachKey(kind as DayModifierKind), params: coach.params }),
    });
}
