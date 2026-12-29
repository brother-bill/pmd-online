import type { DialogRef } from '@angular/cdk/dialog';
import { DestroyRef, Injectable, Injector, effect, inject, untracked } from '@angular/core';
import type { PlayerNotice } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import type { SaveCorrection } from '../../../core/services/sync/save-correction';
import { SyncService } from '../../../core/services/sync/sync.service';
import { isPastTitle } from '../../multiplayer/services/presence-heartbeat.service';
import { restrictionNotice, type PlayerStanding } from '../lib/restriction';
import {
    PlayerNoticeDialogComponent,
    type PlayerNoticeDialogData,
    type PlayerNoticeDialogResult,
} from '../ui/dialog/player-notice-dialog/player-notice-dialog.component';
import {
    SaveCorrectionDialogComponent,
    type SaveCorrectionDialogData,
} from '../ui/dialog/save-correction-dialog/save-correction-dialog.component';
import { PlayerNoticesService } from './player-notices.service';

/**
 * Puts the player's notices on screen, wherever they are once the game is
 * past the title, one dialog at a time:
 *
 * 1. the values the server corrected in a save this device pushed, which
 *    `SyncService` has already adopted (`saveCorrection`,
 *    `SaveCorrectionDialogComponent`), dismissed and forgotten on close;
 * 2. each notice from an admin not acknowledged yet, in the server's order
 *    (`PlayerNoticeDialogComponent`). One that must be acknowledged cannot
 *    be dismissed: its one action records the acknowledgment, and only a
 *    failed one offers "Close for now", which leaves online play closed.
 *    Any other is dismissible and acknowledged on close;
 * 3. a restriction set without a notice, once a page visit: nothing else
 *    would say why some things are closed.
 *
 * A join refused by the online-play gate (`PlayerNoticesService.explain`)
 * shows the notice that closed it, or the ban in force. Something a
 * restriction closes (`explainRestriction`) shows the restriction's.
 */
@Injectable({ providedIn: 'root' })
export class PlayerNoticesHostService {
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);
    private readonly auth = inject(PmdAuthService);
    private readonly dialogs = inject(DialogService);
    private readonly scenes = inject(SceneService);
    private readonly sync = inject(SyncService);
    private readonly notices = inject(PlayerNoticesService);
    private readonly crashReports = inject(CrashReportService);

    /** The dialog this host has on screen, if any. */
    private openRef: object | null = null;
    private installed = false;
    /** The account already told of a restriction that came without a notice. */
    private toldRestricted: number | null = null;

    installHost(): void {
        if (this.installed) return;
        this.installed = true;
        this.notices.start();

        const show = effect(
            () => {
                if (!this.pastTitle()) return;
                this.notices.pending();
                this.notices.putOff();
                this.sync.saveCorrection();
                untracked(() => this.showNext());
            },
            { injector: this.injector, manualCleanup: true },
        );

        let explained = untracked(this.notices.explainAsked);
        const explain = effect(
            () => {
                const asked = this.notices.explainAsked();
                if (asked === explained) return;
                explained = asked;
                untracked(() => this.explain());
            },
            { injector: this.injector, manualCleanup: true },
        );

        let restrictionExplained = untracked(this.notices.restrictionAsked);
        const restriction = effect(
            () => {
                const asked = this.notices.restrictionAsked();
                if (asked === restrictionExplained) return;
                restrictionExplained = asked;
                untracked(() => this.explainRestriction());
            },
            { injector: this.injector, manualCleanup: true },
        );

        this.destroyRef.onDestroy(() => {
            show.destroy();
            explain.destroy();
            restriction.destroy();
        });
    }

    private pastTitle(): boolean {
        return isPastTitle(this.scenes.currentScene()?.scene?.key);
    }

    /** The next thing to tell the player, when nothing of this host's is on screen. */
    private showNext(): void {
        if (this.openRef !== null || !this.pastTitle()) return;
        const correction = this.sync.saveCorrection();
        if (correction !== null && correction.userId === this.auth.user()?.id) {
            this.openCorrection(correction);
            return;
        }
        const standing = this.notices.standing();
        if (standing === null) return;
        const putOff = this.notices.putOff();
        const next = this.notices.pending().find(notice => !putOff.has(notice.id));
        if (next) {
            this.openNotice(next, standing, false);
            return;
        }
        const account = this.auth.user()?.id ?? null;
        if (!standing.restriction || standing.ban || restrictionNotice(standing) !== null || this.toldRestricted === account) return;
        this.toldRestricted = account;
        this.openNotice(null, standing, true);
    }

    /** The restriction's notice, to acknowledge if it still waits for that, else to read again. */
    private explainRestriction(): void {
        const standing = this.notices.standing();
        if (this.openRef !== null || !standing?.restriction) return;
        const notice = restrictionNotice(standing);
        this.openNotice(notice, standing, notice === null || notice.acknowledgedAt !== null);
    }

    /** A join was refused: show why, unless something of ours is already up. */
    private explain(): void {
        if (this.openRef !== null) return;
        const standing = this.notices.standing();
        if (standing === null) return;
        if (this.notices.pending().some(notice => notice.mustAcknowledge)) {
            this.showNext();
            return;
        }
        // A ban with nothing left to acknowledge: the ban itself, with the
        // notice that announced it while the standing still lists one.
        if (standing.ban) this.openNotice(standing.notices.find(notice => notice.level === 'ban') ?? null, standing, true);
    }

    private openCorrection(correction: SaveCorrection): void {
        const ref = this.dialogs.open<SaveCorrectionDialogComponent, SaveCorrectionDialogData, void>(
            SaveCorrectionDialogComponent,
            { data: { clamps: correction.clamps, appealUrl: this.notices.standing()?.appealUrl ?? null } },
        );
        this.track(ref, () => this.sync.dismissSaveCorrection());
    }

    /**
     * `notice` on screen, with the ban in force and where to appeal.
     * `review`: shown again to explain a refused join, with nothing left to
     * acknowledge (a ban or a restriction, with or without its notice).
     */
    private openNotice(notice: PlayerNotice | null, standing: PlayerStanding, review: boolean): void {
        const mustAcknowledge = !review && notice !== null && notice.mustAcknowledge;
        const data: PlayerNoticeDialogData = {
            notice,
            ban: standing.ban,
            // With no notice for either, a ban is the one to explain.
            restricted: standing.restriction !== undefined && notice === restrictionNotice(standing) &&
                (notice !== null || standing.ban === null),
            appealUrl: standing.appealUrl,
            acknowledge: notice !== null && mustAcknowledge ? () => this.notices.acknowledge(notice.id) : null,
        };
        const ref = this.dialogs.open<PlayerNoticeDialogComponent, PlayerNoticeDialogData, PlayerNoticeDialogResult>(
            PlayerNoticeDialogComponent,
            { role: mustAcknowledge ? 'alertdialog' : 'dialog', disableClose: mustAcknowledge, data },
        );
        this.track(ref, result => {
            if (review || notice === null) return;
            if (mustAcknowledge) {
                // Acknowledged: the standing it answered is adopted already.
                if (result !== 'acknowledged') this.notices.putOffNotice(notice.id);
                return;
            }
            // Dismissible: acknowledged on close, however it was closed. Held
            // back meanwhile, so a failed acknowledgment does not reopen it
            // before the next read.
            this.notices.putOffNotice(notice.id);
            this.notices.acknowledge(notice.id).catch(this.crashReports.reportRejection('player-notices/acknowledge'));
        });
    }

    private track<R, C>(ref: DialogRef<R, C>, onClosed: (result: R | undefined) => void): void {
        this.openRef = ref;
        ref.closed.subscribe(result => {
            this.openRef = null;
            onClosed(result);
            this.showNext();
        });
    }
}
