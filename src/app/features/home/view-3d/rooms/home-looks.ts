/** What a home's walls, floors and windows may be: the preview server's list of the pack's own (`shell-kit.mjs`). Free of three.js. */

import { PACKS_URL } from '../../../../shared/config/pack-assets';

export const HOME_KIT_URL = `${PACKS_URL}pack/shell/`;

export interface HomeLook {
    /** The pack's room it comes from. */
    readonly file: number;
    readonly kind: string;
}

export interface WindowLook {
    readonly id: string;
    /** How wide it is, and where its foot and head are, meters. */
    readonly w: number;
    readonly low: number;
    readonly high: number;
}

export interface HomeLooks {
    readonly walls: readonly HomeLook[];
    readonly floors: readonly HomeLook[];
    readonly windows: readonly WindowLook[];
}

export const NO_LOOKS: HomeLooks = { walls: [], floors: [], windows: [] };

/** What a built room is papered and floored with where the pack has no look of the one asked for: most rooms of the pack have none of their own. */
export const STAND_IN_LOOK = { Wall: 368, Floor: 369 } as const;

export function readLooks(value: unknown): HomeLooks {
    const { walls, floors, windows } = (value ?? {}) as { walls?: unknown; floors?: unknown; windows?: unknown };
    const looks = (list: unknown): HomeLook[] => (Array.isArray(list) ? list as Partial<HomeLook>[] : []).flatMap(({ file, kind }) => (Number.isFinite(file) && typeof kind === 'string' ? [{ file: file!, kind }] : []));
    return {
        walls: looks(walls), floors: looks(floors),
        windows: (Array.isArray(windows) ? windows as Partial<WindowLook>[] : []).flatMap(({ id, w, low, high }) => (typeof id === 'string' && [w, low, high].every(Number.isFinite) ? [{ id, w: w!, low: low!, high: high! }] : [])),
    };
}

/** The picture of a look. */
export function lookPicture(kind: 'Wall' | 'Floor' | 'Window', id: number | string): string {
    return `${HOME_KIT_URL}thumbs/${kind}_${id}.webp`;
}
