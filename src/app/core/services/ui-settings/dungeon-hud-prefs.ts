/**
 * The dungeon HUD's fold and size state (doc 69 §3.1, ticket F3).
 *
 * Per device, like the UI size, so it lives in `UiSettingsService`
 * (`pmd:ui-settings`), never the save. Only what the player has CHOSEN is
 * stored: an untouched field follows the layout's default, so a phone keeps
 * its folded party cards and log until the player unfolds them, and the same
 * install on a desktop starts expanded.
 */

export type HudFold = 'expanded' | 'collapsed';
export type MinimapSize = 'small' | 'large' | 'hidden';

export interface DungeonHudPrefs {
    readonly partyCards: HudFold;
    readonly log: HudFold;
    readonly requests: HudFold;
    /**
     * The slim row of moves and quick slots on a touch phone on its side
     * (doc 69 §7): put away until the player asks for it in Settings.
     */
    readonly slimBar: HudFold;
    readonly minimap: MinimapSize;
}

/** The panels that fold (everything but the minimap, which has sizes). */
export type HudFoldPanel = Exclude<keyof DungeonHudPrefs, 'minimap'>;

export const HUD_FOLDS: readonly HudFold[] = ['expanded', 'collapsed'];
/** The cycle order of the minimap button / `M` / pad View. */
export const MINIMAP_SIZES: readonly MinimapSize[] = ['small', 'large', 'hidden'];
export const HUD_FOLD_PANELS: readonly HudFoldPanel[] = ['partyCards', 'log', 'requests', 'slimBar'];

/** Everything expanded and the minimap small; a phone folds cards and log. */
export function defaultDungeonHudPrefs(phone: boolean): DungeonHudPrefs {
    return {
        partyCards: phone ? 'collapsed' : 'expanded',
        log: phone ? 'collapsed' : 'expanded',
        requests: 'expanded',
        slimBar: 'collapsed',
        minimap: 'small',
    };
}

/** The stored choices over the layout's defaults. */
export function resolveDungeonHudPrefs(chosen: Partial<DungeonHudPrefs>, phone: boolean): DungeonHudPrefs {
    return { ...defaultDungeonHudPrefs(phone), ...chosen };
}

/** The next minimap size in the small → large → hidden cycle. */
export function nextMinimapSize(size: MinimapSize): MinimapSize {
    return MINIMAP_SIZES[(MINIMAP_SIZES.indexOf(size) + 1) % MINIMAP_SIZES.length];
}

export const flipFold = (fold: HudFold): HudFold => (fold === 'expanded' ? 'collapsed' : 'expanded');

/**
 * Read a stored blob field back, keeping only known keys with known values:
 * anything else (an old build's key, a hand-edited value) is dropped, never
 * trusted.
 */
export function parseDungeonHudPrefs(raw: unknown): Partial<DungeonHudPrefs> {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
    const record = raw as Record<string, unknown>;
    const out: { -readonly [K in keyof DungeonHudPrefs]?: DungeonHudPrefs[K] } = {};
    for (const panel of HUD_FOLD_PANELS) {
        const value = record[panel];
        if ((HUD_FOLDS as readonly unknown[]).includes(value)) out[panel] = value as HudFold;
    }
    if ((MINIMAP_SIZES as readonly unknown[]).includes(record['minimap'])) {
        out.minimap = record['minimap'] as MinimapSize;
    }
    return out;
}
