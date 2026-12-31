/**
 * The HUD pieces a player can size in place, per device, in
 * `UiSettingsService`: the dungeon's move bar (owner, 2026-12-31). One map by
 * piece id, as `panel-prefs.ts` keeps the floating panels, so another piece
 * joins by its id. Only what the player chose is stored; absent means the
 * piece's own size.
 */
import { PANEL_LAYOUT_MAX_EM } from '../../../shared/lib/floating-panel/panel-layout';
import { isRecord } from '../../../shared/lib/util/is-record';

export const HUD_PIECES = ['move-bar'] as const;
export type HudPieceId = (typeof HUD_PIECES)[number];

/**
 * The HUD's `em` in design px (`design-em()` in `_chat-chrome.scss`): the
 * floating panels' unit, which follows the window and the HUD size.
 */
export const HUD_EM_DESIGN_PX = 36;

export interface HudPiecePrefs {
    /** How wide the player made it, in the HUD's `em`. The piece holds it to its own least and most when drawn. */
    readonly widthEm?: number;
}
export type HudPiecePrefsMap = Readonly<Partial<Record<HudPieceId, HudPiecePrefs>>>;

/** Read them back: an unknown piece and a width that cannot be one are dropped. */
export function parseHudPiecePrefs(raw: unknown): HudPiecePrefsMap {
    if (!isRecord(raw)) return {};
    const out: Partial<Record<HudPieceId, HudPiecePrefs>> = {};
    for (const id of HUD_PIECES) {
        const row = raw[id];
        const widthEm = isRecord(row) ? row['widthEm'] : undefined;
        if (typeof widthEm === 'number' && widthEm > 0 && widthEm <= PANEL_LAYOUT_MAX_EM) out[id] = { widthEm };
    }
    return out;
}
