import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { EN_PACK } from '../../../../../testing/en-pack';
import { signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { FOLD_FAILED_CODE, SaveDatabaseOpenError, toSaveDatabaseOpenError } from '../../../../core/services/database/open-save-database';
import { SaveDatabaseFailureDialogComponent } from './save-database-failure-dialog.component';
import { PAGE_RELOAD } from '../../../lib/page/page-reload';

/**
 * The screen that replaced a dead Play button (2026-09-28). What it owes a
 * player: say what happened with the code support needs, and never delete
 * this device's save until a cloud save is actually in hand AND the player has
 * seen whose it is and said yes.
 */

const FAILURE = new SaveDatabaseOpenError('DM4', 'pmdTownRecords', 'RxStorageInstanceDexie is closed');
/** As the open builds it: the browser's own error is the `source`. */
const quotaError = () => Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
const GENERAL_LINE =
    "The game couldn't open the save stored on this device, so it can't start. Reloading often fixes this. If it doesn't, you can restore your cloud save instead.";
const FULL_LINE =
    "This device is out of storage space, so the game can't open your save. Free up some space, then reload. Your save is still on this device.";
const CLOUD = {
    profile: { teamName: 'Team Cloud' },
    savedAt: '2026-09-27T12:00:00.000Z',
} as unknown as PmdSaveBlob;

async function render(
    options: {
        signedIn?: boolean;
        cloud?: PmdSaveBlob | null;
        restores?: boolean;
        failure?: SaveDatabaseOpenError;
    } = {},
) {
    const signedIn = signal(options.signedIn ?? true);
    const reload = vi.fn();
    const pullSnapshot = vi.fn(async () => (options.cloud === undefined ? CLOUD : options.cloud));
    const restoreIntoRecreatedDatabase = vi.fn(async () => options.restores ?? true);
    const renderSignInButton = vi.fn(async () => true);
    const openFailure = signal<SaveDatabaseOpenError | null>(null);
    const recreated = signal(false);
    await TestBed.configureTestingModule({
        imports: [SaveDatabaseFailureDialogComponent, TranslateModule.forRoot()],
        providers: [
            // As SaveDatabaseFailureHostService opens it: disableClose, so no X.
            { provide: DialogRef, useValue: { close: vi.fn(), config: { disableClose: true } } },
            { provide: DIALOG_DATA, useValue: options.failure ?? FAILURE },
            { provide: PAGE_RELOAD, useValue: reload },
            { provide: SyncService, useValue: { pullSnapshot, restoreIntoRecreatedDatabase } },
            { provide: DatabaseService, useValue: { openFailure, recreated } },
            {
                provide: PmdAuthService,
                useValue: { isSignedIn: signedIn, signInAvailable: true, renderSignInButton },
            },
        ],
    }).compileComponents();
    // The real English pack: the dialog's words are the ones that ship.
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', EN_PACK as Record<string, string>);
    translate.use('en');
    const fixture = TestBed.createComponent(SaveDatabaseFailureDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
        await fixture.whenStable();
        fixture.detectChanges();
    };
    const button = (label: RegExp) =>
        [...el.querySelectorAll('button')].find(b => label.test(b.textContent ?? '')) ?? null;
    return {
        fixture,
        el,
        settle,
        button,
        reload,
        pullSnapshot,
        restoreIntoRecreatedDatabase,
        renderSignInButton,
        signedIn,
        openFailure,
        recreated,
        message: () => el.querySelector('#save-db-failure-body')?.textContent?.trim(),
    };
}

describe('SaveDatabaseFailureDialogComponent', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('says the save could not be opened, with the error code and the collection', async () => {
        const { el } = await render();
        const text = el.textContent ?? '';
        expect(text).toContain("Your save couldn't be opened");
        expect(text).toContain('Error code: DM4');
        expect(text).toContain('(pmdTownRecords)');
        expect(el.querySelector('details')?.textContent).toContain('RxStorageInstanceDexie is closed');
    });

    it('its title is in the frame\'s header, so on a phone neither it nor the message is under the header band', async () => {
        const { el } = await render();
        expect(el.querySelector('.frame-head h2.title')?.textContent).toContain("Your save couldn't be opened");
    });

    it('points at other tabs only when another tab is the likely cause', async () => {
        expect((await render()).el.textContent).not.toContain('another tab');
        TestBed.resetTestingModule();
        const stuck = new SaveDatabaseOpenError('MIGRATION_TIMEOUT', 'pmdTownRecords', 'waited');
        expect((await render({ failure: stuck })).el.textContent).toContain(
            'The game may be open in another tab or window. Close the others, then reload.',
        );
    });

    it('a save file the browser could not open on disk is not blamed on another tab, nor answered with clearing the data it is in (PMD-ONLINE-HF)', async () => {
        const disk = new SaveDatabaseOpenError('UnknownError', 'pmdProfile', 'Unable to open database file on disk');
        const { el, button } = await render({ failure: disk });
        expect(el.textContent).toContain('Error code: UnknownError');
        expect(el.textContent).toContain('Reloading often fixes this.');
        expect(el.textContent).not.toContain('another tab');
        expect(el.textContent).not.toContain("clear this site's data");
        expect(button(/^\s*Reload\s*$/)).not.toBeNull();
    });

    it('an ordinary failure keeps the general line', async () => {
        const { el, message } = await render();
        expect(message()).toBe(GENERAL_LINE);
        expect(el.textContent).not.toContain('out of storage space');
    });

    it('full storage has its own line instead of the general one, with the same buttons and no other-tab hint (#8456)', async () => {
        const full = toSaveDatabaseOpenError(quotaError(), 'pmdProfile');
        const { el, button, message } = await render({ failure: full });
        expect(message()).toBe(FULL_LINE);
        expect(el.textContent).not.toContain(GENERAL_LINE);
        expect(el.textContent).toContain('Error code: QuotaExceededError');
        expect(el.textContent).not.toContain('another tab');
        expect(el.textContent).not.toContain("clear this site's data");
        expect(button(/^\s*Reload\s*$/)).not.toBeNull();
        expect(button(/Restore from your cloud save/)).not.toBeNull();
    });

    it('full storage that failed the whole storage is still not answered with clearing the data the save is in', async () => {
        const full = toSaveDatabaseOpenError(quotaError(), null, true);
        const { el, message } = await render({ failure: full });
        expect(message()).toBe(FULL_LINE);
        expect(el.textContent).not.toContain("clear this site's data");
    });

    it('full storage inside a failed fold says so too', async () => {
        const fold = new SaveDatabaseOpenError(FOLD_FAILED_CODE, 'pmdTrades', 'The quota has been exceeded.', quotaError());
        expect((await render({ failure: fold })).message()).toBe(FULL_LINE);
    });

    it('never says the save is still on this device once it is not: deleted by the browser, or by a restore', async () => {
        const deleted = new SaveDatabaseOpenError('QuotaExceededError', null, 'full', quotaError(), false, true);
        expect((await render({ failure: deleted })).message()).toBe(GENERAL_LINE);
        TestBed.resetTestingModule();

        const full = toSaveDatabaseOpenError(quotaError(), 'pmdProfile');
        const { fixture, message, recreated } = await render({ failure: full });
        expect(message()).toBe(FULL_LINE);
        recreated.set(true);
        fixture.detectChanges();
        expect(message()).toBe(GENERAL_LINE);
    });

    it('a failed fold (doc 74 §5) shows its code and the retired collection, with both ways out and no other-tab hint', async () => {
        const fold = new SaveDatabaseOpenError(FOLD_FAILED_CODE, 'pmdTrades', 'the fold did not finish within 45000ms');
        const { el, button } = await render({ failure: fold });
        const text = el.textContent ?? '';
        expect(text).toContain("Your save couldn't be opened");
        expect(text).toContain('Error code: FOLD_FAILED');
        expect(text).toContain('(pmdTrades)');
        expect(text).not.toContain('another tab');
        expect(el.querySelector('details')?.textContent).toContain('the fold did not finish');
        expect(button(/^\s*Reload\s*$/)).not.toBeNull();
        expect(button(/Restore from your cloud save/)).not.toBeNull();
    });

    it('sends the player to the browser only when its storage is what failed', async () => {
        expect((await render()).el.textContent).not.toContain("clear this site's data");
        TestBed.resetTestingModule();
        const broken = new SaveDatabaseOpenError('UnknownError', null, 'Internal error.', undefined, true);
        const text = (await render({ failure: broken })).el.textContent ?? '';
        expect(text).toContain("Your browser couldn't open this site's storage at all");
        expect(text).toContain("clear this site's data in your browser's settings");
    });

    it('says the browser deleted the save when it did, and still offers Reload (PMD-ONLINE-15)', async () => {
        expect((await render()).el.textContent).not.toContain('deleted');
        TestBed.resetTestingModule();
        const deleted = new SaveDatabaseOpenError(
            'UnknownError',
            'quizAnswers',
            'Database deleted by request of the user',
            undefined,
            false,
            true,
        );
        const { el, button, reload } = await render({ failure: deleted });
        expect(el.textContent).toContain("Your browser deleted this site's data while the game was opening your save.");
        expect(el.textContent).toContain('Reload to start with a fresh save on this device');
        // Not the broken-storage advice: the storage works, it was emptied.
        expect(el.textContent).not.toContain("couldn't open this site's storage at all");
        button(/^\s*Reload\s*$/)!.click();
        expect(reload).toHaveBeenCalledOnce();
    });

    it('says so too when the storage fails on the restore\'s own open', async () => {
        const { button, settle, el, openFailure } = await render({ restores: false });
        openFailure.set(new SaveDatabaseOpenError('UnknownError', null, 'Internal error.', undefined, true));
        button(/Restore from your cloud save/)!.click();
        await settle();
        button(/Replace this device's save/)!.click();
        await settle();
        expect(el.textContent).toContain("The restore didn't finish (error code UnknownError)");
        expect(el.textContent).toContain("clear this site's data in your browser's settings");
    });

    it('offers exactly the two ways out, and Reload reloads', async () => {
        const { button, reload } = await render();
        expect(button(/^\s*Reload\s*$/)).not.toBeNull();
        expect(button(/Restore from your cloud save/)).not.toBeNull();
        button(/^\s*Reload\s*$/)!.click();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('fetches the cloud save first and asks before replacing anything', async () => {
        const { button, settle, el, pullSnapshot, restoreIntoRecreatedDatabase, reload } = await render();
        button(/Restore from your cloud save/)!.click();
        await settle();

        expect(pullSnapshot).toHaveBeenCalledTimes(1);
        expect(restoreIntoRecreatedDatabase).not.toHaveBeenCalled();
        const text = el.textContent ?? '';
        expect(text).toContain('Team Cloud');
        expect(text).toContain(new Date(CLOUD.savedAt).toLocaleString());
        expect(text).toContain('Anything played on this device since then is lost');

        button(/Replace this device's save/)!.click();
        await settle();
        expect(restoreIntoRecreatedDatabase).toHaveBeenCalledWith(CLOUD);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('Back from the confirmation deletes nothing', async () => {
        const { button, settle, restoreIntoRecreatedDatabase } = await render();
        button(/Restore from your cloud save/)!.click();
        await settle();
        button(/^\s*Back\s*$/)!.click();
        await settle();
        expect(restoreIntoRecreatedDatabase).not.toHaveBeenCalled();
        expect(button(/Restore from your cloud save/)).not.toBeNull();
    });

    it('with no cloud save to fetch, says so and touches nothing', async () => {
        const { button, settle, el, restoreIntoRecreatedDatabase } = await render({ cloud: null });
        button(/Restore from your cloud save/)!.click();
        await settle();
        expect(el.textContent).toContain('No cloud save could be fetched');
        expect(restoreIntoRecreatedDatabase).not.toHaveBeenCalled();
        expect(button(/Try the cloud save again/)).not.toBeNull();
    });

    it('signed out: offers sign-in in place, then carries on to the fetch once signed in', async () => {
        const { button, settle, el, renderSignInButton, signedIn, pullSnapshot } = await render({
            signedIn: false,
        });
        button(/Restore from your cloud save/)!.click();
        await settle();
        expect(el.textContent).toContain('Sign in to restore it');
        expect(renderSignInButton).toHaveBeenCalledTimes(1);
        expect(pullSnapshot).not.toHaveBeenCalled();

        signedIn.set(true);
        await settle();
        await settle();
        expect(pullSnapshot).toHaveBeenCalledTimes(1);
        expect(el.textContent).toContain('Team Cloud');
    });

    it('a restore that fails says so with the new code, and does not reload', async () => {
        const { button, settle, el, reload, openFailure } = await render({ restores: false });
        openFailure.set(new SaveDatabaseOpenError('DB6', 'pmdRoster', 'schema hash'));
        button(/Restore from your cloud save/)!.click();
        await settle();
        button(/Replace this device's save/)!.click();
        await settle();
        expect(el.textContent).toContain("The restore didn't finish (error code DB6)");
        expect(reload).not.toHaveBeenCalled();
    });

    it('announces each step in a live region and moves focus to its first action', async () => {
        const { button, settle, el } = await render();
        const status = el.querySelector('[role="status"]');
        expect(status?.getAttribute('aria-live')).toBe('polite');
        button(/Restore from your cloud save/)!.click();
        await settle();
        expect(status?.textContent).toContain('Team Cloud');
        expect(document.activeElement?.textContent).toMatch(/Replace this device's save/);
    });
});
