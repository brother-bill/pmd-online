import {
    DUNGEON_ACTIONS,
    INPUT_ACTIONS,
    floorFreeButtons,
    type InputAction,
} from '../../../../shared/config/input-bindings.config';

/**
 * The dungeon HUD's pad routes for its rebindable actions (#6105, doc 69
 * §6.2): which `dhud.*` actions the HUD overlay registers with
 * `LibGamepadService`, under what name, on which buttons, and when a press
 * is answered. The overlay holds the effects and the dispatch; this is the
 * part a spec can read without a component.
 */

/**
 * `dhud.*` actions with a pad route of their own elsewhere, so the overlay
 * does not register them a second time:
 * - HUD focus mode and the map's cursor (`dhud.hud-focus`, `dhud.map-walk`)
 *   are the overlay's own `HUD_FOCUS_PAD` routes, which answer inside the
 *   mode as well;
 * - Talk is the scene's walk-up prompt (`DungeonScene.installTalkPrompt`),
 *   and the pad's talk is Ⓐ facing the client;
 * - the Bag (`dhud.bag`) is the ground menu's route (ticket bag-key), and is
 *   not in `DUNGEON_ACTIONS` at all.
 */
const ROUTED_ELSEWHERE: readonly InputAction[] = [
    INPUT_ACTIONS.DUNGEON_HUD_FOCUS,
    INPUT_ACTIONS.DUNGEON_MAP_WALK,
    INPUT_ACTIONS.DUNGEON_TALK,
];

/** The actions whose bound buttons the overlay registers: moves, quick items, the map, the folds. */
export const HUD_PAD_ACTIONS: readonly InputAction[] = DUNGEON_ACTIONS.filter(
    action => !ROUTED_ELSEWHERE.includes(action),
);

/**
 * The `LibGamepadService` action name for one of them. Prefixed, so it can
 * never collide with another overlay's name (the `PAD_ACTIONS` rule, doc 22
 * §5.5).
 */
export function hudPadActionName(action: InputAction): string {
    return `dhudPad:${action}`;
}

/** The HUD action a pad event's name stands for, or null when it is not one of ours. */
export function hudActionForPadName(name: string): InputAction | null {
    return HUD_PAD_ACTIONS.find(action => hudPadActionName(action) === name) ?? null;
}

/**
 * The buttons to register for an action: its binding without the floor's
 * own buttons (`DUNGEON_FLOOR_PAD_BUTTONS`). The Controls dialog refuses
 * those now, but a binding saved before the refusal is kept, and it gives
 * way on a floor rather than answering on the same press as the floor.
 */
export function hudPadButtons(bound: readonly number[]): number[] {
    return floorFreeButtons(bound);
}

/** What decides whether the HUD's direct keys and buttons are live. */
export interface HudInputState {
    readonly dungeonActive: boolean;
    readonly dialogOpen: boolean;
    readonly groundMenuOpen: boolean;
    /** Either wheel: the move wheel and the quick-item wheel share the store's one flag. */
    readonly moveWheelOpen: boolean;
    readonly cutscene: boolean;
}

/**
 * Whether a `dhud.*` press is answered at all: only on a live floor, and not
 * while a dialog, the ground menu, a wheel or a scripted scene owns input.
 * The keyboard's guard (`hudKeysLive`) is this plus what only a key carries.
 */
export function hudInputLive(state: HudInputState): boolean {
    return state.dungeonActive && !state.dialogOpen && !state.groundMenuOpen && !state.moveWheelOpen && !state.cutscene;
}
