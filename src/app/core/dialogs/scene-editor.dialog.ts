import type { ScenePack } from '@singularity/pmd-contracts';
import { dialogKey } from '../services/dialog/dialog-key';

/** What the scene editor opens on. No data at all, or no `packId`, is a new story. */
export interface SceneEditorDialogData {
    /** The stored pack to edit (`ScenePack.id`). */
    packId?: string;
    /**
     * A new story that starts as this pack (with no `packId`): a copy of a
     * template under its own fresh id (doc 90 §5). Kept once it is changed,
     * as a blank new story is.
     */
    startFrom?: ScenePack;
    /**
     * How the play the editor closed for went, said when it opens again
     * (doc 90 §4.1, Play from here): played to its end or left, or nothing
     * could play it here (no scene under the dialogs, no Partner yet, a map
     * stage with other players here, or the map stages busy).
     */
    played?: 'played' | 'noScene' | 'noCast' | 'solo' | 'busy';
}

/**
 * The scene editor (`features/player-stories`, `SceneEditorDialogComponent`;
 * doc 90 §3, §4): the player's own scene packs, written and checked. The
 * scene ledger's "Your stories" tab, in `story`, opens it by key through
 * `PLAYER_STORY_SHELF`, since `story` comes before `player-stories`; the
 * editor opens itself again by key after it closed to play a scene.
 */
export const SCENE_EDITOR_DIALOG = dialogKey<SceneEditorDialogData | undefined, void>('scene-editor');
