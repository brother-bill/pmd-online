/**
 * The floating panels a player can move, resize and fold besides the chat
 * (which keeps its own fields, #6128), per device, in `UiSettingsService`:
 * the café's order slips (owner, 2026-12-25). Each place a panel stands in
 * is a panel of its own here, so a phone keeps one layout upright and
 * another on its side. Only what the player chose is stored; absent means
 * the default place, whole.
 */
import { type PanelLayout, parsePanelLayout } from '../../../shared/lib/floating-panel/panel-layout';
import { isRecord } from '../../../shared/lib/util/is-record';

/** The column of slips on a computer, and the open slip on a phone each way up. */
export const FLOATING_PANELS = ['cafe-rail', 'cafe-upright', 'cafe-sideways'] as const;
export type FloatingPanelId = (typeof FLOATING_PANELS)[number];

export interface PanelPrefs {
    readonly layout?: PanelLayout;
    /** Written only while folded. */
    readonly folded?: true;
}
export type PanelPrefsMap = Readonly<Partial<Record<FloatingPanelId, PanelPrefs>>>;

/** Read them back: an unknown panel, a broken layout and a fold that is not `true` are dropped. */
export function parsePanelPrefs(raw: unknown): PanelPrefsMap {
    if (!isRecord(raw)) return {};
    const out: Partial<Record<FloatingPanelId, PanelPrefs>> = {};
    for (const id of FLOATING_PANELS) {
        const row = raw[id];
        if (!isRecord(row)) continue;
        const layout = parsePanelLayout(row['layout']);
        const prefs: PanelPrefs = { ...(layout ? { layout } : {}), ...(row['folded'] === true ? { folded: true as const } : {}) };
        if (layout || prefs.folded) out[id] = prefs;
    }
    return out;
}
