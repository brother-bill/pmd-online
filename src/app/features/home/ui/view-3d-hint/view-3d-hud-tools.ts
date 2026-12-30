import { INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import type { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { DECORATE_BLOCK_KEYS } from '../../lib/decorate-entry';
import type { HomeEditorStore } from '../../services/home-editor.store';
import type { HomeSongService } from '../../services/home-song.service';
import type { View3dCameraTool } from './view-3d-camera-tools.component';

/** The row's own buttons' commands, beside the camera's (the view's `pressTool`). */
export const PANEL_DECORATE = 'decorate';
export const PANEL_SONG = 'song';

/** What the camp's view knows of the home's HUD buttons, for its row. */
export interface View3dHudToolsInput {
    /** Its `entry` hidden draws no Decorate, blocked a refused one. */
    readonly editor: Pick<HomeEditorStore, 'entry'>;
    readonly songs: Pick<HomeSongService, 'offered' | 'buttonLabel'>;
    /** Words Decorate's and the song's keys, on a row with the room to show them; absent, their icons alone. */
    readonly prompt?: Pick<InputDeviceService, 'boundPrompt'>;
    /** A translation key's words. */
    readonly name: (key: string, params?: Record<string, string>) => string;
    /** The `aria-keyshortcuts` token for an action's first key, or null. */
    readonly shortcut: (action: InputAction) => string | null;
}

/**
 * The camp's Decorate in its 3D view's row, on every screen (owner
 * 2026-12-26: "Just move the decorate button to the top left"), after the
 * camera's: refused where it cannot open, and described by its reason, a line
 * the toolbar draws for a reader. Last, the song at home (owner 2026-12-29).
 * While the row holds them the HUD dock leaves its own out
 * (`View3dHudPanelService`).
 */
export function view3dHudTools(input: View3dHudToolsInput): View3dCameraTool[] {
    const tools: View3dCameraTool[] = [];
    const entry = input.editor.entry();
    const decorate = input.name('story.home.editor.action.decorate');
    if (entry.kind !== 'hidden') {
        tools.push({
            command: PANEL_DECORATE,
            icon: 'edit',
            name: input.prompt?.boundPrompt(decorate, INPUT_ACTIONS.HOME_EDITOR) ?? decorate,
            labelled: !!input.prompt,
            shortcut: input.shortcut(INPUT_ACTIONS.HOME_EDITOR),
            refused: entry.kind === 'blocked',
            reason: entry.kind === 'blocked' ? input.name(DECORATE_BLOCK_KEYS[entry.block]) : null,
        });
    }
    if (input.songs.offered()) {
        const song = input.songs.buttonLabel();
        tools.push({
            command: PANEL_SONG,
            icon: null,
            drawn: 'song',
            name: input.prompt?.boundPrompt(song, INPUT_ACTIONS.HOME_SONG) ?? song,
            labelled: !!input.prompt,
            shortcut: input.shortcut(INPUT_ACTIONS.HOME_SONG),
        });
    }
    return tools;
}

/** A press on one of them; false for a command that is the camera's. */
export function pressView3dHudTool(command: string, hud: {
    readonly editor: Pick<HomeEditorStore, 'pressDecorate'>;
    readonly songs: Pick<HomeSongService, 'openMenu'>;
}): boolean {
    if (command === PANEL_DECORATE) hud.editor.pressDecorate();
    else if (command === PANEL_SONG) hud.songs.openMenu();
    else return false;
    return true;
}
