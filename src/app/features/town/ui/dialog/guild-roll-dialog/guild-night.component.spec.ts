import { signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { GuildMembership, GuildNightBoard, GuildRole, MyGuildResponse, SetGuildNightRequest } from '@singularity/pmd-contracts';
import { enInstant } from '../../../../../../testing/en-pack';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../../core/services/clock/game-clock';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import type { GuildOutcome } from '../../../services/guild-roll/guild-roll.model';
import { GuildRollService } from '../../../services/guild-roll/guild-roll.service';
import { GuildNightFormComponent } from './guild-night-form.component';
import { GuildNightComponent } from './guild-night.component';

/** Guild night on the Guild's card and its picker, in the real English (doc 102 §4 idea 7). */

const ME = 11;
const NOW = new Date(2026, 11, 23, 12);
const FRIDAY = new Date(2026, 11, 25, 20).toISOString();
const SATURDAY = new Date(2026, 11, 26, 18, 30).toISOString();
const text = (key: string, params?: Record<string, string>) => enInstant(`story.guild_roll.${key}`, params);
const flat = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();

const member = (userId: number, alias: string) =>
    ({ player: { userId, teamName: '', alias, aliasAvatar: 'Eevee', leaderSpecies: 'Pikachu', rankTier: 3 }, role: 'member' as const, joinedAt: '2026-12-01T00:00:00.000Z' });
const membership = (night: GuildNightBoard | undefined, role: GuildRole = 'member'): GuildMembership => ({
    guild: {
        id: 7, name: 'Lamp Bearers', tag: 'LAMP', emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
        memberCount: 2, openToNewPlayers: true, foundedAt: '2026-12-01T00:00:00.000Z',
        members: [member(ME, 'Ada'), member(12, 'Bo')], stats: { membersByBadge: [], confirmedRescues: 0, raidClaims: 0 },
    },
    role, joinedAt: '2026-12-01T00:00:00.000Z', renameAvailableAt: null, applications: [], night,
});
const board = (coming: number[] = [], startsAt = FRIDAY, changeAvailableAt: string | null = null): GuildNightBoard =>
    ({ next: { startsAt, activity: 'fishing', coming }, changeAvailableAt });

async function setup<T>(component: Type<T>, inputs: (mine: MyGuildResponse) => Record<string, unknown>, start: GuildMembership, now = NOW) {
    const mine = signal<MyGuildResponse>({ membership: start, invites: [], applications: [], rejoinAvailableAt: null });
    /** A route's answer: what `mine` holds after it, and how it ended. */
    const reply: { night: GuildNightBoard; outcome: GuildOutcome } = { night: board(), outcome: 'ok' };
    const call = () => {
        mine.update(value => ({ ...value, membership: { ...value.membership!, night: reply.night } }));
        return Promise.resolve(reply.outcome);
    };
    const guilds = {
        mine, loadMine: vi.fn(),
        answerNight: vi.fn((_request: { startsAt: string; coming: boolean }) => call()),
        stopNight: vi.fn(call),
        setNight: vi.fn((_request: SetGuildNightRequest) => call()),
    };
    const confirm = vi.fn(async () => true);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [component],
        providers: [
            { provide: GuildRollService, useValue: guilds },
            { provide: PmdAuthService, useValue: { user: signal({ id: ME }), isSignedIn: signal(true) } },
            { provide: GAME_CLOCK, useValue: { now: () => now } },
            { provide: DialogService, useValue: { confirm } },
            { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
            { provide: TranslationService, useValue: { instant: enInstant } },
        ],
    });
    const fixture = TestBed.createComponent(component);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
        for (let i = 0; i < 3; i++) {
            for (const [name, value] of Object.entries(inputs(mine()))) fixture.componentRef.setInput(name, value);
            fixture.detectChanges();
            await fixture.whenStable();
        }
    };
    await settle();
    const button = (label: string) => [...el.querySelectorAll('button')].find(candidate => flat(candidate.textContent) === label) ?? null;
    return {
        fixture, el, guilds, confirm, reply, settle, button,
        words: () => flat(el.textContent),
        press: async (label: string) => {
            const found = button(label)!;
            found.focus();
            found.click();
            await settle();
        },
    };
}

const card = (night: GuildNightBoard | undefined, role: GuildRole = 'member', now = NOW) =>
    setup(GuildNightComponent, mine => ({ membership: mine.membership }), membership(night, role), now);
const form = (night: GuildNightBoard) => setup(GuildNightFormComponent, mine => ({ board: mine.membership!.night }), membership(night, 'leader'));

afterEach(() => document.body.replaceChildren());

describe('GuildNightComponent', () => {
    it('shows nothing from a server that sends no night, nor to a member of a Guild that has none', async () => {
        expect((await card(undefined, 'leader')).words()).toBe('');
        expect((await card({ next: null, changeAvailableAt: null })).words()).toBe('');
    });

    it('says when, what and who is coming, and nothing of whoever has not answered', async () => {
        const h = await card(board([12]));
        expect(h.words()).toContain('Friday at 8:00 PM');
        expect(h.words()).toContain(text('night.activity.fishing'));
        expect(h.words()).toContain(text('night.coming', { names: 'Bo' }));
        expect(h.el.querySelectorAll('app-guild-face')).toHaveLength(1);
        expect(h.words()).not.toContain('Ada');
        expect(h.button(text('night.pick'))).toBeNull();
        expect(h.button(text('night.stop'))).toBeNull();
        expect((await card(board())).words()).not.toContain('Coming');
    });

    it("takes I'll come and takes it back, on the same button", async () => {
        const h = await card(board());
        const button = h.button(text('night.come'))!;
        h.reply.night = board([ME]);
        await h.press(text('night.come'));
        expect(h.guilds.answerNight).toHaveBeenLastCalledWith({ startsAt: FRIDAY, coming: true });
        expect(h.words()).toContain(text('night.coming', { names: 'Ada' }));
        expect(h.button(text('night.not-come'))).toBe(button);
        expect(document.activeElement).toBe(button);
        h.reply.night = board();
        await h.press(text('night.not-come'));
        expect(h.guilds.answerNight).toHaveBeenLastCalledWith({ startsAt: FRIDAY, coming: false });
    });

    it('shows the new evening when it has changed, or that there is none any more', async () => {
        const h = await card(board());
        h.reply.outcome = 'night-changed';
        h.reply.night = board([], SATURDAY);
        await h.press(text('night.come'));
        expect(h.words()).toContain('Saturday at 6:30 PM');
        expect(flat(h.el.querySelector('[role=status]')!.textContent)).toBe(text('outcome.night-changed'));

        h.reply.night = { next: null, changeAvailableAt: null };
        await h.press(text('night.come'));
        expect(h.words()).toContain(text('night.stopped'));
        expect(document.activeElement).toBe(h.el.querySelector('[role=status]'));
    });

    it('says while it is on that it has started', async () => {
        const h = await card(board([ME]), 'member', new Date(Date.parse(FRIDAY) + 3_600_000));
        expect(h.words()).toContain(text('night.started'));
    });

    it('offers the leader and an officer Pick and Stop, and asks before stopping', async () => {
        for (const role of ['leader', 'officer'] as const) {
            expect((await card({ next: null, changeAvailableAt: null }, role)).button(text('night.stop'))).toBeNull();
            const h = await card(board(), role);
            const picked = vi.fn();
            h.fixture.componentInstance.picked.subscribe(picked);
            await h.press(text('night.pick'));
            expect(picked).toHaveBeenCalledOnce();
            h.confirm.mockResolvedValueOnce(false);
            await h.press(text('night.stop'));
            expect(h.guilds.stopNight).not.toHaveBeenCalled();
            h.reply.night = { next: null, changeAvailableAt: new Date(2026, 11, 24, 12).toISOString() };
            await h.press(text('night.stop'));
            expect(h.guilds.stopNight).toHaveBeenCalledOnce();
            expect(flat(h.el.querySelector('[role=status]')!.textContent)).toBe(text('night.stopped'));
            expect(document.activeElement).toBe(h.button(text('night.pick')));
        }
    });

    it('keeps Pick and Stop in reach with the reason until the day has passed', async () => {
        const h = await card(board([], FRIDAY, new Date(2026, 11, 24, 9, 15).toISOString()), 'leader');
        const reason = flat(h.el.querySelector('.wait')!.textContent);
        expect(reason).toBe(text('night.wait', { when: text('night.wait-tomorrow', { time: '9:15 AM' }) }));
        const picked = vi.fn();
        h.fixture.componentInstance.picked.subscribe(picked);
        for (const label of [text('night.pick'), text('night.stop')]) {
            const button = h.button(label)!;
            expect(button.getAttribute('aria-disabled')).toBe('true');
            expect(button.getAttribute('aria-describedby')).toBe(h.el.querySelector('.wait')!.id);
            await h.press(label);
        }
        expect(picked).not.toHaveBeenCalled();
        expect(h.confirm).not.toHaveBeenCalled();
        const passed = await card(board([], FRIDAY, new Date(2026, 11, 23, 11).toISOString()), 'leader');
        expect(passed.button(text('night.pick'))!.hasAttribute('aria-disabled')).toBe(false);
        expect(passed.el.querySelector('.wait')).toBeNull();
    });
});

describe('GuildNightFormComponent', () => {
    const check = (el: HTMLElement, value: string) => {
        const radio = [...el.querySelectorAll<HTMLInputElement>('input[type=radio]')].find(input => input.value === value)!;
        radio.checked = true;
        radio.dispatchEvent(new Event('change'));
    };

    it("starts on Friday at eight, and sends the next such evening in the player's own time", async () => {
        const h = await form({ next: null, changeAvailableAt: null });
        expect(h.words()).toContain(text('night.line', { day: 'Friday', time: '8:00 PM' }));
        const done = vi.fn();
        h.fixture.componentInstance.done.subscribe(done);
        check(h.el, '6');
        const time = h.el.querySelector('select')!;
        time.value = String(18 * 60 + 30);
        time.dispatchEvent(new Event('change'));
        check(h.el, 'colosseum');
        await h.settle();
        expect(h.words()).toContain(text('night.line', { day: 'Saturday', time: '6:30 PM' }));
        await h.press(text('night.pick'));
        expect(h.guilds.setNight).toHaveBeenCalledWith({ startsAt: SATURDAY, activity: 'colosseum' });
        expect(done).toHaveBeenCalledOnce();
    });

    it('keeps the evening the Guild has when only the activity changes, so nobody has to answer again', async () => {
        const h = await form(board([12], SATURDAY));
        expect(h.el.querySelector<HTMLInputElement>('input[value="6"]')!.checked).toBe(true);
        expect(h.el.querySelector('select')!.value).toBe(String(18 * 60 + 30));
        check(h.el, 'raid');
        await h.press(text('night.pick'));
        expect(h.guilds.setNight).toHaveBeenCalledWith({ startsAt: SATURDAY, activity: 'raid' });
    });

    it('says a refusal beside the button, and when the night can change again', async () => {
        const h = await form(board());
        const done = vi.fn();
        h.fixture.componentInstance.done.subscribe(done);
        h.reply.outcome = 'night-out-of-range';
        await h.press(text('night.pick'));
        expect(flat(h.el.querySelector('[role=alert]')!.textContent)).toContain(text('outcome.night-out-of-range'));
        h.reply.outcome = 'night-change-wait';
        h.reply.night = board([], FRIDAY, new Date(2026, 11, 23, 21).toISOString());
        await h.press(text('night.pick'));
        expect(flat(h.el.querySelector('[role=alert]')!.textContent)).toContain(text('night.wait', { when: text('night.wait-today', { time: '9:00 PM' }) }));
        expect(done).not.toHaveBeenCalled();
    });
});
