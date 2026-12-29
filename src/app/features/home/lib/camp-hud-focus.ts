import { promptChipFootY } from '../../../shared/lib/prompt-chip/prompt-chip';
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
        case PAD_STICK.RIGHT_DOWN:
            value = pad.axes[3] ?? 0;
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

/**
 * The chip's foot, moved clear of the buttons in the view's top left corner,
 * which cover much of a phone's small picture (owner's round 9): beside them
 * where the picture is wide enough, else just under them. `corner` is where
 * the buttons end, from the picture's top left. A chip not measured yet
 * (width 0) stays where it is.
 */
export function promptChipClear(
    foot: { readonly x: number; readonly y: number },
    chip: { readonly width: number; readonly height: number },
    corner: { readonly right: number; readonly bottom: number },
    viewWidth: number,
    gapPx = 4,
): { readonly x: number; readonly y: number } {
    if (chip.width <= 0) return foot;
    const right = corner.right + gapPx;
    const bottom = corner.bottom + gapPx;
    if (foot.x - chip.width / 2 >= right || foot.y - chip.height >= bottom) return foot;
    const beside = right + chip.width / 2;
    return beside + chip.width / 2 <= viewWidth ? { x: beside, y: foot.y } : { x: foot.x, y: bottom + chip.height };
}

/**
 * The camp's prompt in whole px: over the walker's head (`promptChipFootY`)
 * and clear of the corner's buttons (`promptChipClear`), as both are drawn
 * beside `canvas`. It finds them itself: the camp's chunk has no bytes to
 * spare. The corner is wider than what stands in it, so its children say
 * where it ends.
 */
export function campPromptFoot(at: { readonly x: number; readonly y: number }, head: { readonly y: number } | null, canvas: HTMLElement): { readonly x: number; readonly y: number } {
    let foot: { readonly x: number; readonly y: number } = { x: at.x, y: promptChipFootY(at.y, head?.y ?? null) };
    const label = canvas.parentElement?.querySelector<HTMLElement>('.prompt-chip');
    const corner = canvas.parentElement?.querySelector<HTMLElement>('.stage-corner');
    if (label && corner) {
        const ends = Array.from(corner.children, child => (child instanceof HTMLElement ? child.offsetLeft + child.offsetWidth : 0));
        foot = promptChipClear(
            foot,
            { width: label.offsetWidth, height: label.offsetHeight },
            { right: corner.offsetLeft + Math.max(0, ...ends), bottom: corner.offsetTop + corner.offsetHeight },
            canvas.clientWidth,
        );
    }
    return { x: Math.round(foot.x), y: Math.round(foot.y) };
}
