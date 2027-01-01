import type { WalkPromptFrame, WalkPromptTarget } from '../../services/walk-frame';

/**
 * What a 3D view outlines (`ObjectOutline`, owner 2026-11-20: "a nice
 * outline hover effect over objects that are interactive"), in the camp and
 * the room alike: editing, the selection highlight's piece
 * (`home3dEditorHighlight`); walking, what the walk-up prompt is about
 * (`WalkPromptTarget`: the piece, the house's door, a sign, a pickup),
 * while the prompt is shown. Null for nothing. `editing` is the view's
 * mode, so a highlight left from the editor never rings a piece on the walk.
 */
export function home3dOutlineTarget(
    editing: boolean,
    highlight: string | null,
    prompt: Pick<WalkPromptFrame, 'target'> | null | undefined,
): WalkPromptTarget | null {
    if (editing) return highlight ? { kind: 'piece', instanceId: highlight } : null;
    return prompt?.target ?? null;
}
