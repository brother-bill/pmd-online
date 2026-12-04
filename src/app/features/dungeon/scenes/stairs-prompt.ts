import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';

type Translate = (key: string, params?: Record<string, unknown>) => string;

/**
 * "Proceed to the next floor?" — asked when the leader steps onto the
 * floor's own staircase (#5511, the EoS confirm; `TurnEngine.onConfirmStairs`).
 * Before it, the step left at once, so a player who walked onto the stairs
 * by accident lost the floor, and whatever lay on them.
 *
 * Its own file, like `leaveMissionPrompt`, so a spec can open the very
 * prompt the dungeon does without booting the scene.
 *
 * `voteSecondsLeft` is for a party's stairs vote (ticket stairs-prompt-party):
 * the note says the team goes on when the vote's timer runs out, whatever
 * this player answers, so Cancel is not read as a veto.
 *
 * `defaultTo: 'cancel'`: the floor cannot be come back to, so a press
 * already on its way when the prompt opens lands on the answer that stays
 * (the owner's rule for irreversible prompts, `ConfirmData.defaultTo`).
 */
export function stairsPrompt(t: Translate, voteSecondsLeft?: number): ConfirmData {
    return {
        title: t('story.dungeon.stairs.title'),
        body: t('story.dungeon.stairs.body'),
        ...(voteSecondsLeft === undefined
            ? {}
            : { note: t('story.dungeon.stairs.vote', { seconds: Math.max(0, Math.ceil(voteSecondsLeft)) }) }),
        confirmLabel: t('story.dungeon.stairs.proceed'),
        cancelLabel: t('story.dungeon.stairs.cancel'),
        defaultTo: 'cancel',
    };
}

/** What `confirmStairs` needs from the scene. */
export interface StairsConfirmHost {
    /**
     * A party is on this floor with us: a teammate stands on it
     * (`session.isActive()` and `peersOnFloor(floor)` not empty).
     */
    partyOnFloor(): boolean;
    /** Open the confirm dialog; resolves with the answer. */
    confirm(data: ConfirmData): Promise<boolean>;
    readonly t: Translate;
}

/**
 * The answer to the stairs prompt, as the dungeon wires it.
 *
 * In a party it answers Proceed WITHOUT a dialog, so a party's stairs keep
 * working exactly as before: the step proposes the stairs vote at once
 * (FLOOR_ADVANCED). Asking there is the stairs-prompt-party ticket's to
 * build, with the vote's countdown in the note (`stairsPrompt`'s
 * `voteSecondsLeft`).
 */
export async function confirmStairs(host: StairsConfirmHost): Promise<boolean> {
    // Party gate (ticket stairs-prompt-party turns the prompt on here).
    if (host.partyOnFloor()) return true;
    return host.confirm(stairsPrompt(host.t));
}
