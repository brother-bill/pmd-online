import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { activeGamepad } from '../../../../shared/lib/input/gamepad-poll';
import type { RestaurantTutorialCoachStore } from '../../../../shared/components/overlays/restaurant/tutorial-coach/restaurant-tutorial-coach.store';
import { KITCHEN_KEYS, readKitchenPad } from '../input/kitchen-bindings';
import type { KitchenLayer, KitchenLayerContext } from '../kitchen-layers';
import { verbGlyph } from '../stations/prompts';
import { TutorialCoach, coachKey } from './tutorial-coach';
import type { CoachStep } from './tutorial-coach';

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
    return createCoachCardLayer(context, store, {
        get current() {
            return coach.current;
        },
        update: state => {
            coach.update(state, context.grid, context.self);
        },
        dismiss: () => coach.dismiss(),
        line: step => ({
            key: coachKey(step as CoachStep),
            params: { interact: verbGlyph(context, 'interact'), work: verbGlyph(context, 'work') },
        }),
    });
}

/** What a coach card shows: one step at a time, read off each applied state. */
export interface CoachCardSource {
    /** The step on the card now, or null. */
    readonly current: string | null;
    /** Once per applied state. */
    update(state: KitchenState): void;
    /** A / E / a tap: this card is read. */
    dismiss(): void;
    /** The step's line and its params, resolved when the card goes up. */
    line(step: string): { key: string; params: Record<string, string> };
}

/**
 * The card's plumbing, shared by the tutorial's coach and the run's day
 * coach (`modifiers/day-coach.ts`): publish the source's step to the store,
 * and put it away on the pad's A (a rising edge), the keyboard's E or the
 * card's own tap — each ignored while a dialog or the menu holds input.
 */
export function createCoachCardLayer(
    context: KitchenLayerContext,
    store: RestaurantTutorialCoachStore,
    source: CoachCardSource,
): KitchenLayer {
    let last: KitchenState | undefined;
    // Assume held until seen released: the press that opened the doors.
    let padWasDown = true;

    const publish = (): void => {
        const step = source.current;
        if (!step) {
            store.clear();
            return;
        }
        store.show({ step, ...source.line(step) }, dismiss);
    };
    const dismiss = (): void => {
        source.dismiss();
        publish();
    };
    const onInteractKey = (event?: KeyboardEvent): void => {
        if (event?.repeat || context.inputCaptured() || !source.current) return;
        dismiss();
    };
    const keyboard = context.scene.input.keyboard;
    keyboard?.on(`keydown-${KITCHEN_KEYS.interact}`, onInteractKey);

    return {
        render(state) {
            if (state !== last) {
                last = state;
                const before = source.current;
                source.update(state);
                if (source.current !== before) publish();
            }
            const padDown = readKitchenPad(activeGamepad()).interact;
            if (padDown && !padWasDown && source.current && !context.inputCaptured()) dismiss();
            padWasDown = padDown;
        },
        destroy() {
            keyboard?.off(`keydown-${KITCHEN_KEYS.interact}`, onInteractKey);
            store.clear();
        },
    };
}
