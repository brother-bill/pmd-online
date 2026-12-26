import { INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import { DECORATE_BLOCK_KEYS, type DecorateEntry } from '../../lib/decorate-entry';
import type { View3dCameraTool } from './view-3d-camera-tools.component';

/** The phone row's own buttons' commands, beside the camera's (each view's `pressTool`). */
export const PANEL_RESIDENTS = 'residents';
export const PANEL_DECORATE = 'decorate';

/** What the walking view knows of the house's HUD buttons, for its phone row. */
export interface View3dHudToolsInput {
    /** Residents is offered: inside the player's own house. */
    readonly residents: boolean;
    /** The house editor's entry (`HomeEditorStore.entry`): hidden draws no Decorate, blocked a refused one. */
    readonly decorate: DecorateEntry;
    /** Decorate's words with its key, on a row with the room to show them; absent, its icon alone. */
    readonly prompt?: (label: string) => string;
    /** A translation key's words. */
    readonly name: (key: string, params?: Record<string, string>) => string;
    /** The `aria-keyshortcuts` token for an action's first key, or null. */
    readonly shortcut: (action: InputAction) => string | null;
}

/**
 * The house's buttons in the 3D views' row: Decorate in the camp's on every
 * screen (owner 2026-12-26: "Just move the decorate button to the top left"),
 * and the phone's icons (owner 2026-11-23 for the camp, 2026-11-30 for the house: "All buttons need to be better
 * consolidated"), after the camera's: Residents (the house only) and Decorate
 * (refused where it cannot open, and described by its reason, a line the
 * toolbar draws for a reader).
 * While a view's row holds them the HUD dock leaves its own out
 * (`View3dHudPanelService`).
 */
export function view3dHudTools(input: View3dHudToolsInput): View3dCameraTool[] {
    const tools: View3dCameraTool[] = [];
    if (input.residents) {
        tools.push({ command: PANEL_RESIDENTS, icon: 'group', name: input.name('story.home.residents.title'), shortcut: input.shortcut(INPUT_ACTIONS.HOME_RESIDENTS) });
    }
    const entry = input.decorate;
    const decorate = input.name('story.home.editor.action.decorate');
    if (entry.kind !== 'hidden') {
        tools.push({
            command: PANEL_DECORATE,
            icon: 'edit',
            name: input.prompt?.(decorate) ?? decorate,
            labelled: !!input.prompt,
            shortcut: input.shortcut(INPUT_ACTIONS.HOME_EDITOR),
            refused: entry.kind === 'blocked',
            reason: entry.kind === 'blocked' ? input.name(DECORATE_BLOCK_KEYS[entry.block]) : null,
        });
    }
    return tools;
}
