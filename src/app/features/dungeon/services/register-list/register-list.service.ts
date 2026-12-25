import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { firstValueFrom } from 'rxjs';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { OpenReceiptsService } from '../../../../core/services/registry/open-receipts.service';
import { RecruitReceiptsService } from '../../../../core/services/registry/recruit-receipts.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import { STORY_DIALOG_BACKDROP } from '../../scenes/story-dialog-backdrop';

/** Set in the profile's settings bag once `sayNoAccount` was read. */
export const NO_ACCOUNT_SAID_SETTING = 'registerNoAccountSaid';

/**
 * The list of the Pokémon that can be registered, opened by itself (doc 28
 * §3.1.17): after a run's results, and on the next town visit when the game
 * closed before it was answered. Once per Pokémon: closing it, by whatever
 * way, is an answer, and what was left out stays at Chansey's desk.
 */
@Injectable({ providedIn: 'root' })
export class RegisterListService {
    private readonly auth = inject(PmdAuthService);
    private readonly crashReports = inject(CrashReportService);
    private readonly dialogs = inject(DialogService);
    private readonly open = inject(OpenReceiptsService);
    private readonly receipts = inject(RecruitReceiptsService);
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);
    /** False in a build with no server: nobody is told to make an account there. */
    private readonly online = inject(ONLINE_FEATURES);

    /**
     * With no account, the first Pokémon that joins says once per save what
     * that means for it. Said again if the page closed before the player had
     * read it. Never rejects.
     */
    async sayNoAccount(): Promise<void> {
        if (!BALANCE.recruitReceipts || !this.online || this.auth.isSignedIn()) return;
        try {
            if ((await this.save.getProfile()).settings?.[NO_ACCOUNT_SAID_SETTING] === true) return;
            await this.dialogs.confirm({
                notice: true,
                title: this.t('story.register.no-account.title'),
                body: this.t('story.register.no-account.body'),
                confirmLabel: this.t('story.register.cap.notice.dismiss'),
            }, STORY_DIALOG_BACKDROP);
            await this.save.mutateProfile(
                current => ({ patch: { settings: { ...current.settings, [NO_ACCOUNT_SAID_SETTING]: true } }, result: undefined }),
                { housekeeping: true },
            );
        } catch (error) {
            this.crashReports.reportRejection('register-list/no-account')(error);
        }
    }

    /** Send what waits, read the list, and say whether it has something new to choose. Never rejects. */
    async prepare(): Promise<boolean> {
        if (!BALANCE.recruitReceipts || !this.auth.isSignedIn()) return false;
        try {
            await this.receipts.send();
            return (await this.open.refreshIfStale()) && (await this.open.hasNew());
        } catch (error) {
            this.crashReports.reportRejection('register-list/prepare')(error);
            return false;
        }
    }

    /** Open the list and wait until the player closes it. `alive` is asked again once its chunk is in. Never rejects. */
    async offer(alive: () => boolean = () => true): Promise<void> {
        try {
            const { RecruitRegisterDialogComponent } = await import(
                '../../ui/dialog/recruit-register-dialog/recruit-register-dialog.component'
            );
            if (!alive()) return;
            this.open.noteOpened();
            await firstValueFrom(this.dialogs.open(RecruitRegisterDialogComponent).closed, { defaultValue: undefined });
            await this.open.noteAnswered();
        } catch (error) {
            this.crashReports.reportRejection('register-list/open')(error);
        }
    }

    private t(key: string): string {
        const value: unknown = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
