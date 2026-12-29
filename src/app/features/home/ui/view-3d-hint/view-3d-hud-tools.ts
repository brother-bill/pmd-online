import { INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import type { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { DECORATE_BLOCK_KEYS } from '../../lib/decorate-entry';
import type { HomeEditorStore } from '../../services/home-editor.store';
import type { HomeSongService } from '../../services/home-song.service';
import type { View3dHudPanelService } from '../../services/view-3d-hud-panel.service';
import type { View3dCameraTool } from './view-3d-camera-tools.component';

/** The phone row's own buttons' commands, beside the camera's (each view's `pressTool`). */
export const PANEL_RESIDENTS = 'residents';
export const PANEL_DECORATE = 'decorate';
export const PANEL_SONG = 'song';

/** What the walking view knows of the house's HUD buttons, for its phone row. */
export interface View3dHudToolsInput {
    /** Residents is offered: inside the player's own house. */
    readonly residents: boolean;
    /** Its `entry` hidden draws no Decorate, blocked a refused one; no `door`, no song: the home is not the player's. */
    readonly editor: Pick<HomeEditorStore, 'entry' | 'door'>;
    readonly songs: Pick<HomeSongService, 'buttonLabel'>;
    /** Words Decorate's and the song's keys, on a row with the room to show them; absent, their icons alone. */
    readonly prompt?: Pick<InputDeviceService, 'boundPrompt'>;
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
 * toolbar draws for a reader). Last, the song at home (owner 2026-12-29).
 * While a view's row holds them the HUD dock leaves its own out
 * (`View3dHudPanelService`).
 */
export function view3dHudTools(input: View3dHudToolsInput): View3dCameraTool[] {
    const tools: View3dCameraTool[] = [];
    if (input.residents) {
        tools.push({ command: PANEL_RESIDENTS, icon: 'group', name: input.name('story.home.residents.title'), shortcut: input.shortcut(INPUT_ACTIONS.HOME_RESIDENTS) });
    }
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
    if (input.editor.door()) {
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
    readonly panel: Pick<View3dHudPanelService, 'requestResidents'>;
}): boolean {
    if (command === PANEL_RESIDENTS) hud.panel.requestResidents();
    else if (command === PANEL_DECORATE) hud.editor.pressDecorate();
    else if (command === PANEL_SONG) hud.songs.openMenu();
    else return false;
    return true;
}
