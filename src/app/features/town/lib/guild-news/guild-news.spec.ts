import type { GuildCard, GuildRequest, GuildSummary, MyGuildResponse } from '@singularity/pmd-contracts';
import { nextGuildNews, parseGuildNews, seenAtBoard, serializeGuildNews, type GuildNewsRecord } from './guild-news';

/** What is news about a player's Guild business, and that each is news once (doc 102 §3). */

const AT = '2026-12-20T00:00:00.000Z';
const guild = (id: number, name: string): GuildSummary => ({
    id, name, tag: 'TAG', emblem: { shape: 'shield', symbol: 'beacon', primary: 'navy', secondary: 'gold' },
    memberCount: 1, openToNewPlayers: true, foundedAt: AT,
});
const player = (userId: number, alias: string) => ({ userId, teamName: '', alias, aliasAvatar: '0025', leaderSpecies: 'Pikachu', rankTier: 3 });
const LAMPS = guild(7, 'Lamp Bearers');
const EMBERS = guild(8, 'Ember Watch');
const ask = (id: number, kind: GuildRequest['kind'], to: GuildSummary, who = player(1, 'Me')): GuildRequest => ({ id, kind, guild: to, player: who, createdAt: AT });
const NONE: MyGuildResponse = { membership: null, invites: [], applications: [], rejoinAvailableAt: null };
const card = (of: GuildSummary): GuildCard => ({
    ...of, members: [{ player: player(1, 'Me'), role: 'leader', joinedAt: AT }], stats: { membersByBadge: [], confirmedRescues: 0, raidClaims: 0 },
});
const inGuild = (of: GuildSummary, applications: GuildRequest[] = []): MyGuildResponse =>
    ({ ...NONE, membership: { guild: card(of), role: 'leader', joinedAt: AT, renameAvailableAt: null, applications } });

const EMPTY: GuildNewsRecord = { accountId: 1, said: [], waiting: [] };
const nobody = () => false;
/** Enter with `standing` again and again, each line shown; what was said, until there is nothing new. */
function sayAll(record: GuildNewsRecord, standing: MyGuildResponse) {
    const said = [];
    for (let i = 0; i < 9; i++) {
        const next = nextGuildNews(record, standing, nobody);
        record = next.told;
        if (!next.news) break;
        said.push(next.news);
    }
    return { said, record };
}

describe('nextGuildNews', () => {
    it('is silent with nothing pending', () => {
        expect(nextGuildNews(EMPTY, NONE, nobody)).toEqual({ news: null, kept: EMPTY, told: EMPTY });
        expect(sayAll(EMPTY, inGuild(LAMPS)).said).toEqual([]);
    });

    it('says the invites in one line, once, and a later one alone', () => {
        const two = { ...NONE, invites: [ask(1, 'invite', LAMPS), ask(2, 'invite', EMBERS)] };
        const first = sayAll(EMPTY, two);
        expect(first.said).toEqual([{ kind: 'invites', guilds: [LAMPS, EMBERS] }]);
        const again = sayAll(first.record, { ...NONE, invites: [two.invites[1]!, ask(3, 'invite', LAMPS)] });
        expect(again.said).toEqual([{ kind: 'invites', guilds: [LAMPS] }]);
        // The answered invite's id is not kept for ever.
        expect(again.record.said).toEqual([2, 3]);
    });

    it('says who asks to join once, never somebody hidden, and nobody while the hidden are not known', () => {
        const standing = inGuild(LAMPS, [ask(4, 'application', LAMPS, player(20, 'Dee')), ask(5, 'application', LAMPS, player(21, 'Eve'))]);
        expect(nextGuildNews(EMPTY, standing, null).news).toBeNull();
        const next = nextGuildNews(EMPTY, standing, who => who.userId === 21);
        expect(next.news).toEqual({ kind: 'requests', players: [player(20, 'Dee')] });
        expect(next.told.said).toEqual([4]);
        expect(sayAll(next.told, standing).said).toEqual([{ kind: 'requests', players: [player(21, 'Eve')] }]);
    });

    it('says a yes once the player is in that Guild, under its name now', () => {
        const waiting = sayAll(EMPTY, { ...NONE, applications: [ask(6, 'application', LAMPS)] });
        expect(waiting.said).toEqual([]);
        const renamed = guild(7, 'Lamp Lighters');
        const answered = sayAll(waiting.record, inGuild(renamed));
        expect(answered.said).toEqual([{ kind: 'accepted', guild: card(renamed) }]);
        expect(answered.record).toEqual(EMPTY);
    });

    it('says a no, one Guild at a time, under the name it was asked by', () => {
        const waiting = sayAll(EMPTY, { ...NONE, applications: [ask(6, 'application', LAMPS), ask(9, 'application', EMBERS)] });
        expect(sayAll(waiting.record, NONE).said).toMatchObject([
            { kind: 'declined', guild: { name: 'Lamp Bearers', tag: 'TAG' } },
            { kind: 'declined', guild: { name: 'Ember Watch', tag: 'TAG' } },
        ]);
    });

    it('says no answer once the player joined another Guild, or was in one and is not now', () => {
        const waiting = sayAll(EMPTY, { ...NONE, applications: [ask(6, 'application', LAMPS)] }).record;
        expect(sayAll(waiting, inGuild(EMBERS))).toEqual({ said: [], record: EMPTY });
        expect(sayAll(waiting, { ...NONE, rejoinAvailableAt: AT })).toEqual({ said: [], record: EMPTY });
    });

    it('keeps a line that was not shown, and still notes a new request of the player\'s own', () => {
        const standing = { ...NONE, invites: [ask(1, 'invite', LAMPS)], applications: [ask(6, 'application', EMBERS)] };
        const { kept } = nextGuildNews(EMPTY, standing, nobody);
        expect(kept).toMatchObject({ said: [], waiting: [{ id: 6, guildId: 8, name: 'Ember Watch' }] });
        expect(sayAll(kept, standing).said).toEqual([{ kind: 'invites', guilds: [LAMPS] }]);
    });
});

describe('seenAtBoard', () => {
    it('spends only what the page showed', () => {
        const asked = ask(4, 'application', LAMPS, player(20, 'Dee'));
        const standing = { ...inGuild(LAMPS, [asked]), invites: [ask(1, 'invite', EMBERS)] };
        expect(seenAtBoard(EMPTY, standing, { invites: true, requests: false }).said).toEqual([1]);
        expect(seenAtBoard(EMPTY, standing, { invites: false, requests: true }).said).toEqual([4]);
    });

    it('spends a yes, which the board shows, and keeps a no, which it does not', () => {
        const waiting = sayAll(EMPTY, { ...NONE, applications: [ask(6, 'application', LAMPS)] }).record;
        const shown = { invites: true, requests: false };
        expect(sayAll(seenAtBoard(waiting, inGuild(LAMPS), shown), inGuild(LAMPS)).said).toEqual([]);
        expect(sayAll(seenAtBoard(waiting, NONE, shown), NONE).said).toMatchObject([{ kind: 'declined' }]);
    });
});

describe('the stored record', () => {
    const record: GuildNewsRecord = { accountId: 1, said: [4], waiting: [{ id: 6, guildId: 7, name: 'Lamp Bearers', tag: 'TAG' }] };

    it('round trips, and is nothing when empty', () => {
        expect(parseGuildNews(serializeGuildNews(record), 1)).toEqual(record);
        expect(serializeGuildNews(EMPTY)).toBeNull();
    });

    it('starts empty for another account, and over anything it cannot read', () => {
        const other = { ...EMPTY, accountId: 2 };
        expect(parseGuildNews(serializeGuildNews(record), 2)).toEqual(other);
        for (const bad of [undefined, 7, 'no', 'null', '[]', '{"accountId":2}']) expect(parseGuildNews(bad, 2)).toEqual(other);
        expect(parseGuildNews('{"accountId":2,"said":[1,"x"],"waiting":[null,{"id":3}]}', 2)).toEqual({ ...other, said: [1] });
    });
});
