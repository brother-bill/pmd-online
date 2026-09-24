import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { activeGamepad } from '../../../../shared/lib/input/gamepad-poll';
import type { RestaurantTutorialCoachStore } from '../../../../shared/components/overlays/restaurant/tutorial-coach/restaurant-tutorial-coach.store';
import { KITCHEN_KEYS, readKitchenPad } from '../input/kitchen-bindings';
import type { KitchenLayer, KitchenLayerContext } from '../kitchen-layers';
import { verbGlyph } from '../stations/prompts';
import { TutorialCoach, coachKey } from './tutorial-coach';

/**
 * The tutorial shift's layer (R20): Spinda's coach, one step at a time.
 * Built by the scene only for the tutorial shift; it reads each applied
 * state into `TutorialCoach` and hands the step to the DOM card through
 * `RestaurantTutorialCoachStore`.
 *
 * A / E / a tap put the card away. A is the pad's (and the touch deck's)
 * interact, read here from the same poll the stations' input reads, as a
 * rising edge so an A still held from the confirm that started the shift
 * does not eat the first card. E is the keyboard's interact
 * (`KITCHEN_KEYS.interact`), a keydown listener — an event, so nothing is
 * captured. Not Enter: the Restaurant leaves Enter to chat
 * (`scene-registry.ts`, the 2026-09-21 rule), and the interact key doing
 * the step AND putting its hint away is what the pad's A already does.
 * Both are ignored while a dialog or the menu holds input. The tap is the
 * card's own.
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
    const onInteractKey = (event?: KeyboardEvent): void => {
        if (event?.repeat || context.inputCaptured() || !coach.current) return;
        dismiss();
    };
    const keyboard = context.scene.input.keyboard;
    keyboard?.on(`keydown-${KITCHEN_KEYS.interact}`, onInteractKey);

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
            keyboard?.off(`keydown-${KITCHEN_KEYS.interact}`, onInteractKey);
            store.clear();
        },
    };
}
