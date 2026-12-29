/**
 * The Dev tools hub's switches (owner 2026-11-14): the overlays and hotkeys
 * that change how the game plays or looks. Opening the developer flag turns
 * none of them on. Each is off until switched on in the hub, and is
 * remembered per browser (localStorage, fail-soft: a browser that refuses
 * storage keeps the choice for the session).
 *
 * A toggle is only ever ON behind the open gate
 * (`DebugToolsService.isOn`): a stored `true` read by a player, or by an
 * admin who signed out, is off.
 */
export const DEV_TOOL_TOGGLES = [
    'tileGrid',
    'offsetOverlay',
    'floorSkipKeys',
    'generatorKey',
    'damageTrace',
    'bossPhaseScenes',
    'colliderMarkers',
    'netcodeLog',
    'classicCamp',
    'convertFurniture',
    'yardPieces',
    'hudBarSide',
] as const;

export type DevToolToggle = (typeof DEV_TOOL_TOGGLES)[number];

export type DevToolToggleState = Readonly<Record<DevToolToggle, boolean>>;

/** Set to '1' by a browser spec that wants the art packs, in the one build with `environment.debugHooks`; no switch of the hub's. */
export const PACKS_AS_SHIPPED_KEY = 'pmd.e2e.packsAsShipped';

/** Where the switches are kept. */
export const DEV_TOOL_TOGGLES_KEY = 'pmd.devTools.toggles.v1';

/** Every switch off: what a browser with nothing stored, or a broken record, reads. */
export function allTogglesOff(): DevToolToggleState {
    return Object.fromEntries(DEV_TOOL_TOGGLES.map(id => [id, false])) as Record<DevToolToggle, boolean>;
}

/** The stored switches. Anything but a stored `true` is off. */
export function readDevToolToggles(storage: Pick<Storage, 'getItem'> | null): DevToolToggleState {
    const state = allTogglesOff() as Record<DevToolToggle, boolean>;
    let raw: string | null = null;
    try {
        raw = storage?.getItem(DEV_TOOL_TOGGLES_KEY) ?? null;
    } catch {
        return state;
    }
    if (!raw) return state;
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return state;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return state;
    for (const id of DEV_TOOL_TOGGLES) {
        state[id] = (parsed as Record<string, unknown>)[id] === true;
    }
    return state;
}

/** Store the switches; false when the browser refused. Only the ON ones are written. */
export function writeDevToolToggles(storage: Pick<Storage, 'setItem'> | null, state: DevToolToggleState): boolean {
    if (!storage) return false;
    const on = Object.fromEntries(DEV_TOOL_TOGGLES.filter(id => state[id]).map(id => [id, true]));
    try {
        storage.setItem(DEV_TOOL_TOGGLES_KEY, JSON.stringify(on));
        return true;
    } catch {
        return false;
    }
}

/** `window.localStorage`, or null where reading it throws (a sandboxed frame) or there is no window. */
export function devToolStorage(): Storage | null {
    try {
        return typeof window === 'undefined' ? null : window.localStorage;
    } catch {
        return null;
    }
}
