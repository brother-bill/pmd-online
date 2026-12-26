import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { GuildRequest, GuildSummary, MyGuildResponse, PlayerCard } from '@singularity/pmd-contracts';
import { enInstant } from '../../../../../testing/en-pack';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DatabaseService, type PmdProfile } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { FriendsService } from '../../../multiplayer/services/friends.service';
import { GUILD_NEWS_SETTING, GuildNewsService } from './guild-news.service';
import { GuildRollService, type GuildRead } from './guild-roll.service';

/** The square's Guild line (doc 102 §3) over the real save layer, in the words that ship. */

const AT = '2026-12-20T10:00:00.000Z';
const LAMPS: GuildSummary = {
    id: 7, name: 'Lamp Bearers', tag: 'LAMP', emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
    memberCount: 1, openToNewPlayers: true, foundedAt: AT,
};
const player = (userId: number, alias: string): PlayerCard => ({ userId, teamName: '', alias, aliasAvatar: '0025', leaderSpecies: 'Pikachu', rankTier: 3 });
const request = (id: number, kind: GuildRequest['kind'], who = player(1, 'Me')): GuildRequest => ({ id, kind, guild: LAMPS, player: who, createdAt: AT });
const NONE: MyGuildResponse = { membership: null, invites: [], applications: [], rejoinAvailableAt: null };
const leading = (...applications: GuildRequest[]): MyGuildResponse => ({
    ...NONE,
    membership: {
        guild: { ...LAMPS, members: [{ player: player(1, 'Me'), role: 'leader', joinedAt: AT }], stats: { membersByBadge: [], confirmedRescues: 0, raidClaims: 0 } },
        role: 'leader', joinedAt: AT, renameAvailableAt: null, applications,
    },
});

function setup() {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, settings: { townLook: 'mon-1' }, updatedAt: AT }],
    });
    const user = signal<{ id: number } | null>({ id: 1 });
    const blocks = signal<PlayerCard[] | null>(null);
    const blocked: PlayerCard[] = [];
    let read: GuildRead<MyGuildResponse> = { ok: true, data: NONE };
    const loadMine = vi.fn(async () => read);
    const refreshBlocks = vi.fn(async () => blocks.set(blocked));
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            { provide: RegistryService, useValue: {} },
            { provide: TranslationService, useValue: { instant: enInstant } },
            { provide: PmdAuthService, useValue: { user } },
            { provide: GuildRollService, useValue: { signedIn: () => user() !== null, loadMine } },
            { provide: FriendsService, useValue: { blocks, refreshBlocks } },
            { provide: ChatService, useValue: { isMuted: () => false } },
        ],
    });
    const notices = TestBed.inject(ScreenNoticeService);
    const service = TestBed.inject(GuildNewsService);
    const enter = async (next: MyGuildResponse | null, alive = () => true) => {
        read = next ? { ok: true, data: next } : { ok: false, outcome: 'offline' };
        notices.dismiss();
        const shown = await service.noticeIfNews(alive);
        const text = notices.current()?.text ?? null;
        expect(text !== null).toBe(shown);
        return text;
    };
    return { service, notices, user, blocked, loadMine, refreshBlocks, enter, profile: () => fake.collections.pmdProfile.rows[0] as unknown as PmdProfile };
}

const line = (key: string, params: Record<string, string | number>) => enInstant(`story.guild_roll.news.${key}`, params);
const LABEL = 'Lamp Bearers [LAMP]';

describe('GuildNewsService', () => {
    it('says an invite once, and counts several', async () => {
        const h = setup();
        const one = { ...NONE, invites: [request(1, 'invite')] };
        expect(await h.enter(one)).toBe(line('invite', { guild: LABEL }));
        expect(await h.enter(one)).toBeNull();
        expect(await h.enter({ ...NONE, invites: [request(2, 'invite'), request(3, 'invite')] })).toBe(line('invites', { count: 2 }));
    });

    it('says who asks to join, after reading whom the player blocked', async () => {
        const h = setup();
        h.blocked.push(player(21, 'Eve'));
        const standing = leading(request(4, 'application', player(20, 'Dee')), request(5, 'application', player(21, 'Eve')));
        expect(await h.enter(standing)).toBe(line('request', { player: 'Dee' }));
        expect(await h.enter(standing)).toBeNull();
        expect(h.refreshBlocks).toHaveBeenCalledOnce();
        expect(await h.enter(leading(request(6, 'application', player(22, 'Fay')), request(7, 'application', player(23, 'Gus'))))).toBe(line('requests', { count: 2 }));
    });

    it('says the answer to the player\'s own request, yes or no', async () => {
        const h = setup();
        const asked = { ...NONE, applications: [request(8, 'application')] };
        expect(await h.enter(asked)).toBeNull();
        expect(await h.enter(leading())).toBe(line('accepted', { guild: LABEL }));
        expect(await h.enter(leading())).toBeNull();
        await h.enter({ ...NONE, applications: [request(9, 'application')] });
        expect(await h.enter(NONE)).toBe(line('declined', { guild: LABEL }));
        expect(await h.enter(NONE)).toBeNull();
        expect(h.profile().settings).toEqual({ townLook: 'mon-1' });
    });

    it('keeps the line while another notice is up, once the player has left, and over a read that failed', async () => {
        const h = setup();
        const one = { ...NONE, invites: [request(1, 'invite')] };
        expect(await h.enter(null)).toBeNull();
        expect(await h.enter(one, () => false)).toBeNull();
        h.notices.show({ text: 'Your Egg is moving!', dismissLabel: 'OK' });
        expect(await h.service.noticeIfNews(() => true)).toBe(false);
        expect(h.notices.current()?.text).toBe('Your Egg is moving!');
        expect(await h.enter(one)).toBe(line('invite', { guild: LABEL }));
    });

    it('asks nothing for a guest', async () => {
        const h = setup();
        h.user.set(null);
        expect(await h.enter(NONE)).toBeNull();
        expect(h.loadMine).not.toHaveBeenCalled();
    });

    it('does not repeat what the player read at the board, and never stamps the save as played', async () => {
        const h = setup();
        const one = { ...NONE, invites: [request(1, 'invite')] };
        await h.service.seen(one, { invites: true, requests: false });
        expect(await h.enter(one)).toBeNull();
        expect(h.profile().settings).toMatchObject({ townLook: 'mon-1', [GUILD_NEWS_SETTING]: expect.any(String) });
        expect(h.profile().updatedAt).toBe(AT);
    });
});
