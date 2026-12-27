import { WORLD_FRIENDS_TOKEN_MAX_CHARS, WORLD_PROTOCOL_VERSION, WORLD_REGION_ROOMS, mulberry32, type WorldRoomKey } from '@singularity/pmd-contracts';
import type { DataPayload } from './room-transport';
import { BALANCE } from '../../../shared/config/balance.config';
import { FakeWorldSocket as FakeSocket, fakeCafeState } from '../../../../testing/fake-world-socket';
import { WorldRoom, WorldTicketRefusal, worldRoomKeyFor, type WorldRoomStatus } from './world-room';
import { REGION_MAPS, regionZoneId } from '../../town/scenes/region/region-maps';

/**
 * `WorldRoom` against a fake socket: the tests play the relay's side of doc 50
 * §13 by hand, so nothing here touches the network.
 */

/** Past the longest single reconnect wait. */
const longestWait = BALANCE.worldReconnectMaxMs;

const WELCOME = {
    t: 'welcome',
    self: 'me',
    world: { id: 'zosma', name: 'Zosma', capacity: 50 },
    resume: 'r.tok',
};

const ALICE = { name: 'Brave Charizard #4821', location: 'hub', x: 10, y: 20, dir: 'down', mv: 0 };
const BOB = { name: 'Calm Squirtle #0007', location: 'north', x: 1, y: 2, dir: 'up', mv: 0 };

interface Received {
    action: string;
    data: DataPayload;
    peerId: string;
}

/**
 * `getTicket` is asked at once, so a spec that wants it to fail hands it in
 * here. `random` is the jitter's draw: 0.5 unless a spec seeds its own.
 */
function harness(getTicket = vi.fn(() => Promise.resolve('ticket-1')), random: () => number = () => 0.5) {
    const sockets: FakeSocket[] = [];
    /** When each socket was created (the fake clock), index for index with `sockets`. */
    const createdAt: number[] = [];
    const room = new WorldRoom({
        url: 'wss://world.test',
        getTicket,
        build: 'test-build',
        createSocket: () => {
            const socket = new FakeSocket();
            sockets.push(socket);
            createdAt.push(Date.now());
            return socket;
        },
        random,
    });
    const events: string[] = [];
    const received: Received[] = [];
    const statuses: WorldRoomStatus[] = [];
    room.onPeerJoin = id => events.push(`join ${id}`);
    room.onPeerLeave = id => events.push(`leave ${id}`);
    room.onStatus = status => statuses.push(status);
    const actions = {
        presence: room.makeAction('presence'),
        chat: room.makeAction('chat'),
        emote: room.makeAction('emote'),
        runStart: room.makeAction('runStart'),
        rttProbe: room.makeAction('rttProbe'),
    };
    for (const [action, handle] of Object.entries(actions)) {
        handle.onMessage = (data, context) => {
            received.push({ action, data, peerId: context.peerId });
        };
    }
    const socket = (): FakeSocket => sockets.at(-1)!;
    /** Connect, get welcomed, and stand in `key` with `peers` already there. */
    async function openIn(key: WorldRoomKey | null, peers: { id: string; d: object }[] = []) {
        await vi.advanceTimersByTimeAsync(0);
        room.setRoom(key);
        socket().open();
        socket().frame(WELCOME);
        if (key !== null) socket().frame({ t: 'peers', room: key, join: peers, leave: [] });
    }
    return { room, sockets, createdAt, socket, getTicket, events, received, statuses, actions, openIn };
}

describe('WorldRoom (doc 50 §7)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    describe('connect', () => {
        it('says hello with a ticket, then takes its peer id and world from welcome', async () => {
            const h = harness();
            expect(h.room.status()).toEqual({ state: 'connecting' });
            await vi.advanceTimersByTimeAsync(0);
            expect(h.sockets).toHaveLength(1);
            h.socket().open();
            expect(h.socket().sent).toEqual([
                { t: 'hello', v: WORLD_PROTOCOL_VERSION, ticket: 'ticket-1', world: 'auto', build: 'test-build' },
            ]);
            h.socket().frame(WELCOME);
            expect(h.room.status()).toEqual({ state: 'open' });
            expect(h.statuses.at(-1)).toEqual({ state: 'open' });
            expect(h.room.selfId).toBe('me');
            expect(h.room.world).toEqual(WELCOME.world);
        });

        it('announces the room it was given before welcome', async () => {
            const h = harness();
            await h.openIn('hub');
            expect(h.socket().framesOf('room')).toEqual([{ t: 'room', key: 'hub' }]);
        });

        it('maps presence locations to relay rooms, and dungeon and plot to none', () => {
            expect(worldRoomKeyFor('north', '')).toBe('north');
            expect(worldRoomKeyFor('hub', undefined)).toBe('hub');
            expect(worldRoomKeyFor('dungeon', '')).toBeNull();
            expect(worldRoomKeyFor('plot', '')).toBeNull();
        });

        it('maps a region map (zone + region:<id>) to that region\'s room, and every other zone to none (doc 68 §5)', () => {
            expect(worldRoomKeyFor('zone', 'region:the-sealed-coast')).toBe('region:the-sealed-coast');
            expect(worldRoomKeyFor('zone', 'region:evensong')).toBe('region:evensong');
            // The guild hall, a friend area, a region the contract does not list, no zone id.
            for (const zoneId of ['guild-hall', 'lush-prairie', 'region:nowhere', 'region:', '', undefined]) {
                expect(worldRoomKeyFor('zone', zoneId), String(zoneId)).toBeNull();
            }
            // A region room is reached through `zone` only: a town location keeps its own room.
            expect(worldRoomKeyFor('hub', 'region:the-sealed-coast')).toBe('hub');
            expect(worldRoomKeyFor('region:the-sealed-coast', '')).toBeNull();
            expect(worldRoomKeyFor('dungeon', 'region:the-sealed-coast')).toBeNull();
        });
    });

    describe('presence (the state kind)', () => {
        it('merges a peer’s tick deltas into a FULL record before the receiver sees it', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            expect(h.events).toEqual(['join alice']);
            expect(h.received).toEqual([{ action: 'presence', data: ALICE, peerId: 'alice' }]);

            h.socket().frame({ t: 'tick', s: { alice: { x: 11, mv: 1 } } });
            h.socket().frame({ t: 'tick', s: { alice: { dir: 'left' } } });
            expect(h.received.slice(1).map(r => r.data)).toEqual([
                { ...ALICE, x: 11, mv: 1 },
                { ...ALICE, x: 11, mv: 1, dir: 'left' },
            ]);
        });

        it('hands each receiver its own copy, so a handler cannot corrupt the merge', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            (h.received[0].data as Record<string, unknown>)['x'] = 999;
            h.socket().frame({ t: 'tick', s: { alice: { y: 21 } } });
            expect(h.received[1].data).toEqual({ ...ALICE, y: 21 });
        });

        it('with onPresenceBatch, hands over one frame of records in ONE call, stamped on the tick grid', async () => {
            const h = harness();
            const batches: { ids: string[]; at: number }[] = [];
            h.room.onPresenceBatch = (batch, at) => batches.push({ ids: batch.map(entry => entry.peerId), at });
            const start = Date.now();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }, { id: 'bob', d: BOB }]);
            expect(batches).toEqual([{ ids: ['alice', 'bob'], at: Date.now() }]);

            // Ticks every 100 ms, landing 0, 30, 10 ms late: stamped a tick apart.
            const ats: number[] = [];
            for (const [k, late] of [[1, 0], [2, 30], [3, 10]] as const) {
                vi.setSystemTime(start + 1_000 + k * 100 + late);
                h.socket().frame({ t: 'tick', s: { alice: { x: 10 + k, mv: 1 }, bob: { y: 2 + k }, me: { x: 0 } } });
                ats.push(batches.at(-1)!.at);
            }
            expect(batches.slice(1).map(b => b.ids)).toEqual([['alice', 'bob'], ['alice', 'bob'], ['alice', 'bob']]);
            for (let i = 1; i < ats.length; i++) expect(ats[i] - ats[i - 1]).toBeGreaterThan(95);
            for (let i = 1; i < ats.length; i++) expect(ats[i] - ats[i - 1]).toBeLessThan(105);
            // The per-peer receiver heard none of it: one path or the other.
            expect(h.received).toEqual([]);
        });

        it('a batch carries full, private records', async () => {
            const h = harness();
            const seen: Record<string, unknown>[] = [];
            h.room.onPresenceBatch = batch => {
                for (const { record } of batch) seen.push({ ...record });
                (batch[0].record as Record<string, unknown>)['x'] = 999;
            };
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            h.socket().frame({ t: 'tick', s: { alice: { y: 21 } } });
            expect(seen.at(-1)).toEqual({ ...ALICE, y: 21 });
        });

        it('ignores a tick for a peer it holds no full record for', async () => {
            const h = harness();
            await h.openIn('hub');
            h.socket().frame({ t: 'tick', s: { stranger: { x: 1 }, me: { x: 2 } } });
            expect(h.received).toEqual([]);
        });

        it('sends the whole record first, then only the changed keys, then nothing for no change', async () => {
            const h = harness();
            await h.openIn('hub');
            const me = { name: 'Team', location: 'hub', x: 0, y: 0, dir: 'down' };
            void h.actions.presence.send(me);
            void h.actions.presence.send({ ...me, x: 4 });
            void h.actions.presence.send({ ...me, x: 4 });
            void h.actions.presence.send({ ...me, x: 4, dir: 'up' });
            expect(h.socket().framesOf('state')).toEqual([
                { t: 'state', a: 'presence', d: me, full: 1 },
                { t: 'state', a: 'presence', d: { x: 4 } },
                { t: 'state', a: 'presence', d: { dir: 'up' } },
            ]);
        });

        it('sends a key removal as a whole record, since a delta cannot remove', async () => {
            const h = harness();
            await h.openIn('hub');
            void h.actions.presence.send({ x: 0, emote: 'Tackle' });
            void h.actions.presence.send({ x: 0 });
            expect(h.socket().framesOf('state').at(-1)).toEqual({ t: 'state', a: 'presence', d: { x: 0 }, full: 1 });
        });

        it('sends the whole record every partyPresenceIntervalMs', async () => {
            const h = harness();
            await h.openIn('hub');
            void h.actions.presence.send({ x: 0 });
            void h.actions.presence.send({ x: 1 });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs);
            expect(h.socket().framesOf('state')).toEqual([
                { t: 'state', a: 'presence', d: { x: 0 }, full: 1 },
                { t: 'state', a: 'presence', d: { x: 1 } },
                { t: 'state', a: 'presence', d: { x: 1 }, full: 1 },
            ]);
        });

        it('holds presence until welcome and sends it whole with the room', async () => {
            const h = harness();
            void h.actions.presence.send({ x: 7 });
            await h.openIn('hub');
            const [, room, state] = h.socket().sent;
            expect(room).toEqual({ t: 'room', key: 'hub' });
            expect(state).toEqual({ t: 'state', a: 'presence', d: { x: 7 }, full: 1 });
        });

        it('sends and receives nothing in no room (dungeon, plot)', async () => {
            const h = harness();
            await h.openIn(null);
            const before = h.socket().sent.length;
            void h.actions.presence.send({ x: 1 });
            void h.actions.chat.send({ k: 'q', p: 'greet.hello' });
            expect(h.socket().sent).toHaveLength(before);
        });
    });

    describe('chat and emote (the msg kind)', () => {
        it('pass straight through, to the room or to one peer', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            const line = { k: 'q', p: 'greet.hello', t: '', ts: 1, seq: 1 };
            void h.actions.chat.send(line);
            void h.actions.emote.send({ move: 'Tackle' }, { target: 'alice' });
            expect(h.socket().framesOf('msg')).toEqual([
                { t: 'msg', a: 'chat', d: line },
                { t: 'msg', a: 'emote', d: { move: 'Tackle' }, to: 'alice' },
            ]);

            h.socket().frame({ t: 'msg', a: 'chat', d: line, from: 'alice' });
            expect(h.received.at(-1)).toEqual({ action: 'chat', data: line, peerId: 'alice' });
        });

        // Doc 84: a region room is town chat, exactly as a town room is.
        it.each(REGION_MAPS.map(region => regionZoneId(region.regionId) as WorldRoomKey))(
            'carry town chat in the region room %s, both ways, and replay its recent lines',
            async room => {
                expect(WORLD_REGION_ROOMS).toContain(room);
                const h = harness();
                const replays: unknown[] = [];
                h.room.onRecent = lines => replays.push(lines);
                await h.openIn(room, [{ id: 'alice', d: { ...ALICE, location: 'zone', zoneId: room } }]);
                expect(h.socket().framesOf('room')).toEqual([{ t: 'room', key: room }]);
                const line = { k: 'q', p: 'greet.hello', t: '', ts: 1, seq: 1 };
                void h.actions.chat.send(line);
                expect(h.socket().framesOf('msg')).toEqual([{ t: 'msg', a: 'chat', d: line }]);

                h.socket().frame({ t: 'msg', a: 'chat', d: line, from: 'alice' });
                expect(h.received.at(-1)).toEqual({ action: 'chat', data: line, peerId: 'alice' });
                const said = { from: 'alice', alias: 'Alias alice', d: line, ago: 1000 };
                h.socket().frame({ t: 'recent', room, lines: [said] });
                expect(replays).toEqual([[said]]);
            },
        );

        it('sends one frame per peer when targeted at several', async () => {
            const h = harness();
            await h.openIn('hub');
            void h.actions.emote.send({ move: 'Growl' }, { target: ['alice', 'bob'] });
            expect(h.socket().framesOf('msg').map(f => f['to'])).toEqual(['alice', 'bob']);
        });
    });

    describe('recent chat (t: recent, owner 2026-12-10)', () => {
        const said = (from: string, seq: number, ago = 1000) => ({
            from,
            alias: `Alias ${from}`,
            d: { k: 'q', p: 'greet.hello', t: '', ts: seq, seq },
            ago,
        });

        it('hands the room’s replay to onRecent, our own lines left out, and never to the chat receiver', async () => {
            const h = harness();
            const replays: unknown[] = [];
            h.room.onRecent = lines => replays.push(lines);
            await h.openIn('hub');
            h.socket().frame({ t: 'recent', room: 'hub', lines: [said('alice', 1), said('me', 2), said('gone', 3)] });
            expect(replays).toEqual([[said('alice', 1), said('gone', 3)]]);
            expect(h.received).toEqual([]);
        });

        it('drops a replay of a room we are not in, one before welcome, and one of only our own lines', async () => {
            const h = harness();
            const replays: unknown[] = [];
            h.room.onRecent = lines => replays.push(lines);
            await vi.advanceTimersByTimeAsync(0);
            h.room.setRoom('hub');
            h.socket().open();
            h.socket().frame({ t: 'recent', room: 'hub', lines: [said('alice', 1)] });
            h.socket().frame(WELCOME);
            h.socket().frame({ t: 'recent', room: 'north', lines: [said('alice', 2)] });
            h.socket().frame({ t: 'recent', room: 'hub', lines: [said('me', 3)] });
            expect(replays).toEqual([]);
        });
    });

    describe('report (audit WORLD-03)', () => {
        function reportFlag(on: boolean): void {
            const flags = BALANCE as { worldChatReport: boolean };
            const before = flags.worldChatReport;
            flags.worldChatReport = on;
            onTestFinished(() => void (flags.worldChatReport = before));
        }

        it('sends one report frame naming the peer and the line, trimmed, and nothing else', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            const before = h.socket().sent.length;
            expect(h.room.report('alice', '  you are ♪♪♪  ')).toBe(true);
            expect(h.socket().sent.slice(before)).toEqual([{ t: 'report', peer: 'alice', line: 'you are ♪♪♪' }]);
        });

        it('reports a peer who has left the room: the relay matches on what they sent', async () => {
            const h = harness();
            await h.openIn('hub');
            expect(h.room.report('gone', 'mean words')).toBe(true);
            expect(h.socket().framesOf('report')).toEqual([{ t: 'report', peer: 'gone', line: 'mean words' }]);
        });

        it('sends nothing before welcome, for ourselves, or for a line the contract refuses', async () => {
            const h = harness();
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            expect(h.room.report('alice', 'early')).toBe(false);
            h.socket().frame(WELCOME);
            expect(h.room.report('me', 'my own line')).toBe(false);
            expect(h.room.report('alice', '   ')).toBe(false);
            expect(h.room.report('alice', 'x'.repeat(141))).toBe(false);
            expect(h.room.report('not a peer id!', 'line')).toBe(false);
            expect(h.socket().framesOf('report')).toEqual([]);
        });

        it('sends nothing with BALANCE.worldChatReport off: an older relay strikes the frame', async () => {
            reportFlag(false);
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            expect(h.room.report('alice', 'mean words')).toBe(false);
            expect(h.socket().framesOf('report')).toEqual([]);
        });

        it('sends nothing once the room has closed', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            await h.room.leave();
            expect(h.room.report('alice', 'mean words')).toBe(false);
        });
    });

    describe('Friends chat (doc 84 §4)', () => {
        it('sends the friends token with both switches, past WORLD_MAX_FRAME_BYTES up to the friends frame cap', async () => {
            const h = harness();
            await h.openIn('hub');
            expect(h.room.sendFriends('f.tok.en', true, false)).toBe(true);
            expect(h.room.sendFriends('f.tok.en', false, true)).toBe(true);
            expect(h.socket().framesOf('friends')).toEqual([
                { t: 'friends', token: 'f.tok.en', open: 1, guild: 0 },
                { t: 'friends', token: 'f.tok.en', open: 0, guild: 1 },
            ]);
            // A full token (every friend and every block) does not fit an ordinary frame.
            const widest = 'x'.repeat(WORLD_FRIENDS_TOKEN_MAX_CHARS);
            expect(h.room.sendFriends(widest, true, false)).toBe(true);
            expect(h.socket().framesOf('friends').at(-1)).toEqual({ t: 'friends', token: widest, open: 1, guild: 0 });
            // One the contract refuses never leaves.
            expect(h.room.sendFriends('', true, false)).toBe(false);
            expect(h.room.sendFriends(`${widest}x`, true, false)).toBe(false);
            expect(h.socket().framesOf('friends')).toHaveLength(3);
        });

        it('sends a direct message by account id from no room too, Quick Chat or free text only', async () => {
            const h = harness();
            await h.openIn(null);
            const quick = { k: 'q', p: 'greet.hello', t: '', ts: 1, seq: 1 };
            const text = { k: 't', p: '', t: 'hi there', ts: 2, seq: 2 };
            expect(h.room.sendDm('42', quick)).toBe(true);
            expect(h.room.sendDm('42', text)).toBe(true);
            expect(h.room.sendDm('42', { k: 'e', p: 'wave', t: '', ts: 3, seq: 3 })).toBe(false);
            expect(h.room.sendDm('42', { k: 't', p: '', t: 'x'.repeat(141), ts: 4, seq: 4 })).toBe(false);
            expect(h.room.sendDm('', quick)).toBe(false);
            expect(h.socket().framesOf('dm')).toEqual([
                { t: 'dm', to: '42', d: quick },
                { t: 'dm', to: '42', d: text },
            ]);
        });

        it('sends neither before welcome nor once the room has closed', async () => {
            const h = harness();
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            expect(h.room.sendFriends('f.tok.en', true, false)).toBe(false);
            expect(h.room.sendDm('42', { k: 'q', p: 'greet.hello', t: '', ts: 1, seq: 1 })).toBe(false);
            h.socket().frame(WELCOME);
            await h.room.leave();
            expect(h.room.sendFriends('f.tok.en', true, false)).toBe(false);
            expect(h.room.sendDm('42', { k: 'q', p: 'greet.hello', t: '', ts: 1, seq: 1 })).toBe(false);
            expect(h.sockets[0].framesOf('friends')).toEqual([]);
            expect(h.sockets[0].framesOf('dm')).toEqual([]);
        });

        it('reports a direct message by the sender’s account id', async () => {
            const h = harness();
            await h.openIn('hub');
            expect(h.room.report({ from: '42' }, '  mean words  ')).toBe(true);
            expect(h.room.report({ from: '' }, 'mean words')).toBe(false);
            expect(h.socket().framesOf('report')).toEqual([{ t: 'report', from: '42', line: 'mean words' }]);
        });

        it('hands on a dm, a dmRe and friendsOnline, wherever we stand, and nothing before welcome', async () => {
            const h = harness();
            const dms: [string, unknown][] = [];
            const unreachable: string[] = [];
            const online: (readonly string[])[] = [];
            h.room.onDm = (from, d) => dms.push([from, d]);
            h.room.onDmUnreachable = to => unreachable.push(to);
            h.room.onFriendsOnline = ids => online.push(ids);
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            const d = { k: 't', p: '', t: 'hi', ts: 1, seq: 1 };
            h.socket().frame({ t: 'dm', from: '42', d });
            h.socket().frame({ t: 'friendsOnline', ids: ['42'] });
            expect(dms).toEqual([]);
            expect(h.room.friendsOnline()).toEqual([]);

            h.socket().frame(WELCOME);
            h.room.setRoom(null, 'tiny-woods');
            h.socket().frame({ t: 'dm', from: '42', d });
            h.socket().frame({ t: 'dmRe', to: '43', r: 'unreachable' });
            h.socket().frame({ t: 'friendsOnline', ids: ['42', '44'] });
            // The same list again is no change.
            h.socket().frame({ t: 'friendsOnline', ids: ['42', '44'] });
            // An emote is not a direct message: the contract drops the frame.
            h.socket().frame({ t: 'dm', from: '42', d: { k: 'e', p: 'wave', t: '', ts: 2, seq: 2 } });
            expect(dms).toEqual([['42', d]]);
            expect(unreachable).toEqual(['43']);
            expect(h.room.friendsOnline()).toEqual(['42', '44']);
            expect(online).toEqual([['42', '44']]);
        });

        it('empties friendsOnline when the socket drops, and when the room is left', async () => {
            const h = harness();
            const online: (readonly string[])[] = [];
            h.room.onFriendsOnline = ids => online.push(ids);
            await h.openIn('hub');
            h.socket().frame({ t: 'friendsOnline', ids: ['42'] });
            h.socket().drop();
            expect(h.room.friendsOnline()).toEqual([]);
            expect(online).toEqual([['42'], []]);

            await vi.advanceTimersByTimeAsync(longestWait);
            h.socket().open();
            h.socket().frame(WELCOME);
            h.socket().frame({ t: 'friendsOnline', ids: ['44'] });
            expect(h.room.friendsOnline()).toEqual(['44']);
            await h.room.leave();
            expect(h.room.friendsOnline()).toEqual([]);
        });
    });

    describe('the Guild channel (doc 102 §4, idea 3)', () => {
        const text = { k: 't', p: '', t: 'raid tonight?', ts: 1, seq: 1 };

        it('sends no Guild line before the relay has said who is around: an older one would strike it', async () => {
            const h = harness();
            await h.openIn(null);
            expect(h.room.guildAround()).toBeNull();
            expect(h.room.sendGuild(text)).toBe(false);
            h.socket().frame({ t: 'guildAround', mates: [] });
            expect(h.room.sendGuild(text)).toBe(true);
            expect(h.room.sendGuild({ ...text, k: 'e', p: 'wave' }), 'an emote is not a line').toBe(false);
            expect(h.socket().framesOf('guild')).toEqual([{ t: 'guild', d: text }]);
        });

        it('hands on a line, a guildRe and who is around, and forgets who with the socket', async () => {
            const h = harness();
            const lines: [string, unknown][] = [];
            const around: unknown[] = [];
            let unheard = 0;
            h.room.onGuild = (from, d) => lines.push([from, d]);
            h.room.onGuildUnheard = () => unheard++;
            h.room.onGuildAround = mates => around.push(mates);
            await h.openIn('hub');
            h.socket().frame({ t: 'guildAround', mates: [{ id: '42', at: 'out' }, { id: '43', at: 'the moon' }] });
            h.socket().frame({ t: 'guild', from: '42', d: text });
            h.socket().frame({ t: 'guildRe', r: 'unheard' });
            expect(lines).toEqual([['42', text]]);
            expect(unheard).toBe(1);
            const mates = [{ id: '42', at: 'out' }, { id: '43', at: 'around' }];
            expect(h.room.guildAround(), 'a place from a newer relay reads as around').toEqual(mates);

            h.socket().drop();
            expect(h.room.guildAround()).toBeNull();
            expect(around).toEqual([mates, null]);
            await vi.advanceTimersByTimeAsync(longestWait);
            h.socket().open();
            h.socket().frame(WELCOME);
            expect(h.room.sendGuild(text), 'a new session waits for its own answer').toBe(false);
        });
    });

    describe('requestCard (#4541, doc 50 §8)', () => {
        it('sends one card frame and resolves with the token the relay answers', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            const before = h.socket().sent.length;
            const token = h.room.requestCard('alice');
            expect(h.socket().sent.slice(before)).toEqual([{ t: 'card', peer: 'alice' }]);
            h.socket().frame({ t: 'card', peer: 'alice', token: 'h.c.s' });
            await expect(token).resolves.toBe('h.c.s');
        });

        it('resolves null when the relay has no card for the peer', async () => {
            const h = harness();
            await h.openIn('hub');
            const token = h.room.requestCard('elsewhere');
            h.socket().frame({ t: 'card', peer: 'elsewhere', token: null });
            await expect(token).resolves.toBeNull();
        });

        it('keeps one request per peer: a second ask shares the first, and an answer settles only its own peer', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }, { id: 'bob', d: BOB }]);
            const first = h.room.requestCard('alice');
            const again = h.room.requestCard('alice');
            const bob = h.room.requestCard('bob');
            expect(again).toBe(first);
            expect(h.socket().framesOf('card')).toEqual([{ t: 'card', peer: 'alice' }, { t: 'card', peer: 'bob' }]);
            h.socket().frame({ t: 'card', peer: 'bob', token: 'bob.tok.en' });
            await expect(bob).resolves.toBe('bob.tok.en');
            h.socket().frame({ t: 'card', peer: 'alice', token: 'alice.tok.en' });
            await expect(first).resolves.toBe('alice.tok.en');
            // Settled: the next ask is a new frame.
            void h.room.requestCard('alice');
            expect(h.socket().framesOf('card')).toHaveLength(3);
        });

        it('resolves null after tokenTimeoutMs when the relay drops the frame unanswered (its card bucket)', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            let settled: string | null | undefined;
            void h.room.requestCard('alice').then(token => (settled = token));
            await vi.advanceTimersByTimeAsync(BALANCE.playerCard.tokenTimeoutMs - 1);
            expect(settled).toBeUndefined();
            await vi.advanceTimersByTimeAsync(1);
            expect(settled).toBeNull();
            // A late answer settles nothing.
            h.socket().frame({ t: 'card', peer: 'alice', token: 'late.tok.en' });
            expect(settled).toBeNull();
        });

        it('resolves null when the socket drops or the room is left, the answer never coming on a new socket', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            const dropped = h.room.requestCard('alice');
            h.socket().drop();
            await expect(dropped).resolves.toBeNull();

            const g = harness();
            await g.openIn('hub', [{ id: 'alice', d: ALICE }]);
            const left = g.room.requestCard('alice');
            await g.room.leave();
            await expect(left).resolves.toBeNull();
            await expect(g.room.requestCard('alice')).resolves.toBeNull();
        });

        it('sends nothing before welcome, for ourselves, or for something that is not a peer id', async () => {
            const h = harness();
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            await expect(h.room.requestCard('alice')).resolves.toBeNull();
            h.socket().frame(WELCOME);
            await expect(h.room.requestCard('me')).resolves.toBeNull();
            await expect(h.room.requestCard('not a peer id!')).resolves.toBeNull();
            expect(h.socket().framesOf('card')).toEqual([]);
        });

        it('drops a card answer nobody asked for, and one before welcome', async () => {
            const h = harness();
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            h.socket().frame({ t: 'card', peer: 'alice', token: 'early.tok.en' });
            h.socket().frame(WELCOME);
            const token = h.room.requestCard('alice');
            h.socket().frame({ t: 'card', peer: 'bob', token: 'bob.tok.en' });
            h.socket().frame({ t: 'card', peer: 'alice', token: 'alice.tok.en' });
            await expect(token).resolves.toBe('alice.tok.en');
        });
    });

    describe('the café (#4189, doc 75 §2)', () => {
        function cafeFlag(on: boolean): void {
            const flags = BALANCE as { worldCafe: boolean };
            const before = flags.worldCafe;
            flags.worldCafe = on;
            onTestFinished(() => void (flags.worldCafe = before));
        }

        const HELD = fakeCafeState({ status: 'held', chef: { peer: 'alice', since: 1 }, crew: ['alice'] });

        it('keeps the latest café frame in the restaurant, and tells onCafe', async () => {
            cafeFlag(true);
            const h = harness();
            const heard: unknown[] = [];
            h.room.onCafe = cafe => heard.push(cafe);
            await h.openIn('restaurant');
            h.socket().frame({ ...fakeCafeState(), full: 1 });
            expect(h.room.cafe()).toEqual({ ...fakeCafeState(), full: 1 });
            h.socket().frame(HELD);
            expect(h.room.cafe()).toEqual(HELD);
            expect(heard).toEqual([{ ...fakeCafeState(), full: 1 }, HELD]);
        });

        it('sends a café request in the restaurant, and returns whether it left', async () => {
            cafeFlag(true);
            const h = harness();
            await h.openIn('restaurant');
            expect(h.room.sendCafe({ t: 'cafe', op: 'volunteer' })).toBe(true);
            expect(h.room.sendCafe({ t: 'cafe', op: 'order', dish: 'steak' })).toBe(true);
            expect(h.socket().framesOf('cafe')).toEqual([
                { t: 'cafe', op: 'volunteer' },
                { t: 'cafe', op: 'order', dish: 'steak' },
            ]);
        });

        it('sends nothing outside the restaurant, before welcome, or for a frame the contract refuses', async () => {
            cafeFlag(true);
            const h = harness();
            await vi.advanceTimersByTimeAsync(0);
            h.room.setRoom('restaurant');
            h.socket().open();
            expect(h.room.sendCafe({ t: 'cafe', op: 'volunteer' })).toBe(false);
            h.socket().frame(WELCOME);
            expect(h.room.sendCafe({ t: 'cafe', op: 'order', dish: 'Not A Dish!' })).toBe(false);
            expect(h.room.sendCafe({ t: 'cafe', op: 'crew', action: 'accept' })).toBe(false);
            h.room.setRoom('hub');
            expect(h.room.sendCafe({ t: 'cafe', op: 'volunteer' })).toBe(false);
            expect(h.socket().framesOf('cafe')).toEqual([]);
        });

        it('forgets the café on leaving its room, and drops a frame that lands after', async () => {
            cafeFlag(true);
            const h = harness();
            const heard: unknown[] = [];
            h.room.onCafe = cafe => heard.push(cafe);
            await h.openIn('restaurant');
            h.socket().frame(HELD);
            h.room.setRoom('hub');
            expect(h.room.cafe()).toBeNull();
            expect(heard).toEqual([HELD, null]);
            // In flight across the room change: not the café we stand in.
            h.socket().frame(HELD);
            expect(h.room.cafe()).toBeNull();
        });

        it('keeps the café across a reconnect, then takes the relay’s fresh one', async () => {
            cafeFlag(true);
            const h = harness();
            await h.openIn('restaurant');
            h.socket().frame(HELD);
            h.socket().drop();
            expect(h.room.cafe()).toEqual(HELD);
            await vi.advanceTimersByTimeAsync(longestWait);
            h.socket().open();
            h.socket().frame(WELCOME);
            const fresh = { ...fakeCafeState(), full: 1 as const };
            h.socket().frame(fresh);
            expect(h.room.cafe()).toEqual(fresh);
        });

        it('forgets the café when the room closes', async () => {
            cafeFlag(true);
            const h = harness();
            await h.openIn('restaurant');
            h.socket().frame(HELD);
            await h.room.leave();
            expect(h.room.cafe()).toBeNull();
            expect(h.room.sendCafe({ t: 'cafe', op: 'volunteer' })).toBe(false);
        });

        it('drops a café frame with an op or field the contract does not know', async () => {
            cafeFlag(true);
            const h = harness();
            await h.openIn('restaurant');
            h.socket().frame({ ...HELD, status: 'brewing' });
            h.socket().frame({ ...HELD, orders: [{ id: 'o1', from: 'amy', dish: 'steak', st: 'burnt' }] });
            expect(h.room.cafe()).toBeNull();
        });

        it('with BALANCE.worldCafe off, neither keeps a café nor sends one: an older relay strikes the frame', async () => {
            cafeFlag(false);
            const h = harness();
            await h.openIn('restaurant');
            h.socket().frame(HELD);
            expect(h.room.cafe()).toBeNull();
            expect(h.room.sendCafe({ t: 'cafe', op: 'volunteer' })).toBe(false);
            expect(h.socket().framesOf('cafe')).toEqual([]);
        });
    });

    describe('the phase-1 allow-list', () => {
        it('never lets a send on any other action reach the socket', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            const before = [...h.socket().sent];
            void h.actions.runStart.send({ dungeon: 'tiny-woods' });
            void h.actions.rttProbe.send({ id: 1, at: 0 }, { target: 'alice' });
            void h.room.makeAction('tblIntent').send({ a: 1 });
            expect(h.socket().sent).toEqual(before);
        });

        it('sends a targeted action (the party invite) only to a peer, never to the room', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            const invite = h.room.makeAction('pInvite');
            void invite.send({ c: 'ABCDEF', v: 1 });
            void invite.send({ c: 'ABCDEF', v: 1 }, { target: null });
            expect(h.socket().framesOf('msg')).toEqual([]);
            void invite.send({ c: 'ABCDEF', v: 1 }, { target: 'alice' });
            expect(h.socket().framesOf('msg')).toEqual([
                { t: 'msg', a: 'pInvite', d: { c: 'ABCDEF', v: 1 }, to: 'alice' },
            ]);
        });

        it('sends the targeted pair from no room too: away in a dungeon, busy is still an answer', async () => {
            const h = harness();
            await h.openIn(null);
            const reply = h.room.makeAction('pInviteRe');
            void h.actions.chat.send({ k: 'q', p: 'x' });
            void reply.send({ r: 'busy' }, { target: 'alice' });
            expect(h.socket().framesOf('msg')).toEqual([{ t: 'msg', a: 'pInviteRe', d: { r: 'busy' }, to: 'alice' }]);
        });

        it('delivers nothing on an action outside it, even if the relay sends one', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            h.received.length = 0;
            h.socket().frame({ t: 'msg', a: 'runStart', d: { dungeon: 'x' }, from: 'alice' });
            h.socket().frame({ t: 'msg', a: 'presence', d: { x: 1 }, from: 'alice' });
            expect(h.received).toEqual([]);
        });
    });

    describe('rooms', () => {
        it('turns a room change into leave-then-join', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            h.events.length = 0;
            h.room.setRoom('north');
            expect(h.socket().framesOf('room').at(-1)).toEqual({ t: 'room', key: 'north' });
            h.socket().frame({ t: 'peers', room: 'north', join: [{ id: 'bob', d: BOB }], leave: ['alice'] });
            expect(h.events).toEqual(['leave alice', 'join bob']);
            expect(Object.keys(h.room.getPeers())).toEqual(['bob']);
        });

        it('treats peers into no room as everyone leaving', async () => {
            const h = harness();
            await h.openIn('hub', [
                { id: 'alice', d: ALICE },
                { id: 'bob', d: BOB },
            ]);
            h.events.length = 0;
            h.room.setRoom(null);
            h.socket().frame({ t: 'peers', room: null, join: [], leave: [] });
            expect(h.events).toEqual(['leave alice', 'leave bob']);
        });

        it('reports a single arrival and departure', async () => {
            const h = harness();
            await h.openIn('hub');
            h.socket().frame({ t: 'peers', room: 'hub', join: [{ id: 'bob', d: BOB }], leave: [] });
            h.socket().frame({ t: 'peers', room: 'hub', join: [], leave: ['bob'] });
            expect(h.events).toEqual(['join bob', 'leave bob']);
        });
    });

    describe('invalid frames', () => {
        it('are dropped, and the session carries on', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            h.received.length = 0;
            h.events.length = 0;
            h.socket().raw('{"t":"tick"');
            h.socket().raw(new ArrayBuffer(8));
            h.socket().frame({ t: 'roster', who: [] });
            h.socket().frame({ t: 'tick', s: { alice: { pos: { x: 1 } } } });
            h.socket().frame({ t: 'tick', s: { alice: { mv: true } } });
            h.socket().frame({ t: 'peers', room: 'dungeon', join: [], leave: ['alice'] });
            h.socket().frame({ t: 'msg', a: 'chat', d: { k: 'q' } });
            h.socket().frame({ t: 'brandNew', anything: 1 });
            expect(h.received).toEqual([]);
            expect(h.events).toEqual([]);
            expect(h.room.status()).toEqual({ state: 'open' });

            h.socket().frame({ t: 'tick', s: { alice: { x: 12 } } });
            expect(h.received).toEqual([{ action: 'presence', data: { ...ALICE, x: 12 }, peerId: 'alice' }]);
        });

        it('drops a message from a peer not in our room', async () => {
            const h = harness();
            await h.openIn('hub');
            h.socket().frame({ t: 'msg', a: 'chat', d: { k: 'q', p: 'x' }, from: 'stranger' });
            expect(h.received).toEqual([]);
        });

        it('takes the targeted invite pair from anyone in the world, in any room or none', async () => {
            const h = harness();
            await h.openIn('hub');
            const invites: string[] = [];
            h.room.makeAction('pInvite').onMessage = (_data, context) => {
                invites.push(context.peerId);
            };
            h.socket().frame({ t: 'msg', a: 'pInvite', d: { c: 'ABCDEF', v: 1 }, from: 'bob-in-north' });
            // Never our own id echoed back.
            h.socket().frame({ t: 'msg', a: 'pInvite', d: { c: 'ABCDEF', v: 1 }, from: 'me' });
            expect(invites).toEqual(['bob-in-north']);
            // Room traffic from the same stranger is still dropped.
            h.socket().frame({ t: 'msg', a: 'chat', d: { k: 'q', p: 'x' }, from: 'bob-in-north' });
            expect(h.received).toEqual([]);
        });

        it('drops room traffic that arrives before welcome', async () => {
            const h = harness();
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            h.socket().frame({ t: 'peers', room: 'hub', join: [{ id: 'alice', d: ALICE }], leave: [] });
            expect(h.events).toEqual([]);
        });

        it('does not send a payload the relay cannot carry', async () => {
            const h = harness();
            await h.openIn('hub');
            const before = h.socket().sent.length;
            void h.actions.chat.send({ nested: { no: 1 } });
            void h.actions.chat.send(['not', 'a', 'record']);
            void h.actions.chat.send({ t: 'x'.repeat(5000) });
            expect(h.socket().sent).toHaveLength(before);
        });
    });

    describe('reconnect', () => {
        it('after bye{restart}, reconnects with resume instead of a new ticket', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            const first = h.socket();
            first.frame({ t: 'bye', reason: 'restart' });
            // A relay restart (owner 2026-12-02): "restarting", retried every 2 s.
            expect(h.room.status()).toEqual({ state: 'restarting' });
            expect(first.closedWith).toBe(1000);

            await vi.advanceTimersByTimeAsync(longestWait);
            expect(h.sockets).toHaveLength(2);
            h.socket().open();
            expect(h.socket().sent[0]).toEqual({
                t: 'hello',
                v: WORLD_PROTOCOL_VERSION,
                resume: 'r.tok',
                world: 'zosma',
                build: 'test-build',
            });
            expect(h.getTicket).toHaveBeenCalledTimes(1);

            h.socket().frame({ ...WELCOME, resume: 'r.tok2' });
            expect(h.room.status()).toEqual({ state: 'open' });
            expect(h.socket().framesOf('room')).toEqual([{ t: 'room', key: 'hub' }]);
        });

        it('after an unexpected close, reconnects with resume too', async () => {
            const h = harness();
            await h.openIn('hub');
            h.socket().drop();
            await vi.advanceTimersByTimeAsync(longestWait);
            h.socket().open();
            expect(h.socket().sent[0]).toMatchObject({ t: 'hello', resume: 'r.tok' });
            expect(h.socket().sent[0]).not.toHaveProperty('ticket');
        });

        it('keeps peers through the gap, then drops the ones the new snapshot lacks', async () => {
            const h = harness();
            await h.openIn('hub', [
                { id: 'alice', d: ALICE },
                { id: 'bob', d: BOB },
            ]);
            h.socket().drop();
            expect(Object.keys(h.room.getPeers())).toEqual(['alice', 'bob']);
            h.events.length = 0;

            await vi.advanceTimersByTimeAsync(longestWait);
            h.socket().open();
            h.socket().frame(WELCOME);
            h.socket().frame({ t: 'peers', room: 'hub', join: [{ id: 'alice', d: ALICE }], leave: [] });
            expect(h.events).toEqual(['leave bob']);
        });

        it(`gives up as closed(lost) after worldReconnectMaxTries failed attempts`, async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            h.socket().drop();
            for (let attempt = 1; attempt <= BALANCE.worldReconnectMaxTries; attempt++) {
                expect(h.room.status()).toEqual({ state: 'reconnecting', attempt });
                await vi.advanceTimersByTimeAsync(longestWait);
                h.socket().drop();
            }
            expect(h.room.status()).toEqual({ state: 'closed', reason: 'lost' });
            expect(h.events.at(-1)).toBe('leave alice');
            const count = h.sockets.length;
            await vi.advanceTimersByTimeAsync(longestWait * 4);
            expect(h.sockets).toHaveLength(count);
        });

        describe('a relay restart (1012, or bye{restart}; owner 2026-12-02)', () => {
            const {
                restartFirstRetryMs,
                restartFirstJitterMs,
                restartRetryMs,
                restartJitterMs,
                restartWindowMs,
            } = BALANCE.worldAvailability;
            // random() is 0.5 in the harness: half the jitter.
            const firstWait = restartFirstRetryMs + restartFirstJitterMs / 2;
            const wait = restartRetryMs + restartJitterMs / 2;

            it('pins the restart cadence: the first knock in 0.25–1 s, the rest every 2–2.5 s (#5546)', () => {
                expect([restartFirstRetryMs, restartFirstRetryMs + restartFirstJitterMs]).toEqual([250, 1_000]);
                expect([restartRetryMs, restartRetryMs + restartJitterMs]).toEqual([2_000, 2_500]);
            });

            /**
             * The relay's `bye{restart}` or a 1012 close, then a standby that
             * is not up yet: every retry refused at the door (1006). Returns
             * how long each retry waited after the close before it.
             */
            async function retryWaits(seed: number, ending: 'bye' | 1012, retries: number): Promise<number[]> {
                const h = harness(undefined, mulberry32(seed));
                await h.openIn('hub');
                if (ending === 'bye') h.socket().frame({ t: 'bye', reason: 'restart' });
                else h.socket().drop(1012);
                expect(h.room.status()).toEqual({ state: 'restarting' });
                const waits: number[] = [];
                for (let n = 0; n < retries; n++) {
                    const closedAt = Date.now();
                    const before = h.sockets.length;
                    await vi.advanceTimersByTimeAsync(restartRetryMs + restartJitterMs);
                    expect(h.sockets).toHaveLength(before + 1);
                    waits.push(h.createdAt.at(-1)! - closedAt);
                    h.socket().drop();
                    expect(h.room.status()).toEqual({ state: 'restarting' });
                }
                return waits;
            }

            for (const ending of ['bye', 1012] as const) {
                it(`after ${ending === 'bye' ? 'bye{restart}' : 'a 1012 close'}, knocks first in 0.25–1 s, then every 2–2.5 s (seeded)`, async () => {
                    const firsts: number[] = [];
                    for (let seed = 1; seed <= 12; seed++) {
                        const [first, ...later] = await retryWaits(seed, ending, 4);
                        firsts.push(first!);
                        expect(first).toBeGreaterThanOrEqual(restartFirstRetryMs);
                        expect(first).toBeLessThanOrEqual(restartFirstRetryMs + restartFirstJitterMs);
                        for (const w of later) {
                            expect(w).toBeGreaterThanOrEqual(restartRetryMs);
                            expect(w).toBeLessThanOrEqual(restartRetryMs + restartJitterMs);
                        }
                    }
                    // Jittered, not one instant for the whole pod.
                    expect(new Set(firsts.map(Math.round)).size).toBeGreaterThan(6);
                });
            }

            it('reads restarting on a 1012 close and tries again every 2 s, past the five-try limit', async () => {
                const h = harness();
                await h.openIn('hub');
                h.socket().drop(1012);
                expect(h.room.status()).toEqual({ state: 'restarting' });
                for (let attempt = 1; attempt <= BALANCE.worldReconnectMaxTries + 3; attempt++) {
                    const before = h.sockets.length;
                    const step = attempt === 1 ? firstWait : wait;
                    await vi.advanceTimersByTimeAsync(step - 1);
                    expect(h.sockets).toHaveLength(before);
                    await vi.advanceTimersByTimeAsync(1);
                    expect(h.sockets).toHaveLength(before + 1);
                    // The pod is still down: refused at the door (1006).
                    h.socket().drop();
                    expect(h.room.status()).toEqual({ state: 'restarting' });
                }
            });

            it('is back in, with resume, when the relay answers inside the window, and a later drop is a plain one', async () => {
                const h = harness();
                await h.openIn('hub');
                h.socket().drop(1012);
                await vi.advanceTimersByTimeAsync(wait * 3);
                h.socket().open();
                expect(h.socket().sent[0]).toMatchObject({ t: 'hello', resume: 'r.tok' });
                h.socket().frame(WELCOME);
                expect(h.room.status()).toEqual({ state: 'open' });
                h.socket().drop();
                expect(h.room.status()).toEqual({ state: 'reconnecting', attempt: 1 });
            });

            it('gives up as closed(relay-restart) once two minutes have passed', async () => {
                const h = harness();
                await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
                h.socket().drop(1012);
                while (h.room.status().state === 'restarting') {
                    await vi.advanceTimersByTimeAsync(wait);
                    h.socket().drop();
                }
                expect(h.room.status()).toEqual({ state: 'closed', reason: 'relay-restart' });
                expect(h.statuses.filter(s => s.state === 'restarting').length).toBeGreaterThan(40);
                expect(h.events.at(-1)).toBe('leave alice');
                const count = h.sockets.length;
                await vi.advanceTimersByTimeAsync(restartWindowMs);
                expect(h.sockets).toHaveLength(count);
            });

            it('treats bye{restart} the same, so a 1012 after it is not missed', async () => {
                const h = harness();
                await h.openIn('hub');
                h.socket().frame({ t: 'bye', reason: 'restart' });
                expect(h.room.status()).toEqual({ state: 'restarting' });
                await vi.advanceTimersByTimeAsync(firstWait);
                expect(h.sockets).toHaveLength(2);
            });

            it('reads a standby relay\'s bye{restart} before any welcome as the restart, and tries again', async () => {
                const h = harness();
                await vi.advanceTimersByTimeAsync(0);
                h.socket().open();
                // A standby that does not hold the lease answers the hello with this.
                h.socket().frame({ t: 'bye', reason: 'restart' });
                expect(h.room.status()).toEqual({ state: 'restarting' });
                await vi.advanceTimersByTimeAsync(firstWait - 1);
                expect(h.sockets).toHaveLength(1);
                await vi.advanceTimersByTimeAsync(1);
                expect(h.sockets).toHaveLength(2);

                // The same standby again: still the window, now on the 2 s cadence.
                await vi.advanceTimersByTimeAsync(0);
                h.socket().open();
                h.socket().frame({ t: 'bye', reason: 'restart' });
                expect(h.room.status()).toEqual({ state: 'restarting' });
                await vi.advanceTimersByTimeAsync(wait - 1);
                expect(h.sockets).toHaveLength(2);
                await vi.advanceTimersByTimeAsync(1);
                expect(h.sockets).toHaveLength(3);

                // The new holder welcomes us.
                await vi.advanceTimersByTimeAsync(0);
                h.socket().open();
                h.socket().frame(WELCOME);
                expect(h.room.status()).toEqual({ state: 'open' });
            });

            it('gives a new restart window its own fast first knock after a welcome', async () => {
                const h = harness();
                await h.openIn('hub');
                h.socket().drop(1012);
                await vi.advanceTimersByTimeAsync(firstWait);
                h.socket().open();
                h.socket().frame(WELCOME);
                h.socket().frame({ t: 'bye', reason: 'restart' });
                const sockets = h.sockets.length;
                await vi.advanceTimersByTimeAsync(firstWait - 1);
                expect(h.sockets).toHaveLength(sockets);
                await vi.advanceTimersByTimeAsync(1);
                expect(h.sockets).toHaveLength(sockets + 1);
            });

            it('keeps a socket lost while away parked, with no restart regime on the return', async () => {
                const h = harness();
                await h.openIn('hub');
                h.room.setRoom(null, 'tiny-woods');
                h.socket().drop(1012);
                expect(h.room.status()).toEqual({ state: 'parked' });
                h.room.setRoom('hub');
                await vi.advanceTimersByTimeAsync(0);
                h.socket().drop();
                expect(h.room.status()).toEqual({ state: 'reconnecting', attempt: 1 });
            });
        });

        describe('the restart notice ({ t: notice, kind: restart, ms })', () => {
            const { restartRetryMs, restartJitterMs } = BALANCE.worldAvailability;
            const wait = restartRetryMs + restartJitterMs / 2;
            const NOTICE = { t: 'notice', kind: 'restart', ms: 30_000 } as const;

            it('hands each notice to onNotice and keeps the session open meanwhile', async () => {
                const h = harness();
                const notices: unknown[] = [];
                h.room.onNotice = notice => notices.push(notice);
                await h.openIn('hub');
                h.socket().frame(NOTICE);
                h.socket().frame({ ...NOTICE, ms: 12_000 });
                expect(notices).toEqual([NOTICE, { ...NOTICE, ms: 12_000 }]);
                expect(h.room.status()).toEqual({ state: 'open' });
            });

            it('drops a notice before welcome and one the contract refuses', async () => {
                const h = harness();
                const notices: unknown[] = [];
                h.room.onNotice = notice => notices.push(notice);
                await vi.advanceTimersByTimeAsync(0);
                h.socket().open();
                h.socket().frame(NOTICE);
                h.socket().frame(WELCOME);
                h.socket().frame({ ...NOTICE, kind: 'maintenance' });
                h.socket().frame({ ...NOTICE, ms: -1 });
                expect(notices).toEqual([]);
            });

            it('reads any close after it as the restart: a pod gone without a 1012 gets the window, not five tries', async () => {
                const h = harness();
                await h.openIn('hub');
                h.socket().frame(NOTICE);
                // A 1006: no bye, no 1012 (the pod was killed).
                h.socket().drop();
                expect(h.room.status()).toEqual({ state: 'restarting' });
                // The relay's ~10 s recreate gap and then some: still trying.
                for (let attempt = 1; attempt <= BALANCE.worldReconnectMaxTries + 3; attempt++) {
                    await vi.advanceTimersByTimeAsync(wait);
                    h.socket().drop();
                    expect(h.room.status()).toEqual({ state: 'restarting' });
                }
                await vi.advanceTimersByTimeAsync(wait);
                h.socket().open();
                h.socket().frame(WELCOME);
                expect(h.room.status()).toEqual({ state: 'open' });
                // The notice belonged to the session it ended: the next drop is a plain one.
                h.socket().drop();
                expect(h.room.status()).toEqual({ state: 'reconnecting', attempt: 1 });
            });

            it('is forgotten when the socket parks away, so the return is a plain reconnect', async () => {
                const h = harness();
                await h.openIn('hub');
                h.socket().frame(NOTICE);
                h.room.setRoom(null, 'tiny-woods');
                h.socket().drop();
                expect(h.room.status()).toEqual({ state: 'parked' });
                h.room.setRoom('hub');
                await vi.advanceTimersByTimeAsync(0);
                h.socket().drop();
                expect(h.room.status()).toEqual({ state: 'reconnecting', attempt: 1 });
            });
        });

        it('counts its connection attempts and keeps the last close code for a report', async () => {
            const h = harness();
            expect(h.room.linkFacts).toEqual({ attempts: 1, lastCloseCode: null });
            await h.openIn('hub');
            h.socket().drop(1011);
            expect(h.room.linkFacts).toEqual({ attempts: 1, lastCloseCode: 1011 });
            for (let attempt = 1; attempt <= BALANCE.worldReconnectMaxTries; attempt++) {
                await vi.advanceTimersByTimeAsync(longestWait);
                h.socket().drop();
            }
            expect(h.room.status()).toEqual({ state: 'closed', reason: 'lost' });
            expect(h.room.linkFacts).toEqual({ attempts: 1 + BALANCE.worldReconnectMaxTries, lastCloseCode: 1006 });
        });

        it('waits a jittered, bounded delay between attempts', async () => {
            const h = harness();
            await h.openIn('hub');
            h.socket().drop();
            // random() is 0.5: halfway between base and base × 2 on the first attempt.
            const wait = BALANCE.worldReconnectBaseMs * 1.5;
            await vi.advanceTimersByTimeAsync(wait - 1);
            expect(h.sockets).toHaveLength(1);
            await vi.advanceTimersByTimeAsync(1);
            expect(h.sockets).toHaveLength(2);
        });

        it('falls back to a fresh ticket when the resume token is refused', async () => {
            const h = harness();
            await h.openIn('hub');
            h.socket().frame({ t: 'bye', reason: 'restart' });
            await vi.advanceTimersByTimeAsync(longestWait);
            h.socket().open();
            h.socket().frame({ t: 'refuse', reason: 'auth' });
            await vi.advanceTimersByTimeAsync(longestWait);
            h.socket().open();
            expect(h.socket().sent[0]).toMatchObject({ t: 'hello', ticket: 'ticket-1', world: 'zosma' });
            expect(h.getTicket).toHaveBeenCalledTimes(2);
        });

        it('stops for good on a refusal or a final bye', async () => {
            const full = harness();
            await vi.advanceTimersByTimeAsync(0);
            full.socket().open();
            full.socket().frame({ t: 'refuse', reason: 'full' });
            expect(full.room.status()).toEqual({ state: 'closed', reason: 'full' });

            const moved = harness();
            await moved.openIn('hub');
            moved.socket().frame({ t: 'bye', reason: 'moved' });
            expect(moved.room.status()).toEqual({ state: 'closed', reason: 'moved' });

            await vi.advanceTimersByTimeAsync(longestWait * 4);
            expect(full.sockets).toHaveLength(1);
            expect(moved.sockets).toHaveLength(1);
        });
    });

    describe('a relay newer than this build (audit LIB-32)', () => {
        it('keeps a roster whose one entry names a room this build does not know', async () => {
            const h = harness();
            await h.openIn('hub');
            const alice = { id: 'alice', alias: 'Brave Charizard #4821', room: 'hub' };
            const bob = { id: 'bob', alias: 'Calm Squirtle #0007', room: 'north' };
            h.socket().frame({ t: 'roster', full: 1, set: [alice, bob], drop: [] });
            // Bob walks into a room added after this build: he is dropped, not left stale in north.
            h.socket().frame({ t: 'roster', set: [{ ...bob, room: 'beach' }, { ...alice, pt: '3fa' }], drop: [] });
            expect(h.room.roster()).toEqual([{ ...alice, pt: '3fa' }]);
            // And comes back with his next entry this build can read.
            h.socket().frame({ t: 'roster', set: [bob], drop: [] });
            expect(h.room.roster()).toEqual([{ ...alice, pt: '3fa' }, bob]);
        });

        it('keeps the readable peers and tick deltas, and treats an unreadable joiner as gone', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            h.events.length = 0;
            h.received.length = 0;
            h.socket().frame({
                t: 'peers',
                room: 'hub',
                join: [
                    { id: 'bob', d: BOB },
                    { id: 'alice', d: { ...ALICE, gear: { nested: 1 } } },
                ],
                leave: [],
            });
            expect(h.events).toEqual(['leave alice', 'join bob']);
            h.received.length = 0;
            h.socket().frame({ t: 'tick', s: { bob: { x: 5 }, carol: { pos: [1] } } });
            expect(h.received).toEqual([{ action: 'presence', data: { ...BOB, x: 5 }, peerId: 'bob' }]);
        });

        it('reads an unknown refusal as version, "Update to join Zosma"', async () => {
            const h = harness();
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            h.socket().frame({ t: 'refuse', reason: 'maintenance' });
            expect(h.room.status()).toEqual({ state: 'closed', reason: 'version' });
            await vi.advanceTimersByTimeAsync(longestWait * 4);
            expect(h.sockets).toHaveLength(1);
        });

        it('ends on an unknown bye without reconnecting into it', async () => {
            const h = harness();
            await h.openIn('hub');
            h.socket().frame({ t: 'bye', reason: 'bored' });
            expect(h.room.status()).toEqual({ state: 'closed', reason: 'moved' });
            await vi.advanceTimersByTimeAsync(longestWait * 4);
            expect(h.sockets).toHaveLength(1);
        });
    });

    describe('a ticket api-time will not mint', () => {
        it('ends the room refused at once, rather than as five failed attempts', async () => {
            for (const reason of ['auth', 'closed'] as const) {
                const h = harness(vi.fn(() => Promise.reject(new WorldTicketRefusal(reason))));
                await vi.advanceTimersByTimeAsync(0);
                expect(h.room.status()).toEqual({ state: 'closed', reason });
                await vi.advanceTimersByTimeAsync(longestWait * 6);
                expect(h.getTicket).toHaveBeenCalledTimes(1);
                expect(h.sockets).toHaveLength(0);
            }
        });

        it('still retries a ticket that simply failed', async () => {
            const getTicket = vi.fn(() => Promise.resolve('ticket-1'));
            getTicket.mockImplementationOnce(() => Promise.reject(new Error('offline')));
            const h = harness(getTicket);
            await vi.advanceTimersByTimeAsync(0);
            expect(h.room.status()).toEqual({ state: 'reconnecting', attempt: 1 });
            await vi.advanceTimersByTimeAsync(longestWait);
            expect(h.getTicket).toHaveBeenCalledTimes(2);
            expect(h.sockets).toHaveLength(1);
        });
    });

    describe('leave()', () => {
        it('closes the socket cleanly and never reconnects', async () => {
            const h = harness();
            await h.openIn('hub', [{ id: 'alice', d: ALICE }]);
            const socket = h.socket();
            const sentBefore = socket.sent.length;
            h.events.length = 0;

            await h.room.leave();
            expect(socket.closedWith).toBe(1000);
            expect(h.room.status()).toEqual({ state: 'closed', reason: 'left' });
            expect(h.events).toEqual([]);
            expect(h.room.getPeers()).toEqual({});

            void h.actions.chat.send({ k: 'q', p: 'greet.bye' });
            void h.actions.presence.send({ x: 1 });
            await vi.advanceTimersByTimeAsync(BALANCE.partyPresenceIntervalMs + longestWait * 10);
            expect(socket.sent).toHaveLength(sentBefore);
            expect(h.sockets).toHaveLength(1);
        });

        it('while the ticket is still being fetched, opens nothing', async () => {
            const h = harness();
            await h.room.leave();
            await vi.advanceTimersByTimeAsync(0);
            expect(h.sockets).toHaveLength(0);
        });

        // A world move gives up its room from the room's own status listener
        // (`PartySessionService.moveWorld`, doc 50 §4): the retry the status
        // announced must not run on a room that is closed by then.
        it.each([
            ['a drop (reconnecting)', (s: FakeSocket) => s.drop()],
            ['a relay restart (restarting)', (s: FakeSocket) => s.drop(1012)],
        ])('from its own status listener after %s, never tries again', async (_, end) => {
            const h = harness();
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            h.room.onStatus = status => {
                h.statuses.push(status);
                if (status.state === 'reconnecting' || status.state === 'restarting') void h.room.leave();
            };
            end(h.socket());
            await vi.advanceTimersByTimeAsync(longestWait * 10);
            expect(h.sockets).toHaveLength(1);
            expect(h.room.status()).toEqual({ state: 'closed', reason: 'left' });
        });
    });

    describe('away and the roster (#1114)', () => {
        it('sends away with no room, a plot as plain no room, and drops an id the contract refuses', async () => {
            const h = harness();
            await h.openIn('hub');
            h.room.setRoom(null, 'tiny-woods');
            h.room.setRoom(null, 'tiny-woods');
            h.room.setRoom(null);
            h.room.setRoom(null, 'Tiny Woods!');
            h.room.setRoom('hub', 'tiny-woods');
            expect(h.socket().framesOf('room')).toEqual([
                { t: 'room', key: 'hub' },
                { t: 'room', key: null, away: 'tiny-woods' },
                { t: 'room', key: null },
                { t: 'room', key: 'hub' },
            ]);
        });

        it('keeps the world roster from a full snapshot and its deltas', async () => {
            const h = harness();
            await h.openIn('hub');
            const seen: unknown[] = [];
            h.room.onRoster = roster => seen.push(roster);
            const alice = { id: 'alice', alias: 'Brave Charizard #4821', room: 'hub', pt: '3fa' };
            const bob = { id: 'bob', alias: 'Calm Squirtle #0007', room: null, away: 'tiny-woods' };
            h.socket().frame({ t: 'roster', full: 1, set: [alice, bob], drop: [] });
            h.socket().frame({ t: 'roster', set: [{ ...alice, room: 'north' }], drop: ['bob'] });
            expect(h.room.roster()).toEqual([{ ...alice, room: 'north' }]);
            expect(seen).toHaveLength(2);
            h.socket().frame({ t: 'roster', full: 1, set: [bob], drop: [] });
            expect(h.room.roster()).toEqual([bob]);
        });

        it('parks a socket lost while away, and reconnects with resume on the way back to town', async () => {
            const h = harness();
            await h.openIn('hub');
            h.room.setRoom(null, 'tiny-woods');
            h.socket().drop();
            expect(h.room.status()).toEqual({ state: 'parked' });
            await vi.advanceTimersByTimeAsync(longestWait * 20);
            expect(h.sockets).toHaveLength(1);
            // Still away on a later floor: still parked.
            h.room.setRoom(null, 'tiny-woods');
            await vi.advanceTimersByTimeAsync(longestWait);
            expect(h.sockets).toHaveLength(1);

            h.room.setRoom('hub');
            await vi.advanceTimersByTimeAsync(0);
            expect(h.sockets).toHaveLength(2);
            h.socket().open();
            expect(h.socket().framesOf('hello')[0]).toMatchObject({ resume: 'r.tok' });
            h.socket().frame(WELCOME);
            expect(h.socket().framesOf('room')).toEqual([{ t: 'room', key: 'hub' }]);
        });

        it('asks for a fresh ticket once the parked resume token has expired', async () => {
            const h = harness();
            await h.openIn('hub');
            h.room.setRoom(null, 'tiny-woods');
            h.socket().drop();
            await vi.advanceTimersByTimeAsync(BALANCE.worldResumeTtlMs + 1);
            h.room.setRoom('south');
            await vi.advanceTimersByTimeAsync(0);
            h.socket().open();
            expect(h.socket().framesOf('hello')[0]).toMatchObject({ ticket: 'ticket-1' });
            expect(h.socket().framesOf('hello')[0]).not.toHaveProperty('resume');
        });

        it('holds a retry already pending when the run begins', async () => {
            const h = harness();
            await h.openIn('hub');
            h.socket().drop();
            expect(h.room.status()).toEqual({ state: 'reconnecting', attempt: 1 });
            h.room.setRoom(null, 'tiny-woods');
            expect(h.room.status()).toEqual({ state: 'parked' });
            await vi.advanceTimersByTimeAsync(longestWait * 5);
            expect(h.sockets).toHaveLength(1);
        });
    });

    describe('the rest of the Room shape', () => {
        it('pings a peer in the room with the socket’s latest round trip', async () => {
            const h = harness();
            await vi.advanceTimersByTimeAsync(0);
            h.room.setRoom('hub');
            h.socket().open();
            await vi.advanceTimersByTimeAsync(40);
            h.socket().frame(WELCOME);
            await vi.advanceTimersByTimeAsync(25);
            h.socket().frame({ t: 'peers', room: 'hub', join: [{ id: 'alice', d: ALICE }], leave: [] });
            await expect(h.room.ping('nobody')).rejects.toThrow();
            await expect(h.room.ping('alice')).resolves.toBe(25);
        });
    });
});

