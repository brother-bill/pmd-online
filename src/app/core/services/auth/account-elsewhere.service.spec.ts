import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SessionAccountChange } from '@singularity/ngx-auth';
import { TranslationService } from '@singularity/ngx-utils';
import { Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { enInstant, enText } from '../../../../testing/en-pack';
import { PlayerAliasService } from '../alias/player-alias.service';
import { ScreenNoticeService } from '../screen-notice/screen-notice.service';
import { AccountElsewhereService } from './account-elsewhere.service';
import { PmdAuthService } from './pmd-auth.service';

/**
 * Another tab changed whose session the shared cookies hold: the pseudonym
 * card is reloaded for the new account, and the player is told in the one
 * non-modal line over the game, in the pack's words.
 */
describe('AccountElsewhereService', () => {
    afterEach(() => TestBed.resetTestingModule());

    function setup(user: { id: number; email: string } | null) {
        const changes = new Subject<SessionAccountChange>();
        const auth = { accountChangedElsewhere$: changes, isSignedIn: signal(user !== null), user: signal(user) };
        const aliases = { reset: vi.fn(), load: vi.fn(async () => null) };
        const notices = { show: vi.fn() };
        TestBed.configureTestingModule({
            providers: [
                { provide: PmdAuthService, useValue: auth },
                { provide: PlayerAliasService, useValue: aliases },
                { provide: ScreenNoticeService, useValue: notices },
                { provide: TranslationService, useValue: { instant: enInstant } },
            ],
        });
        const service = TestBed.inject(AccountElsewhereService);
        return { changes, auth, aliases, notices, service };
    }

    const OLD = { id: 7, name: null, email: 'old@example.com' };
    const NEW = { id: 8, name: null, email: 'new@example.com' };

    it('arms nothing until started, and starts once', () => {
        const { changes, notices, service } = setup({ id: 8, email: NEW.email });
        changes.next({ previous: OLD, account: NEW });
        expect(notices.show).not.toHaveBeenCalled();
        service.start();
        service.start();
        changes.next({ previous: OLD, account: NEW });
        expect(notices.show).toHaveBeenCalledOnce();
    });

    it('another account: reloads the pseudonym for it and names it', () => {
        const { changes, aliases, notices, service } = setup({ id: 8, email: NEW.email });
        service.start();
        changes.next({ previous: OLD, account: NEW });
        expect(aliases.reset).toHaveBeenCalledOnce();
        expect(aliases.load).toHaveBeenCalledOnce();
        expect(notices.show).toHaveBeenCalledWith({
            text: enInstant('authSignIn.elsewhere.signedInAs', { email: 'new@example.com' }),
            dismissLabel: enText('authSignIn.elsewhere.dismiss'),
        });
        expect(notices.show.mock.calls[0][0].text).toContain('new@example.com');
    });

    it('signed out there: drops the pseudonym, fetches nothing, and says so', () => {
        const { changes, aliases, notices, service } = setup(null);
        service.start();
        changes.next({ previous: OLD, account: null });
        expect(aliases.reset).toHaveBeenCalledOnce();
        expect(aliases.load).not.toHaveBeenCalled();
        expect(notices.show).toHaveBeenCalledWith({
            text: enText('authSignIn.elsewhere.signedOut'),
            dismissLabel: enText('authSignIn.elsewhere.dismiss'),
        });
    });

    it('an account with no email to name still says the account changed', () => {
        const { changes, notices, service } = setup({ id: 8, email: '' });
        service.start();
        changes.next({ previous: OLD, account: { id: 8, name: null, email: null } });
        expect(notices.show.mock.calls[0][0].text).toBe(enText('authSignIn.elsewhere.signedIn'));
    });
});
