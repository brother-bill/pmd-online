import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { BlockedPlayer, MyGuildResponse, PlayerCard } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../core/services/clock/game-clock';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { FriendsService } from '../../../multiplayer/services/friends.service';
import type { GuildHome, GuildHomesResponse } from '../../lib/guild-corner/guild-homes.route';
import { GuildmateHomeService } from '../player-card/guildmate-home.service';
import { GuildHomesService } from './guild-homes.service';
import { GuildRollService, type GuildRead } from './guild-roll.service';

/** The Guild's home of the week and its open homes, as this player may see them (doc 102 §4 idea 6). */

const card = (userId: number, alias = `Player ${userId}`): PlayerCard =>
    ({ userId, teamName: `Team ${userId}`, alias, aliasAvatar: 'Eevee', leaderSpecies: 'Pikachu', rankTier: 1 });
const home = (owner: PlayerCard, visibility: GuildHome['visibility'] = 'public'): GuildHome =>
    ({ owner, tier: 1, updatedAt: '2026-12-20T00:00:00.000Z', visibility });
const mineIn = (id: number) => ({ membership: { guild: { id } }, invites: [], applications: [], rejoinAvailableAt: null }) as unknown as MyGuildResponse;

function setup(homes: GuildHome[]) {
    const mine = signal<MyGuildResponse | null>(mineIn(7));
    const blocks = signal<BlockedPlayer[] | null>([]);
    const muted = signal<ReadonlySet<string>>(new Set());
    const user = signal<{ id: number } | null>({ id: 1 });
    const loadHomes = vi.fn(async (): Promise<GuildRead<GuildHomesResponse>> => ({ ok: true, data: { homes } }));
    const refreshBlocks = vi.fn(async () => undefined);
    const visit = vi.fn(async () => undefined);
    TestBed.configureTestingModule({
        providers: [
            { provide: GuildRollService, useValue: { mine, loadHomes } },
            { provide: FriendsService, useValue: { blocks, refreshBlocks } },
            { provide: ChatService, useValue: { isMuted: (name: string) => muted().has(name) } },
            { provide: PmdAuthService, useValue: { user } },
            { provide: GAME_CLOCK, useValue: { now: () => new Date('2026-12-24T12:00:00Z'), ensureSynced: async () => true } },
            { provide: GuildmateHomeService, useValue: { visit, changedSinceVisit: (player: PlayerCard) => player.userId === 4 } },
        ],
    });
    const service = TestBed.inject(GuildHomesService);
    const others = () => service.view()?.others.map(row => row.player.userId);
    return { service, mine, blocks, muted, user, loadHomes, refreshBlocks, visit, others };
}

describe('GuildHomesService', () => {
    it('gives one home the week and lists the rest by name, the player\'s own never among them', async () => {
        const h = setup([home(card(1)), home(card(4, 'Noor'), 'friends'), home(card(5, 'Bo'), 'friends')]);
        expect(h.service.view()).toBeNull();
        await h.service.load();
        expect(h.service.view()?.week).toMatchObject({ player: { userId: 1 }, own: true });
        expect(h.service.view()?.others).toEqual([
            { player: card(5, 'Bo'), changed: false },
            { player: card(4, 'Noor'), changed: true },
        ]);
    });

    it('does not list the home of the week twice', async () => {
        const h = setup([home(card(2))]);
        await h.service.load();
        expect(h.service.view()).toMatchObject({ week: { player: { userId: 2 }, own: false }, others: [] });
    });

    it('never shows a blocked or muted guildmate, and nothing until the block list is read', async () => {
        const h = setup([home(card(2)), home(card(3), 'friends'), home(card(4), 'friends')]);
        h.blocks.set(null);
        await h.service.load();
        expect(h.refreshBlocks).toHaveBeenCalledOnce();
        expect(h.service.view()).toBeNull();
        h.blocks.set([{ ...card(2), since: '2026-12-02T00:00:00.000Z' }]);
        expect(h.service.view()?.week).toBeNull();
        expect(h.others()).toEqual([3, 4]);
        h.muted.set(new Set(['Team 3']));
        expect(h.others()).toEqual([4]);
    });

    it('drops the homes with a failed read, another Guild and another account', async () => {
        const h = setup([home(card(2))]);
        await h.service.load();
        expect(h.service.view()).not.toBeNull();
        h.mine.set(mineIn(8));
        expect(h.service.view()).toBeNull();
        h.mine.set(mineIn(7));
        h.user.set({ id: 9 });
        expect(h.service.view()).toBeNull();
        h.user.set({ id: 1 });
        expect(h.service.view()).not.toBeNull();
        h.loadHomes.mockResolvedValue({ ok: false, outcome: 'unavailable' });
        await h.service.load();
        expect(h.service.view()).toBeNull();
    });

    it('asks nothing without a Guild', async () => {
        const h = setup([]);
        h.mine.set(null);
        await h.service.load();
        expect(h.loadHomes).not.toHaveBeenCalled();
    });
});
