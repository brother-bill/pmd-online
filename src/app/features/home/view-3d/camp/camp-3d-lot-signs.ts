import type { PlotFacts, PlotFrame } from '../../services/camp-3d-walk.service';
import { PLOT_SIGN_ART } from '../../config/friend-plots';
import { HOME_3D_WORLD_PER_PX } from '../home/home-3d-layout';

/** A friend-plot slot's sign standing on the 3D camp: its point in plot-world px and the words over it. */
export interface Camp3dLotSign {
    readonly slot: number;
    readonly x: number;
    readonly y: number;
    readonly label: string;
}

/**
 * Where a slot sign's words sit, world units over its feet: the 2D road's
 * own rule (`PlotScene.drawPlotSigns`), the label's foot two px over the
 * art's feet row, which is the card's top (`camp3dSignCard`).
 */
export const CAMP_3D_LOT_SIGN_CHIP_LIFT = (PLOT_SIGN_ART.feetRow + 2) * HOME_3D_WORLD_PER_PX;

/**
 * The slot signs standing on the camp now (doc 76 P4): each slot the facts
 * place, while the 2D camp stands its sign, with the words it reads. The
 * frame says which stand and what they say once it carries `lotSigns` (a
 * slot sold, or the road read after the view opened); before that, or from
 * a source that never does, the facts' own words. In the facts' order.
 */
export function camp3dLotSigns(
    facts: Pick<PlotFacts, 'lotSigns'> | null,
    frame: Pick<PlotFrame, 'lotSigns'> | null,
): Camp3dLotSign[] {
    const live = frame?.lotSigns;
    const signs: Camp3dLotSign[] = [];
    for (const sign of facts?.lotSigns ?? []) {
        const label = live ? live.find(standing => standing.slot === sign.slot)?.label ?? null : sign.label;
        if (label === null) continue;
        signs.push({ slot: sign.slot, x: sign.x, y: sign.y, label });
    }
    return signs;
}
