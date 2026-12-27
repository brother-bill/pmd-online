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

interface LapsedClaim {
    rescue: Pick<RescueService, 'lapsedClaimState' | 'claimOutcome'>;
    jobId: number;
    alive: () => boolean;
}

async function claimLapsed({ rescue, jobId, alive }: LapsedClaim): Promise<'reclaimed' | 'gone' | 'unavailable' | 'stale'> {
    const claimed = await rescue.claimOutcome(jobId);
    // Told even to a visit that ended: the caller has a confirmation to ask for.
    if (claimed.kind === 'claimed') return 'reclaimed';
    return alive() ? claimed.kind : 'stale';
}

/**
 * Settle a lapsed rescue as far as it goes without a question. A job the
 * board does not list is claimed, because the list is not the final word and
 * the claim is: api-time leaves out SOSes that can still be claimed (all but
 * one of a poster's rescued ones, those of a partner past the pair caps, and
 * one this rescuer already holds), and a finished rescue is not given up on
 * the list's account. `open` is a job the board does list: claiming that one
 * is the rescuer's choice (`offerRescueReclaim`).
 */
export async function settleLapsedUnasked(claim: LapsedClaim): Promise<Exclude<LapsedClaimOutcome, 'declined'> | 'open'> {
    const state = await claim.rescue.lapsedClaimState(claim.jobId);
    if (!claim.alive()) return 'stale';
    if (state === 'unreachable') return 'unavailable';
    return state === 'claimable' ? 'open' : claimLapsed(claim);
}

/**
 * Offer to claim a lapsed rescue again, instead of abandoning it. Asks when
 * the board still lists the job as open; anything else is settled without a
 * question (`settleLapsedUnasked`).
 */
export async function offerRescueReclaim(opts: LapsedClaim & {
    dialogs: Pick<DialogService, 'confirm'>;
    teamName: string;
    t: Translate;
    dialogConfig?: Parameters<DialogService['confirm']>[1];
}): Promise<LapsedClaimOutcome> {
    const settled = await settleLapsedUnasked(opts);
    if (settled !== 'open') return settled;
    const again = await opts.dialogs.confirm(reclaimPrompt(opts.teamName, opts.t), opts.dialogConfig);
    if (!opts.alive()) return 'stale';
    return again ? claimLapsed(opts) : 'declined';
}
