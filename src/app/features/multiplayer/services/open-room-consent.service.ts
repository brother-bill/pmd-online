import { DestroyRef, Injectable, Injector, computed, effect, inject, untracked } from '@angular/core';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { presenceForScene } from '../../../shared/config/scene-registry';
import { OnlineConsentService } from '../../online-consent/services/online-consent.service';
import { injectActivityBusy } from './activity-busy';
import { PartySessionService } from './party-session.service';
import { TurnCredentialsService, type TurnStandingRefusal } from './turn-credentials.service';

/** An open party room refused its TURN credentials: which, whose, and why. */
interface OpenRoomQuestion {
    code: string;
    userId: number | null;
    refusal: TurnStandingRefusal;
}

/**
 * The online-play notice, or a ban, for a party room that is ALREADY open.
 *
 * Every room is gated as it opens (`OnlineConsentService`), but the gate has
 * nothing to ask a guest. A guest who opens a party and then signs in holds
 * a room under an account that never accepted the notice, and so does a
 * player whose notice changed while their party was open. api-time refuses
 * such an account its TURN credentials (403 `online_consent_required`), so
 * the party has no relay and may not connect. An account banned while its
 * party is open is refused the same way (403 `online_banned`).
 *
 * - A new account session under an open room asks for TURN again at once
 *   (`TurnCredentialsService.askAgain`), rather than when the guest's set
 *   runs out, so the refusal is met now.
 * - That refusal (`standingRefusal`) puts the same notice, or the ban, on
 *   screen at the next quiet moment (`quiet`), once per party, account and
 *   refusal.
 * - Accepted there or at any other gate, the room asks for its credentials
 *   again at once. Stay offline leaves the party, as it leaves Zosma; so
 *   does a ban, once its message is closed. A notice taken off the screen
 *   unanswered is shown again at the next quiet moment.
 * - A ban over by the time it would be shown shows nothing: the standing
 *   allows online play again, and the room asks for its credentials.
 */
@Injectable({ providedIn: 'root' })
export class OpenRoomConsentService {
    private readonly session = inject(PartySessionService);
    private readonly turnCredentials = inject(TurnCredentialsService);
    private readonly consent = inject(OnlineConsentService);
    private readonly auth = inject(PmdAuthService);
    private readonly dialogs = inject(DialogService);
    private readonly scenes = inject(SceneService);
    private readonly crashReports = inject(CrashReportService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly isBusy = injectActivityBusy();

    private readonly question = computed<OpenRoomQuestion | null>(
        () => {
            const code = this.session.shareCode();
            const refusal = this.turnCredentials.standingRefusal();
            if (code === null || refusal === null || !this.auth.isSignedIn()) return null;
            return { code, userId: this.auth.user()?.id ?? null, refusal };
        },
        { equal: sameQuestion },
    );
    /**
     * The question last answered. Refused again for the same reason after the
     * standing allowed it, api-time and this page disagree, and asking again
     * would loop.
     */
    private answered: OpenRoomQuestion | null = null;
    private asking = false;
    private timer: ReturnType<typeof setInterval> | undefined;
    private started = false;

    /** Start watching. Idempotent; building this service arms nothing. */
    start(): void {
        if (this.started) return;
        this.started = true;
        const subscriptions = [
            this.auth.sessionStarted$.subscribe(() => this.turnCredentials.askAgain()),
            this.consent.accepted$.subscribe(() => {
                if (this.turnCredentials.standingRefusal() !== null) this.turnCredentials.askAgain();
            }),
        ];
        // Refused as an account and signed out since: a guest may have a set.
        effect(
            () => {
                if (this.turnCredentials.standingRefusal() === null || this.auth.isSignedIn()) return;
                untracked(() => this.turnCredentials.askAgain());
            },
            { injector: this.injector },
        );
        effect(
            () => {
                this.question();
                untracked(() => this.lookForQuiet());
            },
            { injector: this.injector },
        );
        this.destroyRef.onDestroy(() => {
            for (const subscription of subscriptions) subscription.unsubscribe();
            this.stopLooking();
        });
    }

    /** Polled, not derived: a kitchen shift and the scene's own state are no signals. */
    private lookForQuiet(): void {
        this.stopLooking();
        const question = this.question();
        if (question === null || this.asking || sameQuestion(question, this.answered)) return;
        let wasQuiet = false;
        this.timer = setInterval(() => {
            const quiet = this.quiet();
            if (quiet && wasQuiet) {
                this.stopLooking();
                this.ask(question).catch(this.crashReports.reportRejection('OpenRoomConsentService.ask'));
            }
            wasQuiet = quiet;
        }, BALANCE.openRoomConsentCheckMs);
    }

    private stopLooking(): void {
        clearInterval(this.timer);
        this.timer = undefined;
    }

    /**
     * Walking around town, a plot or a region map with nothing on screen: not
     * in a dungeon or the Stadium (its songs run on the clock), not before the
     * game or in a scene no party stands in, and not busy.
     */
    private quiet(): boolean {
        const key = this.scenes.getCurrentScene()?.scene?.key;
        const place = key === undefined ? undefined : presenceForScene(key);
        if (place === undefined || place === 'dungeon' || place === 'club') return false;
        return !this.dialogs.hasOpenDialogs() && !this.isBusy({ cutscene: true });
    }

    private async ask(question: OpenRoomQuestion): Promise<void> {
        this.asking = true;
        try {
            const outcome = await this.consent.askForOpenRoom(question.refusal);
            if (outcome === 'unanswered') return;
            this.answered = question;
            if (outcome !== 'allowed' && this.session.shareCode() === question.code) await this.session.leaveParty();
        } finally {
            this.asking = false;
            // Unanswered, or another party or account since: look again.
            this.lookForQuiet();
        }
    }
}

function sameQuestion(a: OpenRoomQuestion | null, b: OpenRoomQuestion | null): boolean {
    return a?.code === b?.code && a?.userId === b?.userId && a?.refusal === b?.refusal;
}
