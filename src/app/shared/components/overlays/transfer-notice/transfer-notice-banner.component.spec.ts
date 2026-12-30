import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { AuthFlowHostService } from '../../../../core/services/auth/auth-flow-host.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { IssueReportInputService } from '../../../../core/services/report-shortcut/issue-report-input.service';
import { BrobotTransferService } from '../../../../core/services/transfer/brobot-transfer.service';
import { TransferNoticeService } from '../../../../core/services/transfer/transfer-notice.service';
import { TransferNoticeBannerComponent } from './transfer-notice-banner.component';

/**
 * The notice banner's actions (`TransferNotice.action`): the cloud save
 * paused on a refused session asks the player to sign in again, and Pokémon
 * registered to another account send them to support; each line carries the
 * button that does it. Every other line keeps Dismiss alone.
 */
describe('TransferNoticeBannerComponent', () => {
    async function setup() {
        const openSignIn = vi.fn(() => Promise.resolve());
        const openReport = vi.fn(() => true);
        await TestBed.configureTestingModule({
            imports: [TransferNoticeBannerComponent],
            providers: [
                { provide: TranslateService, useValue: { instant: (key: string) => key } },
                { provide: AuthFlowHostService, useValue: { openSignIn } },
                { provide: IssueReportInputService, useValue: { open: openReport } },
                { provide: BrobotTransferService, useValue: { consumeLinkResult: vi.fn() } },
                { provide: CrashReportService, useValue: { reportRejection: () => vi.fn() } },
            ],
        }).compileComponents();
        const notices = TestBed.inject(TransferNoticeService);
        const fixture = TestBed.createComponent(TransferNoticeBannerComponent);
        const root: HTMLElement = fixture.nativeElement;
        const buttons = () => [...root.querySelectorAll<HTMLButtonElement>('button')].map(b => b.textContent?.trim());
        const button = (label: string) =>
            [...root.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === label) ?? null;
        return { notices, fixture, root, buttons, button, openSignIn, openReport };
    }

    afterEach(() => TestBed.resetTestingModule());

    it('a line with the sign-in action carries Sign in beside Dismiss, and Sign in opens the dialog', async () => {
        const { notices, fixture, root, buttons, button, openSignIn } = await setup();
        notices.show('transfer.sync.paused', undefined, 'sign-in');
        fixture.detectChanges();

        expect(root.querySelector('[role="status"]')?.textContent).toContain('transfer.sync.paused');
        expect(buttons()).toEqual(['transfer.banner.signIn', 'transfer.banner.dismiss']);
        button('transfer.banner.signIn')?.click();
        expect(openSignIn).toHaveBeenCalledOnce();
        // The line stays up behind the dialog: the session that resumes the
        // save takes it down (`SyncService`), and a player who closes the
        // dialog comes back to the button.
        expect(notices.notice()?.key).toBe('transfer.sync.paused');
    });

    it('a line with the support action carries Contact support, which opens the issue report', async () => {
        const { notices, fixture, buttons, button, openSignIn, openReport } = await setup();
        notices.show('transfer.sync.registeredElsewhereMany', { count: 40 }, 'contact-support');
        fixture.detectChanges();

        expect(buttons()).toEqual(['transfer.banner.contactSupport', 'transfer.banner.dismiss']);
        button('transfer.banner.contactSupport')?.click();
        expect(openReport).toHaveBeenCalledOnce();
        expect(openSignIn).not.toHaveBeenCalled();
        expect(notices.notice()?.key).toBe('transfer.sync.registeredElsewhereMany');
    });

    it('a line with no action keeps Dismiss alone', async () => {
        const { notices, fixture, buttons } = await setup();
        notices.show('transfer.sync.tooLarge');
        fixture.detectChanges();
        expect(buttons()).toEqual(['transfer.banner.dismiss']);
    });

    it('says which SOS expeditions went with a replaced save, under the line or alone, until dismissed', async () => {
        const { notices, fixture, root, buttons, button } = await setup();
        notices.show('transfer.sync.adopted');
        notices.tellLostSosRuns(['magma-cavern', 'magma-cavern']);
        fixture.detectChanges();
        const lines = () => [...root.querySelectorAll('.text > div')].map(line => line.textContent?.trim());
        expect(lines()).toEqual(['transfer.sync.adopted', 'transfer.sync.sosRunGone']);

        notices.dismiss('transfer.sync.adopted');
        fixture.detectChanges();
        expect(lines()).toEqual(['transfer.sync.sosRunGone']);
        expect(buttons()).toEqual(['transfer.banner.dismiss']);

        button('transfer.banner.dismiss')?.click();
        fixture.detectChanges();
        expect(root.querySelector('.banner')).toBeNull();
        expect(notices.lostSosRuns()).toEqual([]);
    });

    it('dismissing by key takes down only that line', async () => {
        const { notices } = await setup();
        notices.show('transfer.sync.tooLarge');
        notices.dismiss('transfer.sync.paused');
        expect(notices.notice()?.key).toBe('transfer.sync.tooLarge');
        notices.dismiss('transfer.sync.tooLarge');
        expect(notices.notice()).toBeNull();
    });
});
