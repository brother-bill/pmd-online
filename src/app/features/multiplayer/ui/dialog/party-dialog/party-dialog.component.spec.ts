import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../../../testing/en-pack';
import { esInstant } from '../../../../../../testing/es-pack';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../../services/party-session.service';
import { DojoSessionService } from '../../../services/dojo-session.service';
import { TurnCredentialsService } from '../../../services/turn-credentials.service';
import { WorldDirectoryService } from '../../../services/world-directory.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { OnlineConsentService } from '../../../../online-consent/services/online-consent.service';
import { AuthFlowHostService } from '../../../../../core/services/auth/auth-flow-host.service';
import { PartyDialogComponent } from './party-dialog.component';
import { PartyStatusDialogComponent } from '../party-status-dialog/party-status-dialog.component';
import { environment } from '../../../../../../environments/environment';
import { TradePromptService, type TradeBlock } from '../../../services/trade-prompt.service';
import type { TradeRequestOutcome } from '../../../services/trade-session.service';
import type { RequesterLedgerRow } from '../../../lib/trade-protocol';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { FakeAccountRestriction } from '../../../../../../testing/fake-account-restriction';
import { GAME_CLOCK } from '../../../../../core/services/clock/game-clock';

/**
 * "Play together": creating a party is a LOCAL act.
 *
 * The chat widget's Start Party button opens this dialog, and the Team Talk
 * probe used to walk it in a real browser to put the widget into its party
 * face without a second player: Create a party -> the code is on screen ->
 * Close. That walk is the whole of what this pins — `createParty` answers a
 * share code synchronously (peers arrive later or never), so the dialog shows
 * it as soon as the room has finished opening.
 */

/** Only the surface the dialog reads. */
class FakeSession {
    readonly shareCode = signal<string | null>(null);
    readonly isActive = signal(false);
    readonly unavailable = signal(false);
    readonly noWebRtc = signal(false);
    readonly peers = signal<unknown[]>([]);
    readonly refusedFull = signal<string | null>(null);
    readonly maxPlayers = 8;
    readonly worldState = signal({ state: 'off' as const });
    readonly worldId = signal<string | null>(null);
    readonly worldRoster = signal<unknown[]>([]);
    /** The Zosma row's reads (doc 50 §7a.2): no party world, no move. */
    readonly partyWorld = signal<{ worldId: string; members: number } | null>(null);
    readonly worldMove = signal<{ to: string; state: 'moving' | 'full' | 'failed' } | null>(null);
    readonly connectionAttemptsRecorded = signal(0);
    /** A teammate's link is live — the transport fact, not presence. */
    readonly live = signal(false);
    /** Nobody answered the join in time (`MpEventLogService.joinUnanswered`). */
    readonly joinUnanswered = signal<'no-peer' | 'no-signaling' | 'no-route' | null>(null);
    /** The room holds TURN (`MpEventLogService.turnInRoom`). */
    readonly turnInRoom = signal<boolean | null>(null);
    joinResult = true;

    hasLivePeers(): boolean {
        return this.live();
    }

    async createParty(): Promise<string> {
        this.shareCode.set('QK7PW3');
        this.isActive.set(true);
        return 'QK7PW3';
    }

    async joinParty(code: string): Promise<boolean> {
        this.connectionAttemptsRecorded.update(n => n + 1);
        if (!this.joinResult) return false;
        // The room opened: that is all `true` means. Nobody need be in it.
        this.shareCode.set(code);
        this.isActive.set(true);
        return true;
    }

    readonly reopenParty = vi.fn(async (_options?: object) => {
        this.joinUnanswered.set(null);
        return this.joinResult;
    });

    async leaveParty(): Promise<void> {
        this.shareCode.set(null);
        this.isActive.set(false);
    }
}

/** The trade surface the dialog reads (doc 54 §6.1, §6.4); the real one is `trade-prompt.service.spec.ts`'s. */
class FakeTrades {
    readonly block = signal<TradeBlock | null>(null);
    readonly pending = signal<readonly RequesterLedgerRow[]>([]);
    outcome: TradeRequestOutcome = 'asked';
    readonly request = vi.fn(async (_peerId: string) => this.outcome);
    readonly reclaim = vi.fn(async (_tradeId: string) => undefined);

    blocked(): TradeBlock | null {
        return this.block();
    }
}

/**
 * `consent`: what the online-play gate answers when it has to be asked
 * (`OnlineConsentService`); left out, going online needs nothing asked.
 * `spanish`: every line from the Spanish pack.
 */
async function setup(opts: { confirm?: boolean; deviceOffsetMs?: number; signedIn?: boolean; consent?: boolean; spanish?: boolean } = {}) {
    const session = new FakeSession();
    const signedIn = signal(opts.signedIn ?? false);
    const openSignIn = vi.fn(async () => undefined);
    const trades = new FakeTrades();
    const restriction = new FakeAccountRestriction();
    const confirm = vi.fn(async () => opts.confirm ?? false);
    const close = vi.fn();
    const prefetch = vi.fn();
    const consent = { allowedNow: () => opts.consent === undefined, gate: vi.fn(async () => opts.consent ?? true) };
    await TestBed.configureTestingModule({
        imports: [PartyDialogComponent],
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: TradePromptService, useValue: trades },
            restriction.provider(),
            { provide: DojoSessionService, useValue: { listen: vi.fn(), refreshTickets: vi.fn() } },
            { provide: TurnCredentialsService, useValue: { prefetch } },
            // The Zosma row's services; with no world configured it renders nothing.
            { provide: WorldDirectoryService, useValue: { load: async () => null, worlds: signal(null), stale: signal(false) } },
            { provide: PmdAuthService, useValue: { isSignedIn: signedIn } },
            { provide: OnlineConsentService, useValue: consent },
            { provide: AuthFlowHostService, useValue: { openSignIn } },
            { provide: GAME_CLOCK, useValue: { deviceOffsetMs: () => opts.deviceOffsetMs ?? null, ensureSynced: async () => false } },
            { provide: DialogRef, useValue: { close } },
            {
                provide: TranslationService,
                useValue: {
                    // The dialog's own lines read as the English that ships
                    // (so a dropped key fails here); every other key echoes.
                    instant: (key: string, params?: Record<string, unknown>) => {
                        if (opts.spanish) return esInstant(key, params);
                        if (key.startsWith('story.party.dialog.') || key.startsWith('device_clock.')) return enInstant(key, params);
                        return params ? `${key} ${JSON.stringify(params)}` : key;
                    },
                },
            },
            {
                provide: DialogService,
                useValue: { walkFocus: vi.fn(), drivesInput: () => false, open: vi.fn(), confirm },
            },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: vi.fn(),
                    unregisterAction: vi.fn(),
                    buttonEvents: () => new Subject(),
                },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PartyDialogComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const button = (name: string) =>
        Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
            b => (b.textContent ?? '').trim() === name,
        );
    return { fixture, root, session, trades, restriction, confirm, close, prefetch, button, signedIn, openSignIn, consent };
}

afterEach(() => TestBed.resetTestingModule());

describe('PartyDialogComponent — keyed chrome', () => {
    it('names the dialog, its heading and both tabs from the English pack', async () => {
        const ui = await setup();
        expect(ui.root.querySelector('h2.title')?.textContent?.trim()).toBe('Play Together');
        const tabs = Array.from(ui.root.querySelectorAll('[role="tab"]')).map(tab => tab.textContent?.trim());
        expect(tabs).toEqual(['Party', 'Spar']);
        expect(ui.root.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Play together sections');
        expect(ui.root.querySelector<HTMLInputElement>('.code-input')?.placeholder).toBe('e.g. QK7PW3');
    });
});

/**
 * Joining no longer reads the device's clock (#2247: Trystero signals on the
 * server clock), so a device 47 minutes slow is told nothing here: the clock
 * notice lives in the save conflict dialog alone (owner, 2026-12-06, #5824).
 */
describe('PartyDialogComponent — no device clock notice', () => {
    it('says nothing about a clock that is off, with or without a party', async () => {
        const ui = await setup({ deviceOffsetMs: 47 * 60_000 });
        expect(ui.root.querySelector('.device-clock-notice')).toBeNull();

        ui.button('Create a party')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.device-clock-notice')).toBeNull();
        expect(ui.root.textContent).not.toContain('min behind');
    });
});

/** A join refused for want of WebRTC says so, not "right now" (PMD-ONLINE-AF). */
describe('PartyDialogComponent — multiplayer unavailable', () => {
    it('says "right now" when the party service was out', async () => {
        const ui = await setup();
        ui.session.unavailable.set(true);
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.notice')?.textContent?.trim())
            .toBe('Multiplayer is unavailable right now. The game is fully playable solo.');
    });

    it('names the browser when it has no WebRTC', async () => {
        const ui = await setup();
        ui.session.unavailable.set(true);
        ui.session.noWebRtc.set(true);
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.notice')?.textContent?.trim()).toBe(
            'Multiplayer is unavailable in this browser, because WebRTC is turned off in it. The game is fully playable solo.',
        );
    });
});

describe('PartyDialogComponent — Create a party', () => {
    it('offers Create a party while there is no session', async () => {
        const ui = await setup();
        expect(ui.button('Create a party')).toBeDefined();
        expect(ui.root.textContent).not.toContain('Party code:');
    });

    it('shows the share code the moment the party is created', async () => {
        const ui = await setup();
        ui.button('Create a party')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();

        expect(ui.session.isActive()).toBe(true);
        expect(ui.root.querySelector('.code-row')?.textContent).toContain('Party code:');
        expect(ui.root.querySelector('.code')?.textContent).toBe('QK7PW3');
        expect(ui.button('Create a party')).toBeUndefined();
    });

    it('closes from the frame\'s X, its one Close', async () => {
        const ui = await setup();
        expect(ui.button('Close')).toBeUndefined();
        ui.root.querySelector<HTMLButtonElement>('[data-pmd-frame-close]')!.click();
        expect(ui.close).toHaveBeenCalledTimes(1);
    });
});

/**
 * Create and Join are both a join, and Trystero builds its pooled offers at
 * `joinRoom`: a TURN set that lands after the join's bound never reaches
 * them (#1406 audit §3.4). So the fetch starts when the dialog opens.
 */
describe('PartyDialogComponent — the online-play gate', () => {
    it('opens no party when the notice is declined, and says nothing more', async () => {
        const ui = await setup({ consent: false });
        const create = vi.spyOn(ui.session, 'createParty');
        ui.button('Create a party')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        expect(ui.consent.gate).toHaveBeenCalledTimes(1);
        expect(create).not.toHaveBeenCalled();
        expect(ui.session.isActive()).toBe(false);
        expect(ui.root.textContent).not.toContain('story.party.dialog.no-signaling');
    });

    it('joins no room when the notice is declined', async () => {
        const ui = await setup({ consent: false });
        const join = vi.spyOn(ui.session, 'joinParty');
        ui.fixture.componentInstance['joinCode'].set('qk7pw3');
        ui.button('Join')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        expect(ui.consent.gate).toHaveBeenCalledTimes(1);
        expect(join).not.toHaveBeenCalled();
    });

    it('creates the party once the notice is accepted', async () => {
        const ui = await setup({ consent: true });
        ui.button('Create a party')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        expect(ui.consent.gate).toHaveBeenCalledTimes(1);
        expect(ui.session.isActive()).toBe(true);
    });
});

describe('PartyDialogComponent — the TURN set', () => {
    it('is asked for the moment the dialog opens, before any button is pressed', async () => {
        const ui = await setup();
        expect(ui.prefetch).toHaveBeenCalledTimes(1);
        expect(ui.session.connectionAttemptsRecorded()).toBe(0);
        expect(ui.session.isActive()).toBe(false);
    });
});

describe('PartyDialogComponent — a full party', () => {
    it('replaces the join notice with the keyed full-party message', async () => {
        const ui = await setup();
        ui.fixture.componentInstance['joinCode'].set('QK7PW3');
        ui.button('Join')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.notice')?.textContent).toContain('story.party.join.waiting {"code":"QK7PW3"}');

        // The refusal lands after `joinParty` resolved; the session has left.
        ui.session.refusedFull.set('QK7PW3');
        ui.session.shareCode.set(null);
        ui.session.isActive.set(false);
        ui.fixture.detectChanges();

        const notices = ui.root.querySelectorAll('.notice');
        expect(notices).toHaveLength(1);
        expect(notices[0].getAttribute('role')).toBe('alert');
        expect(notices[0].textContent).toContain('story.party.full {"code":"QK7PW3","max":8}');
        expect(ui.button('Join')).toBeDefined();
    });
});

/**
 * `joinParty` resolving true means the room OPENED — a Trystero room nobody
 * else is in opens just the same — so the acknowledgement waits on the
 * session's live-link state before it says anybody connected.
 */
describe('PartyDialogComponent — joining', () => {
    async function joined(opts: { signedIn?: boolean } = {}) {
        const ui = await setup(opts);
        ui.fixture.componentInstance['joinCode'].set('qk7pw3');
        ui.button('Join')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        return ui;
    }

    it('says the room is open and waiting, not that anyone joined', async () => {
        const ui = await joined();
        const notice = ui.root.querySelector('.join-notice')!;
        expect(notice.getAttribute('role')).toBe('status');
        expect(notice.textContent).toContain('story.party.join.waiting {"code":"QK7PW3"}');
        expect(ui.root.textContent).not.toContain('story.party.join.connected');
    });

    it('turns to connected once a teammate\'s link is live, in the same status line', async () => {
        const ui = await joined();
        const notice = ui.root.querySelector('.join-notice')!;
        ui.session.live.set(true);
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.join-notice')).toBe(notice);
        expect(notice.textContent).toContain('story.party.join.connected {"code":"QK7PW3"}');

        // The link drops: back to waiting, never a stale "connected".
        ui.session.live.set(false);
        ui.fixture.detectChanges();
        expect(notice.textContent).toContain('story.party.join.waiting');
    });

    it('says what to do once nobody has answered, in the same status line (PMD-ONLINE-Y)', async () => {
        const ui = await joined();
        const notice = ui.root.querySelector('.join-notice')!;
        ui.session.joinUnanswered.set('no-peer');
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.join-notice')).toBe(notice);
        expect(notice.getAttribute('role')).toBe('status');
        expect(notice.textContent).toContain('story.party.join.no-peer {"code":"QK7PW3"}');

        ui.session.joinUnanswered.set('no-signaling');
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.join-notice')).toBe(notice);
        expect(notice.textContent).toContain('story.party.join.no-signaling {"code":"QK7PW3"}');
        expect(ui.button('Retry')).toBeTruthy();

        // The room stayed open, and a teammate who arrives late wins.
        ui.session.live.set(true);
        ui.fixture.detectChanges();
        expect(notice.textContent).toContain('story.party.join.connected');
    });

    it('says the party service cannot be reached of a party created here, and Retry reopens it as it was (doc 49 §6)', async () => {
        const ui = await setup();
        ui.button('Create a party')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        expect(ui.button('Retry')).toBeFalsy();
        ui.session.joinUnanswered.set('no-signaling');
        ui.fixture.detectChanges();
        const notice = ui.root.querySelector('.join-notice')!;
        expect(notice.getAttribute('role')).toBe('status');
        expect(notice.textContent).toContain('story.party.join.no-signaling {"code":"QK7PW3"}');
        ui.button('Retry')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        expect(ui.session.reopenParty).toHaveBeenCalledWith({ retryOnce: true });
        expect(ui.root.querySelector('.join-notice')).toBeNull();
    });

    it('says it of a room this dialog did not open (an invite, or the dialog reopened), and never beside a live teammate', async () => {
        const ui = await setup();
        await ui.session.joinParty('QK7PW3');
        ui.session.joinUnanswered.set('no-signaling');
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.join-notice')!.textContent).toContain('story.party.join.no-signaling');
        ui.session.live.set(true);
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.join-notice')).toBeNull();
        expect(ui.button('Retry')).toBeFalsy();
    });

    it('says a teammate answered but could not be reached, and offers Retry (Sentry 2026-12-02)', async () => {
        const ui = await joined({ signedIn: true });
        expect(ui.button('Retry')).toBeFalsy();
        ui.session.joinUnanswered.set('no-route');
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.join-notice')!.textContent).toContain('story.party.join.no-route {"code":"QK7PW3"}');
        // Signed in, the room already had the relay: nothing to sign in for.
        expect(ui.button('Sign in')).toBeFalsy();
        const joinParty = vi.spyOn(ui.session, 'joinParty');
        ui.button('Retry')!.click();
        await ui.fixture.whenStable();
        expect(joinParty).toHaveBeenCalledWith('QK7PW3', 'join', { retryOnce: true });
        // A live link takes the button away: there is nothing to retry.
        ui.session.joinUnanswered.set('no-peer');
        ui.session.live.set(true);
        ui.fixture.detectChanges();
        expect(ui.button('Retry')).toBeFalsy();
    });

    it('tells a guest who could not reach a teammate to sign in for the relay, and offers Sign in beside Retry (doc 52 §2.4)', async () => {
        const ui = await joined({ signedIn: false });
        ui.session.joinUnanswered.set('no-route');
        ui.fixture.detectChanges();
        const notice = ui.root.querySelector('.join-notice')!;
        expect(notice.textContent).toContain('story.party.join.no-route-guest {"code":"QK7PW3"}');
        expect(ui.button('Retry')).toBeTruthy();
        ui.button('Sign in')!.click();
        expect(ui.openSignIn).toHaveBeenCalledTimes(1);

        // Signed in now: the plain notice, no Sign in, and Retry joins with the relay.
        ui.signedIn.set(true);
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.join-notice')).toBe(notice);
        expect(notice.textContent).toContain('story.party.join.no-route {"code":"QK7PW3"}');
        expect(ui.button('Sign in')).toBeFalsy();
        expect(ui.button('Retry')).toBeTruthy();
    });

    it('tells a guest whose room already holds a relay set the plain notice: signing in would add nothing (owner 2026-12-06)', async () => {
        const ui = await joined({ signedIn: false });
        ui.session.turnInRoom.set(true);
        ui.session.joinUnanswered.set('no-route');
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.join-notice')!.textContent).toContain('story.party.join.no-route {"code":"QK7PW3"}');
        expect(ui.button('Sign in')).toBeFalsy();
        expect(ui.button('Retry')).toBeTruthy();
    });

    it('offers Sign in for an unreachable teammate only, never while waiting or when nobody answered', async () => {
        const ui = await joined({ signedIn: false });
        expect(ui.button('Sign in')).toBeFalsy();
        ui.session.joinUnanswered.set('no-peer');
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.join-notice')!.textContent).toContain('story.party.join.no-peer');
        expect(ui.button('Sign in')).toBeFalsy();
    });

    it('drops the acknowledgement once the party is left', async () => {
        const ui = await joined();
        ui.button('Leave party')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        expect(ui.root.querySelector('.join-notice')).toBeNull();
        expect(ui.root.querySelector('.notice')?.textContent).toContain('Left the party.');
    });

    it('after a failed join, offers no diagnostics: Report a bug carries the attempts (#6979)', async () => {
        const ui = await setup();
        ui.session.joinResult = false;
        ui.fixture.componentInstance['joinCode'].set('QK7PW3');
        ui.button('Join')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();

        expect(ui.root.querySelector('.join-notice')).toBeNull();
        expect(ui.root.querySelector('.notice')?.textContent).toContain("Can't reach the party service right now.");
        expect(ui.root.querySelector('button.diagnostics')).toBeNull();
        expect(ui.root.textContent).not.toMatch(/diag/i);
        // Out of a party nothing here opens the Connection screen at all.
        expect(ui.button('story.party.status.open')).toBeUndefined();
        const open = (TestBed.inject(DialogService) as unknown as { open: ReturnType<typeof vi.fn> }).open;
        expect(open).not.toHaveBeenCalled();
    });

    it("keeps the in-party Connection button, the town's live view of teammates' ping (#6979)", async () => {
        const ui = await joined();
        const connection = ui.button('story.party.status.open')!;
        expect(connection).toBeTruthy();
        connection.click();
        const open = (TestBed.inject(DialogService) as unknown as { open: ReturnType<typeof vi.fn> }).open;
        expect(open).toHaveBeenCalledTimes(1);
        expect(open).toHaveBeenCalledWith(PartyStatusDialogComponent);
    });
});

/**
 * The field hands normalizeShareCode everything the player typed or pasted
 * (#1406 §5): a six-character maxlength used to cut " QK7PW3 " to " QK7PW"
 * before it could be repaired, and the player was told the code was invalid.
 */
describe('PartyDialogComponent — the code field', () => {
    function type(ui: Awaited<ReturnType<typeof setup>>, value: string): void {
        const input = ui.root.querySelector<HTMLInputElement>('input.code-input')!;
        input.value = value;
        input.dispatchEvent(new Event('input'));
        ui.fixture.detectChanges();
    }

    it('is labelled by visible text, keeps its keyboard behaviour, with no length cap', async () => {
        const ui = await setup();
        const input = ui.root.querySelector<HTMLInputElement>('input.code-input')!;
        // Named by its VISIBLE label (for/id), with no aria-label over it,
        // and the expected shape shown as a placeholder.
        expect(input.hasAttribute('aria-label')).toBe(false);
        const label = ui.root.querySelector<HTMLLabelElement>(`label[for="${input.id}"]`);
        expect(input.id).not.toBe('');
        expect(label?.textContent?.trim()).toBe('Party code');
        expect(input.labels?.[0]).toBe(label);
        expect(input.placeholder).toBe('e.g. QK7PW3');
        expect(input.getAttribute('autocapitalize')).toBe('characters');
        expect(input.hasAttribute('maxlength')).toBe(false);
    });

    it.each([' QK7PW3 ', 'QK7-PW3', 'ＱＫ７ＰＷ３'])('pasting %j joins QK7PW3', async pasted => {
        const ui = await setup();
        const joinParty = vi.spyOn(ui.session, 'joinParty');
        type(ui, pasted);
        ui.button('Join')!.click();
        await ui.fixture.whenStable();
        expect(joinParty).toHaveBeenCalledWith('QK7PW3', 'join', { retryOnce: true });
    });

    it('joins on Enter in the field, as before', async () => {
        const ui = await setup();
        const joinParty = vi.spyOn(ui.session, 'joinParty');
        type(ui, ' QK7PW3 ');
        ui.root
            .querySelector<HTMLInputElement>('input.code-input')!
            .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await ui.fixture.whenStable();
        expect(joinParty).toHaveBeenCalledWith('QK7PW3', 'join', { retryOnce: true });
    });

    it('still explains a code that is genuinely invalid', async () => {
        const ui = await setup();
        const joinParty = vi.spyOn(ui.session, 'joinParty');
        type(ui, 'QK7PW0');
        ui.button('Join')!.click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        expect(joinParty).not.toHaveBeenCalled();
        expect(ui.root.querySelector('.notice')?.textContent).toContain('Codes are 6 letters/numbers, e.g. QK7PW3.');
    });
});

/**
 * The Zosma row (doc 50 §7.3) heads the Party tab and leaves the party
 * section exactly as it was: a player can be in the world, a party, or both.
 */
describe('PartyDialogComponent — the Zosma row', () => {
    const worldUrl = environment.worldUrl;
    afterEach(() => {
        environment.worldUrl = worldUrl;
    });

    it('is absent with no world configured', async () => {
        const ui = await setup();
        expect(ui.root.querySelector('.zosma')).toBeNull();
    });

    it('sits above the party section, which is unchanged beneath it', async () => {
        environment.worldUrl = 'wss://world.test';
        const ui = await setup();
        const row = ui.root.querySelector('.zosma');
        expect(row?.textContent).toContain('story.zosma.row.signed-out');
        const create = ui.button('Create a party')!;
        expect(row!.compareDocumentPosition(create) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(ui.button('Join')).toBeDefined();
    });
});

describe('PartyDialogComponent — trading (doc 54 §6.1)', () => {
    const TEDDI = { peerId: 'p-teddi', name: 'Teddi', species: 'Teddiursa' };

    async function inParty(opts: { confirm?: boolean } = {}) {
        const ui = await setup(opts);
        await ui.session.createParty();
        ui.session.peers.set([TEDDI]);
        ui.fixture.detectChanges();
        await ui.fixture.whenStable();
        const trade = () => ui.root.querySelector<HTMLButtonElement>('button.trade')!;
        const reason = () => ui.root.querySelector('.trade-note.blocked');
        return { ...ui, trade, reason };
    }

    it('puts a native Trade button on each member row, named for the member', async () => {
        const ui = await inParty();
        const trade = ui.trade();
        expect(trade.closest('li')?.textContent).toContain('Teddi (Teddiursa)');
        expect(trade.getAttribute('type')).toBe('button');
        expect(trade.getAttribute('aria-label')).toBe('story.trade.buttonAria {"name":"Teddi"}');
        expect(trade.textContent?.trim()).toBe('story.trade.button');
        expect(trade.getAttribute('aria-disabled')).toBeNull();
        expect(ui.reason()).toBeNull();
        // Not on "You", and no row at all with nobody else here.
        expect(ui.root.querySelector('.peer.self button')).toBeNull();
    });

    it('asks the member on a press', async () => {
        const ui = await inParty();
        ui.trade().click();
        await ui.fixture.whenStable();
        expect(ui.trades.request).toHaveBeenCalledWith('p-teddi');
    });

    for (const [block, key] of [
        ['busy', 'story.trade.blocked.busy'],
        ['trading', 'story.trade.blocked.trading'],
        ['pending-full', 'story.trade.blocked.pendingFull'],
        ['restricted', 'story.trade.blocked.restricted'],
    ] as const) {
        it(`is aria-disabled while ${block}, described by the reason shown under the list`, async () => {
            const ui = await inParty();
            ui.trades.block.set(block);
            ui.fixture.detectChanges();
            const trade = ui.trade();
            // aria-disabled, not disabled: a pad's focus can still land on it.
            expect(trade.disabled).toBe(false);
            expect(trade.getAttribute('aria-disabled')).toBe('true');
            const reason = ui.reason()!;
            expect(reason.textContent).toContain(key);
            if (block === 'pending-full') expect(reason.textContent).toContain(`"max":${BALANCE.trade.maxPending}`);
            expect(trade.getAttribute('aria-describedby')).toBe(reason.id);
            trade.click();
            await ui.fixture.whenStable();
            expect(ui.trades.request).not.toHaveBeenCalled();
        });
    }

    it('offers the notice beside the reason while the account is restricted, and only then', async () => {
        const ui = await inParty();
        const why = () => ui.root.querySelector<HTMLButtonElement>('button.why-closed');
        expect(why()).toBeNull();
        ui.restriction.on.set(true);
        ui.trades.block.set('restricted');
        ui.fixture.detectChanges();
        why()!.click();
        expect(ui.restriction.explained).toBe(1);
    });

    it('comes back on, and the reason goes, when the block lifts', async () => {
        const ui = await inParty();
        ui.trades.block.set('trading');
        ui.fixture.detectChanges();
        ui.trades.block.set(null);
        ui.fixture.detectChanges();
        expect(ui.trade().getAttribute('aria-disabled')).toBeNull();
        expect(ui.trade().hasAttribute('aria-describedby')).toBe(false);
        expect(ui.reason()).toBeNull();
    });

    it('says why a press sent nothing, in a status line', async () => {
        const ui = await inParty();
        ui.trades.outcome = 'absent';
        ui.trade().click();
        await ui.fixture.whenStable();
        ui.fixture.detectChanges();
        const status = ui.root.querySelector('.trade-note[role="status"]')!;
        expect(status.textContent).toContain('story.trade.blocked.absent');
        expect(status.textContent).toContain('"name":"Teddi"');
    });
});

describe('PartyDialogComponent — unfinished trades (doc 54 §6.4)', () => {
    const DAY_MS = 24 * 60 * 60 * 1000;

    function escrow(id: string, ageDays: number, phase: RequesterLedgerRow['phase'] = 'escrowed'): RequesterLedgerRow {
        return {
            id,
            role: 'requester',
            phase,
            h: 1,
            out: [
                ['oran_berry', 3],
                ['big_apple', 1],
            ],
            in: [],
            peerKey: 'KKKKKKKKKKK',
            peerName: 'Teddi',
            peerSpecies: 'Teddiursa',
            createdAt: Date.now() - ageDays * DAY_MS,
            settledAt: null,
            expectOut: {},
        };
    }

    async function withPending(rows: RequesterLedgerRow[], opts: { confirm?: boolean; spanish?: boolean } = {}) {
        const ui = await setup(opts);
        ui.trades.pending.set(rows);
        ui.fixture.detectChanges();
        return ui;
    }

    it('lists each open escrow, with no party needed, and nothing when there is none', async () => {
        const none = await setup();
        expect(none.root.querySelector('.unfinished')).toBeNull();
        TestBed.resetTestingModule();

        const ui = await withPending([escrow('t1', 1)]);
        const section = ui.root.querySelector('.unfinished')!;
        expect(section.textContent).toContain('story.trade.pending.heading');
        const line = section.querySelector('.unfinished-text')!.textContent!;
        expect(line).toContain('story.trade.pending.line');
        expect(line).toContain('"name":"Teddi"');
        expect(line).toContain('story.trade.pending.item');
        // Too young to take back.
        expect(section.querySelector('button.reclaim')).toBeNull();
    });

    it('names what is on the line in Spanish', async () => {
        const ui = await withPending([escrow('t1', 1)], { spanish: true });
        const line = ui.root.querySelector('.unfinished-text')!.textContent!;
        expect(line).toContain('3 Baya Aranja');
        expect(line).not.toContain('Oran Berry');
    });

    it('offers Take them back only once reclaimAfterDays have passed', async () => {
        const ui = await withPending([
            escrow('young', BALANCE.trade.reclaimAfterDays - 1),
            escrow('old', BALANCE.trade.reclaimAfterDays + 1),
            // Still being written: nothing to take back yet, whatever its age.
            escrow('writing', BALANCE.trade.reclaimAfterDays + 1, 'escrowing'),
        ]);
        const rows = ui.root.querySelectorAll('.unfinished-row');
        expect(rows).toHaveLength(3);
        expect(rows[0].querySelector('button.reclaim')).toBeNull();
        expect(rows[1].querySelector('button.reclaim')).not.toBeNull();
        expect(rows[2].querySelector('button.reclaim')).toBeNull();
    });

    it('asks first, saying the risk, with focus on keeping the wait — and a no takes nothing back', async () => {
        const ui = await withPending([escrow('old', BALANCE.trade.reclaimAfterDays + 1)], { confirm: false });
        ui.root.querySelector<HTMLButtonElement>('button.reclaim')!.click();
        await ui.fixture.whenStable();
        expect(ui.confirm).toHaveBeenCalledTimes(1);
        expect(ui.confirm).toHaveBeenCalledWith({
            title: 'story.trade.pending.confirm.title',
            body: 'story.trade.pending.confirm.body {"name":"Teddi"}',
            confirmLabel: 'story.trade.pending.confirm.yes',
            cancelLabel: 'story.trade.pending.confirm.no',
            defaultTo: 'cancel',
        });
        expect(ui.trades.reclaim).not.toHaveBeenCalled();
    });

    it('takes them back on a yes', async () => {
        const ui = await withPending([escrow('old', BALANCE.trade.reclaimAfterDays + 1)], { confirm: true });
        ui.root.querySelector<HTMLButtonElement>('button.reclaim')!.click();
        await ui.fixture.whenStable();
        expect(ui.trades.reclaim).toHaveBeenCalledWith('old');
    });
});
