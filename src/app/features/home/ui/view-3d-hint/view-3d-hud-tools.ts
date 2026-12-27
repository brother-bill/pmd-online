import { INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import { DECORATE_BLOCK_KEYS, type DecorateEntry } from '../../lib/decorate-entry';
import type { View3dCameraTool } from './view-3d-camera-tools.component';

/** The row's own button's command, beside the camera's (the view's `pressTool`). */
export const PANEL_DECORATE = 'decorate';

/** What the camp's view knows of the home's HUD button, for its row. */
export interface View3dHudToolsInput {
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
 * The camp's Decorate in its 3D view's row, on every screen (owner
 * 2026-12-26: "Just move the decorate button to the top left"), after the
 * camera's: refused where it cannot open, and described by its reason, a line
 * the toolbar draws for a reader. While the row holds it the HUD dock leaves
 * its own out (`View3dHudPanelService`).
 */
export function view3dHudTools(input: View3dHudToolsInput): View3dCameraTool[] {
    const tools: View3dCameraTool[] = [];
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
