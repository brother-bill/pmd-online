import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import type { LeaveAnswer } from '../lib/turn-system/turn-engine';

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
 * `voteSecondsLeft` is for a party's stairs vote already open (ticket
 * stairs-prompt-party): the note says the team goes on when the vote's timer
 * runs out, whatever this player answers, so Cancel is not read as a veto.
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
     * Seconds left on the party's stairs vote for THIS floor, or undefined
     * while none is open (solo, or nobody in the party has taken the stairs).
     */
    voteSecondsLeft(): number | undefined;
    /** Open the confirm dialog; resolves with the answer. */
    confirm(data: ConfirmData): Promise<LeaveAnswer>;
    readonly t: Translate;
}

/**
 * The answer to the stairs prompt, as the dungeon wires it: solo and in a
 * party alike (ticket stairs-prompt-party, #5511 part 3).
 *
 * In a party, the one rule is that a vote, once proposed, ends with the
 * whole party on the next floor, and nothing here can withdraw from one:
 * - no vote open: Proceed proposes it (FLOOR_ADVANCED, as every step did
 *   before the prompt), and Cancel sends nothing at all, so the player
 *   stays a live combatant and the party never hears of it;
 * - a vote open: the note gives its countdown. Proceed is ready; Cancel is
 *   only "not ready", and the vote's timer pulls this player down with
 *   everyone else.
 */
export async function confirmStairs(host: StairsConfirmHost): Promise<LeaveAnswer> {
    return host.confirm(stairsPrompt(host.t, host.voteSecondsLeft()));
}
