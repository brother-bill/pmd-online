import type { LogLine, LogTone } from '../../../../shared/lib/log-line/log-line';
import { isEntityRef } from '../../../../shared/lib/log-line/log-line';
import { MOVE_WAIT_KEY } from '../../../multiplayer/lib/party-wait-lines';
import type { ReadLogAloud } from '../../../../core/services/ui-settings/ui-settings.service';

/**
 * HUD focus mode's panel groups, in F6 order (doc 69 §6.2): the toolbar,
 * the minimap's walk-to cursor (owner 2026-12-04: second, so a pad is two
 * presses of R3 from it, and the toolbar keeps the first landing that Skip
 * tutorial's glyph promises), the move cards, the quick items, Bag and
 * Menu, the party cards, the requests, the log, and then back to the game.
 * Each group is an element
 * marked `data-hud-group="<id>"`; the log's lives in the chat widget, a
 * canvas sibling, so groups are looked up in the document, not the overlay.
 */
export type HudFocusGroup = 'toolbar' | 'map' | 'moves' | 'items' | 'system' | 'party' | 'requests' | 'log';

export const HUD_FOCUS_GROUPS: readonly HudFocusGroup[] = [
    'toolbar',
    'map',
    'moves',
    'items',
    'system',
    'party',
    'requests',
    'log',
];

/** What can take focus in a group, best first. */
const FOCUSABLE = [
    // A roving toolbar's current item (the others are tabindex -1)
    '[tabindex="0"]:not([disabled])',
    'button:not([disabled]):not([tabindex="-1"])',
].join(', ');

function visible(el: HTMLElement): boolean {
    if (el.closest('[hidden], .folded')) return false;
    // jsdom has no layout: getClientRects is empty there for everything,
    // so only an explicit display:none counts as hidden in a spec.
    for (let at: HTMLElement | null = el; at; at = at.parentElement) {
        if (at.style.display === 'none') return false;
    }
    const view = el.ownerDocument.defaultView;
    return view?.getComputedStyle(el).display !== 'none';
}

/**
 * The element a group puts focus on, or null when it has nothing to focus.
 * A group that is more than its landing marks the landing
 * `data-hud-entry`: the chat panel is the log group, and its log, not the
 * head's controls before it, is where focus lands (#6128).
 */
export function hudFocusTarget(root: ParentNode, group: HudFocusGroup): HTMLElement | null {
    const box = root.querySelector<HTMLElement>(`[data-hud-group="${group}"]`);
    if (!box) return null;
    if (box.matches('[tabindex="0"]') && visible(box)) return box;
    const entry = box.querySelector<HTMLElement>('[data-hud-entry]');
    if (entry?.matches(FOCUSABLE) && visible(entry)) return entry;
    for (const el of Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE))) {
        if (visible(el)) return el;
    }
    return null;
}

/**
 * Whether `el`'s focus came from the keyboard: the browser's own
 * `:focus-visible` heuristic (a Tab, an arrow, a script moving focus after a
 * key), which is false for a mouse press on a button. False where the
 * selector is unknown (jsdom).
 */
export function focusFromKeyboard(el: Element): boolean {
    try {
        return el.matches(':focus-visible');
    } catch {
        return false;
    }
}

/**
 * The pad's step within a group that is not a roving widget (the chat
 * panel's head and footer controls around its log): the
 * next (`1`) or previous (`-1`) control Tab would reach in the same group,
 * or null at either end. A roving toolbar answers its own arrows (and leaves only its
 * current item focusable), so this never steps across one.
 */
export function stepInHudGroup(from: HTMLElement, delta: 1 | -1): HTMLElement | null {
    const box = from.closest<HTMLElement>('[data-hud-group]');
    if (!box) return null;
    const controls = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
    const at = controls.indexOf(from);
    if (at < 0) return null;
    return controls[at + delta] ?? null;
}

/**
 * Whether the pad's d-pad steps past `el` rather than pressing an arrow on
 * it: a panel's move or resize handle (ngx-ui's `libGameDragHandle`) that is
 * not grabbed. An arrow on such a handle moves the panel a step, which is
 * the keyboard's way; the pad grabs it with A first (and the handle takes
 * the d-pad itself while grabbed), so in focus mode its d-pad walks on to
 * the next control instead (#6128).
 */
export function padStepsPast(el: HTMLElement): boolean {
    return el.classList.contains('lib-game-drag-handle') && el.getAttribute('aria-pressed') !== 'true';
}

/**
 * The next group after `from` that has something to focus, or null when
 * the cycle has run out (F6 past the log returns to the game). `from` null
 * is entering the mode: the first group that can take focus.
 */
export function nextHudFocusGroup(
    from: HudFocusGroup | null,
    canFocus: (group: HudFocusGroup) => boolean,
): HudFocusGroup | null {
    const start = from === null ? 0 : HUD_FOCUS_GROUPS.indexOf(from) + 1;
    for (let i = start; i < HUD_FOCUS_GROUPS.length; i++) {
        if (canFocus(HUD_FOCUS_GROUPS[i])) return HUD_FOCUS_GROUPS[i];
    }
    return null;
}

/** Tones the "Important" read-aloud setting forwards (doc 69 §6.1). */
const IMPORTANT_TONES: ReadonlySet<LogTone> = new Set(['danger', 'levelUp', 'reward']);

/**
 * Whether a log line is read out under `setting` (doc 69 §6.1): Off says
 * nothing; Everything says every line (coalesced by the announcer);
 * Important says danger, level-ups, rewards, and a `hurt` line only when the
 * Pokémon hurt is your own (the line's `name` passed as a `self` ref). It
 * also says who a Pit party is waiting for (doc 97 §5.2), at most every 30 s.
 */
export function logLineSpoken(line: LogLine, tone: LogTone, setting: ReadLogAloud): boolean {
    if (setting === 'off') return false;
    if (setting === 'everything') return true;
    if (IMPORTANT_TONES.has(tone) || line.key.startsWith(MOVE_WAIT_KEY)) return true;
    if (tone !== 'hurt') return false;
    const name = line.params?.['name'];
    return name !== undefined && typeof name === 'object' && isEntityRef(name) && name.ref === 'self';
}

/**
 * The log lines the level-up panel says better: when a `LEVEL_UP` event
 * carries a summary, the panel announces "grew to level N" with the stat
 * gains, so the plain log line would make a screen reader hear it twice.
 */
export const PANEL_LEVEL_UP_KEYS: ReadonlySet<string> = new Set([
    'dungeon.log.exp.level-up',
    'dungeon.log.item.level-up',
]);

/** A level-up the panel has announced: who, and to what level. */
export interface PanelLevelUp {
    readonly name: string;
    readonly level: number;
}

/**
 * Whether `line` is the log's copy of a level-up the panel announced, and so
 * stays unspoken. Matches by name and level and returns the index of the
 * matching entry in `announced` (to consume it), or -1 when the line should
 * be read as usual (no summary arrived for it: the panel said nothing).
 */
export function panelLevelUpIndex(line: LogLine, announced: readonly PanelLevelUp[]): number {
    if (!PANEL_LEVEL_UP_KEYS.has(line.key)) return -1;
    const name = line.params?.['name'];
    const text = typeof name === 'string' ? name : name && typeof name === 'object' && isEntityRef(name) ? name.name : null;
    const level = line.params?.['level'];
    return announced.findIndex(entry => entry.level === level && (text === null || entry.name === text));
}
