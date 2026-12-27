import { describe, expect, it } from 'vitest';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ONLINE_CONSENT_VERSION, type OnlineStanding } from '@singularity/pmd-contracts';
import { answerPmdRequest, sentPmdApi } from '../../../../testing/pmd-api-testing';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { recordConsent, recordedConsent } from '../lib/consent-record';
import { OnlineBanDialogComponent, type OnlineBanDialogData } from '../ui/dialog/online-ban-dialog/online-ban-dialog.component';
import {
    OnlineConsentDialogComponent,
    type OnlineConsentAcceptResult,
    type OnlineConsentDialogData,
} from '../ui/dialog/online-consent-dialog/online-consent-dialog.component';
import { OnlineConsentService } from './online-consent.service';

/**
 * The online-play gate: what it reads, when it asks, and what it lets
 * through. Offline play never reaches it, a guest is never asked, and a
 * signed-in player goes online only with the current notice accepted (by
 * `POST /pmd/online/consent`) and no ban.
 */

const STANDING = '/api/pmd/online/standing';
const CONSENT = '/api/pmd/online/consent';
const USER = 7;

function standing(overrides: Partial<OnlineStanding> = {}): OnlineStanding {
    return {
        consent: { version: ONLINE_CONSENT_VERSION, acceptedAt: '2026-12-01T00:00:00.000Z' },
        currentConsentVersion: ONLINE_CONSENT_VERSION,
        notices: [],
        ban: null,
        appealUrl: null,
        ...overrides,
    };
}

const UNACCEPTED = standing({ consent: null });

interface Opened {
    component: unknown;
    config: { role?: string; disableClose?: boolean; ariaDescribedBy?: string; data?: unknown };
    close(result?: unknown): void;
}

/** A `DialogService` that records what was opened and lets the spec answer it. */
class FakeDialogs {
    readonly opened: Opened[] = [];
    open(component: unknown, config: Opened['config']) {
        const closed = new Subject<unknown>();
        const close = (result?: unknown) => {
            closed.next(result);
            closed.complete();
        };
        this.opened.push({ component, config, close });
        return { closed, close };
    }
    consentDialogs(): Opened[] {
        return this.opened.filter(entry => entry.component === OnlineConsentDialogComponent);
    }
    banDialogs(): Opened[] {
        return this.opened.filter(entry => entry.component === OnlineBanDialogComponent);
    }
}

function build(signedIn = true) {
    TestBed.resetTestingModule();
    const dialogs = new FakeDialogs();
    TestBed.configureTestingModule({
        providers: [
            {
                provide: PmdAuthService,
                useValue: {
                    isSignedIn: () => signedIn,
                    user: () => (signedIn ? { id: USER } : null),
                    renewSession: async () => false,
                },
            },
            { provide: DialogService, useValue: dialogs },
        ],
    });
    return {
        consent: TestBed.inject(OnlineConsentService),
        http: TestBed.inject(HttpTestingController),
        dialogs,
    };
}

async function answerStanding(http: HttpTestingController, body: unknown, status = 200) {
    answerPmdRequest(await sentPmdApi(http, 'GET', STANDING), { status, body });
}

/** The consent dialog the gate opened, once it has. */
async function consentDialog(dialogs: FakeDialogs): Promise<Opened> {
    await vi.waitFor(() => expect(dialogs.consentDialogs()).toHaveLength(1));
    return dialogs.consentDialogs()[0];
}

describe('OnlineConsentService', () => {
    it('never asks a guest, and asks api-time nothing', async () => {
        const { consent, http, dialogs } = build(false);
        await expect(consent.gate()).resolves.toBe(true);
        http.expectNone(STANDING);
        expect(dialogs.opened).toHaveLength(0);
    });

    it('lets a player who accepted the current notice through without a word, and trusts it for a while', async () => {
        const { consent, http, dialogs } = build();
        const first = consent.gate();
        await answerStanding(http, standing());
        await expect(first).resolves.toBe(true);
        expect(dialogs.opened).toHaveLength(0);
        // Remembered on this device for an outage.
        expect(recordedConsent(USER)).toBe(true);
        // The next online mode within the fresh window asks api-time nothing.
        await expect(consent.gate()).resolves.toBe(true);
        http.expectNone(STANDING);
    });

    it('shows the notice when it is not accepted, and goes online only once the POST lands', async () => {
        const { consent, http, dialogs } = build();
        const gate = consent.gate();
        await answerStanding(http, UNACCEPTED);
        const dialog = await consentDialog(dialogs);
        expect(dialog.config.role).toBe('alertdialog');
        expect(dialog.config.ariaDescribedBy).toBe('online-consent-notice');

        const accepted = (dialog.config.data as OnlineConsentDialogData).accept();
        const post = await sentPmdApi(http, 'POST', CONSENT);
        expect(post.request.body).toEqual({ version: ONLINE_CONSENT_VERSION });
        expect(post.request.withCredentials).toBe(true);
        answerPmdRequest(post, { body: standing() });
        await expect(accepted).resolves.toBe('accepted' satisfies OnlineConsentAcceptResult);
        dialog.close('accepted');
        await expect(gate).resolves.toBe(true);
        expect(recordedConsent(USER)).toBe(true);
    });

    it('stays offline when the notice is declined, and sends nothing', async () => {
        const { consent, http, dialogs } = build();
        const gate = consent.gate();
        await answerStanding(http, UNACCEPTED);
        (await consentDialog(dialogs)).close('declined');
        await expect(gate).resolves.toBe(false);
        http.expectNone(CONSENT);
    });

    it('reads Escape, B and the backdrop (no result) as Stay offline', async () => {
        const { consent, http, dialogs } = build();
        const gate = consent.gate();
        await answerStanding(http, UNACCEPTED);
        (await consentDialog(dialogs)).close(undefined);
        await expect(gate).resolves.toBe(false);
    });

    it('asks again when the notice was bumped past what the player accepted', async () => {
        const { consent, http, dialogs } = build();
        recordConsent(USER, ONLINE_CONSENT_VERSION);
        const gate = consent.gate();
        await answerStanding(http, standing({
            consent: { version: ONLINE_CONSENT_VERSION, acceptedAt: '2026-12-01T00:00:00.000Z' },
            currentConsentVersion: ONLINE_CONSENT_VERSION + 1,
        }));
        (await consentDialog(dialogs)).close('declined');
        await expect(gate).resolves.toBe(false);
        // What this device remembered is no longer current.
        expect(recordedConsent(USER)).toBe(false);
    });

    it('says when Accept did not reach api-time, or this build carries an older notice', async () => {
        const { consent, http, dialogs } = build();
        void consent.gate();
        await answerStanding(http, UNACCEPTED);
        const accept = ((await consentDialog(dialogs)).config.data as OnlineConsentDialogData).accept;

        const failed = accept();
        answerPmdRequest(await sentPmdApi(http, 'POST', CONSENT), { status: 503, body: {} });
        await expect(failed).resolves.toBe('failed' satisfies OnlineConsentAcceptResult);

        const outdated = accept();
        answerPmdRequest(await sentPmdApi(http, 'POST', CONSENT), {
            status: 409,
            body: { code: 'online_consent_required', message: 'stale', currentConsentVersion: ONLINE_CONSENT_VERSION + 1 },
        });
        await expect(outdated).resolves.toBe('outdated' satisfies OnlineConsentAcceptResult);
    });

    it('shows a ban with its end and appeal link, and stays offline', async () => {
        const { consent, http, dialogs } = build();
        const gate = consent.gate();
        await answerStanding(http, standing({
            ban: { since: '2026-12-01T00:00:00.000Z', until: '2026-12-20T00:00:00.000Z' },
            appealUrl: 'https://pmd-online.com/appeal',
        }));
        await vi.waitFor(() => expect(dialogs.banDialogs()).toHaveLength(1));
        const ban = dialogs.banDialogs()[0];
        expect(ban.config.role).toBe('alertdialog');
        expect(ban.config.data).toEqual<OnlineBanDialogData>({
            until: '2026-12-20T00:00:00.000Z',
            known: true,
            appealUrl: 'https://pmd-online.com/appeal',
        });
        ban.close();
        await expect(gate).resolves.toBe(false);
        expect(dialogs.consentDialogs()).toHaveLength(0);
    });

    it('with api-time unreachable, lets through an acceptance this device remembers, and asks without one', async () => {
        const remembered = build();
        recordConsent(USER, ONLINE_CONSENT_VERSION);
        const through = remembered.consent.gate();
        await answerStanding(remembered.http, {}, 503);
        await expect(through).resolves.toBe(true);
        expect(remembered.dialogs.opened).toHaveLength(0);

        localStorage.clear();
        const unknown = build();
        const asked = unknown.consent.gate();
        await answerStanding(unknown.http, {}, 503);
        (await consentDialog(unknown.dialogs)).close('declined');
        await expect(asked).resolves.toBe(false);
    });

    it('does not take another account\'s remembered acceptance', async () => {
        const { consent, http, dialogs } = build();
        recordConsent(USER + 1, ONLINE_CONSENT_VERSION);
        const gate = consent.gate();
        await answerStanding(http, {}, 503);
        (await consentDialog(dialogs)).close('declined');
        await expect(gate).resolves.toBe(false);
    });

    it('checks quietly for what starts on its own: no dialog, and not allowed unless nothing would be asked', async () => {
        const { consent, http, dialogs } = build();
        const quiet = consent.allowedWithoutAsking();
        await answerStanding(http, UNACCEPTED);
        await expect(quiet).resolves.toBe(false);
        const banned = consent.allowedWithoutAsking();
        await answerStanding(http, standing({ ban: { since: '2026-12-01T00:00:00.000Z', until: null } }));
        await expect(banned).resolves.toBe(false);
        expect(dialogs.opened).toHaveLength(0);
        const fine = consent.allowedWithoutAsking();
        await answerStanding(http, standing());
        await expect(fine).resolves.toBe(true);
    });

    it('opens one notice for two presses made while it is up', async () => {
        const { consent, http, dialogs } = build();
        const first = consent.gate();
        const second = consent.gate();
        await answerStanding(http, UNACCEPTED);
        (await consentDialog(dialogs)).close('declined');
        await expect(first).resolves.toBe(false);
        await expect(second).resolves.toBe(false);
        expect(dialogs.consentDialogs()).toHaveLength(1);
    });

    it('forgets what it believed when api-time refuses a ticket for consent, and asks again', async () => {
        const { consent, http, dialogs } = build();
        const gate = consent.gate();
        await answerStanding(http, standing());
        await expect(gate).resolves.toBe(true);

        const again = consent.consentRefused();
        await answerStanding(http, UNACCEPTED);
        (await consentDialog(dialogs)).close('declined');
        await expect(again).resolves.toBe(false);
        expect(recordedConsent(USER)).toBe(false);
    });

    describe('over a party room that is already open', () => {
        it('shows the same notice, which only its buttons answer', async () => {
            const { consent, http, dialogs } = build();
            const asked = consent.askForOpenRoom('consent-required');
            await answerStanding(http, UNACCEPTED);
            const dialog = await consentDialog(dialogs);
            expect(dialog.config.disableClose).toBe(true);
            dialog.close('declined');
            await expect(asked).resolves.toBe('declined');
        });

        it('reads a notice a scene handoff closed as unanswered, not declined', async () => {
            const { consent, http, dialogs } = build();
            const asked = consent.askForOpenRoom('consent-required');
            await answerStanding(http, UNACCEPTED);
            (await consentDialog(dialogs)).close(undefined);
            await expect(asked).resolves.toBe('unanswered');
        });

        it('leaves a notice another press put up to that press', async () => {
            const { consent, http, dialogs } = build();
            const gate = consent.gate();
            await expect(consent.askForOpenRoom('consent-required')).resolves.toBe('unanswered');
            await answerStanding(http, UNACCEPTED);
            const dialog = await consentDialog(dialogs);
            expect(dialog.config.disableClose).toBe(false);
            dialog.close('declined');
            await expect(gate).resolves.toBe(false);
        });

        it('shows a ban the room was refused for, with its end from the standing', async () => {
            const { consent, http, dialogs } = build();
            const asked = consent.askForOpenRoom('banned');
            await answerStanding(http, standing({ ban: { since: '2026-12-01T00:00:00.000Z', until: null } }));
            await vi.waitFor(() => expect(dialogs.banDialogs()).toHaveLength(1));
            expect(dialogs.banDialogs()[0].config.data).toEqual({ until: null, known: true, appealUrl: null });
            dialogs.banDialogs()[0].close();
            await expect(asked).resolves.toBe('banned');
        });

        it('still says the ban when the standing cannot be read, whatever this device remembers', async () => {
            recordConsent(USER, ONLINE_CONSENT_VERSION);
            const { consent, http, dialogs } = build();
            const asked = consent.askForOpenRoom('banned');
            await answerStanding(http, {}, 503);
            await vi.waitFor(() => expect(dialogs.banDialogs()).toHaveLength(1));
            expect(dialogs.banDialogs()[0].config.data).toEqual({ until: null, known: false, appealUrl: null });
            dialogs.banDialogs()[0].close();
            await expect(asked).resolves.toBe('banned');
            expect(recordedConsent(USER)).toBe(true);
        });

        it('says nothing of a ban that has ended', async () => {
            const { consent, http, dialogs } = build();
            const asked = consent.askForOpenRoom('banned');
            await answerStanding(http, standing());
            await expect(asked).resolves.toBe('allowed');
            expect(dialogs.opened).toHaveLength(0);
        });
    });

    it('says when an acceptance is recorded, and not when it fails', async () => {
        const { consent, http, dialogs } = build();
        let accepted = 0;
        consent.accepted$.subscribe(() => accepted++);
        void consent.gate();
        await answerStanding(http, UNACCEPTED);
        const accept = ((await consentDialog(dialogs)).config.data as OnlineConsentDialogData).accept;
        const failed = accept();
        answerPmdRequest(await sentPmdApi(http, 'POST', CONSENT), { status: 503, body: {} });
        await failed;
        expect(accepted).toBe(0);
        const landed = accept();
        answerPmdRequest(await sentPmdApi(http, 'POST', CONSENT), { body: standing() });
        await landed;
        expect(accepted).toBe(1);
    });

    it('shows the ban api-time refused a ticket for, reading its end from the standing', async () => {
        const { consent, http, dialogs } = build();
        const shown = consent.banRefused();
        await answerStanding(http, standing({ ban: { since: '2026-12-01T00:00:00.000Z', until: null }, appealUrl: null }));
        await vi.waitFor(() => expect(dialogs.banDialogs()).toHaveLength(1));
        expect(dialogs.banDialogs()[0].config.data).toEqual({ until: null, known: true, appealUrl: null });
        dialogs.banDialogs()[0].close();
        await shown;

        // The standing unreadable: the ban is still said, without details.
        const blind = consent.banRefused();
        await answerStanding(http, {}, 503);
        await vi.waitFor(() => expect(dialogs.banDialogs()).toHaveLength(2));
        expect(dialogs.banDialogs()[1].config.data).toEqual({ until: null, known: false, appealUrl: null });
        dialogs.banDialogs()[1].close();
        await blind;
    });
});
