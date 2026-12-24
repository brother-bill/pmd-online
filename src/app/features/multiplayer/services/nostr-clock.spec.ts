import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { GAME_CLOCK, type GameClock } from '../../../core/services/clock/game-clock';
import { importInstalledTrysteroNostr } from '../../../../testing/installed-trystero';
import { NOSTR_CLOCK_SINK, clockSettled, provideNostrClock } from './nostr-clock';

/**
 * A device whose clock is off still signals on the right one (doc 52 §8).
 *
 * 1. The pnpm patch is applied to the Trystero this app installs: its
 *    `createEvent` stamps `created_at`, and a subscription's `since` is
 *    dated, from the clock handed to `setSignalingClock`, and `null` (or
 *    a clock that returns nonsense) is `Date.now` again. If a Trystero
 *    upgrade drops the patch, this is what fails.
 * 2. `provideNostrClock()` hands Trystero the game's clock, and takes it
 *    back when the app goes.
 * 3. `clockSettled`, the join's wait for the server's first answer, is
 *    bounded.
 */

/** `dist/protocol.mjs`: where 0.27 stamps an event and dates a subscription. */
interface PatchedProtocol {
    createSigner(): unknown;
    createEvent(topic: string, content: string, signer: unknown): Promise<string>;
    subscribeSince(): number;
}
/** `dist/index.mjs`, what `trystero` re-exports: how the app reaches the clock. */
interface PatchedNostr {
    setSignalingClock(clock: (() => number) | null): void;
}

const MINUTE = 60_000;
const DEVICE = Date.parse('2026-12-04T12:00:00.000Z');
/** The 2026-12-04 report: the device 47 minutes behind the server. */
const SERVER = DEVICE + 47 * MINUTE;
const seconds = (ms: number) => Math.floor(ms / 1000);
/** Trystero 0.27's own allowance on `since`, which stays on top of the clock. */
const SINCE_SLACK_S = 60;

describe('the Trystero Nostr clock patch', () => {
    let nostr: PatchedNostr;
    let protocol: PatchedProtocol;

    beforeEach(async () => {
        nostr = await importInstalledTrysteroNostr<PatchedNostr>();
        protocol = await importInstalledTrysteroNostr<PatchedProtocol>('protocol.mjs');
        vi.spyOn(Date, 'now').mockReturnValue(DEVICE);
    });

    afterEach(() => {
        nostr.setSignalingClock(null);
        vi.restoreAllMocks();
    });

    const signed = () => protocol.createEvent('topic', 'hi', protocol.createSigner());
    const createdAt = async () => (JSON.parse(await signed()) as [string, { created_at: number }])[1].created_at;
    const since = () => protocol.subscribeSince();

    it('stamps and filters on the device clock when nothing is set', async () => {
        expect(await createdAt()).toBe(seconds(DEVICE));
        expect(since()).toBe(seconds(DEVICE) - SINCE_SLACK_S);
    });

    it('stamps and filters on the injected clock', async () => {
        nostr.setSignalingClock(() => SERVER);
        expect(await createdAt()).toBe(seconds(SERVER));
        expect(since()).toBe(seconds(SERVER) - SINCE_SLACK_S);
    });

    it('goes back to the device clock on null, and past a clock that returns nonsense', async () => {
        nostr.setSignalingClock(() => SERVER);
        nostr.setSignalingClock(null);
        expect(since()).toBe(seconds(DEVICE) - SINCE_SLACK_S);

        nostr.setSignalingClock(() => Number.NaN);
        expect(await createdAt()).toBe(seconds(DEVICE));
    });

    it('covers 47 minutes, which the 60 seconds Trystero allows by itself do not', async () => {
        const strfryRefusesAfterS = 60;
        expect(seconds(SERVER) - (await createdAt())).toBeGreaterThan(strfryRefusesAfterS);
        nostr.setSignalingClock(() => SERVER);
        expect(seconds(SERVER) - (await createdAt())).toBe(0);
    });

    it('still signs the event it stamps (the id covers created_at)', async () => {
        nostr.setSignalingClock(() => SERVER);
        const [, event] = JSON.parse(await signed()) as [string, { id: string; sig: string }];
        expect(event.id).toMatch(/^[0-9a-f]{64}$/);
        expect(event.sig).toMatch(/^[0-9a-f]{128}$/);
    });
});

describe('provideNostrClock', () => {
    afterEach(() => TestBed.resetTestingModule());

    it("hands Trystero the game clock's instant, and takes it back when the app goes", () => {
        const sink = vi.fn();
        const clock: Partial<GameClock> = { now: () => new Date(SERVER) };
        TestBed.configureTestingModule({
            providers: [
                { provide: GAME_CLOCK, useValue: clock },
                { provide: NOSTR_CLOCK_SINK, useValue: sink },
                provideNostrClock(),
            ],
        });
        TestBed.inject(GAME_CLOCK);

        expect(sink).toHaveBeenCalledTimes(1);
        const given = sink.mock.calls[0][0] as () => number;
        expect(given()).toBe(SERVER);

        TestBed.resetTestingModule();
        expect(sink).toHaveBeenLastCalledWith(null);
    });
});

describe('clockSettled', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('does not wait on a clock the server already set', async () => {
        const ensureSynced = vi.fn(() => Promise.resolve(true));
        await clockSettled({ trusted: () => true, ensureSynced }, 1_500);
        expect(ensureSynced).not.toHaveBeenCalled();
    });

    it("waits for the server's answer", async () => {
        let answer!: (trusted: boolean) => void;
        const settled = vi.fn();
        void clockSettled({ trusted: () => false, ensureSynced: () => new Promise(r => { answer = r; }) }, 1_500).then(settled);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(settled).not.toHaveBeenCalled();
        answer(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(settled).toHaveBeenCalled();
    });

    it('waits no longer than its bound for a server that does not answer', async () => {
        const settled = vi.fn();
        void clockSettled({ trusted: () => false, ensureSynced: () => new Promise(() => {}) }, 1_500).then(settled);
        await vi.advanceTimersByTimeAsync(1_499);
        expect(settled).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(settled).toHaveBeenCalled();
    });
});
