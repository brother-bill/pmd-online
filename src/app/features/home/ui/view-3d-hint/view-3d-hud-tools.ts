import { INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import type { View3dCameraTool } from './view-3d-camera-tools.component';

/** The phone row's own buttons' commands, beside the camera's (each view's `pressTool`). */
export const PANEL_RESIDENTS = 'residents';
export const PANEL_DECORATE = 'decorate';
export const PANEL_TO_2D = 'to2d';

/** What the walking view knows of the house's HUD buttons, for its phone row. */
export interface View3dHudToolsInput {
    /** Residents is offered: inside the player's own house, never on a friend's lot. */
    readonly residents: boolean;
    /** The house editor's entry (`HomeEditorStore.entry`): hidden draws no Decorate, blocked a refused one. */
    readonly decorate: 'hidden' | 'blocked' | 'open' | 'walk-in';
    /** The id of the sr-only line that says why Decorate is refused. */
    readonly decorateReasonId: string;
    /** A translation key's words. */
    readonly name: (key: string) => string;
    /** The `aria-keyshortcuts` token for an action's first key, or null. */
    readonly shortcut: (action: InputAction) => string | null;
}

/**
 * The house's buttons as the phone row's icons (owner 2026-11-23 for the
 * camp, 2026-11-30 for the house: "All buttons need to be better
 * consolidated"), after the camera's: Residents (the house only), Decorate
 * (refused, and described by its reason, where it cannot open) and "2D view".
 * While a view's row holds them the HUD dock leaves its own out
 * (`View3dHudPanelService`).
 */
export function view3dHudTools(input: View3dHudToolsInput): View3dCameraTool[] {
    const tools: View3dCameraTool[] = [];
    if (input.residents) {
        tools.push({ command: PANEL_RESIDENTS, icon: 'group', name: input.name('story.home.residents.title'), shortcut: input.shortcut(INPUT_ACTIONS.HOME_RESIDENTS) });
    }
    if (input.decorate !== 'hidden') {
        tools.push({
            command: PANEL_DECORATE,
            icon: 'edit',
            name: input.name('story.home.editor.action.decorate'),
            shortcut: input.shortcut(INPUT_ACTIONS.HOME_EDITOR),
            refused: input.decorate === 'blocked',
            describedBy: input.decorateReasonId,
        });
    }
    tools.push({ command: PANEL_TO_2D, icon: '2d', name: input.name('story.home.view3d.to-2d'), shortcut: input.shortcut(INPUT_ACTIONS.HOME_VIEW_3D) });
    return tools;
}
