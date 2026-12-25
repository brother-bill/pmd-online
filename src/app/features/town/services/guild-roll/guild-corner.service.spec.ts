import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { BlockedPlayer, GuildBookPage, MyGuildResponse, PlayerCard } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { FriendsService } from '../../../multiplayer/services/friends.service';
import type { LampGuildResponse } from '../../lib/guild-corner/guild-lamps.contract';
import { GuildCornerService } from './guild-corner.service';
import { GuildBookService } from './guild-book.service';
import { GuildHomesService, type GuildHomesView } from './guild-homes.service';
import { GuildRollService } from './guild-roll.service';

/** The hall's Guild corner reads "my guild" and hides whoever the player hides (doc 102 §4 idea 1). */

const DAY = '2026-12-24';
const card = (userId: number): PlayerCard =>
    ({ userId, teamName: `Team ${userId}`, alias: `Player ${userId}`, aliasAvatar: 'Eevee', leaderSpecies: 'Pikachu', rankTier: 1 });
const MINE: MyGuildResponse = {
    membership: {
        guild: {
            id: 7, name: 'Lamp Bearers', tag: 'LAMP', emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
            memberCount: 4, openToNewPlayers: true, foundedAt: '2026-12-01T00:00:00.000Z',
            members: [1, 2, 3, 4].map(id => ({ player: card(id), role: id === 1 ? 'leader' as const : 'member' as const, joinedAt: '2026-12-01T00:00:00.000Z' })),
            stats: { membersByBadge: [], confirmedRescues: 0, raidClaims: 0 },
        },
        role: 'leader', joinedAt: '2026-12-01T00:00:00.000Z', renameAvailableAt: null, applications: [],
    },
    invites: [], applications: [], rejoinAvailableAt: null,
};

function setup() {
    const mine = signal<LampGuildResponse | null>(MINE);
    const blocks = signal<BlockedPlayer[] | null>([]);
    const mutes = signal<ReadonlySet<string>>(new Set());
    const signedIn = signal(true);
    const loadMine = vi.fn(async () => ({ ok: true, data: MINE }));
    const refreshBlocks = vi.fn(async () => undefined);
    const homes = signal<GuildHomesView | null>(null);
    const loadHomes = vi.fn(async () => undefined);
    const newest = signal<GuildBookPage | null>(null);
    const loadBook = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
        providers: [
            { provide: GuildRollService, useValue: { mine, signedIn, loadMine } },
            { provide: FriendsService, useValue: { blocks, refreshBlocks } },
            { provide: ChatService, useValue: { mutesKey: mutes, isMuted: (name: string) => mutes().has(name) } },
            { provide: GuildHomesService, useValue: { view: homes, load: loadHomes } },
            { provide: GuildBookService, useValue: { newest, load: loadBook } },
            { provide: PmdAuthService, useValue: { user: signal({ id: 1 }) } },
        ],
    });
    const corner = TestBed.inject(GuildCornerService);
    const shown = () => corner.view(DAY)?.guildmates.map(mate => mate.player.userId).sort();
    return { corner, mine, blocks, mutes, signedIn, loadMine, refreshBlocks, homes, loadHomes, newest, loadBook, shown };
}

describe('GuildCornerService', () => {
    it('shows the player\'s own Guild and their guildmates, the same object until something changes', () => {
        const h = setup();
        expect(h.corner.view(DAY)?.guild.name).toBe('Lamp Bearers');
        expect(h.shown()).toEqual([2, 3, 4]);
        expect(h.corner.view(DAY)).toBe(h.corner.view(DAY));
    });

    it('carries this week\'s lamps, and none when the server says none or nothing', () => {
        const h = setup();
        expect(h.corner.view(DAY)?.lamps).toBeNull();
        const lamps = { weekKey: '2026-W52', size: 2, lit: [], mayLight: true };
        h.mine.set({ ...MINE, membership: { ...MINE.membership!, lamps } });
        expect(h.corner.view(DAY)?.lamps).toBe(lamps);
        h.mine.set({ ...MINE, membership: { ...MINE.membership!, lamps: null } });
        expect(h.corner.view(DAY)?.lamps).toBeNull();
    });

    it('is empty with no Guild', () => {
        const h = setup();
        h.mine.set({ ...MINE, membership: null });
        expect(h.corner.view(DAY)).toBeNull();
        h.mine.set(null);
        expect(h.corner.view(DAY)).toBeNull();
    });

    it('never shows a blocked player, and nobody until the block list is read', () => {
        const h = setup();
        h.blocks.set(null);
        expect(h.shown()).toEqual([]);
        expect(h.corner.view(DAY)?.guild.id).toBe(7);
        h.blocks.set([{ ...card(3), since: '2026-12-02T00:00:00.000Z' }]);
        expect(h.shown()).toEqual([2, 4]);
    });

    it('never shows a muted player, by their pseudonym or their team name, from the moment of the mute', () => {
        const h = setup();
        expect(h.shown()).toEqual([2, 3, 4]);
        h.mutes.set(new Set(['Player 2']));
        expect(h.shown()).toEqual([3, 4]);
        h.mutes.set(new Set(['Player 2', 'Team 4']));
        expect(h.shown()).toEqual([3]);
    });

    it('reads the Guild and the block list on arrival, and asks nothing for a guest', async () => {
        const h = setup();
        await h.corner.load();
        expect(h.loadMine).toHaveBeenCalledOnce();
        expect(h.refreshBlocks).toHaveBeenCalledOnce();
        expect(h.loadHomes).toHaveBeenCalledOnce();
        expect(h.loadBook).toHaveBeenCalledOnce();
        h.signedIn.set(false);
        await h.corner.load();
        expect(h.loadHomes).toHaveBeenCalledOnce();
        expect(h.loadMine).toHaveBeenCalledOnce();
    });

    it('has the book once this week\'s page has been read, and the same object while it stays (idea 8)', () => {
        const h = setup();
        expect(h.corner.view(DAY)?.book).toBe(false);
        h.newest.set({ weekKey: '2026-W52', firstWeekKey: '2026-W49', thisWeekKey: '2026-W52', joined: [], rescues: [], raid: null, lamps: null });
        const view = h.corner.view(DAY);
        expect(view?.book).toBe(true);
        expect(h.corner.view(DAY)).toBe(view);
    });

    it('names the home of the week once the Guild\'s homes are read', () => {
        const h = setup();
        expect(h.corner.view(DAY)?.weekHome).toBeNull();
        const week = { player: card(3), changed: false, own: false };
        h.homes.set({ week, others: [] });
        expect(h.corner.view(DAY)?.weekHome).toBe(week);
        expect(h.corner.view(DAY)).toBe(h.corner.view(DAY));
    });

    it('says the Guild\'s next night in the player\'s own time, and none that is over or that nobody sent (idea 7)', () => {
        const h = setup();
        expect(h.corner.view(DAY)?.night).toBeNull();
        const night = (startsAt: Date) => h.mine.set({
            ...MINE, membership: { ...MINE.membership!, night: { next: { startsAt: startsAt.toISOString(), activity: 'raid', coming: [] }, changeAvailableAt: null } },
        } as LampGuildResponse);
        const now = new Date();
        const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 20);
        night(tomorrow);
        expect(h.corner.view(DAY)?.night?.day).toBe(new Intl.DateTimeFormat('en', { weekday: 'long' }).format(tomorrow));
        expect(h.corner.view(DAY)?.night?.time.replace(/\s/g, ' ')).toBe('8:00 PM');
        expect(h.corner.view(DAY)).toBe(h.corner.view(DAY));
        night(new Date(now.getTime() - 4 * 3_600_000));
        expect(h.corner.view(DAY)?.night).toBeNull();
    });
});
