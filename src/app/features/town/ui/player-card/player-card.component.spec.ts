import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { computed, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { EMPTY, Subject } from 'rxjs';
import { LIB_ICON_NAMES, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import {
    PLAYER_REPORT_REASONS,
    type Friend,
    type GuildSummary,
    type MyGuildResponse,
    type PlayerProfileStats,
    type WorldPlayerRelation,
    type WorldPlayerWalker,
} from '@singularity/pmd-contracts';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { PlayerAliasService } from '../../../../core/services/alias/player-alias.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { AssetService } from '../../../../core/services/asset.service';
import type { ConfirmData } from '../../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { DialogService, type DialogInputClaim } from '../../../../core/services/dialog/dialog.service';
import { InputDeviceService, type InputDevice } from '../../../../core/services/input/input-device.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { WardrobeDialogComponent, type WardrobeData } from '../../../../shared/components/dialog/wardrobe-dialog/wardrobe-dialog.component';
import { ACCESSORIES, isEarnedAccessory, type AccessoryLook } from '../../../../shared/config/accessories.config';
import { PortraitLoaderService } from '../../../../shared/lib/portraits/portrait-loader.service';
import { playerBadgesOf, type CardWithBadges, type PlayerBadgeView } from '../../../../shared/lib/player-badges/player-badges';
import { FriendsService, type FriendsActionResult } from '../../../multiplayer/services/friends.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { PartyInviteService, type PartyInviteOutcome } from '../../../multiplayer/services/party-invite.service';
import {
    PlayerProfileService,
    type WorldPeerCard,
    type WorldPeerProfile,
    type WorldPeerProfileResult,
} from '../../../multiplayer/services/player-profile.service';
import { GUILD_ROLL_DIALOG } from '../../../../core/dialogs/guild-roll.dialog';
import { GuildMarkService } from '../../services/guild-roll/guild-mark.service';
import type { GuildOutcome } from '../../services/guild-roll/guild-roll.model';
import { GuildRollService } from '../../services/guild-roll/guild-roll.service';
import { GuildmateHomeService } from '../../services/player-card/guildmate-home.service';
import { OwnLookService } from '../../services/player-card/own-look.service';
import { PlayerReportService, type PlayerReportOutcome } from '../../services/player-card/player-report.service';
import {
    PlayerCardService,
    type PlayerCardFigureSource,
    type PlayerCardOpenedBy,
    type PlayerCardOpenOptions,
} from '../../services/player-card/player-card.service';
import { guildmateCardTargetOf, type PlayerCardTarget } from '../../services/player-card/player-card-target';
import { PlayerCardComponent } from './player-card.component';
import {
    PLAYER_CARD_FIGURE_MAX_SCALE,
    PLAYER_CARD_FIGURE_MIN_SCALE,
    PLAYER_CARD_STAT_ICONS,
    REPORT_OUTCOME_KEYS,
    REPORT_REASON_OPTIONS,
    ownLookSlots,
    playerCardFigureScale,
    playerCardFriendId,
    playerCardGuild,
    playerCardLevel,
    playerCardOrigin,
    playerCardStatRows,
    playerCardTeamLine,
    playerCardWorldActions,
    wearInSlot,
} from './player-card.model';
import type { GuildMark } from '../../../multiplayer/lib/guild-mark.contract';
import { APP_ROOT } from '../../../../../testing/ui-font-metrics';

/**
 * The player card (parent #4541): what it shows for each kind of peer, what
 * it offers, and how it closes. The seam it draws from is the REAL
 * `PlayerCardService`; the server's answer (`PlayerProfileService.load`) is
 * stubbed per case.
 */

const STATS: PlayerProfileStats = { leaderLevel: 31, dungeonsCleared: 1204, registered: 87, joinedAt: '2026-03-14T10:00:00.000Z' };
const NO_STATS: PlayerProfileStats = { leaderLevel: null, dungeonsCleared: null, registered: null, joinedAt: null };

const target = (extra: Partial<PlayerCardTarget> = {}, presence: Partial<PlayerCardTarget['presence']> = {}): PlayerCardTarget => ({
    peerId: 'w-stranger',
    worldPeerId: 'w-stranger',
    partyMate: false,
    figure: null,
    ...extra,
    presence: {
        name: 'Brave Charizard #4821', species: 'Charizard', shiny: false, accessories: [], fit: {},
        badge: '', rankTier: 3, level: 24, helper: false, ...presence,
    },
});

const profile = (extra: Partial<WorldPeerProfile> = {}): WorldPeerProfile => ({
    ok: true,
    card: { teamName: 'Team Blaze', alias: 'Brave Charizard #4821', aliasAvatar: 'Charizard', leaderSpecies: 'Charizard', rankTier: 3 },
    stats: STATS,
    relation: 'none',
    requestId: null,
    token: 'card.tok.en',
    walker: null,
    ...extra,
});

interface Setup {
    profile?: WorldPeerProfileResult;
    portraitTouch?: boolean;
    portrait?: boolean;
    /** The earned pieces the player owns (Edit look). */
    owned?: readonly string[];
    /** My own card's badges and Helper flag (`GET /pmd/players/me`), once fetched. */
    mine?: { badges?: string[]; helper?: boolean };
    /** My player Guild, as the Guild Roll reads it (`GET /pmd/guilds/mine`); none by default. */
    guild?: GuildSummary;
    /** Whether others see my Guild, as the server has it; it does not say by default. */
    markShown?: boolean;
    /** My friends list, and who on it a direct message would reach. */
    friends?: readonly Friend[];
    online?: readonly number[];
    /** Whether the guildmate's home is open to me (`GuildmateHomeService.isOpen`); closed by default. */
    homeOpen?: boolean;
    /** Names on the chat mute list from the start. */
    muted?: readonly string[];
}

async function setup(options: Setup = {}) {
    const load = vi.fn(async (_id: string): Promise<WorldPeerProfileResult> => options.profile ?? { ok: false, reason: 'signed-out' });
    const forget = vi.fn();
    const claims: DialogInputClaim[] = [];
    const claimInput = vi.fn((claim: DialogInputClaim) => {
        claims.push(claim);
        return () => {
            const index = claims.indexOf(claim);
            if (index >= 0) claims.splice(index, 1);
        };
    });
    const isHomeOpen = vi.fn(async (_player: { userId: number }) => options.homeOpen === true);
    const visitHome = vi.fn(async (_player: { userId: number }) => undefined);
    const refreshFriends = vi.fn(async () => undefined);
    const sendFriend = vi.fn(async (_id: number): Promise<FriendsActionResult> => ({ code: 'success', key: 'story.friends.outcome.success' }));
    const ownedRead = vi.fn(async (): Promise<ReadonlySet<string>> => new Set(options.owned ?? []));
    const wearResults: boolean[] = [];
    const wear = vi.fn(async (_rosterId: string, _ids: readonly string[]) => wearResults.shift() ?? true);
    const settled = vi.fn(async () => undefined);
    /** The Wardrobe dialog, as `DialogService.open` answers: closed by the test with what it saved, or nothing. */
    const wardrobes: { component: unknown; config: { data: WardrobeData }; closed: Subject<AccessoryLook | undefined> }[] = [];
    const openDialog = vi.fn((component: unknown, config: { data: WardrobeData }) => {
        const closed = new Subject<AccessoryLook | undefined>();
        wardrobes.push({ component, config, closed });
        return { closed };
    });
    const device = signal<InputDevice>('keyboard');
    const dialogsOpen = signal(false);
    const portraitTouch = signal(options.portraitTouch ?? false);
    const reportedPeers = signal<ReadonlySet<string>>(new Set());
    const reportOutcomes: PlayerReportOutcome[] = [];
    const report = vi.fn(async (peer: string, _reason: string): Promise<PlayerReportOutcome> => {
        const outcome = reportOutcomes.shift() ?? 'sent';
        if (outcome === 'sent' || outcome === 'already-reported') reportedPeers.update(set => new Set(set).add(peer));
        return outcome;
    });
    // The chat mute list (by name) and the invite service's outcomes, as the world roster reads them.
    const muted = signal<ReadonlySet<string>>(new Set(options.muted ?? []));
    const toggleMute = vi.fn((name: string) =>
        muted.update(set => {
            const next = new Set(set);
            if (next.has(name)) next.delete(name);
            else next.add(name);
            return next;
        }));
    const mute = vi.fn((name: string) => muted.update(set => new Set(set).add(name)));
    const online = signal<readonly number[]>(options.online ?? []);
    const openFriendChat = vi.fn((_userId: number) => true);
    const confirm = vi.fn(async (_data: ConfirmData) => true);
    const accountVersion = signal(1);
    const success: FriendsActionResult = { code: 'success', key: 'story.friends.outcome.success' };
    const block = vi.fn(async (_userId: number): Promise<FriendsActionResult> => success);
    const blockWorldPeer = vi.fn(async (_token: string): Promise<FriendsActionResult> => success);
    const inviteOutcomes = signal<ReadonlyMap<string, PartyInviteOutcome>>(new Map());
    const setInvite = (peer: string, outcome: PartyInviteOutcome) => inviteOutcomes.update(map => new Map(map).set(peer, outcome));
    const invite = vi.fn(async (peer: string) => setInvite(peer, 'pending'));
    const announce = vi.fn(async (_text: string, _politeness?: string) => undefined);
    const reportRejection = vi.fn((_where: string) => (_error: unknown) => undefined);
    const myBadges = signal<readonly PlayerBadgeView[]>([]);
    const loadOnce = vi.fn(async () => {
        if (options.mine) myBadges.set(playerBadgesOf(options.mine.badges, options.mine.helper === true));
        return null;
    });
    const guildStanding = signal<MyGuildResponse | null>(null);
    const loadMyGuild = vi.fn(async () => {
        const data: MyGuildResponse = {
            membership: options.guild
                ? { guild: { ...options.guild, members: [], stats: { membersByBadge: [], confirmedRescues: 0, raidClaims: 0 } }, role: 'member', joinedAt: options.guild.foundedAt, renameAvailableAt: null, applications: [] }
                : null,
            invites: [],
            applications: [],
            rejoinAvailableAt: null,
        };
        guildStanding.set(data);
        return { ok: true, data };
    });
    const markShown = signal<boolean | null>(options.markShown ?? null);
    const markOutcomes: GuildOutcome[] = [];
    const showMark = vi.fn(async (shown: boolean): Promise<GuildOutcome> => {
        const outcome = markOutcomes.shift() ?? 'ok';
        if (outcome === 'ok') markShown.set(shown);
        return outcome;
    });
    const openKeyed = vi.fn();
    const sendToWorldPeer = vi.fn(async (): Promise<FriendsActionResult> => ({ code: 'success', key: 'story.friends.outcome.success' }));
    const portraits = {
        getManifest: vi.fn(async () =>
            options.portrait ? { variants: new Proxy({}, { get: (_, key) => ({ traits: ['Normal'], path: String(key) }) }) } : null),
        preloadTraits: vi.fn(async () => undefined),
        buildImageUrl: vi.fn(() => 'https://cdn.test/portrait.png'),
    };
    await TestBed.configureTestingModule({
        imports: [PlayerCardComponent],
        providers: [
            { provide: PlayerProfileService, useValue: { load, forget } },
            { provide: PlayerAliasService, useValue: { badges: myBadges, loadOnce } },
            { provide: PortraitLoaderService, useValue: portraits },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        params ? `${key} ${Object.values(params).join(' ')}` : key,
                    getCurrentLang: () => 'en',
                },
            },
            { provide: DialogService, useValue: { hasOpenDialogs: dialogsOpen, claimInput, confirm, open: openDialog, openDialog: openKeyed } },
            { provide: InputDeviceService, useValue: { device, padGlyph: () => 'Ⓑ' } },
            { provide: LibGamepadService, useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => EMPTY } },
            { provide: OwnLookService, useValue: { owned: ownedRead, wear, settled } },
            { provide: GuildmateHomeService, useValue: { isOpen: isHomeOpen, visit: visitHome } },
            {
                provide: GuildRollService,
                useValue: {
                    mine: guildStanding,
                    myGuild: computed(() => guildStanding()?.membership?.guild ?? null),
                    signedIn: () => true,
                    loadMine: loadMyGuild,
                },
            },
            {
                provide: GuildMarkService,
                useValue: { shown: markShown, show: showMark, isMine: (id: number) => guildStanding()?.membership?.guild.id === id },
            },
            { provide: PlayerReportService, useValue: { report, isReported: (peer: string) => reportedPeers().has(peer) } },
            { provide: TouchDeviceService, useValue: { isPortraitTouch: portraitTouch } },
            { provide: ChatService, useValue: {
                isMuted: (name: string) => muted().has(name), toggleMute, mute,
                canMessage: (id: number) => online().includes(id), openFriendChat,
            } },
            { provide: PartyInviteService, useValue: { outcomes: inviteOutcomes.asReadonly(), invite } },
            { provide: CrashReportService, useValue: { reportRejection } },
            { provide: LiveAnnouncer, useValue: { announce } },
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` } },
            { provide: PmdAuthService, useValue: {
                isSignedIn: signal(true), user: signal({ id: 1 }), get accountVersion() { return accountVersion(); },
            } },
            {
                provide: FriendsService,
                useValue: {
                    friends: signal(options.friends ?? null), incoming: signal(null), outgoing: signal(null), unknown: signal(true),
                    busy: signal([]), isWorldBusy: () => false, isRequestBusy: () => false,
                    block, blockWorldPeer, sendToWorldPeer, accept: vi.fn(), decline: vi.fn(), send: sendFriend, refreshIfStale: refreshFriends,
                },
            },
        ],
    }).compileComponents();
    const card = TestBed.inject(PlayerCardService);
    const fixture: ComponentFixture<PlayerCardComponent> = TestBed.createComponent(PlayerCardComponent);
    fixture.detectChanges();

    const settle = async () => {
        for (let i = 0; i < 4; i++) {
            await new Promise(resolve => setTimeout(resolve, 0));
            fixture.detectChanges();
            await fixture.whenStable();
        }
    };
    const open = async (
        subject: PlayerCardTarget = target(),
        openedBy: PlayerCardOpenedBy = 'pointer',
        figure?: PlayerCardFigureSource,
        options?: PlayerCardOpenOptions,
    ) => {
        const opening = card.open(subject, openedBy, figure, options);
        await settle();
        return opening;
    };
    const popover = () => document.querySelector<HTMLElement>('lib-game-popover.player-card');
    const text = () => popover()?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const buttons = () => [...(popover()?.querySelectorAll('button') ?? [])].map(b => b.textContent!.replace(/\s+/g, ' ').trim());
    const closeButton = () => popover()?.querySelector<HTMLButtonElement>('button.close') ?? null;
    /** The pad's B, as `DialogService` delivers it to the card's claim. */
    const padB = async () => {
        const claim = claims.at(-1);
        if (!claim) throw new Error('the card holds no pad claim');
        claim.cancel();
        await settle();
    };
    const editLook = () => popover()?.querySelector<HTMLButtonElement>('button.edit-look') ?? null;
    const adjust = () => popover()?.querySelector<HTMLButtonElement>('button.adjust-look') ?? null;
    const radios = () => [...(popover()?.querySelectorAll<HTMLInputElement>('.look input[type=radio]') ?? [])];
    const radio = (id: string, slot: string) =>
        radios().find(input => input.value === id && input.name.endsWith(`-${slot}`)) ?? null;
    const reportToggle = () => popover()?.querySelector<HTMLButtonElement>('button.report-toggle') ?? null;
    const reasons = () => [...(popover()?.querySelectorAll<HTMLInputElement>('.report input[type=radio]') ?? [])];
    const sendReport = () => popover()?.querySelector<HTMLButtonElement>('button.send-report') ?? null;
    const notice = () => popover()?.querySelector('[role="status"]')?.textContent?.trim() ?? '';
    const inviteButton = () => popover()?.querySelector<HTMLButtonElement>('button.invite') ?? null;
    const muteButton = () => popover()?.querySelector<HTMLButtonElement>('button.mute') ?? null;
    /** The badges strip's badge ids, in order. */
    const badgeIds = () => [...(popover()?.querySelectorAll('app-player-badges .player-badge') ?? [])].map(b => b.getAttribute('data-badge'));
    return {
        showMark, markOutcomes, openKeyed,
        badgeIds, loadOnce, loadMyGuild,
        fixture, card, load, forget, open, settle, popover, text, buttons, closeButton, padB, claims, claimInput,
        device, dialogsOpen, portraitTouch, sendToWorldPeer, portraits, ownedRead, wear, wearResults,
        editLook, radios, radio, adjust, settled, wardrobes,
        report, reportOutcomes, reportedPeers, reportToggle, reasons, sendReport, notice,
        muted, toggleMute, mute, invite, inviteOutcomes, setInvite, announce, inviteButton, muteButton,
        openFriendChat, confirm, accountVersion, block, blockWorldPeer,
        isHomeOpen, visitHome, refreshFriends, sendFriend,
    };
}

/** A stranger's Invite and Mute & hide, in that order (#6461). */
const WORLD = ['story.zosma.invite.button', 'story.zosma.roster.mute'];

describe('PlayerCardComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.innerHTML = '';
    });

    it('draws nothing with no card up', async () => {
        const { popover } = await setup();
        expect(popover()).toBeNull();
    });

    describe('badges (#6137)', () => {
        /** The server's card with badge ids, as pmd-shared #42 types it (until the pin carries it). */
        const badged = (badges: string[]): WorldPeerCard => ({ ...profile().card, badges }) as CardWithBadges<WorldPeerCard>;
        const own = (presence: Partial<PlayerCardTarget['presence']> = {}) =>
            target({ peerId: 'self', worldPeerId: null, own: { rosterId: 'r1', origin: null } }, presence);

        it("shows a peer's badges off the server's card, known ids only, in its order", async () => {
            const h = await setup({ profile: profile({ card: badged(['playtester', 'founder', 'sos-rescuer']) }) });
            await h.open();
            expect(h.badgeIds()).toEqual(['playtester', 'sos-rescuer']);
            const list = h.popover()!.querySelector('app-player-badges ul')!;
            expect(list.getAttribute('aria-label')).toBe('story.player-card.badges.label');
            const triggers = [...list.querySelectorAll('.lib-info-tip__trigger')].map(b => b.getAttribute('aria-label'));
            expect(triggers).toEqual([
                'story.player-card.badges.badge story.player-card.badges.playtester.name',
                'story.player-card.badges.badge story.player-card.badges.sos-rescuer.name',
            ]);
        });

        it('shows the service badges (doc 100 §6), each named in words with its own info button', async () => {
            const ids = ['rescue-regular', 'board-regular', 'raid-veteran'];
            const h = await setup({ profile: profile({ card: badged(ids) }) });
            await h.open();
            expect(h.badgeIds()).toEqual(ids);
            const list = h.popover()!.querySelector('app-player-badges ul')!;
            expect([...list.querySelectorAll('.player-badge-name')].map(name => name.textContent!.trim())).toEqual(
                ids.map(id => `story.player-card.badges.${id}.name`),
            );
            const triggers = [...list.querySelectorAll<HTMLButtonElement>('.lib-info-tip__trigger')];
            expect(triggers.map(b => b.getAttribute('aria-label'))).toEqual(
                ids.map(id => `story.player-card.badges.badge story.player-card.badges.${id}.name`),
            );
            for (const trigger of triggers) expect(trigger.tabIndex).toBe(0);
        });

        it('shows none, and no error, for a card from an api-time without badges', async () => {
            const h = await setup({ profile: profile() });
            await h.open();
            expect(h.badgeIds()).toEqual([]);
            expect(h.popover()!.querySelector<HTMLElement>('app-player-badges')!.hidden).toBe(true);
            expect(h.notice()).toBe('');
        });

        it('shows Helper once when presence and the server card both say it', async () => {
            const h = await setup({ profile: profile({ card: badged(['helper', 'sos-rescuer']) }) });
            await h.open(target({}, { helper: true }));
            expect(h.badgeIds()).toEqual(['helper', 'sos-rescuer']);
        });

        it('shows the Helper presence carries for a peer with no server card (a guest, no world)', async () => {
            const h = await setup({ profile: { ok: false, reason: 'signed-out' } });
            await h.open(target({}, { helper: true }));
            expect(h.badgeIds()).toEqual(['helper']);
        });

        it("shows nothing for a peer who holds none", async () => {
            const h = await setup({ profile: { ok: false, reason: 'signed-out' } });
            await h.open();
            expect(h.badgeIds()).toEqual([]);
        });

        it('shows my own badges off my card, with my Helper flag merged in once', async () => {
            const h = await setup({ mine: { badges: ['playtester'], helper: true } });
            await h.open(own());
            expect(h.loadOnce).toHaveBeenCalledTimes(1);
            expect(h.badgeIds()).toEqual(['playtester', 'helper']);
        });

        it('shows my Helper once when my card, my flag and presence all say it', async () => {
            const h = await setup({ mine: { badges: ['helper', 'playtester'], helper: true } });
            await h.open(own({ helper: true }));
            expect(h.badgeIds()).toEqual(['helper', 'playtester']);
        });

        it('shows the Helper presence carries on my card before my card is fetched (signed out)', async () => {
            const h = await setup();
            await h.open(own({ helper: true }));
            expect(h.badgeIds()).toEqual(['helper']);
        });

        it('asks for my card only on my own card, never on a peer\'s', async () => {
            const h = await setup({ profile: profile() });
            await h.open();
            expect(h.loadOnce).not.toHaveBeenCalled();
        });

        it('sits after the actions, so an opening still focuses the first action', async () => {
            const h = await setup({ profile: profile({ card: badged(['sos-rescuer']) }) });
            await h.open(target(), 'key');
            const strip = h.popover()!.querySelector('app-player-badges')!;
            const actions = h.popover()!.querySelector('.actions')!;
            expect(actions.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            expect(h.popover()!.contains(document.activeElement)).toBe(true);
            expect(strip.contains(document.activeElement)).toBe(false);
        });
    });

    describe('the origin mark: a Pokémon from another game (owner 2026-12-06)', () => {
        const caught = (origin: WorldPlayerWalker['origin'], species = 'Charizard') => profile({ walker: { species, origin } });
        const mark = (h: Awaited<ReturnType<typeof setup>>) => h.popover()!.querySelector('figcaption app-register-origin-badge .origin-badge');

        it('says "Caught in Cobblemon" under the species of a world peer whose walker the register has from Minecraft', async () => {
            const h = await setup({ profile: caught('minecraft') });
            await h.open();
            expect(mark(h)!.textContent!.trim()).toBe('story.register.mark.minecraft');
            expect(mark(h)!.getAttribute('data-origin')).toBe('minecraft');
        });

        it('is in the figure\'s accessible name, from its caption, and the icon beside the words is decoration', async () => {
            const h = await setup({ profile: caught('minecraft') });
            await h.open();
            const figure = h.popover()!.querySelector('figure.figure')!;
            // A figure is named by its figcaption; the pictures in it are alt="".
            const caption = figure.querySelector('figcaption')!.textContent!.replace(/\s+/g, ' ').trim();
            expect(caption).toBe('Charizard story.register.mark.minecraft');
            expect([...figure.querySelectorAll('img')].every(img => img.getAttribute('alt') === '')).toBe(true);
            expect(mark(h)!.querySelector('lib-icon')!.getAttribute('aria-hidden')).toBe('true');
        });

        it('says "From Twitch" for one brought from brobot', async () => {
            const h = await setup({ profile: caught('brobot') });
            await h.open();
            expect(mark(h)!.textContent!.trim()).toBe('story.register.mark.brobot');
        });

        it.each(['starter', 'raid', 'recruit', 'partner', 'vault'] as const)('marks nothing for a %s', async origin => {
            const h = await setup({ profile: caught(origin) });
            await h.open();
            expect(h.popover()!.querySelector('app-register-origin-badge')).toBeNull();
            expect(h.popover()!.querySelector('figcaption')!.textContent!.trim()).toBe('Charizard');
        });

        it('marks nothing when the register row is about another species than the one walking (a sync behind)', async () => {
            const h = await setup({ profile: caught('minecraft', 'Pikachu') });
            await h.open();
            expect(h.popover()!.querySelector('app-register-origin-badge')).toBeNull();
        });

        it('marks nothing with no server card: a guest answer, or a party peer with no world', async () => {
            const guest = await setup({ profile: { ok: false, reason: 'signed-out' } });
            await guest.open();
            expect(guest.popover()!.querySelector('app-register-origin-badge')).toBeNull();
            TestBed.resetTestingModule();
            document.body.innerHTML = '';

            const party = await setup({ profile: caught('minecraft') });
            await party.open(target({ peerId: 'party-1', worldPeerId: null, partyMate: true }));
            expect(party.load).not.toHaveBeenCalled();
            expect(party.popover()!.querySelector('app-register-origin-badge')).toBeNull();
        });

        it('marks the player\'s own leader from their roster entry, asking the server nothing', async () => {
            const h = await setup({ profile: caught('raid') });
            await h.open(target({ peerId: 'self', worldPeerId: null, own: { rosterId: 'r1', origin: 'minecraft' } }));
            expect(h.load).not.toHaveBeenCalled();
            expect(mark(h)!.textContent!.trim()).toBe('story.register.mark.minecraft');
        });

        it('the rule: own entry first, else the register\'s walker of the same species, else nothing', () => {
            const peer = target();
            expect(playerCardOrigin(peer, { species: 'Charizard', origin: 'minecraft' })).toBe('minecraft');
            expect(playerCardOrigin(peer, { species: 'Charizard', origin: 'starter' })).toBe('starter');
            expect(playerCardOrigin(peer, { species: 'Charmander', origin: 'minecraft' })).toBeNull();
            expect(playerCardOrigin(peer, null)).toBeNull();
            expect(playerCardOrigin(peer, undefined)).toBeNull();
            const own = target({ own: { rosterId: 'r1', origin: 'wild' } });
            expect(playerCardOrigin(own, { species: 'Charizard', origin: 'minecraft' })).toBe('wild');
            expect(playerCardOrigin(target({ own: { rosterId: 'r1', origin: null } }), null)).toBeNull();
        });
    });

    describe('the player Guild line (doc 87 §6)', () => {
        const LAMPS: GuildSummary = {
            id: 7,
            name: 'Lamp Bearers',
            tag: 'LAMP',
            emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
            memberCount: 3,
            openToNewPlayers: false,
            foundedAt: '2026-11-03T00:00:00.000Z',
        };
        const own = () => target({ peerId: 'self', worldPeerId: null, own: { rosterId: 'r1', origin: null } });

        it("names the player's own Guild, its emblem spelled out for a screen reader, read once", async () => {
            const h = await setup({ guild: LAMPS });
            await h.open(own());
            const line = h.popover()!.querySelector('.guild')!;
            expect(line.querySelector('.guild-name')!.textContent!.trim()).toBe('story.player-card.guild story.guild_roll.guild-label Lamp Bearers LAMP');
            const emblem = line.querySelector('app-guild-emblem svg')!;
            expect(emblem.getAttribute('role')).toBe('img');
            expect(emblem.getAttribute('aria-label')).toContain('story.guild_roll.emblem.label');
            expect(h.loadMyGuild).toHaveBeenCalledTimes(1);
            h.card.close();
            await h.settle();
            await h.open(own());
            expect(h.loadMyGuild).toHaveBeenCalledTimes(1);
        });

        it('says nothing for a player in no Guild', async () => {
            const h = await setup();
            await h.open(own());
            expect(h.popover()!.querySelector('.guild')).toBeNull();
        });

        it("names no Guild on a peer's card while the server's card says none", async () => {
            const h = await setup({ guild: LAMPS, profile: profile() });
            await h.open(target());
            expect(h.popover()!.querySelector('.guild')).toBeNull();
            expect(h.loadMyGuild).not.toHaveBeenCalled();
            expect(playerCardGuild(target(), LAMPS, null)).toBeNull();
            expect(playerCardGuild(own(), LAMPS, null)).toBe(LAMPS);
            expect(playerCardGuild(own(), null, LAMPS)).toBeNull();
        });

        const wearing = (guild: GuildMark) => profile({ card: { ...profile().card, guild } });
        const TIDE: GuildMark = { id: 9, name: 'Tidepool Rescue', tag: 'TIDE', emblem: { shape: 'circle', symbol: 'drop', primary: 'sky', secondary: 'ivory' } };
        const markSwitch = (h: Awaited<ReturnType<typeof setup>>) => h.popover()!.querySelector<HTMLInputElement>('.mark-switch input');

        it("names the Guild a peer's card says they wear, and opens that Guild's own card in its place", async () => {
            const h = await setup({ guild: LAMPS, profile: wearing(TIDE) });
            await h.loadMyGuild();
            await h.open(target());
            const line = h.popover()!.querySelector<HTMLButtonElement>('button.guild')!;
            expect(line.textContent!.trim()).toBe('story.player-card.guild story.guild_roll.guild-label Tidepool Rescue TIDE');
            expect(line.getAttribute('aria-haspopup')).toBe('dialog');
            expect(h.popover()!.querySelector('.guildmate')).toBeNull();
            expect(markSwitch(h)).toBeNull();
            line.click();
            await h.settle();
            expect(h.popover()).toBeNull();
            expect(h.openKeyed).toHaveBeenCalledWith(GUILD_ROLL_DIALOG, { data: { guildId: 9 } });
        });

        it('says so in words when it is my Guild too', async () => {
            const h = await setup({ guild: LAMPS, profile: wearing(LAMPS) });
            await h.loadMyGuild();
            await h.open(target());
            expect(h.popover()!.querySelector('.guildmate')!.textContent).toBe('story.player-card.guildmate');
        });

        it('offers no switch on my card while the server does not say whether my Guild shows', async () => {
            const h = await setup({ guild: LAMPS });
            await h.open(own());
            expect(h.popover()!.querySelector('.guild')).not.toBeNull();
            expect(markSwitch(h)).toBeNull();
        });

        it('hides my Guild from others with the switch, and a save that fails puts it back and says why', async () => {
            const h = await setup({ guild: LAMPS, markShown: true });
            await h.open(own());
            expect(markSwitch(h)!.checked).toBe(true);
            expect(document.activeElement).not.toBe(markSwitch(h));
            markSwitch(h)!.click();
            await h.settle();
            expect(h.showMark).toHaveBeenLastCalledWith(false);
            expect(markSwitch(h)!.checked).toBe(false);
            expect(h.notice()).toBe('');

            h.markOutcomes.push('offline');
            markSwitch(h)!.click();
            await h.settle();
            expect(markSwitch(h)!.checked).toBe(false);
            expect(h.notice()).toBe('story.guild_roll.outcome.offline');
        });
    });

    describe("a guildmate's card, over their stand-in in the hall (doc 102 §4 idea 1)", () => {
        const LAMPS: GuildSummary = {
            id: 7, name: 'Lamp Bearers', tag: 'LAMP', emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
            memberCount: 3, openToNewPlayers: false, foundedAt: '2026-11-03T00:00:00.000Z',
        };
        const mate = guildmateCardTargetOf({
            userId: 12, teamName: 'Team Tide', alias: 'Calm Totodile #0031', aliasAvatar: 'Totodile', leaderSpecies: 'Totodile', rankTier: 3, badges: ['playtester'],
        });
        const visit = (h: Awaited<ReturnType<typeof setup>>) => h.popover()!.querySelector<HTMLButtonElement>('button.visit-home');

        it('says who they are off the roster, their Guild included, and asks for no world card', async () => {
            const h = await setup({ guild: LAMPS });
            await h.loadMyGuild();
            await h.open(mate);
            expect(h.popover()!.querySelector('h2')!.textContent!.trim()).toBe('Calm Totodile #0031');
            expect(h.text()).toContain('story.player-card.team Team Tide');
            expect(h.popover()!.querySelector('.guild-name')!.textContent).toContain('Lamp Bearers LAMP');
            expect(h.popover()!.querySelector('.rank')).not.toBeNull();
            expect(h.badgeIds()).toEqual(['playtester']);
            expect(h.load).not.toHaveBeenCalled();
            // Not on this map: nothing that acts on a peer.
            expect(h.inviteButton()).toBeNull();
            expect(h.muteButton()).toBeNull();
            expect(h.reportToggle()).toBeNull();
        });

        it('adds them as a friend by account', async () => {
            const h = await setup({ guild: LAMPS });
            await h.open(mate);
            expect(h.refreshFriends).toHaveBeenCalledOnce();
            h.popover()!.querySelector<HTMLButtonElement>('app-friend-action button')!.click();
            await h.settle();
            expect(h.sendFriend).toHaveBeenCalledWith(12);
            expect(h.notice()).toBe('story.friends.outcome.success');
        });

        it('offers Visit home when their home is open to me: the card goes and the visit is asked for', async () => {
            const h = await setup({ guild: LAMPS, homeOpen: true });
            await h.open(mate);
            expect(h.isHomeOpen).toHaveBeenCalledWith(mate.guildmate);
            expect(visit(h)!.getAttribute('aria-label')).toBe('story.player-card.visit-home.name Calm Totodile #0031');
            visit(h)!.click();
            await h.settle();
            expect(h.popover()).toBeNull();
            expect(h.visitHome).toHaveBeenCalledWith(mate.guildmate);
        });

        it('offers no visit to a closed home, nor on the next card for the last one\'s answer', async () => {
            const closed = await setup({ guild: LAMPS });
            await closed.open(mate);
            expect(visit(closed)).toBeNull();
            TestBed.resetTestingModule();
            const h = await setup({ guild: LAMPS, homeOpen: true });
            await h.open(mate);
            h.isHomeOpen.mockResolvedValue(false);
            await h.open({ ...mate, peerId: 'guildmate:13' });
            expect(visit(h)).toBeNull();
        });
    });

    describe('a guest peer, or one with no world between us', () => {
        it('a signed-out answer: their presence alone, no friend control, no records', async () => {
            const h = await setup({ profile: { ok: false, reason: 'signed-out' } });
            await h.open();
            expect(h.load).toHaveBeenCalledWith('w-stranger');
            expect(h.popover()!.querySelector('h2')!.textContent!.trim()).toBe('Brave Charizard #4821');
            expect(h.popover()!.querySelector('app-friend-action')).toBeNull();
            expect(h.popover()!.querySelector('.stats')).toBeNull();
            expect(h.popover()!.querySelector('.team')).toBeNull();
            // Invite and Mute & hide go through the world and the mute list, not the server's card.
            expect(h.buttons()).toEqual(['story.zosma.invite.button', 'story.zosma.roster.mute', 'story.player-card.close']);
            // The presence's rank and level still show.
            expect(h.text()).toContain('story.player-card.level 24');
        });

        it('a pure-P2P party-mate: the server is never asked, and nothing is offered', async () => {
            const h = await setup({ profile: profile() });
            await h.open(target({ peerId: 'party-1', worldPeerId: null, partyMate: true }, { name: 'Team Ember' }));
            expect(h.load).not.toHaveBeenCalled();
            expect(h.popover()!.querySelector('app-friend-action')).toBeNull();
            expect(h.popover()!.querySelector('.stats')).toBeNull();
        });

        it('an unavailable or rate-limited answer offers nothing either', async () => {
            for (const answer of [{ ok: false, reason: 'unavailable' }, { ok: false, reason: 'rate-limited', retryAt: 1 }] as const) {
                const h = await setup({ profile: answer });
                await h.open();
                expect(h.popover()!.querySelector('app-friend-action')).toBeNull();
                expect(h.popover()!.querySelector('.stats')).toBeNull();
                TestBed.resetTestingModule();
                document.body.innerHTML = '';
            }
        });
    });

    describe('a stranger with a card', () => {
        it('shows their team name under the pseudonym, their records, and Add friend', async () => {
            const h = await setup({ profile: profile() });
            await h.open();
            const root = h.popover()!;
            expect(root.getAttribute('role')).toBe('dialog');
            expect(root.getAttribute('aria-labelledby')).toBe(root.querySelector('h2')!.id);
            expect(root.querySelector('.team')!.textContent!.trim()).toBe('story.player-card.team Team Blaze');
            const rows = [...root.querySelectorAll('.stat')].map(
                row => `${row.querySelector('dt')!.textContent!.trim()} ${row.querySelector('dd')!.textContent!.trim()}`,
            );
            expect(rows).toEqual([
                'story.player-card.stat.dungeons-cleared 1,204',
                'story.player-card.stat.registered 87',
                'story.player-card.stat.joined March 2026',
            ]);
            expect(root.querySelector('app-friend-action')).not.toBeNull();
            expect(h.buttons()).toEqual([
                'story.friends.action.add', 'story.zosma.invite.button', 'story.zosma.roster.mute',
                'story.friends.block.label', 'story.player-card.report.open', 'story.player-card.close',
            ]);
            // Each record is a tile with its icon, decorative beside the words.
            expect([...root.querySelectorAll('.stat dt lib-icon')].map(icon => icon.getAttribute('aria-hidden'))).toEqual([
                'true', 'true', 'true',
            ]);
            // Add friend is the card's main action: the filled primary button.
            const add = root.querySelector<HTMLButtonElement>('app-friend-action button.action')!;
            expect(add.getAttribute('data-variant')).toBe('primary');
            expect(h.closeButton()!.getAttribute('data-variant')).toBe('secondary');
        });

        it('Accept is primary too, and Decline stays secondary', async () => {
            const h = await setup({ profile: profile({ relation: 'incoming', requestId: 9 }) });
            await h.open();
            const variants = [...h.popover()!.querySelectorAll('app-friend-action button.action')].map(b => b.getAttribute('data-variant'));
            expect(variants).toEqual(['primary', 'secondary']);
        });

        it.each<[WorldPlayerRelation, number | null, string[], string | null]>([
            ['none', null, ['story.friends.action.add', ...WORLD, 'story.friends.block.label', 'story.player-card.report.open', 'story.player-card.close'], null],
            ['friend', null, [...WORLD, 'story.friends.block.label', 'story.player-card.report.open', 'story.player-card.close'], 'story.friends.action.friends'],
            ['outgoing', 9, [...WORLD, 'story.friends.block.label', 'story.player-card.report.open', 'story.player-card.close'], 'story.friends.action.sent'],
            ['incoming', 9, ['story.friends.action.accept', 'story.friends.action.decline', ...WORLD, 'story.friends.block.label', 'story.player-card.report.open', 'story.player-card.close'], null],
            // Your own account met in a world: nothing to befriend, invite, mute or report.
            ['self', null, ['story.player-card.close'], null],
        ])('relation %s: offers what that relation allows', async (relation, requestId, expected, status) => {
            const h = await setup({ profile: profile({ relation, requestId }) });
            await h.open();
            expect(h.buttons()).toEqual(expected);
            const shown = h.popover()!.querySelector('app-friend-action .status')?.textContent?.trim() ?? null;
            expect(shown).toBe(status);
        });

        it('speaks the friend outcome in its one polite live region, there from the first frame', async () => {
            const h = await setup({ profile: profile() });
            await h.open();
            const live = h.popover()!.querySelectorAll('[role="status"]');
            expect(live).toHaveLength(1);
            expect(live[0].textContent!.trim()).toBe('');
            h.popover()!.querySelector<HTMLButtonElement>('app-friend-action button')!.click();
            await h.settle();
            expect(h.sendToWorldPeer).toHaveBeenCalledWith('card.tok.en');
            expect(h.popover()!.querySelector('[role="status"]')).toBe(live[0]);
            expect(live[0].textContent!.trim()).toBe('story.friends.outcome.success');
            // The relation moved, so the cached card is dropped for the next open.
            expect(h.forget).toHaveBeenCalledWith('w-stranger');
        });

        it('hides every null record, and the record list with them', async () => {
            const h = await setup({ profile: profile({ stats: NO_STATS }) });
            await h.open();
            expect(h.popover()!.querySelector('.stats')).toBeNull();
            // The friend action is still there: it rides the card, not the records.
            expect(h.popover()!.querySelector('app-friend-action')).not.toBeNull();
            TestBed.resetTestingModule();
            document.body.innerHTML = '';

            const some = await setup({ profile: profile({ stats: { ...NO_STATS, registered: 4 } }) });
            await some.open();
            const rows = [...some.popover()!.querySelectorAll('.stat dt')].map(dt => dt.textContent!.trim());
            expect(rows).toEqual(['story.player-card.stat.registered']);
        });

        it('a party-mate in the world: their team name is the heading already, so it is not repeated', async () => {
            const h = await setup({ profile: profile() });
            await h.open(target({ peerId: 'party-1', worldPeerId: 'w-1', partyMate: true }, { name: 'Team Blaze' }));
            expect(h.load).toHaveBeenCalledWith('w-1');
            expect(h.popover()!.querySelector('.team')).toBeNull();
            expect(h.popover()!.querySelector('app-friend-action')).not.toBeNull();
        });

        it('an answer that lands after the card moved to someone else is dropped', async () => {
            let answer!: (result: WorldPeerProfileResult) => void;
            const h = await setup();
            h.load.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
            await h.open();
            await h.open(target({ peerId: 'party-1', worldPeerId: null, partyMate: true }, { name: 'Team Ember' }));
            answer(profile());
            await h.settle();
            expect(h.popover()!.querySelector('app-friend-action')).toBeNull();
        });
    });

    describe('the figure', () => {
        it("is the map's snapshot when there is one", async () => {
            const h = await setup({ portrait: true });
            await h.open(target({ figure: 'data:image/png;base64,AAAA' }));
            const img = h.popover()!.querySelector<HTMLImageElement>('.figure img')!;
            expect(img.getAttribute('src')).toBe('data:image/png;base64,AAAA');
            expect(img.classList).toContain('figure-art');
        });

        /** jsdom decodes no image: give it a natural size and fire its load, as a browser would. */
        const loadImage = async (h: Awaited<ReturnType<typeof setup>>, width: number, height: number) => {
            const img = h.popover()!.querySelector<HTMLImageElement>('.figure img')!;
            Object.defineProperty(img, 'naturalWidth', { configurable: true, value: width });
            Object.defineProperty(img, 'naturalHeight', { configurable: true, value: height });
            img.dispatchEvent(new Event('load'));
            await h.settle();
            return img;
        };

        it('is hidden until measured, then drawn at a whole-number scale of at least 3x', async () => {
            const h = await setup({ portrait: true });
            await h.open(target({ figure: 'data:image/png;base64,AAAA' }));
            const img = h.popover()!.querySelector<HTMLImageElement>('.figure img')!;
            expect(img.classList).not.toContain('sized');
            // A 24x32 sprite: the scale fits the stage (7em at jsdom's 16px font
            // is 112px: 3x), whole pixels each way.
            await loadImage(h, 24, 32);
            expect(img.classList).toContain('sized');
            const scale = playerCardFigureScale(24, 32, 16 * 7);
            expect(scale).toBe(3);
            expect(img.style.width).toBe(`${24 * scale}px`);
            expect(img.style.height).toBe(`${32 * scale}px`);
            // The idle bob travels one sprite pixel.
            expect(h.popover()!.querySelector<HTMLElement>('.stage')!.style.getPropertyValue('--figure-px')).toBe(`${scale}px`);
        });

        it('a redraw keeps the last size until it loads, so the figure never blinks out; a new opening starts unmeasured', async () => {
            const h = await setup({ portrait: true });
            await h.open(target({ figure: 'data:image/png;base64,AAAA' }));
            const img = await loadImage(h, 24, 32);
            h.card.setFigure(h.card.opening(), 'data:image/png;base64,BBBB');
            await h.settle();
            expect(img.classList).toContain('sized');
            expect(img.style.width).toBe('72px');
            await loadImage(h, 30, 36);
            expect(img.style.width).toBe('90px');
            await h.open(target({ figure: 'data:image/png;base64,CCCC' }));
            expect(h.popover()!.querySelector('.figure img')!.classList).not.toContain('sized');
        });

        it('that portrait is their own: the arrived form, the alternate colors, the female forme', async () => {
            const drawn = async (presence: Partial<PlayerCardTarget['presence']>) => {
                TestBed.resetTestingModule();
                const h = await setup({ portrait: true });
                await h.open(target({}, presence));
                const [dexId, variant] = h.portraits.preloadTraits.mock.calls.at(-1) as unknown as [string, { path: string }];
                return `${dexId}/${variant.path}`;
            };
            expect(await drawn({ species: 'Unown', looks: { arrivedAs: { name: 'Unown-B' } } })).toBe('0201/0001');
            expect(await drawn({ species: 'Bulbasaur', looks: { look: 1 } })).toBe('0001/0001');
            expect(await drawn({ species: 'Meowstic-F' })).toBe('0678/0000/0000/0002');
        });

        it('is the species portrait while there is no snapshot', async () => {
            const h = await setup({ portrait: true });
            await h.open();
            expect(h.popover()!.querySelector<HTMLImageElement>('.figure img.portrait')!.getAttribute('src'))
                .toBe('https://cdn.test/portrait.png');
            // …and the snapshot replaces it when the map has drawn it.
            h.card.setFigure(h.card.opening(), 'data:image/png;base64,BBBB');
            await h.settle();
            expect(h.popover()!.querySelector('.figure img')!.getAttribute('src')).toBe('data:image/png;base64,BBBB');
        });

        it('with no portrait either: the art note, never a placeholder picture', async () => {
            const h = await setup({ portrait: false });
            // A species with no sprites and no portrait reads "No art yet".
            await h.open(target({}, { species: 'NotASpeciesAtAll' }));
            expect(h.popover()!.querySelector('.figure img')).toBeNull();
            expect(h.popover()!.querySelector('app-species-art-note')!.textContent!.trim()).toBe('speciesArt.none');
            expect(h.popover()!.querySelector('.figure figcaption')!.textContent!.trim()).toBe('NotASpeciesAtAll');
        });
    });

    describe('focus and closing', () => {
        it('a click or tap opening moves focus to its first control too, and holds the map (owner 2026-12-06)', async () => {
            const h = await setup();
            await h.open(target(), 'pointer');
            const first = h.popover()!.querySelector('button');
            expect(first).not.toBeNull();
            expect(document.activeElement).toBe(first);
            expect(h.card.capturesInput()).toBe(true);
            expect(h.claims).toHaveLength(1);
        });

        it('a key or pad opening moves focus in, and the card captures input', async () => {
            const h = await setup();
            await h.open(target(), 'key');
            // A stranger's first control is Invite (#6461); with nothing else on offer, Close.
            expect(document.activeElement).toBe(h.inviteButton());
            expect(h.card.capturesInput()).toBe(true);
            TestBed.resetTestingModule();
            document.body.innerHTML = '';

            const party = await setup();
            await party.open(target({ peerId: 'party-1', worldPeerId: null, partyMate: true }, { name: 'Team Ember' }), 'key');
            expect(document.activeElement).toBe(party.closeButton());
        });

        it('Escape closes it and gives focus back to the game', async () => {
            const h = await setup();
            await h.open(target(), 'key');
            h.closeButton()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            await h.settle();
            expect(h.card.isOpen()).toBe(false);
            expect(h.popover()).toBeNull();
            expect(document.activeElement).toBe(document.body);
            expect(h.card.capturesInput()).toBe(false);
        });

        it('pad B (through its claim) closes it and gives focus back', async () => {
            const h = await setup();
            await h.open(target(), 'key');
            expect(h.claims).toHaveLength(1);
            expect(h.claims[0].element).toBe(h.popover());
            await h.padB();
            expect(h.card.isOpen()).toBe(false);
            expect(document.activeElement).toBe(document.body);
            expect(h.claims).toHaveLength(0);
        });

        it('claims the pad while it holds focus, and gives it back when focus leaves', async () => {
            const h = await setup();
            await h.open(target(), 'key');
            expect(h.claims).toHaveLength(1);
            (document.activeElement as HTMLElement).blur();
            await h.settle();
            expect(h.claims).toHaveLength(0);
        });

        it('the Close button closes it', async () => {
            const h = await setup();
            await h.open(target(), 'pointer');
            h.closeButton()!.click();
            await h.settle();
            expect(h.card.isOpen()).toBe(false);
        });

        it('focus leaving the card does not let the map walk again: only closing the card does', async () => {
            const h = await setup();
            await h.open(target(), 'key');
            expect(h.card.capturesInput()).toBe(true);
            h.closeButton()!.blur();
            await h.settle();
            expect(h.card.isOpen()).toBe(true);
            expect(h.card.capturesInput()).toBe(true);
            h.closeButton()!.click();
            await h.settle();
            expect(h.card.capturesInput()).toBe(false);
        });

        it('names the pad button on Close while a pad is in hand', async () => {
            const h = await setup();
            h.device.set('gamepad');
            await h.open();
            expect(h.closeButton()!.querySelector('.glyph[aria-hidden="true"]')!.textContent).toBe('Ⓑ');
        });

        it('gives the pad back when it goes', async () => {
            const h = await setup();
            await h.open(target(), 'key');
            expect(h.claims).toHaveLength(1);
            h.fixture.destroy();
            expect(h.claims).toHaveLength(0);
        });

        it('gives the pad back when the map takes the card down under it', async () => {
            const h = await setup();
            const opening = await h.open(target(), 'key');
            h.card.close(opening);
            await h.settle();
            expect(h.claims).toHaveLength(0);
        });
    });

    describe('your own card, and Edit look (#4561)', () => {
        const FREE_HAT = ACCESSORIES.find(def => def.slot === 'hat' && !isEarnedAccessory(def))!;
        const EARNED = ACCESSORIES.filter(def => def.slot === 'hat' && isEarnedAccessory(def));
        const OWNED_HAT = EARNED[0];
        const UNOWNED_HAT = EARNED[1];
        const own = (presence: Partial<PlayerCardTarget['presence']> = {}) =>
            target({ peerId: 'self', worldPeerId: null, own: { rosterId: 'leader-1', origin: null } }, { name: 'Team Me', ...presence });
        /** A figure source that answers each look with a picture naming it. */
        const figures = () => vi.fn(async (ids: readonly string[]) => `data:image/png;base64,${ids.join('+') || 'bare'}`);
        const figureSrc = (h: Awaited<ReturnType<typeof setup>>) =>
            h.popover()?.querySelector<HTMLImageElement>('img.figure-art')?.getAttribute('src') ?? null;

        it('is the same card, with Edit look and no friend action, and asks the server nothing', async () => {
            const h = await setup({ profile: profile() });
            await h.open(own());
            expect(h.text()).toContain('Team Me');
            expect(h.editLook()).not.toBeNull();
            expect(h.editLook()!.getAttribute('aria-expanded')).toBe('false');
            expect(h.popover()!.querySelector('app-friend-action')).toBeNull();
            expect(h.load).not.toHaveBeenCalled();
        });

        it("a peer's card has no Edit look", async () => {
            const h = await setup({ profile: profile() });
            await h.open(target());
            expect(h.editLook()).toBeNull();
        });

        it('lists, by slot, "none" and only the pieces the player may wear', async () => {
            const h = await setup({ owned: [OWNED_HAT.id] });
            await h.open(own({ accessories: [FREE_HAT.id] }));
            h.editLook()!.click();
            await h.settle();
            expect(h.ownedRead).toHaveBeenCalledOnce();
            expect(h.editLook()!.getAttribute('aria-expanded')).toBe('true');
            expect(h.editLook()!.textContent).toContain('story.player-card.look.done');
            const legends = [...h.popover()!.querySelectorAll('fieldset legend')].map(el => el.textContent!.trim());
            expect(legends).toEqual(['story.wardrobe.hat', 'story.wardrobe.face', 'story.wardrobe.neck']);
            expect(h.radio('', 'hat')).not.toBeNull();
            expect(h.radio(FREE_HAT.id, 'hat')!.checked).toBe(true);
            expect(h.radio(OWNED_HAT.id, 'hat')).not.toBeNull();
            expect(h.radio(UNOWNED_HAT.id, 'hat')).toBeNull();
            // Each piece is named in words, beside a swatch of its own pixels.
            const row = h.radio(OWNED_HAT.id, 'hat')!.closest('label')!;
            expect(row.textContent).toContain(`story.wardrobe.${OWNED_HAT.id}`);
            expect(row.querySelector('svg.swatch rect')).not.toBeNull();
            // The records give way to the pieces.
            expect(h.popover()!.querySelector('dl.stats')).toBeNull();
        });

        it('putting a piece on redraws the figure at once and saves it for the leader', async () => {
            const h = await setup({ owned: [OWNED_HAT.id] });
            const draw = figures();
            await h.open(own(), 'key', draw);
            expect(figureSrc(h)).toBe('data:image/png;base64,bare');
            h.editLook()!.click();
            await h.settle();
            h.radio(OWNED_HAT.id, 'hat')!.click();
            await h.settle();
            expect(draw).toHaveBeenLastCalledWith([OWNED_HAT.id], {});
            expect(figureSrc(h)).toBe(`data:image/png;base64,${OWNED_HAT.id}`);
            expect(h.card.target()!.presence.accessories).toEqual([OWNED_HAT.id]);
            expect(h.wear).toHaveBeenCalledWith('leader-1', [OWNED_HAT.id]);
            // …and "none" takes it off again.
            h.radio('', 'hat')!.click();
            await h.settle();
            expect(figureSrc(h)).toBe('data:image/png;base64,bare');
            expect(h.wear).toHaveBeenLastCalledWith('leader-1', []);
        });

        it('a look that fails to save puts the last saved one back, and says so', async () => {
            const h = await setup();
            const draw = figures();
            await h.open(own(), 'key', draw);
            h.editLook()!.click();
            await h.settle();
            h.wearResults.push(false);
            h.radio(FREE_HAT.id, 'hat')!.click();
            await h.settle();
            expect(h.card.target()!.presence.accessories).toEqual([]);
            expect(figureSrc(h)).toBe('data:image/png;base64,bare');
            expect(h.popover()!.querySelector('[role="status"]')!.textContent).toContain('story.player-card.look.save-error');
        });

        it('a hat swapped for another keeps the saved nudge, and a failed save puts the nudge back with the look (parent #7316)', async () => {
            const hat = { hat: { x: 2, y: -1, rotation: 15, layer: 'behind' as const } };
            const h = await setup({ owned: [OWNED_HAT.id] });
            const draw = figures();
            await h.open(own({ accessories: [FREE_HAT.id], fit: hat }), 'key', draw);
            expect(draw).toHaveBeenLastCalledWith([FREE_HAT.id], hat);
            h.editLook()!.click();
            await h.settle();
            h.radio(OWNED_HAT.id, 'hat')!.click();
            await h.settle();
            expect(draw).toHaveBeenLastCalledWith([OWNED_HAT.id], hat);
            expect(h.card.target()!.presence.fit).toEqual(hat);
            // "No hat" drops the nudge; the save fails, so the hat comes back nudged.
            h.wearResults.push(false);
            h.radio('', 'hat')!.click();
            await h.settle();
            expect(draw).toHaveBeenCalledWith([], {});
            expect(h.card.target()!.presence.accessories).toEqual([OWNED_HAT.id]);
            expect(h.card.target()!.presence.fit).toEqual(hat);
            expect(draw).toHaveBeenLastCalledWith([OWNED_HAT.id], hat);
        });

        it('a wardrobe that cannot be read leaves Edit look shut, and says so', async () => {
            const h = await setup();
            h.ownedRead.mockRejectedValueOnce(new Error('closed'));
            await h.open(own());
            h.editLook()!.click();
            await h.settle();
            expect(h.editLook()!.getAttribute('aria-expanded')).toBe('false');
            expect(h.popover()!.querySelector('[role="status"]')!.textContent).toContain('story.player-card.look.load-error');
        });

        it("the own card's first control is Edit look, focused on a click on the walker", async () => {
            const h = await setup();
            await h.open(own(), 'pointer');
            expect(document.activeElement).toBe(h.editLook());
        });

        it('moves focus to the piece worn in the first slot, when focus is in the card', async () => {
            const h = await setup();
            await h.open(own({ accessories: [FREE_HAT.id] }), 'key');
            expect(document.activeElement).toBe(h.editLook());
            h.editLook()!.click();
            await h.settle();
            expect(document.activeElement).toBe(h.radio(FREE_HAT.id, 'hat'));
            expect(h.card.capturesInput()).toBe(true);
        });

        it('Escape and B leave Edit look first, with focus back on its toggle; then they close the card', async () => {
            const h = await setup();
            await h.open(own(), 'key');
            h.editLook()!.click();
            await h.settle();
            const piece = h.radio(FREE_HAT.id, 'hat')!;
            piece.focus();
            piece.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            await h.settle();
            expect(h.card.isOpen()).toBe(true);
            expect(h.radios()).toEqual([]);
            expect(document.activeElement).toBe(h.editLook());
            expect(h.card.capturesInput()).toBe(true);

            h.editLook()!.click();
            await h.settle();
            await h.padB();
            expect(h.card.isOpen()).toBe(true);
            expect(document.activeElement).toBe(h.editLook());
            await h.padB();
            expect(h.card.isOpen()).toBe(false);
        });

        it('names the pad button on Done while Edit look is open, on Close otherwise', async () => {
            const h = await setup();
            h.device.set('gamepad');
            await h.open(own());
            expect(h.closeButton()!.querySelector('.glyph')).not.toBeNull();
            expect(h.editLook()!.querySelector('.glyph')).toBeNull();
            h.editLook()!.click();
            await h.settle();
            expect(h.closeButton()!.querySelector('.glyph')).toBeNull();
            expect(h.editLook()!.querySelector('.glyph')!.textContent).toBe('Ⓑ');
        });

        it('a new opening starts with Edit look shut', async () => {
            const h = await setup();
            await h.open(own());
            h.editLook()!.click();
            await h.settle();
            await h.open(own());
            expect(h.editLook()!.getAttribute('aria-expanded')).toBe('false');
            expect(h.radios()).toEqual([]);
        });

        it("an opening asked for in Edit look (Smeargle's studio) starts with it open, focus on the worn piece", async () => {
            const h = await setup({ owned: [OWNED_HAT.id] });
            await h.open(own({ accessories: [OWNED_HAT.id] }), 'key', figures(), { editLook: true });
            await h.settle();
            expect(h.ownedRead).toHaveBeenCalledOnce();
            expect(h.editLook()!.getAttribute('aria-expanded')).toBe('true');
            expect(h.radio(OWNED_HAT.id, 'hat')!.checked).toBe(true);
            expect(document.activeElement).toBe(h.radio(OWNED_HAT.id, 'hat'));
            // Done leaves it as from any other opening, and the card stays up.
            h.editLook()!.click();
            await h.settle();
            expect(h.editLook()!.getAttribute('aria-expanded')).toBe('false');
            expect(h.card.isOpen()).toBe(true);
            // The next opening, asked for plainly, starts shut.
            await h.open(own(), 'key');
            expect(h.editLook()!.getAttribute('aria-expanded')).toBe('false');
        });

        it("Edit look asked for on a peer's card is ignored: it has none", async () => {
            const h = await setup({ profile: profile() });
            await h.open(target(), 'key', undefined, { editLook: true });
            expect(h.card.opensInLook()).toBe(false);
            expect(h.editLook()).toBeNull();
            expect(h.ownedRead).not.toHaveBeenCalled();
        });

        describe('Adjust (owner 2026-12-23)', () => {
            const NUDGED = { hat: { x: 2, y: -3, rotation: 0, layer: 'auto' as const } };
            const openLook = async (h: Awaited<ReturnType<typeof setup>>, card = own({ accessories: [FREE_HAT.id] }), draw = figures()) => {
                await h.open(card, 'key', draw);
                h.editLook()!.click();
                await h.settle();
                return draw;
            };

            it('is there in Edit look only, once the pieces are in', async () => {
                const h = await setup();
                await h.open(own());
                expect(h.adjust()).toBeNull();
                h.editLook()!.click();
                await h.settle();
                expect(h.adjust()!.textContent!.trim()).toBe('story.wardrobe.tab.adjust');
                h.editLook()!.click();
                await h.settle();
                expect(h.adjust()).toBeNull();
            });

            it("opens the wardrobe on its Adjust tab for the card's Pokémon, by its nickname when it has one", async () => {
                const h = await setup();
                await openLook(h);
                h.adjust()!.click();
                // It holds focus before the dialog opens, which is where the dialog gives it back.
                expect(document.activeElement).toBe(h.adjust());
                // A second press while it opens opens no second one.
                h.adjust()!.click();
                await h.settle();
                expect(h.wardrobes).toHaveLength(1);
                expect(h.wardrobes[0].component).toBe(WardrobeDialogComponent);
                expect(h.wardrobes[0].config.data).toEqual({ rosterId: 'leader-1', species: 'Charizard', tab: 'adjust' });
                h.wardrobes[0].closed.next(undefined);
                await openLook(h, { ...own(), own: { rosterId: 'leader-1', origin: null, nickname: 'Blaze' } });
                h.adjust()!.click();
                await h.settle();
                expect(h.wardrobes[1].config.data.species).toBe('Blaze');
            });

            it("waits for Edit look's own save, so the wardrobe never starts from an older look", async () => {
                const h = await setup();
                await openLook(h);
                let written!: () => void;
                h.settled.mockReturnValueOnce(new Promise<undefined>(resolve => (written = () => resolve(undefined))));
                h.adjust()!.click();
                await h.settle();
                expect(h.wardrobes).toHaveLength(0);
                written();
                await h.settle();
                expect(h.wardrobes).toHaveLength(1);
            });

            it('opens nothing when the card closed, or left Edit look, while it waited', async () => {
                const h = await setup();
                await openLook(h);
                let written!: () => void;
                h.settled.mockReturnValueOnce(new Promise<undefined>(resolve => (written = () => resolve(undefined))));
                h.adjust()!.click();
                h.editLook()!.click();
                written();
                await h.settle();
                expect(h.wardrobes).toHaveLength(0);
                // …and Adjust still works the next time.
                h.editLook()!.click();
                await h.settle();
                h.adjust()!.click();
                await h.settle();
                expect(h.wardrobes).toHaveLength(1);
            });

            it("a save in it is the card's look at once, and what Edit look goes on from", async () => {
                const h = await setup({ owned: [OWNED_HAT.id] });
                const draw = await openLook(h);
                h.adjust()!.click();
                await h.settle();
                // Pieces changed there too: the wardrobe has both tabs.
                h.wardrobes[0].closed.next({ ids: [OWNED_HAT.id], fit: NUDGED });
                await h.settle();
                expect(draw).toHaveBeenLastCalledWith([OWNED_HAT.id], NUDGED);
                expect(h.radio(OWNED_HAT.id, 'hat')!.checked).toBe(true);
                expect(h.wear).not.toHaveBeenCalled();
                // The next piece is put on over that look; when it fails to save, that look comes back, nudge and all.
                h.wearResults.push(false);
                h.radio(FREE_HAT.id, 'hat')!.click();
                await h.settle();
                expect(h.wear).toHaveBeenLastCalledWith('leader-1', [FREE_HAT.id]);
                expect(h.card.target()!.presence.accessories).toEqual([OWNED_HAT.id]);
                expect(h.card.target()!.presence.fit).toEqual(NUDGED);
            });

            it('a cancel changes nothing', async () => {
                const h = await setup();
                const draw = await openLook(h);
                const drawn = draw.mock.calls.length;
                h.adjust()!.click();
                await h.settle();
                h.wardrobes[0].closed.next(undefined);
                await h.settle();
                expect(draw.mock.calls).toHaveLength(drawn);
                expect(h.card.target()!.presence.accessories).toEqual([FREE_HAT.id]);
            });

            it('Escape on it leaves Edit look with focus on the toggle, never dropped', async () => {
                const h = await setup();
                await openLook(h);
                h.adjust()!.focus();
                h.adjust()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
                await h.settle();
                expect(h.adjust()).toBeNull();
                expect(document.activeElement).toBe(h.editLook());
            });
        });

        it('on a portrait phone, the pieces are in the band sheet', async () => {
            const h = await setup({ portraitTouch: true });
            await h.open(own(), 'key');
            const sheet = () => document.querySelector<HTMLElement>('.pmd-band-sheet-pane lib-game-popover.player-card');
            sheet()!.querySelector<HTMLButtonElement>('button.edit-look')!.click();
            await h.settle();
            expect(sheet()!.querySelectorAll('.look input[type=radio]').length).toBeGreaterThan(3);
        });
    });

    describe('Invite and Mute & hide (doc 50 §7a.2, §10.3, #6461)', () => {
        it("a stranger's card offers both, as secondary buttons whose names say who", async () => {
            const h = await setup({ profile: profile() });
            await h.open();
            const invite = h.inviteButton()!;
            const mute = h.muteButton()!;
            expect(invite.getAttribute('data-variant')).toBe('secondary');
            expect(mute.getAttribute('data-variant')).toBe('secondary');
            expect(invite.getAttribute('aria-label')).toBe('story.zosma.invite.button-aria Brave Charizard #4821');
            expect(mute.getAttribute('aria-label')).toBe('story.zosma.roster.mute-aria Brave Charizard #4821');
            expect(invite.getAttribute('aria-disabled')).toBeNull();
        });

        it('a party-mate, a pure-P2P party-mate and your own card offer neither', async () => {
            const cases: PlayerCardTarget[] = [
                target({ peerId: 'party-1', worldPeerId: 'w-1', partyMate: true }, { name: 'Team Blaze' }),
                target({ peerId: 'party-1', worldPeerId: null, partyMate: true }, { name: 'Team Ember' }),
                target({ peerId: 'self', worldPeerId: null, own: { rosterId: 'r1', origin: null } }),
            ];
            for (const subject of cases) {
                const h = await setup({ profile: profile() });
                await h.open(subject);
                expect(h.inviteButton()).toBeNull();
                expect(h.muteButton()).toBeNull();
                TestBed.resetTestingModule();
                document.body.innerHTML = '';
            }
        });

        it('a stranger with no world between us is offered neither', async () => {
            const h = await setup();
            await h.open(target({ worldPeerId: null }));
            expect(h.inviteButton()).toBeNull();
            expect(h.muteButton()).toBeNull();
        });

        it('a muted name gets no Invite: a mute is an invite block', async () => {
            const h = await setup({ profile: profile(), muted: ['Brave Charizard #4821'] });
            await h.open();
            expect(h.inviteButton()).toBeNull();
        });

        it("Invite goes to their world id; while it is out the button is aria-disabled, and each answer is spoken", async () => {
            const h = await setup({ profile: profile() });
            await h.open(target(), 'key');
            const live = h.popover()!.querySelector('[role="status"]')!;
            h.inviteButton()!.click();
            await h.settle();
            expect(h.invite).toHaveBeenCalledWith('w-stranger');
            expect(h.inviteButton()!.getAttribute('aria-disabled')).toBe('true');
            expect(h.notice()).toBe('story.zosma.invite.status.pending Brave Charizard #4821');
            // A second press while it is out sends nothing.
            h.inviteButton()!.click();
            await h.settle();
            expect(h.invite).toHaveBeenCalledTimes(1);

            h.setInvite('w-stranger', 'declined');
            await h.settle();
            expect(h.inviteButton()!.getAttribute('aria-disabled')).toBeNull();
            // The card's one live region, the same node from the first frame.
            expect(h.popover()!.querySelector('[role="status"]')).toBe(live);
            expect(h.notice()).toBe('story.zosma.invite.status.declined Brave Charizard #4821');
        });

        it('an answer that stood before the card opened is not spoken; a change on this opening is', async () => {
            const h = await setup({ profile: profile() });
            h.setInvite('w-stranger', 'no-answer');
            await h.open();
            expect(h.notice()).toBe('');
            h.setInvite('w-stranger', 'joined');
            await h.settle();
            expect(h.notice()).toBe('story.zosma.invite.status.joined Brave Charizard #4821');
        });

        it('a rejected invite reaches the crash reporter, named', async () => {
            const h = await setup({ profile: profile() });
            h.invite.mockImplementationOnce(() => Promise.reject(new Error('boom')));
            await h.open();
            h.inviteButton()!.click();
            await h.settle();
            expect(TestBed.inject(CrashReportService).reportRejection).toHaveBeenCalledWith('PlayerCard.invite');
        });

        it('Mute & hide mutes their pseudonym, says so on the page, and closes the card with focus released', async () => {
            const h = await setup({ profile: profile() });
            await h.open(target(), 'key');
            const mute = h.muteButton()!;
            mute.focus();
            mute.click();
            await h.settle();
            expect(h.toggleMute).toHaveBeenCalledTimes(1);
            expect(h.toggleMute).toHaveBeenCalledWith('Brave Charizard #4821');
            expect(h.muted().has('Brave Charizard #4821')).toBe(true);
            expect(h.announce).toHaveBeenCalledWith('story.player-card.muted Brave Charizard #4821', 'polite');
            expect(h.card.target()).toBeNull();
            expect(h.popover()).toBeNull();
            expect(h.claims).toHaveLength(0);
        });

        it('both step aside while the reason picker is open, as Add friend does', async () => {
            const h = await setup({ profile: profile() });
            await h.open();
            h.reportToggle()!.click();
            await h.settle();
            expect(h.inviteButton()).toBeNull();
            expect(h.muteButton()).toBeNull();
            h.reportToggle()!.click();
            await h.settle();
            expect(h.inviteButton()).not.toBeNull();
            expect(h.muteButton()).not.toBeNull();
        });
    });

    describe('Message and Block (doc 84 §4.2, §4.3)', () => {
        const friendRow = (userId: number, extra: Partial<Friend> = {}): Friend => ({
            userId, teamName: 'Team Blaze', alias: 'Brave Charizard #4821', aliasAvatar: 'Charizard',
            leaderSpecies: 'Charizard', rankTier: 3, since: '2026-12-01', ...extra,
        });
        const NAME = 'Brave Charizard #4821';
        const messageButton = () => document.querySelector<HTMLButtonElement>('.player-card button.message');
        const blockButton = () => document.querySelector<HTMLButtonElement>('.player-card button.block');

        it('an online friend gets Message, which closes the card and opens the chat on them', async () => {
            const ui = await setup({ profile: profile({ relation: 'friend' }), friends: [friendRow(5, { alias: 'Calm Bea #0043' }), friendRow(42)], online: [42] });
            await ui.open();
            expect(messageButton()?.getAttribute('aria-label')).toBe(`story.friends.message.name ${NAME}`);
            ui.openFriendChat.mockImplementation(() => {
                expect(ui.card.isOpen(), 'the card is gone first').toBe(false);
                return true;
            });
            messageButton()!.click();
            await ui.settle();
            expect(ui.openFriendChat).toHaveBeenCalledExactlyOnceWith(42);
        });

        it.each([
            ['offline', { profile: profile({ relation: 'friend' }), friends: [friendRow(42)] }],
            ['a stranger', { profile: profile(), friends: [friendRow(42)], online: [42] }],
            ['two friends of one name', { profile: profile({ relation: 'friend' }), friends: [friendRow(42), friendRow(43)], online: [42, 43] }],
        ] as const)('no Message: %s', async (_why, options) => {
            const ui = await setup(options);
            await ui.open();
            expect(messageButton()).toBeNull();
            expect(blockButton()).not.toBeNull();
        });

        it('Block needs the server\'s card: never for a guest, or on your own', async () => {
            const ui = await setup();
            await ui.open();
            expect(blockButton()).toBeNull();
            ui.load.mockResolvedValue(profile({ relation: 'self' }));
            await ui.open(target({ peerId: 'w-me', worldPeerId: 'w-me' }));
            expect(blockButton()).toBeNull();
        });

        it('a stranger: asks, blocks by card token, mutes them, says so and closes', async () => {
            const ui = await setup({ profile: profile() });
            await ui.open();
            blockButton()!.click();
            await ui.settle();
            expect(ui.confirm).toHaveBeenCalledExactlyOnceWith({
                title: `story.friends.block.title ${NAME}`,
                body: `story.friends.block.body-stranger ${NAME}`,
                confirmLabel: 'story.friends.block.confirm',
                cancelLabel: 'story.friends.block.cancel',
                defaultTo: 'cancel',
            });
            expect(ui.blockWorldPeer).toHaveBeenCalledExactlyOnceWith('card.tok.en');
            expect(ui.block).not.toHaveBeenCalled();
            expect(ui.mute).toHaveBeenCalledExactlyOnceWith(NAME);
            expect(ui.forget).toHaveBeenCalledWith('w-stranger');
            expect(ui.announce).toHaveBeenCalledWith(`story.friends.block.done ${NAME}`, 'polite');
            expect(ui.card.isOpen()).toBe(false);
        });

        it('a card left open blocks with a token that is still live', async () => {
            const ui = await setup({ profile: profile() });
            await ui.open();
            ui.load.mockResolvedValue(profile({ token: 'new.tok.en' }));
            blockButton()!.click();
            await ui.settle();
            expect(ui.blockWorldPeer).toHaveBeenCalledExactlyOnceWith('new.tok.en');
        });

        it('a friend: the question says the friendship ends, and it goes by account id', async () => {
            const ui = await setup({ profile: profile({ relation: 'friend' }), friends: [friendRow(42)] });
            await ui.open();
            blockButton()!.click();
            await ui.settle();
            expect(ui.confirm.mock.calls[0][0].body).toBe(`story.friends.block.body ${NAME}`);
            expect(ui.block).toHaveBeenCalledExactlyOnceWith(42);
            expect(ui.blockWorldPeer).not.toHaveBeenCalled();
        });

        it('a party-mate is muted by their pseudonym, the name a stranger has in the world', async () => {
            const ui = await setup({ profile: profile() });
            await ui.open(target({ peerId: 'p-mate', partyMate: true }, { name: 'Team Blaze' }));
            blockButton()!.click();
            await ui.settle();
            expect(ui.mute).toHaveBeenCalledExactlyOnceWith(NAME);
        });

        it('Cancel, or an account that changed under the question, blocks nobody', async () => {
            const ui = await setup({ profile: profile() });
            await ui.open();
            ui.confirm.mockResolvedValueOnce(false);
            blockButton()!.click();
            await ui.settle();
            ui.confirm.mockImplementationOnce(async () => { ui.accountVersion.set(2); return true; });
            blockButton()!.click();
            await ui.settle();
            expect(ui.confirm).toHaveBeenCalledTimes(2);
            expect(ui.blockWorldPeer).not.toHaveBeenCalled();
            expect(ui.mute).not.toHaveBeenCalled();
            expect(blockButton()?.hasAttribute('aria-disabled')).toBe(false);
        });

        it('a refusal is said on the card, or on the page once the card is gone, and mutes nobody', async () => {
            const ui = await setup({ profile: profile() });
            const refused: FriendsActionResult = { code: 'block-limit', key: 'story.friends.outcome.block-limit' };
            await ui.open();
            ui.blockWorldPeer.mockResolvedValue(refused);
            blockButton()!.click();
            await ui.settle();
            expect(ui.notice()).toBe('story.friends.outcome.block-limit');
            expect(ui.card.isOpen()).toBe(true);
            ui.confirm.mockImplementationOnce(async () => { ui.card.close(); return true; });
            blockButton()!.click();
            await ui.settle();
            expect(ui.announce).toHaveBeenCalledExactlyOnceWith('story.friends.outcome.block-limit', 'polite');
            expect(ui.mute).not.toHaveBeenCalled();
        });

        it('the model: exactly one friend of that name and portrait, and only on a friend\'s card', () => {
            const friendCard = profile({ relation: 'friend' });
            expect(playerCardFriendId(friendCard, [friendRow(42), friendRow(43, { aliasAvatar: 'Mew' })])).toBe(42);
            expect(playerCardFriendId(friendCard, [friendRow(42), friendRow(43)])).toBeNull();
            expect(playerCardFriendId(friendCard, null)).toBeNull();
            expect(playerCardFriendId(profile(), [friendRow(42)])).toBeNull();
        });
    });

    describe('Report player (#5820)', () => {
        it('is offered on a stranger\'s card only once the server\'s card is in: never to a guest, a party-mate with no world, or yourself', async () => {
            const guest = await setup({ profile: { ok: false, reason: 'signed-out' } });
            await guest.open();
            expect(guest.reportToggle()).toBeNull();
            TestBed.resetTestingModule();
            document.body.innerHTML = '';

            const party = await setup({ profile: profile() });
            await party.open(target({ peerId: 'party-1', worldPeerId: null, partyMate: true }, { name: 'Team Ember' }));
            expect(party.reportToggle()).toBeNull();
            TestBed.resetTestingModule();
            document.body.innerHTML = '';

            const own = await setup();
            await own.open(target({ own: { rosterId: 'r1', origin: null }, worldPeerId: null }));
            expect(own.reportToggle()).toBeNull();
        });

        it('opens a short reason picker in the records\' place, focus on its first reason, and sends nothing until one is chosen', async () => {
            const h = await setup({ profile: profile() });
            await h.open(target(), 'key');
            const toggle = h.reportToggle()!;
            expect(toggle.getAttribute('aria-expanded')).toBe('false');
            expect(toggle.getAttribute('data-variant')).toBe('secondary');
            toggle.click();
            await h.settle();
            expect(toggle.getAttribute('aria-expanded')).toBe('true');
            expect(toggle.textContent!.trim()).toBe('story.player-card.report.cancel');
            const panel = h.popover()!.querySelector('.report')!;
            expect(toggle.getAttribute('aria-controls')).toBe(panel.id);
            expect(h.popover()!.querySelector('.stats')).toBeNull();
            // Add friend steps aside while the picker is up.
            expect(h.popover()!.querySelector('app-friend-action')).toBeNull();
            expect(panel.querySelector('legend')!.textContent!.trim()).toBe('story.player-card.report.title Brave Charizard #4821');
            expect(h.reasons().map(input => input.value)).toEqual(['chat', 'name', 'harassment', 'cheating', 'guild', 'other']);
            expect(new Set(h.reasons().map(input => input.name)).size).toBe(1);
            expect(document.activeElement).toBe(h.reasons()[0]);

            expect(h.sendReport()!.getAttribute('aria-disabled')).toBe('true');
            h.sendReport()!.click();
            await h.settle();
            expect(h.report).not.toHaveBeenCalled();
        });

        it('sends the chosen reason for their world id; the outcome is spoken, focus returns to the toggle, and it reads Reported', async () => {
            const h = await setup({ profile: profile() });
            await h.open(target(), 'key');
            h.reportToggle()!.click();
            await h.settle();
            const cheating = h.reasons().find(input => input.value === 'cheating')!;
            cheating.click();
            await h.settle();
            expect(h.sendReport()!.getAttribute('aria-disabled')).toBeNull();
            h.sendReport()!.focus();
            h.sendReport()!.click();
            await h.settle();
            expect(h.report).toHaveBeenCalledWith('w-stranger', 'cheating');
            expect(h.notice()).toBe('story.player-card.report.outcome.sent Brave Charizard #4821');
            expect(h.reasons()).toEqual([]);
            const toggle = h.reportToggle()!;
            expect(document.activeElement).toBe(toggle);
            expect(toggle.textContent!.trim()).toBe('story.player-card.report.reported');
            expect(toggle.getAttribute('aria-disabled')).toBe('true');
            expect(toggle.getAttribute('aria-expanded')).toBeNull();
            expect(toggle.getAttribute('aria-label')).toBe('story.player-card.report.reported-label Brave Charizard #4821');
            // Reported does nothing when pressed again.
            toggle.click();
            await h.settle();
            expect(h.reasons()).toEqual([]);
            expect(h.report).toHaveBeenCalledTimes(1);
        });

        it('already reported today reads as Reported too', async () => {
            const h = await setup({ profile: profile() });
            h.reportOutcomes.push('already-reported');
            await h.open();
            h.reportToggle()!.click();
            await h.settle();
            h.reasons()[0].click();
            await h.settle();
            h.sendReport()!.click();
            await h.settle();
            expect(h.notice()).toBe('story.player-card.report.outcome.already-reported Brave Charizard #4821');
            expect(h.reportToggle()!.textContent!.trim()).toBe('story.player-card.report.reported');
        });

        it('a report that did not go through says why and leaves the picker open to try again', async () => {
            const h = await setup({ profile: profile() });
            h.reportOutcomes.push('offline');
            await h.open();
            h.reportToggle()!.click();
            await h.settle();
            h.reasons()[1].click();
            await h.settle();
            h.sendReport()!.click();
            await h.settle();
            expect(h.notice()).toBe('story.player-card.report.outcome.offline Brave Charizard #4821');
            expect(h.reasons()).toHaveLength(REPORT_REASON_OPTIONS.length);
            expect(h.reasons()[1].checked).toBe(true);
            h.sendReport()!.click();
            await h.settle();
            expect(h.report).toHaveBeenCalledTimes(2);
            expect(h.report).toHaveBeenLastCalledWith('w-stranger', 'name');
            expect(h.reportToggle()!.textContent!.trim()).toBe('story.player-card.report.reported');
        });

        it('one report at a time: Send is inert while one is out', async () => {
            let answer!: (outcome: PlayerReportOutcome) => void;
            const h = await setup({ profile: profile() });
            h.report.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
            await h.open();
            h.reportToggle()!.click();
            await h.settle();
            h.reasons()[0].click();
            await h.settle();
            h.sendReport()!.click();
            await h.settle();
            expect(h.sendReport()!.textContent!.trim()).toBe('story.player-card.report.sending');
            expect(h.sendReport()!.getAttribute('aria-disabled')).toBe('true');
            h.sendReport()!.click();
            await h.settle();
            expect(h.report).toHaveBeenCalledTimes(1);
            answer('unavailable');
            await h.settle();
            expect(h.sendReport()!.textContent!.trim()).toBe('story.player-card.report.send');
            expect(h.notice()).toBe('story.player-card.report.outcome.unavailable Brave Charizard #4821');
        });

        it('Escape and B leave the picker first, with focus back on Report; then they close the card', async () => {
            const h = await setup({ profile: profile() });
            await h.open(target(), 'key');
            h.reportToggle()!.click();
            await h.settle();
            const first = h.reasons()[0];
            first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
            await h.settle();
            expect(h.card.isOpen()).toBe(true);
            expect(h.reasons()).toEqual([]);
            expect(document.activeElement).toBe(h.reportToggle());

            h.reportToggle()!.click();
            await h.settle();
            await h.padB();
            expect(h.card.isOpen()).toBe(true);
            expect(document.activeElement).toBe(h.reportToggle());
            await h.padB();
            expect(h.card.isOpen()).toBe(false);
            expect(h.report).not.toHaveBeenCalled();
        });

        it('names the pad button on Cancel while the picker is open, on Close otherwise', async () => {
            const h = await setup({ profile: profile() });
            h.device.set('gamepad');
            await h.open();
            expect(h.closeButton()!.querySelector('.glyph')).not.toBeNull();
            expect(h.reportToggle()!.querySelector('.glyph')).toBeNull();
            h.reportToggle()!.click();
            await h.settle();
            expect(h.closeButton()!.querySelector('.glyph')).toBeNull();
            expect(h.reportToggle()!.querySelector('.glyph')!.textContent).toBe('Ⓑ');
        });

        it('a new opening starts with the picker shut and no reason chosen', async () => {
            const h = await setup({ profile: profile() });
            await h.open();
            h.reportToggle()!.click();
            await h.settle();
            h.reasons()[2].click();
            await h.settle();
            await h.open();
            expect(h.reportToggle()!.getAttribute('aria-expanded')).toBe('false');
            expect(h.reasons()).toEqual([]);
            h.reportToggle()!.click();
            await h.settle();
            expect(h.reasons().some(input => input.checked)).toBe(false);
        });
    });

    describe('where it stands', () => {
        it('at the ghost in client px, and where it was last seen when the ghost leaves the camera', async () => {
            const h = await setup();
            const opening = await h.open();
            h.card.setAnchor(opening, { left: 100, top: 200, right: 140, bottom: 260 });
            await h.settle();
            const root = h.popover()!;
            expect(root.classList).toContain('lib-game-popover--anchored');
            h.card.setAnchor(opening, null);
            await h.settle();
            expect(h.popover()!.classList).toContain('lib-game-popover--anchored');
        });

        it('on a portrait phone: a sheet in the band under the canvas, with its own Close', async () => {
            const h = await setup({ portraitTouch: true, profile: profile() });
            const opening = await h.open(target(), 'key');
            h.card.setAnchor(opening, { left: 100, top: 200, right: 140, bottom: 260 });
            await h.settle();
            const sheet = document.querySelector<HTMLElement>('.cdk-overlay-container .pmd-band-sheet-pane lib-game-popover.player-card');
            expect(sheet).not.toBeNull();
            expect(sheet!.classList).toContain('sheet');
            // Unanchored: the sheet docks itself.
            expect(sheet!.classList).not.toContain('lib-game-popover--anchored');
            expect(h.fixture.nativeElement.querySelector('lib-game-popover')).toBeNull();
            expect(sheet!.querySelector('button.close')).not.toBeNull();
            expect(sheet!.querySelector('app-friend-action')).not.toBeNull();
            sheet!.querySelector<HTMLButtonElement>('button.close')!.click();
            await h.settle();
            expect(h.card.isOpen()).toBe(false);
            expect(document.querySelector('.pmd-band-sheet-pane lib-game-popover')).toBeNull();
        });

        it('states the cursor ring in real px on the card itself, anchored or a sheet, and gives Add friend room for it', () => {
            const source = readFileSync(join(APP_ROOT, 'src/app/features/town/ui/player-card/player-card.component.ts'), 'utf8');
            const card = /\n\s*\.player-card\s*\{([^}]*)\}/.exec(source)?.[1] ?? '';
            // Divided by --ui-scale, its dark frame stood behind the words as a black box.
            expect(card).toContain('--lib-game-ring-strong-width: 3px;');
            expect(card).toContain('--lib-game-ring-strong-frame: 2px;');
            const friend = /\n\s*\.friend\s*\{([^}]*)\}/.exec(source)?.[1] ?? '';
            expect(friend).toContain('--lib-game-ring-frame: 0px;');
        });

        it('stands the sheet on the screen’s bottom edge, the band its least height and not its box', () => {
            // Its top was the canvas's bottom edge plus the deck's shoulder
            // row, which is below the screen once the deck hides and the
            // town's canvas takes its place (screen-options.spec.ts, in a
            // browser). The rule is the town menu's: menu-panel.layout.spec.
            const source = readFileSync(join(APP_ROOT, 'src/app/features/town/ui/player-card/player-card.component.ts'), 'utf8');
            const sheet = /\n\s*\.player-card\.sheet\s*\{([^}]*)\}/.exec(source)?.[1] ?? '';
            expect(sheet).toMatch(/\n\s*top:\s*auto;/);
            expect(sheet).toMatch(/\n\s*bottom:\s*0;/);
            expect(sheet).toContain('min-height: calc(100% - 100vw / var(--pmd-game-aspect, 1.78) - var(--pmd-touch-shoulder-h, 64px));');
            expect(sheet).toContain('max-height: calc(100% - env(safe-area-inset-top, 0px));');
            expect(sheet).toMatch(/\n\s*overflow-y:\s*auto;/);
        });

        it('turning the phone moves the card between the sheet and the anchor', async () => {
            const h = await setup();
            await h.open();
            expect(h.fixture.nativeElement.querySelector('lib-game-popover')).not.toBeNull();
            h.portraitTouch.set(true);
            await h.settle();
            expect(document.querySelector('.pmd-band-sheet-pane lib-game-popover.sheet')).not.toBeNull();
            expect(h.fixture.nativeElement.querySelector('lib-game-popover')).toBeNull();
        });
    });
});

describe('player-card.model', () => {
    describe('Invite and Mute & hide (#6461)', () => {
        it('offers both to a stranger in the world, Invite only while they are not muted', () => {
            expect(playerCardWorldActions(target(), false, null)).toEqual({ invite: true, mute: true });
            expect(playerCardWorldActions(target(), false, 'friend')).toEqual({ invite: true, mute: true });
            expect(playerCardWorldActions(target(), true, null)).toEqual({ invite: false, mute: true });
        });

        it('offers neither to a party-mate, your own card, your own account, or with no world between us', () => {
            const none = { invite: false, mute: false };
            expect(playerCardWorldActions(target({ partyMate: true, worldPeerId: 'w-1' }), false, null)).toEqual(none);
            expect(playerCardWorldActions(target({ worldPeerId: null, own: { rosterId: 'r1', origin: null } }), false, null)).toEqual(none);
            expect(playerCardWorldActions(target(), false, 'self')).toEqual(none);
            expect(playerCardWorldActions(target({ worldPeerId: null }), false, null)).toEqual(none);
        });
    });

    it('the level is the presence first, then the server, else none', () => {
        expect(playerCardLevel(target(), STATS)).toBe(24);
        expect(playerCardLevel(target({}, { level: null }), STATS)).toBe(31);
        expect(playerCardLevel(target({}, { level: null }), NO_STATS)).toBeNull();
        expect(playerCardLevel(target({}, { level: null }), null)).toBeNull();
    });

    it('the team line only says what the heading does not', () => {
        expect(playerCardTeamLine(target(), 'Team Blaze')).toBe('Team Blaze');
        expect(playerCardTeamLine(target({}, { name: 'Team Blaze' }), 'Team Blaze')).toBeNull();
        expect(playerCardTeamLine(target(), '')).toBeNull();
        expect(playerCardTeamLine(target(), null)).toBeNull();
    });

    it('records: a fixed order, nulls and an unreadable date left out', () => {
        expect(playerCardStatRows(null, 'en')).toEqual([]);
        expect(playerCardStatRows(NO_STATS, 'en')).toEqual([]);
        expect(playerCardStatRows({ ...NO_STATS, dungeonsCleared: 0, joinedAt: 'not a date' }, 'en')).toEqual([
            { key: 'story.player-card.stat.dungeons-cleared', value: '0', icon: 'flag' },
        ]);
    });

    it('every record has an icon lib-icon draws', () => {
        for (const icon of Object.values(PLAYER_CARD_STAT_ICONS)) expect(LIB_ICON_NAMES).toContain(icon);
    });

    it('the figure scale: the largest whole one that fits the stage, between the floor and the cap', () => {
        expect(playerCardFigureScale(24, 32, 112)).toBe(3);
        expect(playerCardFigureScale(20, 20, 112)).toBe(5);
        // A large species never drops below 3x: the stage grows instead.
        expect(playerCardFigureScale(80, 96, 112)).toBe(PLAYER_CARD_FIGURE_MIN_SCALE);
        expect(playerCardFigureScale(4, 4, 400)).toBe(PLAYER_CARD_FIGURE_MAX_SCALE);
        // Nothing to measure: the floor.
        expect(playerCardFigureScale(0, 0, 112)).toBe(PLAYER_CARD_FIGURE_MIN_SCALE);
        expect(playerCardFigureScale(24, 32, Number.NaN)).toBe(PLAYER_CARD_FIGURE_MIN_SCALE);
    });

    describe('Report player (#5820)', () => {
        it('offers every reason the server takes but a story, in its order, each with its own label', () => {
            // A story is reported from the story box, where its hash is known (doc 90 §9).
            const card = PLAYER_REPORT_REASONS.filter(reason => reason !== 'story');
            expect(REPORT_REASON_OPTIONS.map(option => option.reason)).toEqual(card);
            expect(REPORT_REASON_OPTIONS.map(option => option.key)).toEqual(
                card.map(reason => `story.player-card.report.reason.${reason}`),
            );
        });

        it('every outcome has its own line', () => {
            const keys = Object.values(REPORT_OUTCOME_KEYS);
            expect(new Set(keys).size).toBe(keys.length);
            for (const [outcome, key] of Object.entries(REPORT_OUTCOME_KEYS)) {
                expect(key).toBe(`story.player-card.report.outcome.${outcome}`);
            }
        });
    });

    describe('Edit look (#4561)', () => {
        const free = (slot: string) => ACCESSORIES.filter(def => def.slot === slot && !isEarnedAccessory(def));
        const earned = ACCESSORIES.filter(isEarnedAccessory);

        it('every slot, in order, "none" first, then only what may be worn', () => {
            const owned = earned[0];
            const slots = ownLookSlots(new Set([owned.id]), []);
            expect(slots.map(slot => slot.slot)).toEqual(['hat', 'face', 'neck']);
            for (const slot of slots) {
                expect(slot.key).toBe(`story.wardrobe.${slot.slot}`);
                expect(slot.options[0]).toEqual({ id: '', key: `story.wardrobe.none_${slot.slot}`, preview: null });
                expect(slot.worn).toBe('');
                const ids = slot.options.slice(1).map(option => option.id);
                const expected = [...free(slot.slot).map(def => def.id), ...(owned.slot === slot.slot ? [owned.id] : [])];
                expect(new Set(ids)).toEqual(new Set(expected));
                for (const option of slot.options.slice(1)) expect(option.preview?.runs.length).toBeGreaterThan(0);
            }
            // An earned piece nobody granted is never listed.
            const listed = slots.flatMap(slot => slot.options.map(option => option.id));
            expect(listed).not.toContain(earned[1].id);
        });

        it('reads what is worn per slot, ignoring an unknown id and a second piece in a slot', () => {
            const [hatA, hatB] = free('hat');
            const neck = free('neck')[0];
            const slots = ownLookSlots(new Set(), ['not-a-piece', hatA.id, hatB.id, neck.id]);
            expect(slots.map(slot => slot.worn)).toEqual([hatA.id, '', neck.id]);
        });

        it('wearInSlot swaps one slot, and "" takes its piece off', () => {
            const [hatA, hatB] = free('hat');
            const neck = free('neck')[0];
            expect(wearInSlot([hatA.id, neck.id], 'hat', hatB.id).sort()).toEqual([hatB.id, neck.id].sort());
            expect(wearInSlot([hatA.id, neck.id], 'hat', '')).toEqual([neck.id]);
            expect(wearInSlot([], 'neck', neck.id)).toEqual([neck.id]);
        });
    });
});
