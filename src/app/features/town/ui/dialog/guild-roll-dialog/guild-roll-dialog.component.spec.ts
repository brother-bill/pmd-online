import { Subject } from 'rxjs';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { Friend, GuildCard, GuildRequest, GuildRollPage, GuildSummary, MyGuildResponse } from '@singularity/pmd-contracts';
import { AuthFlowHostService } from '../../../../../core/services/auth/auth-flow-host.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import type { InputDevice } from '../../../../../core/services/input/input-device.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { RANK_TIERS } from '../../../../../shared/config/rank.config';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { FriendsService } from '../../../../multiplayer/services/friends.service';
import { GuildMessagesService } from '../../../../multiplayer/services/guild-messages.service';
import { RaidScheduleService } from '../../../../dungeon/services/raid-schedule.service';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { GuildHomesService, type GuildHomesView } from '../../../services/guild-roll/guild-homes.service';
import { GuildNewsService } from '../../../services/guild-roll/guild-news.service';
import { GuildNightCollectService } from '../../../services/guild-roll/guild-night-collect.service';
import { GuildRollService, type GuildRead } from '../../../services/guild-roll/guild-roll.service';
import type { GuildOutcome } from '../../../services/guild-roll/guild-roll.model';
import { GuildRollDialogComponent, GUILD_FOUND_CHARTER_BEAT } from './guild-roll-dialog.component';
import { enText } from '../../../../../../testing/en-pack';
import { FakeGuildMessages } from '../../../../../../testing/fake-guild-messages';
import { fakeInputDevice } from '../../../../../../testing/input-device-drive';

/**
 * The Guild Roll's dialog (doc 87 §6), rendered against the REAL en.json
 * over a stand-in `GuildRollService`: a guest's sign-in line, the roll a
 * page at a time, founding behind the Charter and Silver rank, a guild's
 * card with what the caller's role may do, Report, and B going back.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
    getCurrentLang: () => 'en',
};

const text = (key: string, params: Record<string, string | number> = {}) => transStub.instant(key, params);

function summary(id: number, name: string, tag: string, open = false): GuildSummary {
    return {
        id,
        name,
        tag,
        emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
        memberCount: 2,
        openToNewPlayers: open,
        foundedAt: '2026-11-03T00:00:00.000Z',
    };
}

function player(userId: number, alias: string) {
    return { userId, teamName: `Team ${alias}`, alias, aliasAvatar: '0025', leaderSpecies: 'Pikachu', rankTier: 3 };
}

function guildCard(base: GuildSummary): GuildCard {
    return {
        ...base,
        members: [
            { player: player(11, 'Ada'), role: 'leader', joinedAt: '2026-11-03T00:00:00.000Z' },
            { player: player(12, 'Bo'), role: 'officer', joinedAt: '2026-11-04T00:00:00.000Z' },
            { player: player(13, 'Cy'), role: 'member', joinedAt: '2026-11-05T00:00:00.000Z' },
        ],
        stats: { membersByBadge: [{ badge: 'sos-rescuer', count: 2 }, { badge: 'from-the-future', count: 1 }], confirmedRescues: 4, raidClaims: 2 },
    };
}

const LAMPS = summary(7, 'Lamp Bearers', 'LAMP', true);
const EMBERS = summary(8, 'Ember Watch', 'EMB');
const NONE: MyGuildResponse = { membership: null, invites: [], applications: [], rejoinAvailableAt: null };

interface Options {
    /** The time on the server's clock. */
    now?: string;
    signedIn?: boolean;
    me?: number;
    mine?: MyGuildResponse;
    charter?: boolean;
    rankTier?: number;
    pages?: Record<string, GuildRollPage>;
    friends?: Friend[];
    confirm?: boolean;
    device?: InputDevice;
    /** The guild the dialog opens on, as the hall's banner asks. */
    guildId?: number;
    homes?: GuildHomesView | null;
    /** What each guild's card says about joining without asking; absent, as from an older api-time. */
    joinWithoutAsking?: boolean;
}

interface Claim {
    element: HTMLElement;
    cancel: () => void;
}

async function render(opts: Options = {}) {
    const signedIn = signal(opts.signedIn ?? true);
    const mine = signal<MyGuildResponse | null>(null);
    const standing = opts.mine ?? NONE;
    const pages = opts.pages ?? { first: { items: [LAMPS, EMBERS], nextCursor: 'c2', hasMore: true }, c2: { items: [summary(9, 'Last Light', 'LL')], nextCursor: null, hasMore: false } };
    const cards = new Map<number, GuildCard>([LAMPS, EMBERS, summary(9, 'Last Light', 'LL')].map(guild => [
        guild.id,
        { ...guildCard(guild), ...(opts.joinWithoutAsking === undefined ? {} : { joinWithoutAsking: opts.joinWithoutAsking }) },
    ]));
    const write = () => vi.fn(async (): Promise<GuildOutcome> => 'ok');
    const guilds = {
        mine,
        myGuild: computed(() => mine()?.membership?.guild ?? null),
        signedIn: () => signedIn(),
        loadMine: vi.fn(async (): Promise<GuildRead<MyGuildResponse>> => {
            mine.set(standing);
            return { ok: true, data: standing };
        }),
        loadRoll: vi.fn(async (cursor: string | null): Promise<GuildRead<GuildRollPage>> => ({ ok: true, data: pages[cursor ?? 'first']! })),
        loadGuild: vi.fn(async (id: number): Promise<GuildRead<GuildCard>> => {
            const found = cards.get(id);
            return found ? { ok: true, data: found } : { ok: false, outcome: 'guild-gone' };
        }),
        found: write(),
        apply: write(),
        invite: write(),
        accept: write(),
        decline: write(),
        leave: write(),
        remove: write(),
        promote: write(),
        demote: write(),
        rename: write(),
        updateSettings: write(),
        report: vi.fn(async () => 'sent' as const),
    };
    const messages = new FakeGuildMessages();
    const homes = { view: signal<GuildHomesView | null>(opts.homes ?? null), load: vi.fn(async () => undefined), visit: vi.fn(async () => undefined) };
    const seen = vi.fn(async () => undefined);
    const close = vi.fn();
    const claims: Claim[] = [];
    const walkFocus = vi.fn();
    const confirm = vi.fn(async () => opts.confirm ?? true);
    const openSignIn = vi.fn(async () => undefined);
    const friends = { friends: signal<Friend[] | null>(opts.friends ?? []), refresh: vi.fn(async () => undefined) };
    const hasBeat = vi.fn(async (beat: string) => beat === GUILD_FOUND_CHARTER_BEAT && (opts.charter ?? true));
    const tier = RANK_TIERS.find(row => row.tier === (opts.rankTier ?? 3))!;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [GuildRollDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close, disableClose: false } },
            { provide: DIALOG_DATA, useValue: { guildId: opts.guildId } },
            { provide: GuildHomesService, useValue: homes },
            { provide: RaidScheduleService, useValue: { current: signal(null), resolve: async () => null } },
            { provide: GuildNewsService, useValue: { seen } },
            { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
            { provide: TranslationService, useValue: transStub },
            { provide: GuildRollService, useValue: guilds },
            { provide: GuildNightCollectService, useValue: { collect: async () => 0 } },
            { provide: PmdAuthService, useValue: { isSignedIn: signedIn, user: signal({ id: opts.me ?? 13 }) } },
            { provide: AuthFlowHostService, useValue: { openSignIn } },
            { provide: FriendsService, useValue: friends },
            { provide: GuildMessagesService, useValue: messages },
            { provide: ServerClock, useValue: { now: () => new Date(opts.now ?? '2026-12-24T12:30:00Z') } },
            { provide: PortraitLoaderService, useValue: { getManifest: async () => null } },
            { provide: SaveService, useValue: { getProfile: async () => ({ rankPoints: tier.rpNeeded }) } },
            { provide: StoryStateService, useValue: { hasBeat } },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            { provide: InputDeviceService, useValue: { ...fakeInputDevice(signal<InputDevice>(opts.device ?? 'keyboard')), binding: () => '', spokenBinding: () => '' } },
            {
                provide: DialogService,
                useValue: {
                    confirm,
                    walkFocus,
                    drivesInput: () => false,
                    inputPane: () => null,
                    claimInput: (claim: Claim) => {
                        claims.push(claim);
                        return () => claims.splice(claims.indexOf(claim), 1);
                    },
                },
            },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject(), analog: () => new Subject() },
            },
        ],
    });
    const fixture = TestBed.createComponent(GuildRollDialogComponent);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
        for (let i = 0; i < 4; i++) {
            fixture.detectChanges();
            await fixture.whenStable();
        }
        fixture.detectChanges();
    };
    await settle();
    const buttons = () => [...el.querySelectorAll<HTMLButtonElement>('button')];
    const button = (label: string) => {
        const found = buttons().find(candidate => candidate.textContent!.trim() === label);
        if (!found) throw new Error(`no button "${label}" in: ${buttons().map(b => b.textContent!.trim()).join(' | ')}`);
        return found;
    };
    const press = async (label: string) => {
        button(label).click();
        await settle();
    };
    const notice = () => el.querySelector('.notice')!.textContent!.trim();
    return { fixture, el, guilds, homes, messages, seen, close, claims, confirm, walkFocus, openSignIn, friends, signedIn, settle, buttons, button, press, notice };
}

/** The button on a member's row that opens its actions; null when their row has none. */
function menuButton(el: HTMLElement, alias: string): HTMLButtonElement | null {
    const row = [...el.querySelectorAll('.member')].find(member => member.querySelector('.member-name')!.textContent!.trim() === alias)!;
    return row.querySelector<HTMLButtonElement>('button');
}

/** The open menu's items, wherever its overlay put them. */
const menuItems = () => [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];

/** Open a member's menu and read what it offers. */
async function actions(el: HTMLElement, settle: () => Promise<void>, alias: string): Promise<string[]> {
    const button = menuButton(el, alias)!;
    expect(button.getAttribute('aria-label')).toBe(text('story.guild_roll.card.actions', { player: alias }));
    button.click();
    await settle();
    return menuItems().map(item => item.textContent!.trim());
}

describe('GuildRollDialogComponent (doc 87 §6)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('tells a guest what the roll is and offers Sign in, asking api-time nothing', async () => {
        const { el, guilds, press, openSignIn } = await render({ signedIn: false });
        expect(el.querySelector('h2.title')!.textContent!.trim()).toBe(text('story.guild_roll.title'));
        expect(el.textContent).toContain(text('story.guild_roll.intro'));
        expect(el.textContent).toContain(text('story.guild_roll.sign-in'));
        expect(guilds.loadRoll).not.toHaveBeenCalled();
        expect(guilds.loadMine).not.toHaveBeenCalled();
        await press(text('story.guild_roll.sign-in-button'));
        expect(openSignIn).toHaveBeenCalledTimes(1);
    });

    it('reads the roll once the guest signs in over it', async () => {
        const { signedIn, guilds, settle } = await render({ signedIn: false });
        signedIn.set(true);
        await settle();
        expect(guilds.loadMine).toHaveBeenCalledTimes(1);
        expect(guilds.loadRoll).toHaveBeenCalledWith(null);
    });

    it('lists a page of the roll, marks the guilds open to new players, and pages with the cursor', async () => {
        const { el, guilds, settle } = await render();
        const rows = () => [...el.querySelectorAll<HTMLButtonElement>('.roll-row')];
        expect(rows().map(row => row.querySelector('.roll-name')!.textContent!.trim())).toEqual(['Lamp Bearers [LAMP]', 'Ember Watch [EMB]']);
        expect(rows()[0]!.textContent).toContain(text('story.guild_roll.open-to-new'));
        expect(rows()[1]!.textContent).not.toContain(text('story.guild_roll.open-to-new'));
        expect(rows()[0]!.textContent).toContain(text('story.guild_roll.members', { count: 2, max: 30 }));
        // The shared page rail, in the footer: icons whose names are the words.
        const rail = el.querySelector<HTMLElement>('.frame-foot app-pmd-cursor-rail')!;
        const [prev, next] = rail.querySelectorAll<HTMLButtonElement>('button');
        expect([prev!, next!].map(arrow => arrow.getAttribute('aria-label'))).toEqual([text('list_nav.prev_page'), text('list_nav.next_page')]);
        expect(prev!.disabled).toBe(true);
        expect(rail.querySelector('.counter')!.textContent!.trim()).toBe(text('list_nav.page_open', { page: 1 }));

        next!.focus();
        next!.click();
        await settle();
        expect(guilds.loadRoll).toHaveBeenLastCalledWith('c2');
        expect(rows().map(row => row.querySelector('.roll-name')!.textContent!.trim())).toEqual(['Last Light [LL]']);
        expect(rail.querySelector('.counter')!.textContent!.trim()).toBe(text('list_nav.page', { page: 2, pages: 2 }));
        // The last page takes Next away, and its focus goes to Previous.
        expect(next!.disabled).toBe(true);
        expect(document.activeElement).toBe(prev);

        prev!.click();
        await settle();
        expect(guilds.loadRoll).toHaveBeenLastCalledWith(null);
        expect(rows()).toHaveLength(2);
    });

    it('says the roll is empty when nobody has founded a guild', async () => {
        const { el } = await render({ pages: { first: { items: [], nextCursor: null, hasMore: false } } });
        expect(el.textContent).toContain(text('story.guild_roll.roll.empty'));
    });

    it('offers founding only after the Charter and at Silver rank, and says which is missing', async () => {
        const noCharter = await render({ charter: false });
        expect(noCharter.el.textContent).toContain(text('story.guild_roll.found.blocked.charter'));
        expect(noCharter.buttons().some(b => b.textContent!.trim() === text('story.guild_roll.found.open-form'))).toBe(false);

        const bronze = await render({ rankTier: 2 });
        expect(bronze.el.textContent).toContain(text('story.guild_roll.found.blocked.rank'));
        expect(bronze.buttons().some(b => b.textContent!.trim() === text('story.guild_roll.found.open-form'))).toBe(false);

        const ready = await render();
        expect(ready.button(text('story.guild_roll.found.open-form'))).toBeTruthy();
    });

    it('founds a guild from the form, then shows its card', async () => {
        const founded = guildCard(summary(42, 'Lamp Bearers', 'LAMP'));
        const { el, guilds, press, settle } = await render();
        guilds.found.mockImplementation(async () => {
            guilds.mine.set({ ...NONE, membership: { guild: founded, role: 'leader', joinedAt: founded.foundedAt, renameAvailableAt: null, applications: [] } });
            return 'ok';
        });
        guilds.loadGuild.mockImplementation(async () => ({ ok: true, data: founded }));
        await press(text('story.guild_roll.found.open-form'));
        expect(el.querySelector('.view-title')!.textContent!.trim()).toBe(text('story.guild_roll.found.heading'));

        const type = async (selector: string, value: string) => {
            const field = el.querySelector<HTMLInputElement>(selector)!;
            field.value = value;
            field.dispatchEvent(new Event('input'));
            await settle();
        };
        const fields = el.querySelectorAll<HTMLInputElement>('input.field');
        await type(`#${fields[0]!.id}`, '  Lamp Bearers ');
        await type(`#${fields[1]!.id}`, 'LAMP');
        const flame = [...el.querySelectorAll<HTMLInputElement>('input[type=radio]')].find(radio => radio.value === 'flame')!;
        flame.click();
        await settle();
        await press(text('story.guild_roll.found.submit'));

        expect(guilds.found).toHaveBeenCalledWith({
            name: 'Lamp Bearers',
            tag: 'LAMP',
            emblem: { shape: 'shield', symbol: 'flame', primary: 'navy', secondary: 'gold' },
            openToNewPlayers: true,
        });
        expect(guilds.loadGuild).toHaveBeenLastCalledWith(42);
        expect(el.querySelector('.view-title')!.textContent!.trim()).toBe('Lamp Bearers [LAMP]');
    });

    it("carries the Lampkeepers' mark in the heading, named as the guild", async () => {
        const { el } = await render();
        const mark = el.querySelector('h2.title app-guild-emblem svg')!;
        expect(mark.getAttribute('role')).toBe('img');
        expect(mark.getAttribute('aria-label')).toBe(text('story.guild_roll.lampkeepers-emblem'));
    });

    it('says in words when the two colors are close, and still founds with them', async () => {
        const { el, press, settle } = await render();
        await press(text('story.guild_roll.found.open-form'));
        const line = () => el.querySelector('.low-pair')!.textContent!.trim();
        // The default, gold on navy, is well apart.
        expect(line()).toBe('');
        const amber = [...el.querySelectorAll<HTMLInputElement>('input[type=radio]')].find(radio => radio.name.endsWith('secondary') && radio.value === 'amber')!;
        amber.click();
        await settle();
        expect(line()).toBe('');
        const primaryGold = [...el.querySelectorAll<HTMLInputElement>('input[type=radio]')].find(radio => radio.name.endsWith('primary') && radio.value === 'gold')!;
        primaryGold.click();
        await settle();
        expect(line()).toBe(text('story.guild_roll.found.low-pair'));
        // Never a refusal: Found stays a working button.
        expect(el.querySelector<HTMLButtonElement>('button.submit')!.disabled).toBe(false);
    });

    it('a refused name is said under its field and nothing is sent', async () => {
        const { el, guilds, press, settle } = await render();
        await press(text('story.guild_roll.found.open-form'));
        const name = el.querySelectorAll<HTMLInputElement>('input.field')[0]!;
        name.value = 'ab';
        name.dispatchEvent(new Event('input'));
        await settle();
        await press(text('story.guild_roll.found.submit'));
        expect(guilds.found).not.toHaveBeenCalled();
        expect(name.getAttribute('aria-invalid')).toBe('true');
        expect(el.textContent).toContain(text('story.guild_roll.found.refusal.name-short', { min: 3 }));
    });

    /**
     * In-game report (2026.12.19, item 2): "every time I press Found Guild on
     * the bottom right it changes for a split second and goes back". api-time
     * refused, and its words went only to the notice at the top of a long
     * form, out of sight of the button the player had just pressed.
     */
    describe("api-time's refusal of a found", () => {
        async function submitFilled(outcome: GuildOutcome) {
            const view = await render();
            view.guilds.found.mockImplementation(async () => outcome);
            await view.press(text('story.guild_roll.found.open-form'));
            const fields = view.el.querySelectorAll<HTMLInputElement>('input.field');
            for (const [field, value] of [[fields[0]!, 'Lamp Bearers'], [fields[1]!, 'LAMP']] as const) {
                field.value = value;
                field.dispatchEvent(new Event('input'));
            }
            await view.settle();
            await view.press(text('story.guild_roll.found.submit'));
            return { ...view, name: fields[0]!, tag: fields[1]! };
        }

        it('is said in words beside Found, inside the form, and once', async () => {
            const { el, guilds, notice } = await submitFilled('account-too-young');
            expect(guilds.found).toHaveBeenCalledTimes(1);
            const why = text('story.guild_roll.outcome.account-too-young');
            const line = el.querySelector('app-guild-form .form-refusal');
            expect(line?.textContent?.trim()).toBe(`✖ ${why}`);
            expect(line?.getAttribute('role')).toBe('alert');
            // Right above the button that was pressed, not at the top of the dialog.
            expect(line?.nextElementSibling?.classList.contains('actions')).toBe(true);
            // Said once: not repeated in the dialog's top notice.
            expect(notice()).toBe('');
            // The form stays, ready to try again.
            expect(el.querySelector<HTMLButtonElement>('button.submit')!.textContent!.trim()).toBe(text('story.guild_roll.found.submit'));
        });

        it('a taken name is said under the name field, which takes focus, and goes when the name changes', async () => {
            const { el, name, settle, press } = await submitFilled('name-taken');
            const nameError = el.querySelector(`#${name.getAttribute('aria-describedby')!.split(' ')[1]!}`)!;
            expect(nameError.textContent).toContain(text('story.guild_roll.outcome.name-taken'));
            expect(name.getAttribute('aria-invalid')).toBe('true');
            expect(document.activeElement === name || !document.body.contains(name)).toBe(true);
            expect(el.querySelector('.form-refusal')?.textContent?.trim() ?? '').toBe('');

            // The refusal moved focus once; it does not shut the on-screen keys opened after it.
            await press(text('story.guild_roll.found.keyboard-name'));
            expect(el.querySelector('app-guild-form .keys')).not.toBeNull();
            await press(text('story.guild_roll.found.hide-keyboard'));

            name.value = 'Lamp Bearers Two';
            name.dispatchEvent(new Event('input'));
            await settle();
            expect(nameError.textContent!.trim()).toBe('');
            expect(name.getAttribute('aria-invalid')).toBeNull();
        });

        it('a refused tag is said under the tag field', async () => {
            const { el, tag } = await submitFilled('tag-not-allowed');
            const tagError = el.querySelector(`#${tag.getAttribute('aria-describedby')!.split(' ')[1]!}`)!;
            expect(tagError.textContent).toContain(text('story.guild_roll.outcome.tag-not-allowed'));
            expect(tag.getAttribute('aria-invalid')).toBe('true');
        });
    });

    it('opens a guild\'s card with its server facts and roster, and a player in no guild may ask to join', async () => {
        const { el, guilds, press, notice, settle } = await render();
        el.querySelector<HTMLButtonElement>('.roll-row')!.click();
        await settle();
        expect(guilds.loadGuild).toHaveBeenCalledWith(7);
        expect(el.querySelector('.view-title')!.textContent!.trim()).toBe('Lamp Bearers [LAMP]');
        expect(el.querySelector('.card-head svg')!.getAttribute('aria-label')).toBe(
            text('story.guild_roll.emblem.label', { shape: 'Shield', primary: 'Navy', symbol: 'Beacon', secondary: 'Gold' }),
        );
        expect(el.textContent).toContain(text('story.guild_roll.card.rescues'));
        // The count's label says what it counts (Discord 2026-12-18): every paid board SOS, codes left out.
        expect(el.querySelector('.rescues-note')!.textContent!.trim()).toBe(text('story.guild_roll.card.rescues-note'));
        expect(el.textContent).toContain(text('story.player-card.badges.sos-rescuer.name'));
        // A badge this build does not know is left out, never shown raw.
        expect(el.textContent).not.toContain('from-the-future');
        expect([...el.querySelectorAll('.member-name')].map(node => node.textContent!.trim())).toEqual(['Ada', 'Bo', 'Cy']);
        // Not their guild: no member actions, no Leave.
        expect(el.querySelector('.member-menu, .leave')).toBeNull();

        await press(text('story.guild_roll.card.apply'));
        expect(guilds.apply).toHaveBeenCalledWith(7);
        expect(notice()).toBe(text('story.guild_roll.card.applied-now', { guild: 'Lamp Bearers [LAMP]' }));
    });

    describe('a guild anyone may join without asking (doc 87 §6.5)', () => {
        const waiting: MyGuildResponse = {
            ...NONE,
            applications: [{ id: 41, kind: 'application', guild: LAMPS, player: player(13, 'Cy'), createdAt: '2026-12-20T00:00:00.000Z' }],
        };
        const joined: MyGuildResponse = {
            ...NONE,
            membership: { guild: guildCard(LAMPS), role: 'member', joinedAt: '2026-12-25T00:00:00.000Z', renameAvailableAt: null, applications: [] },
        };
        const says = (el: HTMLElement) => el.querySelector('.join-freely')?.textContent!.trim();
        const label = (el: HTMLElement) => el.querySelector('.apply')?.textContent!.trim();

        it('says so on its card and offers Join; any other guild offers Ask to join', async () => {
            const open = await render({ guildId: 7, joinWithoutAsking: true });
            expect(says(open.el)).toBe(text('story.guild_roll.card.join-freely'));
            expect(label(open.el)).toBe(text('story.guild_roll.card.join'));
            for (const joinWithoutAsking of [false, undefined]) {
                const asks = await render({ guildId: 7, joinWithoutAsking });
                expect(says(asks.el)).toBeUndefined();
                expect(label(asks.el)).toBe(text('story.guild_roll.card.apply'));
            }
        });

        it('says the player joined when they are a member after it', async () => {
            const { el, guilds, press, notice } = await render({ guildId: 7, joinWithoutAsking: true });
            guilds.apply.mockImplementation(async () => {
                guilds.mine.set(joined);
                return 'ok';
            });
            await press(text('story.guild_roll.card.join'));
            expect(guilds.apply).toHaveBeenCalledWith(7);
            expect(notice()).toBe(text('story.guild_roll.invites.joined', { guild: 'Lamp Bearers [LAMP]' }));
            // Their own guild's card now: Leave, and neither Join nor the line about joining.
            expect(el.querySelector('.leave')).not.toBeNull();
            expect(el.querySelector('.apply, .join-freely')).toBeNull();
        });

        it('says the player asked when a person still has to answer, and keeps Join beside the waiting line', async () => {
            const { el, guilds, press, notice } = await render({ guildId: 7, joinWithoutAsking: true });
            guilds.apply.mockImplementation(async () => {
                guilds.mine.set(waiting);
                return 'ok';
            });
            await press(text('story.guild_roll.card.join'));
            expect(notice()).toBe(text('story.guild_roll.card.applied-now', { guild: 'Lamp Bearers [LAMP]' }));
            expect(el.querySelector('.applied')!.textContent!.trim()).toBe(text('story.guild_roll.card.applied'));
            expect(label(el)).toBe(text('story.guild_roll.card.join'));
        });

        it('gives a player already waiting the button only when the guild lets anyone in', async () => {
            const open = await render({ guildId: 7, joinWithoutAsking: true, mine: waiting });
            expect(open.el.querySelector('.applied')).not.toBeNull();
            expect(label(open.el)).toBe(text('story.guild_roll.card.join'));
            const asks = await render({ guildId: 7, joinWithoutAsking: false, mine: waiting });
            expect(asks.el.querySelector('.applied')).not.toBeNull();
            expect(asks.el.querySelector('.apply')).toBeNull();
        });

        it('says a full guild is full, and claims neither', async () => {
            const { el, guilds, press, notice } = await render({ guildId: 7, joinWithoutAsking: true });
            guilds.apply.mockResolvedValueOnce('guild-full');
            await press(text('story.guild_roll.card.join'));
            expect(notice()).toBe(text('story.guild_roll.outcome.guild-full'));
            expect(el.querySelector('.leave, .applied')).toBeNull();
        });

        it('leaves the tiles of the roll as they are', async () => {
            const pages = { first: { items: [{ ...LAMPS, joinWithoutAsking: true }], nextCursor: null, hasMore: false } };
            const { el } = await render({ pages, joinWithoutAsking: true });
            expect(el.querySelector('.roll-row')!.textContent).not.toContain(text('story.guild_roll.card.join-freely'));
        });
    });

    it('reports a guild after asking, and says it was sent', async () => {
        const { el, guilds, press, confirm, notice, settle } = await render();
        el.querySelector<HTMLButtonElement>('.roll-row')!.click();
        await settle();
        await press(text('story.guild_roll.report.open'));
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: text('story.guild_roll.report.title', { guild: 'Lamp Bearers [LAMP]' }), defaultTo: 'cancel' }));
        expect(guilds.report).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }));
        expect(notice()).toBe(text('story.guild_roll.report.outcome.sent', { guild: 'Lamp Bearers [LAMP]' }));
    });

    it('a Report the player backs out of sends nothing', async () => {
        const { el, guilds, press, settle } = await render({ confirm: false });
        el.querySelector<HTMLButtonElement>('.roll-row')!.click();
        await settle();
        await press(text('story.guild_roll.report.open'));
        expect(guilds.report).not.toHaveBeenCalled();
    });

    describe('in the caller\'s own guild', () => {
        const application: GuildRequest = {
            id: 31,
            kind: 'application',
            guild: LAMPS,
            player: player(21, 'Dee'),
            createdAt: '2026-12-10T00:00:00.000Z',
        };
        const asLeader: MyGuildResponse = {
            ...NONE,
            membership: { guild: guildCard(LAMPS), role: 'leader', joinedAt: LAMPS.foundedAt, renameAvailableAt: null, applications: [application] },
        };

        it('lets the leader promote, demote and remove the others, never themselves', async () => {
            const { el, press, settle } = await render({ me: 11, mine: asLeader });
            await press(text('story.guild_roll.open-yours'));
            expect(menuButton(el, 'Ada')).toBeNull();
            expect(await actions(el, settle, 'Bo')).toEqual([text('story.guild_roll.card.make-leader'), text('story.guild_roll.card.make-member'), text('story.guild_roll.card.remove')]);
            expect(await actions(el, settle, 'Cy')).toEqual([text('story.guild_roll.card.make-officer'), text('story.guild_roll.card.remove')]);
        });

        it('sends each action for the member whose menu it was, and closes the menu', async () => {
            const { el, guilds, press, settle } = await render({ me: 11, mine: asLeader });
            await press(text('story.guild_roll.open-yours'));
            await actions(el, settle, 'Cy');
            expect(menuButton(el, 'Cy')!.getAttribute('aria-expanded')).toBe('true');
            menuItems()[1]!.click();
            await settle();
            expect(guilds.remove).toHaveBeenCalledWith(13);
            expect(menuItems()).toEqual([]);
            await actions(el, settle, 'Bo');
            menuItems()[1]!.click();
            await settle();
            expect(guilds.demote).toHaveBeenCalledWith(12);
        });

        /** Each row's words about when its member was last online, on the card opened from the roll. */
        async function seenIn(mine: MyGuildResponse, now?: string) {
            const { el, press } = await render({ me: 11, mine, now });
            await press(text('story.guild_roll.open-yours'));
            return [...el.querySelectorAll('.member')].map(row => row.querySelector('.member-seen')?.textContent!.trim() ?? null);
        }

        it('says beside each team name when the member was last online', async () => {
            const [ada, bo, cy] = guildCard(LAMPS).members;
            const members = [{ ...ada!, lastOnlineAt: '2026-12-24T11:00:00.000Z' }, { ...bo!, lastOnlineAt: '2026-12-24T09:00:00.000Z' }, cy!];
            const mine = { ...asLeader, membership: { ...asLeader.membership!, guild: { ...guildCard(LAMPS), members } } };
            expect(await seenIn(mine)).toEqual(['Online recently', 'Last online 3 hours ago', 'Last online a while ago']);
            expect((await seenIn(mine, '2027-03-04T12:30:00Z'))[2]).toBe('Last online over 90 days ago');
        });

        it('says nothing about it when api-time sends no member\'s time', async () => {
            expect(await seenIn(asLeader)).toEqual([null, null, null]);
        });

        it('lets an officer remove members only', async () => {
            const asOfficer: MyGuildResponse = { ...asLeader, membership: { ...asLeader.membership!, role: 'officer' } };
            const { el, press, settle } = await render({ me: 12, mine: asOfficer });
            await press(text('story.guild_roll.open-yours'));
            expect(['Ada', 'Bo'].map(alias => menuButton(el, alias))).toEqual([null, null]);
            expect(await actions(el, settle, 'Cy')).toEqual([text('story.guild_roll.card.remove')]);
        });

        it('says one thing about each member: where they are, that they played this week, or when they were last online', async () => {
            const lastOnlineAt = '2026-12-24T09:00:00.000Z';
            const [ada, bo, cy] = guildCard(LAMPS).members;
            const members = [{ ...ada!, lastOnlineAt }, { ...bo!, lastOnlineAt, playedThisWeek: true as const }, { ...cy!, lastOnlineAt }];
            const mine = { ...asLeader, membership: { ...asLeader.membership!, guild: { ...guildCard(LAMPS), members } } };
            const { el, messages, press, settle } = await render({ me: 11, mine });
            messages.around.set(new Map([[13, 'out']]));
            await press(text('story.guild_roll.open-yours'));
            const lines = () => [...el.querySelectorAll('.member')].map(row => row.querySelector('.member-seen')?.textContent!.trim());
            expect(lines()).toEqual(['Last online 3 hours ago', 'Played this week', 'Out exploring']);
            // The relay's word moves while the card is up.
            messages.around.set(new Map([[12, 'square'], [13, 'town']]));
            await settle();
            expect(lines()).toEqual(['Last online 3 hours ago', 'In the square', 'In town']);
        });

        it('says how to see who is around while the channel is off, on their own Guild\'s card only', async () => {
            const { el, messages, press, settle } = await render({ me: 11, mine: asLeader });
            await press(text('story.guild_roll.open-yours'));
            expect(el.querySelector('.channel-off')!.textContent!.trim()).toBe(text('story.guild_roll.card.channel-off'));
            messages.enabled.set(true);
            await settle();
            expect(el.querySelector('.channel-off')).toBeNull();
            const elsewhere = await render({ me: 11, mine: asLeader, guildId: 8 });
            expect(elsewhere.el.querySelector('.member')).not.toBeNull();
            expect(elsewhere.el.querySelector('.channel-off, .member-seen')).toBeNull();
        });

        it('hands leadership over only after asking', async () => {
            const { el, guilds, confirm, settle } = await render({ me: 11, mine: asLeader });
            el.querySelector<HTMLButtonElement>('.open-yours')!.click();
            await settle();
            await actions(el, settle, 'Bo');
            menuItems()[0]!.click();
            await settle();
            expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ body: text('story.guild_roll.promote.leader-body', { player: 'Bo' }) }));
            expect(guilds.promote).toHaveBeenCalledWith(12);
        });

        it('answers applications, and invites a friend who is not a member yet', async () => {
            const friends = [
                { ...player(13, 'Cy'), since: '2026-11-01T00:00:00.000Z' },
                { ...player(22, 'Eve'), since: '2026-11-01T00:00:00.000Z' },
            ];
            const { el, guilds, press, notice } = await render({ me: 11, mine: asLeader, friends });
            await press(text('story.guild_roll.open-yours'));
            expect(el.textContent).toContain(text('story.guild_roll.applications.from', { player: 'Dee' }));
            await press(text('story.guild_roll.applications.accept'));
            expect(guilds.accept).toHaveBeenCalledWith(31);

            await press(text('story.guild_roll.invite.open'));
            expect(el.querySelector('.view-title')!.textContent!.trim()).toBe(text('story.guild_roll.invite.heading'));
            // Cy is already in the guild.
            expect([...el.querySelectorAll('.friend .request-text')].map(node => node.textContent!.trim())).toEqual(['Eve']);
            await press(text('story.guild_roll.invite.send'));
            expect(guilds.invite).toHaveBeenCalledWith(22);
            expect(notice()).toBe(text('story.guild_roll.invite.sent', { player: 'Eve' }));
        });

        describe('Rename and Edit (doc 102 §3)', () => {
            const field = (el: HTMLElement, value: string, selector = '.field') => {
                const input = el.querySelector<HTMLInputElement>(selector)!;
                input.value = value;
                input.dispatchEvent(new Event('input'));
            };
            const part = (el: HTMLElement, words: string) =>
                [...el.querySelectorAll<HTMLElement>('.part')].at(-1)!.querySelector<HTMLInputElement>(`input[value="${words}"]`)!;
            const title = (el: HTMLElement) => el.querySelector('.view-title')!.textContent!.trim();

            it('are the leader\'s, on their own Guild\'s card', async () => {
                const leader = await render({ me: 11, mine: asLeader, guildId: 7 });
                expect(leader.el.querySelectorAll('.lib-game-btn.rename, .lib-game-btn.edit')).toHaveLength(2);
                const officer = await render({ me: 12, mine: { ...asLeader, membership: { ...asLeader.membership!, role: 'officer' } }, guildId: 7 });
                expect(officer.el.querySelector('.lib-game-btn.rename, .lib-game-btn.edit')).toBeNull();
                const elsewhere = await render({ me: 11, mine: asLeader, guildId: 8 });
                expect(elsewhere.el.querySelector('.lib-game-btn.rename, .lib-game-btn.edit')).toBeNull();
            });

            it('renames from a form with the name alone, and goes back to the card', async () => {
                const { el, guilds, press, notice, settle } = await render({ me: 11, mine: asLeader, guildId: 7 });
                await press(text('story.guild_roll.rename.open'));
                expect(document.activeElement).toBe(el.querySelector('.view-title'));
                const fields = [...el.querySelectorAll<HTMLInputElement>('app-guild-form input')];
                expect(fields.map(input => input.value)).toEqual(['Lamp Bearers']);
                field(el, '  Lamp Lighters ');
                await settle();
                await press(text('story.guild_roll.save'));
                expect(guilds.rename).toHaveBeenCalledWith('Lamp Lighters');
                expect(title(el)).toBe('Lamp Bearers [LAMP]');
                expect(notice()).toBe(text('story.guild_roll.rename.done', { guild: 'Lamp Lighters [LAMP]' }));
            });

            it('never spends the week\'s rename on the name the Guild has', async () => {
                const { guilds, press, notice } = await render({ me: 11, mine: asLeader, guildId: 7 });
                await press(text('story.guild_roll.rename.open'));
                await press(text('story.guild_roll.save'));
                expect(guilds.rename).not.toHaveBeenCalled();
                expect(notice()).toBe(text('story.guild_roll.unchanged'));
            });

            it('says when the Guild can be renamed again, instead of the button', async () => {
                const at = new Date(Date.now() + 3 * 86_400_000).toISOString();
                const { el } = await render({ me: 11, mine: { ...asLeader, membership: { ...asLeader.membership!, renameAvailableAt: at } }, guildId: 7 });
                expect(el.querySelector('.lib-game-btn.rename')).toBeNull();
                const date = new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric' }).format(new Date(at));
                expect(el.querySelector('.rename-wait')!.textContent!.trim()).toBe(text('story.guild_roll.rename.wait', { date }));
                expect(el.querySelector('.lib-game-btn.edit')).not.toBeNull();
            });

            it('says a taken name under its field, and stays on the form', async () => {
                const { el, guilds, press, settle } = await render({ me: 11, mine: asLeader, guildId: 7 });
                guilds.rename.mockResolvedValueOnce('name-taken');
                await press(text('story.guild_roll.rename.open'));
                field(el, 'Ember Watch');
                await settle();
                await press(text('story.guild_roll.save'));
                expect(el.querySelector('.error')!.textContent).toContain(text('story.guild_roll.outcome.name-taken'));
                expect(document.activeElement).toBe(el.querySelector('.field'));
            });

            it('edits everything but the name, and sends only what changed', async () => {
                const { el, guilds, press, notice, settle } = await render({ me: 11, mine: asLeader, guildId: 7 });
                await press(text('story.guild_roll.edit.open'));
                expect(el.querySelectorAll('.field')).toHaveLength(1);
                expect(el.querySelector<HTMLInputElement>('.field.tag')!.value).toBe('LAMP');
                part(el, 'ivory').click();
                el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
                await settle();
                await press(text('story.guild_roll.save'));
                expect(guilds.updateSettings).toHaveBeenCalledWith({ emblem: { ...LAMPS.emblem, secondary: 'ivory' }, openToNewPlayers: false });
                expect(title(el)).toBe('Lamp Bearers [LAMP]');
                expect(notice()).toBe(text('story.guild_roll.edit.done'));
            });

            it('offers joining without asking under "Open to new players", its hint tied to it, and sends it alone', async () => {
                const { el, guilds, press, settle } = await render({ me: 11, mine: asLeader, guildId: 7, joinWithoutAsking: false });
                await press(text('story.guild_roll.edit.open'));
                const boxes = [...el.querySelectorAll<HTMLInputElement>('input[type="checkbox"][libGameCheckbox]')];
                expect(boxes.map(box => box.closest('label')!.textContent!.trim())).toEqual([
                    text('story.guild_roll.found.open'),
                    text('story.guild_roll.edit.join-freely'),
                ]);
                const box = boxes[1]!;
                expect(box.checked).toBe(false);
                expect(el.querySelector(`#${box.getAttribute('aria-describedby')!}`)!.textContent!.trim()).toBe(text('story.guild_roll.edit.join-freely-hint'));
                box.click();
                await settle();
                await press(text('story.guild_roll.save'));
                expect(guilds.updateSettings).toHaveBeenCalledWith({ joinWithoutAsking: true });
            });

            it('does not offer joining without asking when api-time does not send it, nor when founding', async () => {
                const old = await render({ me: 11, mine: asLeader, guildId: 7 });
                await old.press(text('story.guild_roll.edit.open'));
                expect(old.el.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
                expect(old.el.textContent).not.toContain(text('story.guild_roll.edit.join-freely'));
                const founding = await render({ joinWithoutAsking: false });
                await founding.press(text('story.guild_roll.found.open-form'));
                expect(founding.el.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
            });

            it('refuses a tag that cannot be used, and sends nothing when nothing changed', async () => {
                const { el, guilds, press, notice, settle } = await render({ me: 11, mine: asLeader, guildId: 7 });
                await press(text('story.guild_roll.edit.open'));
                field(el, 'L', '.field.tag');
                await settle();
                await press(text('story.guild_roll.save'));
                expect(el.querySelector('.error')!.textContent).toContain(text('story.guild_roll.found.refusal.tag-not-allowed', { min: 2, max: 4 }));
                field(el, 'LAMP', '.field.tag');
                await settle();
                await press(text('story.guild_roll.save'));
                expect(guilds.updateSettings).not.toHaveBeenCalled();
                expect(notice()).toBe(text('story.guild_roll.unchanged'));
            });

            it('B goes back to the Guild\'s card', async () => {
                const { el, claims, press, settle } = await render({ me: 11, mine: asLeader, guildId: 7 });
                await press(text('story.guild_roll.edit.open'));
                claims.at(-1)!.cancel();
                await settle();
                expect(title(el)).toBe('Lamp Bearers [LAMP]');
            });
        });

        it('tells the square what each page showed, so it is not said again', async () => {
            const { seen, press } = await render({ me: 11, mine: asLeader });
            expect(seen).toHaveBeenLastCalledWith(asLeader, { invites: true, requests: false });
            await press(text('story.guild_roll.open-yours'));
            expect(seen).toHaveBeenLastCalledWith(asLeader, { invites: false, requests: true });
        });

        it('leaves after asking, and says the last member takes the guild off the roll', async () => {
            const alone: MyGuildResponse = {
                ...NONE,
                membership: { guild: { ...guildCard(LAMPS), members: [guildCard(LAMPS).members[0]!], memberCount: 1 }, role: 'leader', joinedAt: LAMPS.foundedAt, renameAvailableAt: null, applications: [] },
            };
            const { guilds, press, confirm } = await render({ me: 11, mine: alone });
            guilds.loadGuild.mockImplementation(async () => ({ ok: true, data: alone.membership!.guild }));
            await press(text('story.guild_roll.open-yours'));
            await press(text('story.guild_roll.card.leave'));
            expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ body: text('story.guild_roll.leave.body-last', { guild: 'Lamp Bearers [LAMP]' }) }));
            expect(guilds.leave).toHaveBeenCalledTimes(1);
        });
    });

    it('joins from an invite on the roll, and declines one for good only after asking', async () => {
        const invite: GuildRequest = { id: 41, kind: 'invite', guild: EMBERS, player: player(13, 'Cy'), createdAt: '2026-12-10T00:00:00.000Z' };
        const { guilds, press, confirm } = await render({ mine: { ...NONE, invites: [invite] } });
        await press(text('story.guild_roll.decline-for-good'));
        expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ body: text('story.guild_roll.never.invite', { guild: 'Ember Watch [EMB]' }) }));
        expect(guilds.decline).toHaveBeenCalledWith(41, true);
        await press(text('story.guild_roll.invites.join'));
        expect(guilds.accept).toHaveBeenCalledWith(41);
    });

    it('on a page other than the roll, B (the page\'s input claim) goes back to the roll', async () => {
        const { el, claims, settle } = await render();
        expect(claims).toHaveLength(0);
        el.querySelector<HTMLButtonElement>('.roll-row')!.click();
        await settle();
        expect(claims).toHaveLength(1);
        claims[0]!.cancel();
        await settle();
        expect(el.querySelector('.view-title')!.textContent!.trim()).toBe(text('story.guild_roll.roll.heading'));
        expect(claims).toHaveLength(0);
    });

    describe('the grid of tiles', () => {
        const EIGHT = Array.from({ length: 8 }, (_, index) => summary(index + 1, `Guild ${index + 1}`, 'GG', index < 2));
        const page: Record<string, GuildRollPage> = { first: { items: EIGHT, nextCursor: null, hasMore: false } };
        const tilesOf = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.roll > li > .roll-row')];
        /** jsdom lays nothing out: stand the tiles `columns` to a row. */
        const layOut = (tiles: HTMLElement[], columns: number) =>
            tiles.forEach((tile, index) => {
                tile.getBoundingClientRect = () => new DOMRect((index % columns) * 100, Math.floor(index / columns) * 140, 90, 130);
            });
        const arrow = (key: string) => {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            document.activeElement!.dispatchEvent(event);
            return event;
        };

        it('keeps the page up while the next is read, and turns past neither end', async () => {
            const { el, guilds, settle } = await render();
            const [prev, next] = el.querySelectorAll<HTMLButtonElement>('app-pmd-cursor-rail button');
            let answer!: (read: GuildRead<GuildRollPage>) => void;
            guilds.loadRoll.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
            next!.click();
            await settle();
            expect(tilesOf(el)).toHaveLength(2);
            expect(prev!.disabled).toBe(true);
            answer({ ok: true, data: { items: [summary(9, 'Last Light', 'LL')], nextCursor: null, hasMore: false } });
            await settle();
            expect(tilesOf(el)).toHaveLength(1);
        });

        it('a page that did not come says so, and Try again reads that page', async () => {
            const { el, guilds, press, settle } = await render();
            guilds.loadRoll.mockResolvedValueOnce({ ok: false, outcome: 'offline' });
            el.querySelectorAll<HTMLButtonElement>('app-pmd-cursor-rail button')[1]!.click();
            await settle();
            expect(tilesOf(el)).toHaveLength(0);
            await press(text('story.guild_roll.retry'));
            expect(guilds.loadRoll).toHaveBeenLastCalledWith('c2');
            expect(tilesOf(el)).toHaveLength(1);
        });

        it('draws no pager and no footer band for a roll of one page, or on another page of the dialog', async () => {
            const one = await render({ pages: page });
            expect(one.el.querySelector('app-pmd-cursor-rail')).toBeNull();
            expect(one.el.querySelector('app-pmd-dialog-frame')!.classList).toContain('quiet-foot');
            const { el, settle } = await render();
            expect(el.querySelector('app-pmd-dialog-frame')!.classList).not.toContain('quiet-foot');
            tilesOf(el)[0]!.click();
            await settle();
            expect(el.querySelector('app-pmd-cursor-rail')).toBeNull();
        });

        it('is still one named list, in the order api-time sent', async () => {
            const { el } = await render({ pages: page });
            const list = el.querySelector('ul.roll')!;
            expect(list.getAttribute('role')).toBeNull();
            expect(el.querySelector(`#${list.getAttribute('aria-labelledby')}`)!.textContent!.trim()).toBe(text('story.guild_roll.roll.list'));
            expect(tilesOf(el).map(tile => tile.dataset['guildId'])).toEqual(EIGHT.map(guild => String(guild.id)));
        });

        it('the arrows follow its rows and columns, and leave it past an edge from its end tile', async () => {
            const { el, walkFocus } = await render({ pages: page });
            const tiles = tilesOf(el);
            layOut(tiles, 4);
            tiles[1]!.focus();
            expect(arrow('ArrowDown').defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(tiles[5]);
            arrow('ArrowRight');
            expect(document.activeElement).toBe(tiles[6]);
            arrow('ArrowUp');
            expect(document.activeElement).toBe(tiles[2]);
            expect(walkFocus).not.toHaveBeenCalled();

            // The dialog's walk goes by DOM order, so it starts from the grid's first or last tile.
            arrow('ArrowUp');
            expect(document.activeElement).toBe(tiles[0]);
            expect(walkFocus).toHaveBeenLastCalledWith(-1);
            tiles[5]!.focus();
            arrow('ArrowDown');
            expect(document.activeElement).toBe(tiles[7]);
            expect(walkFocus).toHaveBeenLastCalledWith(1);
            // Every other key stays the button's own.
            expect(arrow('Enter').defaultPrevented).toBe(false);
        });

        it('Down from the last row is the pager, and Up from the pager is the last tile', async () => {
            const { el, walkFocus } = await render({
                pages: { first: { items: EIGHT, nextCursor: 'c2', hasMore: true }, c2: { items: EIGHT, nextCursor: 'c3', hasMore: true } },
            });
            const tiles = tilesOf(el);
            layOut(tiles, 4);
            const [prev, next] = el.querySelectorAll<HTMLButtonElement>('app-pmd-cursor-rail button');
            tiles[6]!.focus();
            arrow('ArrowDown');
            expect(document.activeElement).toBe(next);
            arrow('ArrowUp');
            expect(document.activeElement).toBe(tiles[7]);
            next!.click();
            await vi.waitFor(() => expect(prev!.disabled).toBe(false));
            next!.focus();
            arrow('ArrowLeft');
            expect(document.activeElement).toBe(prev);
            arrow('ArrowRight');
            expect(document.activeElement).toBe(next);
            expect(walkFocus).not.toHaveBeenCalled();
            arrow('ArrowDown');
            expect(walkFocus).toHaveBeenLastCalledWith(1);
        });

        it('a page turned from a tile keeps the cursor at its place, or on the last tile of a shorter page', async () => {
            const short = [summary(21, 'Late One', 'LO'), summary(22, 'Late Two', 'LT')];
            const { el, fixture, settle } = await render({
                pages: { first: { items: EIGHT, nextCursor: 'c2', hasMore: true }, c2: { items: short, nextCursor: null, hasMore: false } },
            });
            tilesOf(el)[5]!.focus();
            (fixture.componentInstance as unknown as { turnPage(direction: 1 | -1): void }).turnPage(1);
            await settle();
            expect(document.activeElement).toBe(tilesOf(el)[1]);
        });

        it('owns its arrows, so the d-pad reaches it as arrows (DialogService)', async () => {
            const { el } = await render({ pages: page });
            expect(el.querySelector('ul.roll')!.hasAttribute('data-pmd-arrow-owner')).toBe(true);
        });

        it('Back and B return focus to the tile the guild was opened from', async () => {
            const { el, press, claims, settle } = await render();
            tilesOf(el)[1]!.click();
            await settle();
            expect(document.activeElement).toBe(el.querySelector('.view-title'));
            await press(text('story.guild_roll.back'));
            expect(document.activeElement).toBe(tilesOf(el)[1]);

            tilesOf(el)[0]!.click();
            await settle();
            claims[0]!.cancel();
            await settle();
            expect(document.activeElement).toBe(tilesOf(el)[0]);
        });

        it('stays on the heading when that guild is no longer on the page', async () => {
            const { el, guilds, press, settle } = await render();
            tilesOf(el)[1]!.click();
            await settle();
            guilds.loadRoll.mockImplementation(async () => ({ ok: true, data: { items: [LAMPS], nextCursor: null, hasMore: false } }));
            await press(text('story.guild_roll.back'));
            expect(document.activeElement).toBe(el.querySelector('.view-title'));
        });
    });

    it('a guild that is gone says so, with Try again', async () => {
        const { el, guilds, settle, button } = await render();
        guilds.loadGuild.mockImplementation(async () => ({ ok: false, outcome: 'guild-gone' }));
        el.querySelector<HTMLButtonElement>('.roll-row')!.click();
        await settle();
        expect(el.querySelector('.view-title')!.textContent!.trim()).toBe(text('story.guild_roll.outcome.guild-gone'));
        expect(button(text('story.guild_roll.retry'))).toBeTruthy();
    });

    it('has guild night on the caller\'s own guild\'s card, and a page to pick it on that B leaves for the card (doc 102 §4 idea 7)', async () => {
        const night = { next: null, changeAvailableAt: null };
        const mine: MyGuildResponse = {
            ...NONE, membership: { guild: guildCard(LAMPS), role: 'leader', joinedAt: LAMPS.foundedAt, renameAvailableAt: null, applications: [], night },
        };
        const other = await render({ me: 11, mine, guildId: EMBERS.id });
        expect(other.el.querySelector('app-guild-night')).toBeNull();
        const h = await render({ me: 11, mine, guildId: LAMPS.id });
        await h.press(text('story.guild_roll.night.pick'));
        expect(h.el.querySelector('app-guild-night-form')).not.toBeNull();
        expect(h.el.querySelector('.night-view .view-title')!.textContent).toBe(text('story.guild_roll.night.pick'));
        h.claims.at(-1)!.cancel();
        await h.settle();
        expect(h.el.querySelector('app-guild-night-form')).toBeNull();
        expect(h.el.querySelector('app-guild-night')).not.toBeNull();
    });

    it('shows this week\'s lamps on the caller\'s own guild\'s card only (doc 102 §4 idea 2)', async () => {
        const mine: MyGuildResponse = {
            ...NONE,
            membership: {
                guild: guildCard(LAMPS), role: 'member', joinedAt: LAMPS.foundedAt, renameAvailableAt: null, applications: [],
                lamps: { weekKey: '2026-W53', size: 2, lit: [{ deed: 'raid', userId: 12 }], mayLight: true },
            },
        };
        const own = await render({ mine, guildId: 7 });
        expect(own.el.querySelector('app-guild-lamps')!.textContent).toContain(text('story.guild_roll.lamps.count', { lit: 1, size: 2 }));
        const other = await render({ mine, guildId: 8 });
        expect(other.el.querySelector('app-guild-lamps')!.textContent!.trim()).toBe('');
    });

    describe('the home of the week and the open homes (doc 102 §4 idea 6)', () => {
        const membership = { guild: guildCard(LAMPS), role: 'member' as const, joinedAt: LAMPS.foundedAt, renameAvailableAt: null, applications: [] };
        const mine: MyGuildResponse = { ...NONE, membership };
        const row = (userId: number, alias: string, changed = false) => ({ player: player(userId, alias), changed });
        const HOMES: GuildHomesView = { week: { ...row(12, 'Bo'), own: false }, others: [row(11, 'Ada', true)] };
        const words = (el: HTMLElement) => el.querySelector('app-guild-homes')?.textContent ?? '';

        it('opens on the Guild the banner names, without reading the roll first', async () => {
            const { el, guilds } = await render({ mine, guildId: 7, homes: HOMES });
            expect(el.querySelector('.view-title')!.textContent!.trim()).toBe('Lamp Bearers [LAMP]');
            expect(guilds.loadRoll).not.toHaveBeenCalled();
        });

        it('offers the week\'s home and lists the others, each Visit named for whose home it is', async () => {
            const { el, homes, close } = await render({ mine, guildId: 7, homes: HOMES });
            expect(homes.load).toHaveBeenCalledOnce();
            const visits = [...el.querySelectorAll<HTMLButtonElement>('.visit')];
            expect(visits.map(visit => visit.getAttribute('aria-label'))).toEqual([
                text('story.player-card.visit-home.name', { name: 'Bo' }),
                text('story.player-card.visit-home.name', { name: 'Ada' }),
            ]);
            expect(el.querySelector('.week')!.textContent).toContain(text('story.guild_roll.homes.week', { player: 'Bo' }));
            expect(el.querySelector('.week')!.textContent).not.toContain(text('story.guild_roll.homes.changed'));
            expect(el.querySelector('.homes')!.textContent).toContain(text('story.guild_roll.homes.changed'));
            visits[0]!.click();
            expect(close).toHaveBeenCalledOnce();
            expect(homes.visit).toHaveBeenCalledWith(HOMES.week!.player);
        });

        it('says it is the player\'s own week, with nothing to visit', async () => {
            const { el } = await render({ mine, guildId: 7, homes: { week: { ...row(13, 'Cy'), own: true }, others: [] } });
            expect(words(el)).toContain(text('story.guild_roll.homes.week-own'));
            expect(el.querySelector('.visit')).toBeNull();
            expect(el.querySelector('.homes')).toBeNull();
        });

        it('says so when no home is open to everyone, and nothing before the homes are read', async () => {
            const none = await render({ mine, guildId: 7, homes: { week: null, others: [] } });
            expect(words(none.el)).toContain(text('story.guild_roll.homes.week-none'));
            const unread = await render({ mine, guildId: 7 });
            expect(words(unread.el).trim()).toBe('');
        });

        it('is on no other Guild\'s card', async () => {
            const { el, homes } = await render({ mine, guildId: 8, homes: HOMES });
            expect(el.querySelector('.view-title')!.textContent!.trim()).toBe('Ember Watch [EMB]');
            expect(el.querySelector('app-guild-homes')).toBeNull();
            expect(homes.load).not.toHaveBeenCalled();
        });
    });
});
