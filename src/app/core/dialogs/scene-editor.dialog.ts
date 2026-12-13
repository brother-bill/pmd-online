import { dialogKey } from '../services/dialog/dialog-key';

/** What the scene editor opens on. No data at all, or no `packId`, is a new story. */
export interface SceneEditorDialogData {
    /** The stored pack to edit (`ScenePack.id`). */
    packId?: string;
}

/**
 * The scene editor (`features/player-stories`, `SceneEditorDialogComponent`;
 * doc 90 §3, §4): the player's own scene packs, written and checked. The
 * scene ledger's "Your stories" tab, in `story`, opens it by key through
 * `PLAYER_STORY_SHELF`, since `story` comes before `player-stories`.
 */
export const SCENE_EDITOR_DIALOG = dialogKey<SceneEditorDialogData | undefined, void>('scene-editor');
