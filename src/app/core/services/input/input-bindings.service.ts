import { Injectable, computed, signal } from '@angular/core';
import {
    ALL_INPUT_ACTIONS,
    DEFAULT_INPUT_BINDINGS,
    eventToken,
    keyToken,
    unshiftedToken,
} from '../../../shared/config/input-bindings.config';
import type {
    InputAction,
    InputBinding,
    InputBindingMap,
} from '../../../shared/config/input-bindings.config';

const STORAGE_KEY = 'pmd:input-bindings';
const BINDINGS_VERSION = 1;

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(v => typeof v === 'string');
}

function isButtonArray(value: unknown): value is number[] {
    return Array.isArray(value) && value.every(v => Number.isInteger(v) && (v as number) >= 0);
}

interface StoredBindings {
    v?: number;
    /** Only the actions the player actually changed. */
    actions?: Record<string, { keys?: string[]; buttons?: number[] }>;
}

/**
 * The player's key and pad-button bindings, persisted in localStorage and
 * shaped like `UiSettingsService`/`AudioSettingsService`: a versioned blob,
 * validation on read, and a try/catch that keeps defaults rather than a
 * broken game when storage is corrupt or blocked.
 *
 * This is the store call sites read INSTEAD of naming a key. It is a signal,
 * so a surface that registers pad actions re-registers when the player
 * remaps — the editor's `effect` does exactly that, which is why a remap
 * takes effect without reopening the screen.
 *
 * Overlap is allowed (two actions may share a key) and resolved by the ORDER
 * the caller passes to `actionFor`, so a surface decides its own precedence
 * instead of the map having to be globally unique.
 */
@Injectable({ providedIn: 'root' })
export class InputBindingsService {
    private readonly _bindings = signal<InputBindingMap>(DEFAULT_INPUT_BINDINGS);

    /** Every action's current routes. Read this; never hard-code a key. */
    readonly bindings = this._bindings.asReadonly();

    /** True while any action differs from the shipped default. */
    readonly customized = computed(() =>
        ALL_INPUT_ACTIONS.some(action => {
            const mine = this._bindings()[action];
            const stock = DEFAULT_INPUT_BINDINGS[action];
            return (
                mine.keys.join('|') !== stock.keys.join('|') ||
                mine.buttons.join('|') !== stock.buttons.join('|')
            );
        }),
    );

    constructor() {
        this.restore();
    }

    binding(action: InputAction): InputBinding {
        return this._bindings()[action] ?? DEFAULT_INPUT_BINDINGS[action];
    }

    keysFor(action: InputAction): readonly string[] {
        return this.binding(action).keys;
    }

    buttonsFor(action: InputAction): readonly number[] {
        return this.binding(action).buttons;
    }

    /**
     * Which of `among` a keypress means, or null. The modified token wins
     * (`shift+p` before `p`), and only then does a shifted press fall back to
     * its bare form — see `unshiftedToken` for why ctrl/alt never do.
     */
    actionFor(event: KeyboardEvent, among: readonly InputAction[]): InputAction | null {
        const exact = eventToken(event);
        for (const action of among) {
            if (this.keysFor(action).includes(exact)) return action;
        }
        const bare = unshiftedToken(event);
        if (bare === null) return null;
        for (const action of among) {
            if (this.keysFor(action).includes(bare)) return action;
        }
        return null;
    }

    /** Which of `among` a pad button means, or null. */
    actionForButton(button: number, among: readonly InputAction[]): InputAction | null {
        for (const action of among) {
            if (this.buttonsFor(action).includes(button)) return action;
        }
        return null;
    }

    /**
     * Remap one action. Keys are normalized on the way in, so a caller may
     * hand over `'Shift+P'`, `'shift+p'` or `' '` and the stored map is the
     * same either way.
     */
    setBinding(action: InputAction, patch: { keys?: readonly string[]; buttons?: readonly number[] }): void {
        const current = this.binding(action);
        const next: InputBinding = {
            keys: (patch.keys ?? current.keys).map(keyToken),
            buttons: [...(patch.buttons ?? current.buttons)],
        };
        this._bindings.update(map => ({ ...map, [action]: next }));
        this.persist();
    }

    /** Back to the shipped bindings — one action, or all of them. */
    reset(action?: InputAction): void {
        if (action) {
            this._bindings.update(map => ({ ...map, [action]: DEFAULT_INPUT_BINDINGS[action] }));
        } else {
            this._bindings.set(DEFAULT_INPUT_BINDINGS);
        }
        this.persist();
    }

    private restore(): void {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return;
            const stored = JSON.parse(raw) as StoredBindings;
            const next: Record<InputAction, InputBinding> = { ...DEFAULT_INPUT_BINDINGS };
            for (const action of ALL_INPUT_ACTIONS) {
                const entry = stored.actions?.[action];
                if (!entry) continue;
                // An unknown action id, or a field that is not wholly of the
                // right type, falls back to the shipped binding rather than
                // to the half of it that parsed: a hand-edited or
                // half-written blob must never leave an operation with no
                // route to it. An EMPTY array is different — that is a
                // player deliberately unbinding, and it is kept.
                const keys = isStringArray(entry.keys)
                    ? entry.keys.map(keyToken)
                    : DEFAULT_INPUT_BINDINGS[action].keys;
                const buttons = isButtonArray(entry.buttons)
                    ? entry.buttons
                    : DEFAULT_INPUT_BINDINGS[action].buttons;
                next[action] = { keys: [...keys], buttons: [...buttons] };
            }
            this._bindings.set(next);
        } catch {
            /* corrupted storage — keep defaults */
        }
    }

    private persist(): void {
        try {
            const actions: StoredBindings['actions'] = {};
            for (const action of ALL_INPUT_ACTIONS) {
                const mine = this.binding(action);
                const stock = DEFAULT_INPUT_BINDINGS[action];
                if (
                    mine.keys.join('|') === stock.keys.join('|') &&
                    mine.buttons.join('|') === stock.buttons.join('|')
                ) {
                    continue;
                }
                actions[action] = { keys: [...mine.keys], buttons: [...mine.buttons] };
            }
            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify({ v: BINDINGS_VERSION, actions } satisfies StoredBindings),
            );
        } catch {
            /* storage full/blocked — the remap stays session-only */
        }
    }
}
