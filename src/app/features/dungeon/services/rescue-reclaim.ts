import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import type { DialogService } from '../../../core/services/dialog/dialog.service';
import type { RescueService } from './rescue.service';

type Translate = (key: string, params?: Record<string, unknown>) => string;

/**
 * "Your claim ran out, claim it again?", asked when a rescue completion
 * answers `claim-expired` and the job is still on the board.
 *
 * Its own file, like `deliverPrompt`, so the dungeon (the marker) and the
 * bulletin board (the turn-in) ask the same question, and a spec can open it
 * without booting either. The confirm button names the action, because the
 * button is what a screen reader announces on focus. It opens on "Claim
 * again": claiming costs nothing, and the other answer gives the rescue up.
 */
export function reclaimPrompt(teamName: string, t: Translate): ConfirmData {
    const params = { team: teamName };
    return {
        title: t('story.rescue.reclaim-title', params),
        body: t('story.rescue.reclaim-body', params),
        confirmLabel: t('story.rescue.reclaim-confirm', params),
        cancelLabel: t('story.rescue.reclaim-decline', params),
    };
}

/**
 * What became of a lapsed claim:
 * - `reclaimed`: the rescuer holds the job again. Its new claim is under a
 *   minute old, so api-time would answer `rescue-too-soon` to a completion
 *   now; the caller keeps the mission and turns it in later.
 * - `declined`: the rescuer let it go.
 * - `gone`: someone else holds it, it expired, or the server refused the
 *   claim. Lost for good.
 * - `unavailable`: the board could not be reached. Nothing is decided.
 * - `stale`: the caller's visit ended while this was waiting.
 */
export type LapsedClaimOutcome = 'reclaimed' | 'declined' | 'gone' | 'unavailable' | 'stale';

/**
 * Offer to claim a lapsed rescue again, instead of abandoning it. Asks when
 * the board still lists the job as open (`lapsedClaimState`). A job it does
 * not list is claimed without asking, because the list is not the final word
 * and the claim is: api-time leaves out SOSes that can still be claimed (all
 * but one of a poster's rescued ones, and those of a partner past the pair
 * caps), and a finished rescue is not given up on the list's account.
 */
export async function offerRescueReclaim(opts: {
    rescue: Pick<RescueService, 'lapsedClaimState' | 'claimOutcome'>;
    dialogs: Pick<DialogService, 'confirm'>;
    jobId: number;
    teamName: string;
    t: Translate;
    alive: () => boolean;
    dialogConfig?: Parameters<DialogService['confirm']>[1];
}): Promise<LapsedClaimOutcome> {
    const state = await opts.rescue.lapsedClaimState(opts.jobId);
    if (!opts.alive()) return 'stale';
    if (state === 'unreachable') return 'unavailable';
    if (state === 'claimable') {
        const again = await opts.dialogs.confirm(reclaimPrompt(opts.teamName, opts.t), opts.dialogConfig);
        if (!opts.alive()) return 'stale';
        if (!again) return 'declined';
    }
    const claimed = await opts.rescue.claimOutcome(opts.jobId);
    // Told even to a visit that ended: the caller has a confirmation to ask for.
    if (claimed.kind === 'claimed') return 'reclaimed';
    return opts.alive() ? claimed.kind : 'stale';
}
