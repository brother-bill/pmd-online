import { PAD_STICK } from '../../../shared/config/input-bindings.config';

/**
 * How far in the right stick must be pushed for a flick route
 * (`PAD_STICK`) to count as pressed, and how far back it must come before
 * it counts again. Two numbers, so a stick resting near the line cannot
 * chatter one push into several.
 */
export const CAMP_HUD_FOCUS_FLICK = { press: 0.6, release: 0.3 } as const;

/**
 * How far a pad route is in, 0..1: a button's analog travel (else pressed
 * or not), or for a `PAD_STICK` flick the right stick's travel that way.
 * The standard mapping's axes 2 and 3 are the right stick's x and y,
 * negative to the left and up.
 */
export function padRouteAmount(pad: Gamepad | null, index: number): number {
    if (!pad) return 0;
    let value: number;
    switch (index) {
        case PAD_STICK.RIGHT_LEFT:
            value = -(pad.axes[2] ?? 0);
            break;
        case PAD_STICK.RIGHT_RIGHT:
            value = pad.axes[2] ?? 0;
            break;
        case PAD_STICK.RIGHT_UP:
            value = -(pad.axes[3] ?? 0);
            break;
        default: {
            const button = pad.buttons[index];
            value = button ? button.value || (button.pressed ? 1 : 0) : 0;
        }
    }
    return Math.max(0, Math.min(1, value));
}

/**
 * Is one of `routes` held, given whether it was a frame ago (`wasDown`)?
 * A route counts once it is past `press`, and stays held until every route
 * is back under `release`.
 */
export function padRoutesHeld(pad: Gamepad | null, routes: readonly number[], wasDown: boolean): boolean {
    let most = 0;
    for (const index of routes) most = Math.max(most, padRouteAmount(pad, index));
    return wasDown ? most > CAMP_HUD_FOCUS_FLICK.release : most >= CAMP_HUD_FOCUS_FLICK.press;
}

/**
 * The first control of the 3D camp's on-screen row that focus can land on:
 * a camera or HUD button (`data-command`), never the strip's paging arrows,
 * which are not in the focus order (focus scrolls the row itself).
 */
export function firstRowControl(row: ParentNode | null): HTMLElement | null {
    return row?.querySelector<HTMLElement>('button[data-command]:not([disabled])') ?? null;
}

/**
 * The row's control `direction` steps from `active` (1 on, -1 back),
 * wrapping at the ends; the first one when focus is not on the row.
 */
export function stepRowControl(row: ParentNode | null, active: Element | null, direction: 1 | -1): HTMLElement | null {
    const controls = Array.from(row?.querySelectorAll<HTMLElement>('button[data-command]:not([disabled])') ?? []);
    if (controls.length === 0) return null;
    const index = active ? controls.indexOf(active as HTMLElement) : -1;
    if (index < 0) return controls[0];
    return controls[(index + direction + controls.length) % controls.length];
}
