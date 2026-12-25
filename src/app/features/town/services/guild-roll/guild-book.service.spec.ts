import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { BlockedPlayer, GuildBookPage, GuildMember, MyGuildResponse } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { FriendsService } from '../../../multiplayer/services/friends.service';
import { GuildBookService } from './guild-book.service';
import { GuildRollService, type GuildRead } from './guild-roll.service';

/** When there is a book, and whom it may name (doc 102 §4 idea 8). */

const member = (userId: number): GuildMember => ({
    player: { userId, alias: `Player ${userId}`, teamName: `Team ${userId}`, aliasAvatar: 'Eevee', leaderSpecies: 'Pikachu', rankTier: 1 },
    role: 'member', joinedAt: '2026-12-10T00:00:00.000Z',
});
const mineIn = (id: number, members: number[]) => ({
    membership: { guild: { id, foundedAt: '2026-12-01T00:00:00.000Z', members: members.map(member) } }, invites: [], applications: [], rejoinAvailableAt: null,
}) as unknown as MyGuildResponse;
const PAGE: GuildBookPage = {
    weekKey: '2026-W52', firstWeekKey: '2026-W49', thisWeekKey: '2026-W52', rescues: [], raid: null, lamps: null,
    joined: [1, 2, 3].map(userId => ({ userId, day: '2026-12-22' })),
};

function setup(members = [1, 2, 3]) {
    const mine = signal<MyGuildResponse | null>(mineIn(7, members));
    const blocks = signal<BlockedPlayer[] | null>([]);
    const muted = signal<ReadonlySet<string>>(new Set());
    const user = signal<{ id: number } | null>({ id: 1 });
    const loadBookPage = vi.fn(async (_week?: string): Promise<GuildRead<GuildBookPage>> => ({ ok: true, data: PAGE }));
    const loadMine = vi.fn(async (): Promise<void> => undefined);
    const refreshBlocks = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
        providers: [
            { provide: GuildRollService, useValue: { mine, loadBookPage, loadMine } },
            { provide: FriendsService, useValue: { blocks, refreshBlocks } },
            { provide: ChatService, useValue: { isMuted: (name: string) => muted().has(name) } },
            { provide: PmdAuthService, useValue: { user } },
        ],
    });
    const service = TestBed.inject(GuildBookService);
    const named = () => service.lines(PAGE)?.flatMap(line => line.players.map(player => player.userId));
    return { service, mine, blocks, muted, user, loadBookPage, loadMine, refreshBlocks, named };
}

describe('GuildBookService', () => {
    it('is there once this week\'s page is read, and gone after a failed read: a server without the route, or no connection', async () => {
        const h = setup();
        expect(h.service.newest()).toBeNull();
        await h.service.load();
        expect(h.loadBookPage).toHaveBeenCalledWith(undefined);
        expect(h.service.newest()).toBe(PAGE);
        for (const outcome of ['unavailable', 'offline'] as const) {
            h.loadBookPage.mockResolvedValue({ ok: false, outcome });
            await h.service.load();
            expect(h.service.newest()).toBeNull();
        }
    });

    it('asks nothing with no Guild, and is not another Guild\'s or another account\'s', async () => {
        const h = setup();
        await h.service.load();
        h.mine.set(mineIn(8, [1]));
        expect(h.service.newest()).toBeNull();
        h.mine.set(mineIn(7, [1]));
        h.user.set({ id: 9 });
        expect(h.service.newest()).toBeNull();
        h.mine.set(null);
        await h.service.load();
        expect(h.loadBookPage).toHaveBeenCalledOnce();
    });

    it('waits for the block list, and never names a blocked or muted member, though always the player', async () => {
        const h = setup();
        h.blocks.set(null);
        await h.service.load();
        expect(h.refreshBlocks).toHaveBeenCalledOnce();
        expect(h.service.newest()).toBeNull();
        expect(h.named()).toBeUndefined();
        h.blocks.set([{ ...member(2).player, since: '2026-12-02T00:00:00.000Z' }]);
        expect(h.named()).toEqual([1, 3]);
        h.muted.set(new Set(['Player 1', 'Team 3']));
        expect(h.named()).toEqual([1]);
    });

    it('reads the Guild again, once, for a page that names somebody not on the card, then leaves out whoever still is not', async () => {
        const known = setup();
        await known.service.read('2026-W51');
        expect(known.loadBookPage).toHaveBeenCalledWith('2026-W51');
        expect(known.loadMine).not.toHaveBeenCalled();
        TestBed.resetTestingModule();

        const h = setup([1]);
        h.loadMine.mockImplementation(async () => h.mine.set(mineIn(7, [1, 2])));
        expect(await h.service.read()).toBe(PAGE);
        expect(h.loadMine).toHaveBeenCalledOnce();
        expect(h.named()).toEqual([1, 2]);
    });
});
