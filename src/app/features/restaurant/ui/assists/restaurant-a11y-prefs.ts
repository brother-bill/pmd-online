/**
 * The café's per-player accessibility preferences (doc 45 §6.2, §6.4, §4.4)
 * — device settings, not save fields: they live in `localStorage` beside
 * R13's Work mode (`pmd:restaurant-work-mode`), and change nothing in the
 * shared simulation, so a party never has to agree on them.
 *
 * - `patienceLines`: the announcer speaks "Table 3 is getting impatient"
 *   and "…about to walk out". On by default; §6.2's "a setting turns off
 *   the patience lines".
 * - `portraitHintSeen`: the one-time "turn your phone for a bigger kitchen"
 *   hint (§4.4) has been shown.
 */
export interface RestaurantA11yPrefs {
    patienceLines: boolean;
    portraitHintSeen: boolean;
}

export const RESTAURANT_A11Y_STORAGE_KEY = 'pmd:restaurant-a11y';

const DEFAULTS: RestaurantA11yPrefs = { patienceLines: true, portraitHintSeen: false };

function storage(): Storage | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

/** The stored prefs, each field falling back to its default when missing or malformed. */
export function readA11yPrefs(): RestaurantA11yPrefs {
    let raw: unknown = null;
    try {
        raw = JSON.parse(storage()?.getItem(RESTAURANT_A11Y_STORAGE_KEY) ?? 'null');
    } catch {
        raw = null;
    }
    const row = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    return {
        patienceLines: typeof row['patienceLines'] === 'boolean' ? row['patienceLines'] : DEFAULTS.patienceLines,
        portraitHintSeen:
            typeof row['portraitHintSeen'] === 'boolean' ? row['portraitHintSeen'] : DEFAULTS.portraitHintSeen,
    };
}

export function writeA11yPrefs(patch: Partial<RestaurantA11yPrefs>): RestaurantA11yPrefs {
    const next = { ...readA11yPrefs(), ...patch };
    try {
        storage()?.setItem(RESTAURANT_A11Y_STORAGE_KEY, JSON.stringify(next));
    } catch {
        // A full or blocked store keeps the defaults; these are conveniences.
    }
    return next;
}

/**
 * A phone held upright (§4.4): the room fits the width at a fractional zoom,
 * which is playable but small. Coarse pointer so a narrow desktop window is
 * not told to turn itself.
 */
export function isPortraitPhone(): boolean {
    return (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(orientation: portrait) and (pointer: coarse)').matches
    );
}
