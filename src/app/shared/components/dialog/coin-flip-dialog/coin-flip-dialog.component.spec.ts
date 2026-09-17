import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { coinPrizeForDayKey } from '@singularity/pmd-contracts';
import { CasinoService } from '../../../../core/services/casino/casino.service';
import { CoinFlipDialogComponent } from './coin-flip-dialog.component';
import { DailyCycleService } from '../../../../core/services/daily/daily-cycle.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { TownRecordsService } from '../../../../core/services/town-records/town-records.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { BALANCE } from '../../../config/balance.config';
import type { CoinFlipOutcome } from '../../../../core/services/daily/daily-cycle.service';

/**
 * The coin toss's face, rendered against the REAL en.json — so a renamed or
 * dropped `story.daily.coin.*` key fails here as well as in
 * validate:story-keys, and the accessibility contract is asserted on the DOM
 * that ships.
 *
 * What this is really guarding is the offline rule (doc 21 §6). The flip is
 * the one interaction allowed to refuse rather than fake it, and "refuse"
 * has to mean something exact: an authored line, the flip left UNSPENT on
 * both sides, nothing credited, and the button still there to press when the
 * connection comes back. An error dialog, a disabled station or a locally
 * rolled prize would each fail one of the assertions below.
 */

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
});

const DAY = '2026-09-11';
const PRIZE = coinPrizeForDayKey(DAY)!;

const EN_JSON = ['public/i18n/en.json', 'apps/pmd-online/public/i18n/en.json']
    .map(p => join(process.cwd(), p))
    .find(existsSync);
const EN = JSON.parse(readFileSync(EN_JSON!, 'utf-8')) as Record<string, unknown>;

function lookup(key: string): string {
    let node: unknown = EN;
    for (const part of key.split('.')) {
        node = (node as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof node !== 'string') throw new Error(`missing en.json key: ${key}`);
    return node;
}

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        lookup(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) =>
            String(params?.[name] ?? `{{${name}}}`),
        ),
};

interface Harness {
    outcome: CoinFlipOutcome;
    spent: { won: boolean; itemId: string | null; money: number } | null;
    pay: boolean;
    pending: boolean;
}

function render(harness: Partial<Harness> = {}) {
    const claim = vi.fn(async () => harness.outcome ?? ({ kind: 'offline' } as CoinFlipOutcome));
    const recordCoinFlip = vi.fn(async () => ({ record: {}, pay: harness.pay ?? true }));
    // The pot rides the grant ledger, not addToBag: `pay` is true exactly
    // once per winning day, so a full bag used to leave the prize nowhere to
    // go and a reload mid-credit lost it with the server row already spent.
    const grant = vi.fn(async () => (harness.pending ? ('pending' as const) : ('bag' as const)));
    const drain = vi.fn(async () => undefined);
    const earnMoney = vi.fn(async () => 0);
    const markDirty = vi.fn();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [CoinFlipDialogComponent],
        providers: [
            {
                provide: CasinoService,
                useValue: { snapshot: async () => ({ money: 0, round: null }) },
            },
            { provide: DialogRef, useValue: { close: () => undefined } },
            {
                provide: DailyCycleService,
                useValue: {
                    resolve: async () => ({
                        dayKey: DAY,
                        visitor: { species: 'Pikachu', dexNo: 25, shiny: false },
                        coinPrize: PRIZE,
                        source: 'local' as const,
                    }),
                    claimCoinFlip: claim,
                },
            },
            {
                provide: TownRecordsService,
                useValue: {
                    coinFlipOutcome: async () => harness.spent ?? null,
                    recordCoinFlip,
                },
            },
            { provide: SaveService, useValue: { earnMoney } },
            { provide: ItemGrantService, useValue: { grant, drain } },
            { provide: SyncService, useValue: { markDirty } },
            { provide: TranslationService, useValue: transStub },
        ],
    });
    const fixture = TestBed.createComponent(CoinFlipDialogComponent);
    fixture.detectChanges();
    return { fixture, claim, recordCoinFlip, grant, drain, earnMoney, markDirty };
}

async function flush(fixture: { detectChanges(): void }): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await vi.advanceTimersByTimeAsync(0);
        fixture.detectChanges();
    }
    await vi.advanceTimersByTimeAsync(BALANCE.casino.coinFlipMs);
    fixture.detectChanges();
}

function text(fixture: { nativeElement: HTMLElement }, selector: string): string {
    return fixture.nativeElement.querySelector(selector)?.textContent?.trim() ?? '';
}

function flipButton(fixture: { nativeElement: HTMLElement }): HTMLButtonElement | null {
    return (
        [...fixture.nativeElement.querySelectorAll<HTMLButtonElement>('button')].find(
            button => button.textContent?.trim() === lookup('story.daily.coin.flip'),
        ) ?? null
    );
}

describe('CoinFlipDialogComponent (doc 21 §4)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it("advertises today's pot before anything is claimed", async () => {
        const { fixture } = render();
        await flush(fixture);
        expect(text(fixture, '.prize')).toContain(String(PRIZE.money));
        expect(flipButton(fixture)).not.toBeNull();
    });

    it('announces the outcome in a live region rather than only showing it', async () => {
        const { fixture } = render({
            outcome: { kind: 'won', dayKey: DAY, prize: PRIZE, alreadyClaimed: false },
        });
        await flush(fixture);
        flipButton(fixture)!.click();
        await flush(fixture);

        const region = fixture.nativeElement.querySelector('.outcome')!;
        expect(region.getAttribute('role')).toBe('status');
        expect(region.getAttribute('aria-live')).toBe('polite');
        expect(region.textContent).toContain(String(PRIZE.money));
    });

    it('saves prizes before the flip but never opens a make-room prompt after closing', async () => {
        const { fixture, recordCoinFlip, grant, drain, earnMoney } = render({
            pending: true,
            outcome: { kind: 'won', dayKey: DAY, prize: PRIZE, alreadyClaimed: false },
        });
        await flush(fixture);
        flipButton(fixture)!.click();
        await vi.advanceTimersByTimeAsync(0);
        fixture.detectChanges();
        expect(recordCoinFlip).toHaveBeenCalledTimes(1);
        expect(fixture.nativeElement.querySelector('.spinning')).not.toBeNull();
        expect(text(fixture, '.outcome')).toBe(lookup('story.daily.coin.flipping'));
        expect(grant).toHaveBeenCalledWith(expect.objectContaining({ interactive: false }));
        expect(earnMoney).toHaveBeenCalledExactlyOnceWith(PRIZE.money);
        expect(drain).not.toHaveBeenCalled();
        fixture.destroy();
        await vi.advanceTimersByTimeAsync(0);
        expect(grant).toHaveBeenCalledWith(
            expect.objectContaining({
                id: `coin:${DAY}`,
                interactive: false,
            }),
        );
        expect(earnMoney).toHaveBeenCalledExactlyOnceWith(PRIZE.money);
        expect(drain).not.toHaveBeenCalled();
    });

    it('offers room for a saved pending prize only after the coin lands', async () => {
        const { fixture, drain } = render({
            pending: true,
            outcome: { kind: 'won', dayKey: DAY, prize: PRIZE, alreadyClaimed: false },
        });
        await flush(fixture);
        flipButton(fixture)!.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(drain).not.toHaveBeenCalled();
        await flush(fixture);
        expect(text(fixture, '.outcome')).toContain(String(PRIZE.money));
        expect(drain).toHaveBeenCalledExactlyOnceWith({ interactive: true });
    });

    it('credits a fresh win exactly once, and only when the record says to', async () => {
        const { fixture, grant, earnMoney, markDirty } = render({
            outcome: { kind: 'won', dayKey: DAY, prize: PRIZE, alreadyClaimed: false },
        });
        await flush(fixture);
        flipButton(fixture)!.click();
        await flush(fixture);

        // The day key IS the grant id — the same pay-once bound the server
        // row is, now durable on this side of the wire too.
        expect(grant).toHaveBeenCalledWith(
            expect.objectContaining({ id: `coin:${DAY}`, itemId: PRIZE.itemId }),
        );
        expect(earnMoney).toHaveBeenCalledWith(PRIZE.money);
        expect(markDirty).toHaveBeenCalled();
    });

    it('credits nothing when the record says the prize was already paid', async () => {
        const { fixture, grant, earnMoney } = render({
            outcome: { kind: 'won', dayKey: DAY, prize: PRIZE, alreadyClaimed: true },
            pay: false,
        });
        await flush(fixture);
        flipButton(fixture)!.click();
        await flush(fixture);

        expect(grant).not.toHaveBeenCalled();
        expect(earnMoney).not.toHaveBeenCalled();
    });

    it('records a loss and pays nothing', async () => {
        const { fixture, recordCoinFlip, grant } = render({
            outcome: { kind: 'lost', dayKey: DAY, alreadyClaimed: false },
            pay: false,
        });
        await flush(fixture);
        flipButton(fixture)!.click();
        await flush(fixture);

        expect(recordCoinFlip).toHaveBeenCalledWith(
            expect.objectContaining({ dayKey: DAY, won: false, itemId: null, money: 0 }),
        );
        expect(grant).not.toHaveBeenCalled();
        expect(text(fixture, '.outcome')).toBe(lookup('story.daily.coin.lost'));
    });

    it('opens on the spent state when today is already flipped, with no button', async () => {
        const { fixture, claim } = render({
            spent: { won: true, itemId: PRIZE.itemId, money: PRIZE.money },
        });
        await flush(fixture);

        expect(text(fixture, '.outcome')).toContain(String(PRIZE.money));
        expect(flipButton(fixture), 'a spent flip offers nothing to press').toBeNull();
        expect(claim, 'and asks the server for nothing').not.toHaveBeenCalled();
    });

    it('offline: says so in an authored line, spends nothing, credits nothing', async () => {
        const { fixture, recordCoinFlip, grant } = render({
            outcome: { kind: 'offline' },
        });
        await flush(fixture);
        flipButton(fixture)!.click();
        await flush(fixture);

        expect(text(fixture, '.outcome')).toBe(lookup('story.daily.coin.offline'));
        // Nothing rolled locally, nothing written, nothing paid — the flip is
        // still there. That is the whole rule.
        expect(recordCoinFlip).not.toHaveBeenCalled();
        expect(grant).not.toHaveBeenCalled();
        expect(flipButton(fixture), 'the flip is still offered').not.toBeNull();
        expect(flipButton(fixture)!.disabled).toBe(false);
    });

    it('signed out: the same, in its own words', async () => {
        const { fixture, recordCoinFlip } = render({ outcome: { kind: 'signed-out' } });
        await flush(fixture);
        flipButton(fixture)!.click();
        await flush(fixture);

        expect(text(fixture, '.outcome')).toBe(lookup('story.daily.coin.signed-out'));
        expect(recordCoinFlip).not.toHaveBeenCalled();
        expect(flipButton(fixture)).not.toBeNull();
    });

    it('records the day the SERVER stamped, not the one it was showing', async () => {
        const { fixture, recordCoinFlip } = render({
            outcome: {
                kind: 'lost',
                dayKey: '2026-09-12',
                alreadyClaimed: false,
            },
            pay: false,
        });
        await flush(fixture);
        flipButton(fixture)!.click();
        await flush(fixture);

        expect(recordCoinFlip).toHaveBeenCalledWith(
            expect.objectContaining({ dayKey: '2026-09-12' }),
        );
    });

    it('is operable from the keyboard: the flip is a real button', async () => {
        const { fixture } = render();
        await flush(fixture);
        const button = flipButton(fixture)!;
        expect(button.tagName).toBe('BUTTON');
        expect(button.getAttribute('type')).toBe('button');
        expect(button.hasAttribute('disabled')).toBe(false);
    });
});

/**
 * Who is told to sign in (playtest 2026-09-12).
 *
 * The owner, signed in, was shown `story.daily.coin.signed-out` — a line
 * whose only instruction was one they had already followed. These run the
 * REAL `DailyCycleService` against a session, because the bug lived in the
 * wiring between "has an account" and "has a token this second", and a stub
 * that returns a `CoinFlipOutcome` straight to the dialog cannot see it.
 *
 * The account requirement itself is real and stays: the flip is server-tossed
 * (doc 21 §4), so a genuine guest still gets the ledger line.
 */
describe('CoinFlipDialogComponent — who gets told to sign in', () => {
    /** Mutable so a test can play the boot sequence out in order. */
    let session: { token: string | null; signedIn: boolean };

    function renderLive() {
        const recordCoinFlip = vi.fn(async () => ({ record: {}, pay: false }));
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            imports: [CoinFlipDialogComponent],
            providers: [
                {
                    provide: CasinoService,
                    useValue: { snapshot: async () => ({ money: 0, round: null }) },
                },
                DailyCycleService,
                {
                    provide: PmdAuthService,
                    useValue: {
                        getValidAccessToken: async () => session.token,
                        isSignedIn: () => session.signedIn,
                    },
                },
                { provide: DialogRef, useValue: { close: () => undefined } },
                {
                    provide: TownRecordsService,
                    useValue: { coinFlipOutcome: async () => null, recordCoinFlip },
                },
                {
                    provide: SaveService,
                    useValue: { addToBag: vi.fn(), earnMoney: vi.fn() },
                },
                { provide: SyncService, useValue: { markDirty: vi.fn() } },
                { provide: TranslationService, useValue: transStub },
            ],
        });
        const fixture = TestBed.createComponent(CoinFlipDialogComponent);
        fixture.detectChanges();
        return { fixture, recordCoinFlip };
    }

    beforeEach(() => {
        session = { token: null, signedIn: false };
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) =>
                url.endsWith('/pmd/daily/claim')
                    ? ({
                          ok: true,
                          json: async () => ({
                              dayKey: DAY,
                              kind: 'coin-flip',
                              won: false,
                              prize: null,
                              alreadyClaimed: false,
                          }),
                      } as Response)
                    : // The day itself falls back to the local clock, which is
                      // the identical content — not what is under test here.
                      Promise.reject(new Error('offline')),
            ),
        );
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('a signed-in player is never told to sign in — not before the session resolves, not after', async () => {
        // FRAME 1: the account is restored but its token is still being
        // minted. This is the frame the owner pressed Flip in, and the frame
        // the old code called "signed out".
        session = { token: null, signedIn: true };
        const { fixture, recordCoinFlip } = renderLive();
        await flush(fixture);
        flipButton(fixture)!.click();
        await flush(fixture);

        expect(text(fixture, '.outcome')).not.toBe(lookup('story.daily.coin.signed-out'));
        expect(text(fixture, '.outcome')).toBe(lookup('story.daily.coin.offline'));
        // The refusal costs nothing, so the toss is still there to press.
        expect(recordCoinFlip).not.toHaveBeenCalled();
        expect(flipButton(fixture)).not.toBeNull();

        // FRAME 2: the session resolved. The same press now reaches the
        // server — which is what makes frame 1's line true rather than merely
        // kinder: it really was a "not yet", and the flip really did keep.
        session.token = 'access-token';
        flipButton(fixture)!.click();
        await flush(fixture);

        expect(text(fixture, '.outcome')).toBe(lookup('story.daily.coin.lost'));
        expect(recordCoinFlip).toHaveBeenCalledWith(
            expect.objectContaining({ dayKey: DAY, won: false }),
        );
    });

    it('an anonymous player still is — the account requirement is real', async () => {
        session = { token: null, signedIn: false };
        const { fixture, recordCoinFlip } = renderLive();
        await flush(fixture);
        flipButton(fixture)!.click();
        await flush(fixture);

        expect(text(fixture, '.outcome')).toBe(lookup('story.daily.coin.signed-out'));
        expect(recordCoinFlip).not.toHaveBeenCalled();
        expect(flipButton(fixture), 'and the toss keeps until they do').not.toBeNull();
    });
});
