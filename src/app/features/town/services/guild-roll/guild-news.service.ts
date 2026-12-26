import { Injectable, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import type { MyGuildResponse } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { ChatService } from '../../../multiplayer/services/chat.service';
import { FriendsService } from '../../../multiplayer/services/friends.service';
import {
    nextGuildNews,
    parseGuildNews,
    seenAtBoard,
    serializeGuildNews,
    type GuildNews,
    type GuildNewsRecord,
} from '../../lib/guild-news/guild-news';
import { guildLabel } from '../../ui/guild-emblem/guild-emblem-text';
import { GuildRollService } from './guild-roll.service';
import { hiddenGuildmates } from './hidden-guildmates';

/**
 * What the player was told and what they wait for (`GuildNewsRecord`, as
 * JSON), in the profile's synced settings bag: it needs no schema version,
 * and a line said on one device is not said again on another.
 */
export const GUILD_NEWS_SETTING = 'guildNews';

/**
 * The square's one line about a Guild invite, a request to join, or the
 * answer to one (doc 102 §3): before it, all three showed only at the Guild
 * Roll. `nextGuildNews` decides what is news; this reads the standing, keeps
 * the record and shows the line.
 */
@Injectable({ providedIn: 'root' })
export class GuildNewsService {
    private readonly guilds = inject(GuildRollService);
    private readonly auth = inject(PmdAuthService);
    private readonly friends = inject(FriendsService);
    private readonly chat = inject(ChatService);
    private readonly save = inject(SaveService);
    private readonly notices = inject(ScreenNoticeService);
    private readonly trans = inject(TranslationService);

    /**
     * Reads the standing and shows the next line, if there is one and the
     * player is still there to read it (`alive`). True when it did. A guest is
     * not asked about, and a standing that could not be read says nothing.
     * While another notice is up, the line keeps for the next entry.
     */
    async noticeIfNews(alive: () => boolean): Promise<boolean> {
        const accountId = this.auth.user()?.id;
        if (accountId === undefined || !this.guilds.signedIn()) return false;
        const read = await this.guilds.loadMine();
        if (!read.ok || !alive()) return false;
        const standing = read.data;
        if (this.friends.blocks() === null && standing.membership?.applications.length) await this.friends.refreshBlocks();
        const blocks = this.friends.blocks();
        const hidden = blocks && hiddenGuildmates(blocks, this.chat);
        const news = await this.write(accountId, record => {
            const next = nextGuildNews(record, standing, hidden);
            const show = next.news !== null && alive() && !this.notices.shown();
            return show ? { record: next.told, result: next.news } : { record: next.kept, result: null };
        });
        if (!news) return false;
        this.notices.show({ text: this.textOf(news), dismissLabel: this.t('story.guild_roll.news.dismiss') });
        return true;
    }

    /** The player is reading `standing` at the Guild Roll: the square does not repeat what it shows. */
    async seen(standing: MyGuildResponse, shown: { readonly invites: boolean; readonly requests: boolean }): Promise<void> {
        const accountId = this.auth.user()?.id;
        if (accountId === undefined) return;
        await this.write(accountId, record => ({ record: seenAtBoard(record, standing, shown), result: null }));
    }

    /** One change to the record. Writes nothing when it is as it was, and never counts as playing the save. */
    private write<T>(accountId: number, change: (record: GuildNewsRecord) => { record: GuildNewsRecord; result: T }): Promise<T> {
        return this.save.mutateProfile(
            current => {
                const { [GUILD_NEWS_SETTING]: stored, ...others } = current.settings ?? {};
                const { record, result } = change(parseGuildNews(stored, accountId));
                const next = serializeGuildNews(record);
                if (next === (stored ?? null)) return { patch: {}, result };
                return { patch: { settings: next === null ? others : { ...others, [GUILD_NEWS_SETTING]: next } }, result };
            },
            { housekeeping: true },
        );
    }

    private textOf(news: GuildNews): string {
        switch (news.kind) {
            case 'accepted':
                return this.t('story.guild_roll.news.accepted', { guild: guildLabel(this.trans, news.guild) });
            case 'declined':
                return this.t('story.guild_roll.news.declined', { guild: guildLabel(this.trans, news.guild) });
            case 'invites':
                return news.guilds.length === 1
                    ? this.t('story.guild_roll.news.invite', { guild: guildLabel(this.trans, news.guilds[0]!) })
                    : this.t('story.guild_roll.news.invites', { count: news.guilds.length });
            case 'requests':
                return news.players.length === 1
                    ? this.t('story.guild_roll.news.request', { player: news.players[0]!.alias })
                    : this.t('story.guild_roll.news.requests', { count: news.players.length });
        }
    }

    private t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
