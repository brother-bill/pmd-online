import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { GUILD_NIGHT, type GuildNight, type GuildNightBoard, type MyGuildResponse } from '@singularity/pmd-contracts';
import { enInstant } from '../../../../../testing/en-pack';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { GuildNightService } from './guild-night.service';
import { GuildRollService } from './guild-roll.service';

/** Guild night's two lines over the game, each once a night (doc 102 §4 idea 7). */

const ME = 11;
const HOUR = 3_600_000;
const LOCAL_EIGHT = new Date(2026, 11, 25, 20);
const STARTED = enInstant('story.guild_roll.night.started');
const night = (coming: number[] = [], startsAt = LOCAL_EIGHT): GuildNight => ({ startsAt: startsAt.toISOString(), activity: 'cafe', coming });
const guild = (next: GuildNightBoard | undefined) =>
    ({ membership: { guild: { id: 7 }, night: next }, invites: [], applications: [], rejoinAvailableAt: null }) as unknown as MyGuildResponse;

function setup(next: GuildNight | null | undefined, now = new Date(LOCAL_EIGHT.getTime() - 3 * HOUR)) {
    vi.setSystemTime(now);
    const board = (value: GuildNight | null | undefined) => (value === undefined ? undefined : { next: value, changeAvailableAt: null });
    /** What the server would answer now. */
    const server = { mine: guild(board(next)), ok: true };
    const session = () => {
        const mine = signal<MyGuildResponse | null>(null);
        const guilds = {
            mine,
            loadMine: vi.fn(async () => {
                if (server.ok) mine.set(server.mine);
                return { ok: server.ok };
            }),
            answerNight: vi.fn(async () => 'ok' as const),
        };
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                { provide: GuildRollService, useValue: guilds },
                { provide: PmdAuthService, useValue: { user: signal({ id: ME }), isSignedIn: signedIn } },
                { provide: GAME_CLOCK, useValue: { now: () => new Date() } },
                { provide: TranslationService, useValue: { instant: enInstant } },
            ],
        });
        const nights = TestBed.inject(GuildNightService);
        nights.start();
        TestBed.tick();
        return { nights, guilds, notices: TestBed.inject(ScreenNoticeService) };
    };
    const signedIn = signal(true);
    let current = session();
    const shown = () => current.notices.current()?.text ?? null;
    return {
        signedIn,
        get guilds() { return current.guilds; },
        get nights() { return current.nights; },
        get notices() { return current.notices; },
        shown,
        serve: (value: GuildNight | null) => (server.mine = guild(board(value))),
        fail: () => (server.ok = false),
        /** A new page load on the same device. */
        reload: () => (current = session()),
        /** Enter the square, the last notice long gone: the line shown, or null. */
        enter: async (alive = () => true) => {
            current.notices.dismiss();
            await current.nights.enteredSquare(alive);
            TestBed.tick();
            return shown();
        },
        pass: async (ms: number) => {
            await vi.advanceTimersByTimeAsync(ms);
            TestBed.tick();
        },
    };
}

const today = (time: string) => enInstant('story.guild_roll.night.today', { activity: enInstant('story.guild_roll.night.activity.cafe'), time });
const plain = (value: string | null) => value?.replace(/\s/g, ' ') ?? null;

describe('GuildNightService', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('says on the day of the night what it is and when, once, to a member who said nothing too', async () => {
        const h = setup(night());
        expect(plain(await h.enter())).toBe(today('8:00 PM'));
        expect(await h.enter()).toBeNull();
        h.reload();
        expect(await h.enter()).toBeNull();
        // The next week's night is another one.
        const next = new Date(2027, 0, 1, 20);
        h.serve(night([], next));
        vi.setSystemTime(new Date(2027, 0, 1, 9));
        expect(plain(await h.enter())).toBe(today('8:00 PM'));
    });

    it('says nothing on another day, and nothing when the server sends no night', async () => {
        const h = setup(night([ME]), new Date(2026, 11, 24, 22));
        expect(await h.enter()).toBeNull();
        expect(await setup(null).enter()).toBeNull();
        expect(await setup(undefined).enter()).toBeNull();
    });

    it('asks nothing for a guest, and does not ask again for every step into the square', async () => {
        const h = setup(night());
        await h.enter();
        await h.enter();
        expect(h.guilds.loadMine).toHaveBeenCalledOnce();
        vi.setSystemTime(Date.now() + BALANCE.guildNight.rereadMs);
        await h.enter();
        expect(h.guilds.loadMine).toHaveBeenCalledTimes(2);
        h.signedIn.set(false);
        vi.setSystemTime(Date.now() + BALANCE.guildNight.rereadMs);
        await h.enter();
        expect(h.guilds.loadMine).toHaveBeenCalledTimes(2);
    });

    it('waits for somebody else\'s notice to go, and says nothing in a square already left', async () => {
        const h = setup(night());
        h.notices.show({ text: 'An Egg can hatch', dismissLabel: 'OK' });
        await h.nights.enteredSquare(() => true);
        expect(h.shown()).toBe('An Egg can hatch');
        h.notices.dismiss();
        await h.pass(BALANCE.guildNight.checkMs);
        expect(plain(h.shown())).toBe(today('8:00 PM'));

        const left = setup(night());
        expect(await left.enter(() => false)).toBeNull();
        await left.pass(BALANCE.guildNight.checkMs * 2);
        expect(left.shown()).toBeNull();
    });

    it('tells whoever is coming at the hour, wherever they are, once', async () => {
        const h = setup(night([ME]), new Date(LOCAL_EIGHT.getTime() - 60_000));
        await h.guilds.loadMine();
        TestBed.tick();
        await h.pass(59_000);
        expect(h.shown()).toBeNull();
        await h.pass(1_000);
        expect(h.shown()).toBe(STARTED);
        // Read once more as it started.
        expect(h.guilds.loadMine).toHaveBeenCalledTimes(2);
        expect(await h.enter()).toBeNull();
        h.reload();
        expect(await h.enter()).toBeNull();
    });

    it('says it has not started when it was moved or stopped since it was read', async () => {
        const h = setup(night([ME]), new Date(LOCAL_EIGHT.getTime() - 60_000));
        await h.guilds.loadMine();
        TestBed.tick();
        h.serve(null);
        await h.pass(60_000 + BALANCE.guildNight.checkMs);
        expect(h.shown()).toBeNull();
    });

    it('goes by what it knew when the server cannot be reached at the hour', async () => {
        const h = setup(night([ME]), new Date(LOCAL_EIGHT.getTime() - 60_000));
        await h.guilds.loadMine();
        TestBed.tick();
        h.fail();
        await h.pass(60_000);
        expect(h.shown()).toBe(STARTED);
    });

    it('never announces the start to a member who has not said they are coming', async () => {
        const h = setup(night([12]), new Date(LOCAL_EIGHT.getTime() - 60_000));
        await h.guilds.loadMine();
        TestBed.tick();
        await h.pass(HOUR);
        expect(h.shown()).toBeNull();
    });

    it('says it has started to whoever is coming and enters while it is on, and nothing once it is over', async () => {
        const during = setup(night([ME]), new Date(LOCAL_EIGHT.getTime() + HOUR));
        expect(await during.enter()).toBe(STARTED);
        localStorage.clear();
        const after = setup(night([ME]), new Date(LOCAL_EIGHT.getTime() + GUILD_NIGHT.hours * HOUR));
        expect(await after.enter()).toBeNull();
    });

    it('does not announce the start to somebody who says they are coming while it is on', async () => {
        const h = setup(night(), new Date(LOCAL_EIGHT.getTime() + HOUR));
        await h.guilds.loadMine();
        await h.nights.answer(night(), true);
        expect(h.guilds.answerNight).toHaveBeenCalledWith({ startsAt: LOCAL_EIGHT.toISOString(), coming: true });
        h.serve(night([ME]));
        expect(await h.enter()).toBeNull();
    });

    it('keeps the line for a tab somebody is looking at', async () => {
        const h = setup(night([ME]), new Date(LOCAL_EIGHT.getTime() + HOUR));
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        expect(await h.enter()).toBeNull();
        hidden.mockRestore();
        await h.pass(BALANCE.guildNight.checkMs);
        expect(h.shown()).toBe(STARTED);
    });
});
