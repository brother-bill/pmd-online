import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { activeGamepad } from '../../../../shared/lib/input/gamepad-poll';
import type { RestaurantTutorialCoachStore } from '../../../../shared/components/overlays/restaurant/tutorial-coach/restaurant-tutorial-coach.store';
import { readKitchenPad } from '../input/kitchen-bindings';
import type { KitchenLayer, KitchenLayerContext } from '../kitchen-layers';
import { verbGlyph } from '../stations/prompts';
import { TutorialCoach, coachKey } from './tutorial-coach';

/**
 * The tutorial shift's layer (R20): Spinda's coach, one step at a time.
 * Built by the scene only for the tutorial shift; it reads each applied
 * state into `TutorialCoach` and hands the step to the DOM card through
 * `RestaurantTutorialCoachStore`.
 *
 * A / Enter / a tap put the card away. A is the pad's (and the touch deck's)
 * interact, read here from the same poll the stations' input reads, as a
 * rising edge so an A still held from the confirm that started the shift
 * does not eat the first card. Enter is a `keydown-ENTER` listener — an
 * event, so nothing is captured. Both are ignored while a dialog or the
 * menu holds input. The tap is the card's own.
 */
export function createTutorialLayer(context: KitchenLayerContext, store: RestaurantTutorialCoachStore): KitchenLayer {
    const coach = new TutorialCoach();
    let last: KitchenState | undefined;
    // Assume held until seen released: the press that opened the doors.
    let padWasDown = true;

    const publish = (): void => {
        const step = coach.current;
        if (!step) {
            store.clear();
            return;
        }
        store.show(
            {
                step,
                key: coachKey(step),
                params: { interact: verbGlyph(context, 'interact'), work: verbGlyph(context, 'work') },
            },
            dismiss,
        );
    };
    const dismiss = (): void => {
        coach.dismiss();
        publish();
    };
    const onEnter = (event?: KeyboardEvent): void => {
        if (event?.repeat || context.inputCaptured() || !coach.current) return;
        dismiss();
    };
    const keyboard = context.scene.input.keyboard;
    keyboard?.on('keydown-ENTER', onEnter);

    return {
        render(state) {
            if (state !== last) {
                last = state;
                const before = coach.current;
                if (coach.update(state, context.grid, context.self) !== before) publish();
            }
            const padDown = readKitchenPad(activeGamepad()).interact;
            if (padDown && !padWasDown && coach.current && !context.inputCaptured()) dismiss();
            padWasDown = padDown;
        },
        destroy() {
            keyboard?.off('keydown-ENTER', onEnter);
            store.clear();
        },
    };
}
