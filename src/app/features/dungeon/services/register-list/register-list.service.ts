import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { firstValueFrom } from 'rxjs';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { OpenReceiptsService, isOrdinaryBoss, placesFor } from '../../../../core/services/registry/open-receipts.service';
import { RecruitReceiptsService } from '../../../../core/services/registry/recruit-receipts.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ONLINE_FEATURES } from '../../../../shared/lib/http/online-features';
import type { ReceiptAsk } from '../../../../shared/lib/registry/waiting-receipts';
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

    /**
     * The one line under a Pokémon's question to join: can this one be
     * registered, and how many places are left today. `receipt` is the one it
     * would get, and undefined for one that can't be registered. A boss that
     * is not shiny is told its own places (`placesFor`). Undefined where there is
     * nothing to say: no account (`sayNoAccount` says that, once), or a build
     * with no server.
     *
     * The question never waits for the register: a number that is not today's
     * is left out, and asked for in the background for the next one.
     */
    askLine(receipt: ReceiptAsk | undefined): string | undefined {
        if (!BALANCE.recruitReceipts || !this.online || this.auth.accountId() === null) return undefined;
        if (!receipt) return this.t('story.register.ask.no');
        const places = this.open.placesToday();
        if (!places) {
            void this.readPlaces();
            return this.t('story.register.ask.yes');
        }
        if (places.left === 0) return this.t('story.register.ask.tomorrow');
        // A Pit mini boss is told an ordinary boss's places, as its receipt comes back a boss's.
        const kind = receipt.kind === 'pit-mini' ? 'boss' as const : receipt.kind;
        const joins = { kind, shiny: (receipt.kind === 'boss' || receipt.kind === 'pit-mini') && receipt.shiny };
        const left = placesFor(joins, places);
        if (isOrdinaryBoss(joins)) {
            if (left === 0) return this.t('story.register.ask.boss_tomorrow');
            return this.t(left === 1 ? 'story.register.ask.boss_one' : 'story.register.ask.boss_other', { count: left });
        }
        return this.t(left === 1 ? 'story.register.ask.yes_one' : 'story.register.ask.yes_other', { count: left });
    }

    /**
     * The line (its key) for a shiny that joined and can't be registered,
     * whatever the reason: no receipt is asked for it, or there is no account
     * to ask with. Undefined for one that can be, and in a build with no server.
     */
    shinyLine(receipt: ReceiptAsk | undefined): string | undefined {
        if (!BALANCE.recruitReceipts || !this.online || (receipt && this.auth.accountId() !== null)) return undefined;
        return 'story.register.run.shiny-stays';
    }

    /** Have today's places at hand before anybody asks to join. Never rejects. */
    async readPlaces(): Promise<void> {
        if (!BALANCE.recruitReceipts || this.auth.accountId() === null || this.open.placesToday()) return;
        await this.open.refresh().catch(this.crashReports.reportRejection('register-list/places'));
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

    private t(key: string, params?: Record<string, number>): string {
        const value: unknown = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
