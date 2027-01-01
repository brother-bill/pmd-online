import {
    DOCUMENT,
    DestroyRef,
    EnvironmentInjector,
    Injectable,
    computed,
    createEnvironmentInjector,
    inject,
} from '@angular/core';
import {
    LibGamepadBindingsService,
    provideLibGamepadBindings,
    type LibGamepadActionMapping,
    type LibGamepadBindingOverride,
    type LibGamepadBindingsStorage,
} from '@singularity/ngx-ui';
import { isRecord } from '../../../shared/lib/util/is-record';
import {
    ALL_INPUT_ACTIONS,
    DEFAULT_INPUT_BINDINGS,
    FIXED_ACTIONS,
    GLOBAL_ACTIONS,
    INPUT_ACTION_GROUPS,
    eventToken,
    keyToken,
    unshiftedToken,
} from '../../../shared/config/input-bindings.config';
import type {
    InputAction,
    InputBinding,
    InputBindingMap,
} from '../../../shared/config/input-bindings.config';

/**
 * Where a remap is saved. The key pmd-online always used, kept through the
 * lib's storage option so bindings saved before the move to
 * `LibGamepadBindingsService` survive it (`InputBindingsStorage`).
 */
export const INPUT_BINDINGS_STORAGE_KEY = 'pmd:input-bindings';

/** Every action's shipped routes, in the lib's shape. */
const LIB_DEFAULTS: Readonly<Record<string, LibGamepadActionMapping>> = Object.fromEntries(
    ALL_INPUT_ACTIONS.map(action => [
        action,
        {
            keyboard: [...DEFAULT_INPUT_BINDINGS[action].keys],
            gamepad: { buttons: [...DEFAULT_INPUT_BINDINGS[action].buttons] },
        },
    ]),
);

/**
 * The groups as the lib reads them: actions live together. A `global`
 * action is live beside every surface, which the lib spells by listing it
 * in each group (`findBindingConflict` reads `INPUT_ACTION_GROUPS` the same
 * way).
 */
const LIB_GROUPS: readonly (readonly string[])[] = INPUT_ACTION_GROUPS.map(group => [
    ...group.actions,
    ...GLOBAL_ACTIONS.filter(action => !group.actions.includes(action)),
]);

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(v => typeof v === 'string');
}

/**
 * Upgrade a saved blob to the lib's shape on the way in. Until 2026-11-10
 * pmd-online saved `{ v: 1, actions: { [id]: { keys, buttons } } }`; the lib
 * saves `{ v: 1, actions: { [id]: { keyboard, gamepad: { buttons, stick } } } }`
 * under the same version number, so the shape, not `v`, says which this is.
 * Keys go through `keyToken` either way, so a hand-edited `'Shift+P'` and a
 * stored `'shift+p'` are one binding. A field that is not wholly valid is
 * left for the lib to drop (that side falls back to the shipped binding);
 * a blob that does not parse is handed over as it is, and the lib keeps the
 * defaults.
 */
export function upgradeStoredBindings(raw: string): string {
    let stored: unknown;
    try {
        stored = JSON.parse(raw);
    } catch {
        return raw;
    }
    if (!isRecord(stored) || !isRecord(stored['actions'])) return raw;
    const actions: Record<string, unknown> = {};
    for (const [action, entry] of Object.entries(stored['actions'])) {
        if (!isRecord(entry)) continue;
        const legacy = 'keys' in entry || 'buttons' in entry;
        const keys = legacy ? entry['keys'] : entry['keyboard'];
        actions[action] = {
            ...(keys !== undefined && { keyboard: isStringArray(keys) ? keys.map(keyToken) : keys }),
            ...(legacy
                ? entry['buttons'] !== undefined && { gamepad: { buttons: entry['buttons'], stick: [] } }
                : entry['gamepad'] !== undefined && { gamepad: entry['gamepad'] }),
        };
    }
    return JSON.stringify({ ...stored, actions });
}

/**
 * `localStorage`, read through `upgradeStoredBindings`. Every call reaches
 * for the window's storage afresh, and a throw (storage blocked) is the
 * lib's to swallow: it keeps the defaults on a failed read and the remap
 * session-only on a failed write.
 */
export class InputBindingsStorage implements LibGamepadBindingsStorage {
    constructor(private readonly win: Window | null) {}

    getItem(key: string): string | null {
        const raw = this.storage()?.getItem(key) ?? null;
        return raw === null ? null : upgradeStoredBindings(raw);
    }

    setItem(key: string, value: string): void {
        this.storage()?.setItem(key, value);
    }

    private storage(): Storage | null {
        return this.win?.localStorage ?? null;
    }
}

/**
 * The player's key and pad-button bindings: pmd-online's face over ngx-ui's
 * `LibGamepadBindingsService`, which holds them, layers the player's
 * overrides on the shipped map, validates what it reads back and saves
 * only what changed (under `pmd:input-bindings`).
 *
 * This is the store call sites read INSTEAD of naming a key. It is a signal,
 * so a surface that registers pad actions re-registers when the player
 * remaps — `HomeEntryComponent`'s `effect` does exactly that, which is why a
 * remap takes effect without reopening the screen.
 *
 * What stays here is what is pmd-online's own: key tokens with modifiers
 * (`keyToken`, `eventToken`), and dispatch. Overlap is allowed (two actions
 * may share a key) and resolved by the ORDER the caller passes to
 * `actionFor`, so a surface decides its own precedence instead of the map
 * having to be globally unique.
 *
 * The lib service is this one's own, in a child injector built with its
 * configuration, so every TestBed and the app get the same store with no
 * provider to remember. It runs with `syncCore: false`: pmd-online
 * registers some of these action ids with `LibGamepadService` pad-only and
 * reads their keys itself, so a remap must never push the whole mapping
 * there. Read the bindings through this service, never by injecting
 * `LibGamepadBindingsService` from the root (that one has no actions).
 */
@Injectable({ providedIn: 'root' })
export class InputBindingsService {
    private readonly lib: LibGamepadBindingsService;

    constructor() {
        const win = inject(DOCUMENT).defaultView;
        const injector = createEnvironmentInjector(
            [
                provideLibGamepadBindings({
                    defaults: LIB_DEFAULTS,
                    groups: LIB_GROUPS,
                    storageKey: INPUT_BINDINGS_STORAGE_KEY,
                    storage: new InputBindingsStorage(win),
                    syncCore: false,
                }),
                LibGamepadBindingsService,
            ],
            inject(EnvironmentInjector),
        );
        inject(DestroyRef).onDestroy(() => injector.destroy());
        // eslint-disable-next-line pmd/no-injector-get -- a child injector this constructor created
        this.lib = injector.get(LibGamepadBindingsService);
    }

    /** Every action's current routes. Read this; never hard-code a key. */
    readonly bindings = computed<InputBindingMap>(() => {
        const mappings = this.lib.bindings();
        const overrides = this.lib.overrides();
        const map = {} as Record<InputAction, InputBinding>;
        for (const action of ALL_INPUT_ACTIONS) {
            const mapping = mappings.get(action);
            // An untouched action keeps the shipped (frozen) object itself, and
            // so does one nobody can change, whatever was saved for it before.
            map[action] =
                !overrides.has(action) || !mapping || FIXED_ACTIONS.includes(action)
                    ? DEFAULT_INPUT_BINDINGS[action]
                    : { keys: mapping.keyboard ?? [], buttons: mapping.gamepad?.buttons ?? [] };
        }
        return map;
    });

    /** True while any action differs from the shipped default. */
    readonly customized = computed(() => this.lib.customized());

    binding(action: InputAction): InputBinding {
        return this.bindings()[action] ?? DEFAULT_INPUT_BINDINGS[action];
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
     * Remap one action, replacing its keys, its buttons or both outright.
     * Keys are normalized on the way in, so a caller may hand over
     * `'Shift+P'`, `'shift+p'` or `' '` and the stored map is the same
     * either way. No collision check: the Controls dialog refuses a clash
     * (`findBindingConflict`) before it gets here. A fixed action
     * (`FIXED_ACTIONS`) stays as it is.
     */
    setBinding(action: InputAction, patch: { keys?: readonly string[]; buttons?: readonly number[] }): void {
        if (FIXED_ACTIONS.includes(action)) return;
        const override: LibGamepadBindingOverride = {
            ...(patch.keys && { keyboard: patch.keys.map(keyToken) }),
            ...(patch.buttons && { gamepad: { buttons: [...patch.buttons], stick: [] } }),
        };
        this.lib.set(action, override);
    }

    /** Back to the shipped bindings — one action, or all of them. */
    reset(action?: InputAction): void {
        this.lib.reset(action);
    }
}
