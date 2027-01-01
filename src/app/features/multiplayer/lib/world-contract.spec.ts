import { TOWN_FORMES } from '../../../shared/lib/pokemon-data/held-formes';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from './room-transport';
import {
    ACCESSORY_FIT_FACINGS,
    ACCESSORY_FIT_MAX_TOKENS,
    ACCESSORY_FIT_REACH,
    ACCESSORY_FIT_RULES,
    ACCESSORY_FIT_SLOTS,
    CAFE_DISH_RE,
    CAFE_LIMITS,
    CAFE_ROOM,
    CAFE_TIMING_MS,
    WORLD_ACTIONS,
    WORLD_AWAY_RE,
    WORLD_CAPACITY_MAX,
    WORLD_CHAT_KINDS_DEFAULT,
    WORLD_MAX_FRAME_BYTES,
    WORLD_PARTY_TAG_RE,
    WORLD_PAYLOAD_LIMITS,
    WORLD_PRESENCE_KEYS,
    WORLD_PROTOCOL_VERSION,
    WORLD_PUBLIC_ROOMS,
    WORLD_REGION_IDS,
    WORLD_REGION_ROOMS,
    WORLD_TOWN_ROOMS,
    WORLD_CHAT_TEXT_MAX_CHARS,
    WORLD_CARD_TOKEN_MAX_CHARS,
    WORLD_FRIENDS_FRAME_MAX_BYTES,
    WORLD_FRIENDS_TOKEN_MAX_CHARS,
    WorldCafeClientFrameSchema,
    WorldCardClientFrameSchema,
    WorldCardServerFrameSchema,
    WorldChatKindSchema,
    WorldClientFrameSchema,
    WorldReportFrameSchema,
    WorldServerFrameSchema,
    hashString,
    isWorldPresenceValue,
    parseWorldClientFrame,
    parseWorldServerFrame,
    type WorldCafeClientFrame,
    type WorldCafeServerFrame,
} from '@singularity/pmd-contracts';
import {
    JOIN_ROOM,
    PartySessionService,
    WORLD_ROOM,
} from '../services/party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { ZosmaCafeService } from '../../restaurant/services/zosma-cafe.service';
import { RECIPES } from '../../../shared/config/cafe/recipes.config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { PRESENCE_LOCATIONS } from '../../../shared/config/scene-registry';
import type { ChatKind } from './chat/chat-protocol';
import { worldChatKinds } from './chat/chat-protocol';
import { BALANCE } from '../../../shared/config/balance.config';
import { FakeWorldSocket, fakeCafeState } from '../../../../testing/fake-world-socket';
import { WorldRoom, worldRoomKeyFor } from './world-room';
import { REGION_MAPS, regionZoneId } from '../../town/scenes/region/region-maps';
import { REGIONS } from '../../../shared/config/regions/regions.config';
import { RHYTHM_ACTIONS } from './rhythm-protocol';
import { ACCESSORIES, formatAccessoryLook } from '../../../shared/config/accessories.config';
import { ACCESSORY_SLOTS } from '../../../shared/lib/sprites/accessory-pose';
import { ALTCOLOR_LOOK_MAX } from '../../../shared/lib/pokemon-data/altcolor-look';
import { parsePresence } from './parse';

/**
 * Pins `libs/pmd-shared/pmd-contracts/src/world.ts` — the Zosma wire (doc 50 §13) —
 * against the client it has to fit. pmd-contracts has no test runner of its
 * own, so its specs live here, beside the multiplayer code the world plugs
 * into.
 *
 * The allow-list check does not scan the service's source: it joins a party
 * through a recording `JOIN_ROOM` fake and reads back every action the
 * service actually declared, including the ones built in loops
 * (`KITCHEN_ACTIONS`, the spar channels) — and joins a world through a
 * recording `WORLD_ROOM` to read back what the world room declares.
 */

interface Sent {
    name: string;
    payload: unknown;
}

/** Records every `makeAction` name and every payload sent on it. */
function recordingRoom(): { declared: Set<string>; sent: Sent[] } {
    const declared = new Set<string>();
    const sent: Sent[] = [];
    const fake: typeof joinRoom = (() => ({
        makeAction: (name: string) => {
            declared.add(name);
            return {
                send: (payload: unknown) => {
                    sent.push({ name, payload });
                    return Promise.resolve();
                },
            };
        },
        leave: vi.fn(),
    })) as unknown as typeof joinRoom;
    TestBed.overrideProvider(JOIN_ROOM, { useValue: fake });
    return { declared, sent };
}

/** Records every `makeAction` name the service declares on its world room. */
function recordingWorld(): Set<string> {
    const declared = new Set<string>();
    const fake = (() => ({
        makeAction: (name: string) => {
            declared.add(name);
            return { send: () => Promise.resolve() };
        },
        setRoom: () => undefined,
        leave: () => Promise.resolve(),
    })) as unknown as (world: string) => WorldRoom;
    TestBed.overrideProvider(WORLD_ROOM, { useValue: fake });
    return declared;
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;

const QUICK_CHAT = { k: 'q', p: 'greet.hello', t: '', ts: 1_727_600_000_000, seq: 3 };

/**
 * Region rooms the contract lists ahead of their map (doc 68 §5): each a
 * `REGIONS` id with no `REGION_MAPS` entry yet. A map that ships for one takes
 * it off this list (the spec below fails until it does). Evensong, a story
 * place that is not a `REGIONS` row, was here until its map shipped (#6491).
 */
const REGION_ROOMS_AHEAD_OF_THEIR_MAP: readonly string[] = [
    'the-hometown-wilds',
    'the-lantern-marches',
    'the-riftfall-isles',
    'the-sunless-span',
];

describe('world contract (doc 50 §13, shared with apps/pmd-world)', () => {
    describe('rooms', () => {
        it('are the town rooms, each a presence location the client can broadcast, then the region rooms', () => {
            for (const room of WORLD_TOWN_ROOMS) expect(PRESENCE_LOCATIONS).toContain(room);
            expect(WORLD_PUBLIC_ROOMS).toEqual([...WORLD_TOWN_ROOMS, ...WORLD_REGION_ROOMS]);
        });

        it('spell every region room region: plus a region map\'s id or a listed one (doc 68 §5)', () => {
            const mapped = new Set(REGION_MAPS.map(region => region.regionId));
            for (const room of WORLD_REGION_ROOMS) {
                expect(room.startsWith('region:'), room).toBe(true);
                const id = room.slice('region:'.length);
                expect(mapped.has(id) || REGION_ROOMS_AHEAD_OF_THEIR_MAP.includes(id), room).toBe(true);
            }
            const regionIds = new Set(REGIONS.map(region => region.id));
            for (const id of REGION_ROOMS_AHEAD_OF_THEIR_MAP) {
                expect(mapped.has(id), `${id} has a map now: take it off the list`).toBe(false);
                expect(regionIds.has(id), id).toBe(true);
                expect(WORLD_REGION_IDS, id).toContain(id);
            }
        });

        it('give every region map a room, so a new one cannot ship without its relay deploy', () => {
            const ids: readonly string[] = WORLD_REGION_IDS;
            for (const region of REGION_MAPS) {
                expect(ids, region.regionId).toContain(region.regionId);
                expect(worldRoomKeyFor('zone', regionZoneId(region.regionId)), region.regionId).toBe(regionZoneId(region.regionId));
            }
        });

        it('leave out dungeon and plot, which map to no room (§5.1)', () => {
            const rooms: readonly string[] = WORLD_PUBLIC_ROOMS;
            expect(rooms).not.toContain('dungeon');
            expect(rooms).not.toContain('plot');
        });
    });

    describe('the allow-list against PartySessionService', () => {
        let session: PartySessionService | undefined;
        beforeEach(() => {
            TestBed.configureTestingModule({
                providers: [
                    {
                        provide: SaveService,
                        useValue: {
                            profileChanges: () => NEVER,
                            getProfile: async () => ({ teamName: 'Team', rankPoints: 0 }),
                            getLeader: async () => ({ species: 'Pikachu' }),
                        },
                    },
                ],
            });
        });
        afterEach(async () => {
            session?.leaveWorld();
            await session?.leaveParty();
            session = undefined;
            TestBed.resetTestingModule();
        });

        async function join() {
            const room = recordingRoom();
            const world = recordingWorld();
            session = TestBed.runInInjectionContext(() => new PartySessionService());
            session.joinWorld('auto');
            await session.joinParty('ABCDEF');
            return { ...room, world };
        }

        it('names only actions the service declares, each within Trystero’s 12-byte cap', async () => {
            const { declared } = await join();
            expect(declared.size).toBeGreaterThan(0);
            for (const actions of Object.values(WORLD_ACTIONS)) {
                for (const [name, spec] of Object.entries(actions)) {
                    expect(byteLength(name), name).toBeLessThanOrEqual(12);
                    // Targeted actions (the party invite) exist only on the world.
                    if ('targeted' in spec) expect(declared, name).not.toContain(name);
                    else expect(declared, name).toContain(name);
                }
            }
        });

        it('declares nothing on the world room beyond the phase-1 allow-list (#1114)', async () => {
            // A subset check, so a relay may allow an action before the
            // client sends it: an older relay strikes what it does not know,
            // so the relay ships first.
            const { world } = await join();
            expect(world.size).toBeGreaterThan(0);
            for (const name of world) expect(Object.keys(WORLD_ACTIONS[1]), name).toContain(name);
        });

        it('declares the Stadium’s rhythm on the world room, under the party’s action name', async () => {
            const { world, declared } = await join();
            expect(world).toContain(RHYTHM_ACTIONS.message);
            expect(declared).toContain(RHYTHM_ACTIONS.message);
            // Today the client declares the whole allow-list.
            expect([...world].sort()).toEqual(Object.keys(WORLD_ACTIONS[1]).sort());
        });

        it('rides phase 1 as presence (state), chat, emote, the targeted invite pair and the Stadium’s rhythm (msg)', () => {
            expect(WORLD_ACTIONS[1]).toEqual({
                presence: { kind: 'state' },
                chat: { kind: 'msg' },
                emote: { kind: 'msg' },
                pInvite: { kind: 'msg', targeted: true },
                pInviteRe: { kind: 'msg', targeted: true },
                rhythm: { kind: 'msg' },
            });
        });

        it('fits the presence record the service really sends into one state frame', async () => {
            const { sent } = await join();
            session!.updateLocalStatus({ location: 'hub', x: 120, y: 88 });
            const presence = sent.filter(s => s.name === 'presence').at(-1);
            expect(presence).toBeDefined();
            const frame = { t: 'state', a: 'presence', d: presence!.payload, full: 1 };
            const text = JSON.stringify(frame);
            expect(byteLength(text)).toBeLessThanOrEqual(WORLD_MAX_FRAME_BYTES);
            expect(parseWorldClientFrame(text)).toEqual(frame);
        });

        it('fits the emote payload the service really sends into one msg frame', async () => {
            const { sent } = await join();
            session!.sendEmote('Tackle');
            const emote = sent.find(s => s.name === 'emote');
            expect(emote).toBeDefined();
            const frame = { t: 'msg', a: 'emote', d: emote!.payload };
            expect(parseWorldClientFrame(JSON.stringify(frame))).toEqual(frame);
        });
    });

    describe('client → server frames', () => {
        const valid = {
            hello: { t: 'hello', v: WORLD_PROTOCOL_VERSION, ticket: 'eyJ.a.b', world: 'auto', build: '2026.9.29' },
            resume: { t: 'hello', v: WORLD_PROTOCOL_VERSION, resume: 'r.tok', world: 'zosma', build: '2026.9.29' },
            room: { t: 'room', key: 'north' },
            noRoom: { t: 'room', key: null },
            away: { t: 'room', key: null, away: 'tiny-woods' },
            state: { t: 'state', a: 'presence', d: { x: 12, y: 40, dir: 'down', mv: 1 } },
            fullState: { t: 'state', a: 'presence', d: { name: 'Team', x: 0 }, full: 1 },
            msg: { t: 'msg', a: 'chat', d: QUICK_CHAT },
            whisper: { t: 'msg', a: 'emote', d: { move: 'Tackle' }, to: 'p-7' },
            report: { t: 'report', peer: 'p-7', line: 'what a ♪♪♪ thing to say' },
            longestReport: { t: 'report', peer: 'p-7', line: 'x'.repeat(WORLD_CHAT_TEXT_MAX_CHARS) },
            card: { t: 'card', peer: 'p-7' },
        };

        for (const [name, frame] of Object.entries(valid)) {
            it(`round-trips ${name}`, () => {
                expect(WorldClientFrameSchema.parse(frame)).toEqual(frame);
                expect(parseWorldClientFrame(JSON.stringify(frame))).toEqual(frame);
            });
        }

        const tooManyKeys = Object.fromEntries(
            Array.from({ length: WORLD_PAYLOAD_LIMITS.maxKeys + 1 }, (_, i) => [`k${i}`, i]),
        );
        const malformed: Record<string, unknown> = {
            'hello with both ticket and resume': { ...valid.hello, resume: 'r.tok' },
            'hello with neither': { t: 'hello', v: 1, world: 'auto', build: 'x' },
            'hello to a world id that is not a slug': { ...valid.hello, world: 'Zosma!' },
            'room into a dungeon': { t: 'room', key: 'dungeon' },
            'away that is not a dungeon id': { t: 'room', key: null, away: 'Tiny Woods' },
            'away over 40 characters': { t: 'room', key: null, away: 'a'.repeat(41) },
            'state on a channel other than presence': { t: 'state', a: 'chat', d: QUICK_CHAT },
            'state with a nested payload': { t: 'state', a: 'presence', d: { pos: { x: 1 } } },
            'state with a boolean': { t: 'state', a: 'presence', d: { mv: true } },
            'state with too many keys': { t: 'state', a: 'presence', d: tooManyKeys },
            'msg on a 13-byte action': { t: 'msg', a: 'floorHistReqX', d: {} },
            'msg with an overlong string': {
                t: 'msg',
                a: 'chat',
                d: { ...QUICK_CHAT, t: 'x'.repeat(WORLD_PAYLOAD_LIMITS.maxStringChars + 1) },
            },
            'report with an empty line': { t: 'report', peer: 'p-7', line: '' },
            'report of a line over the free-text cap': {
                t: 'report',
                peer: 'p-7',
                line: 'x'.repeat(WORLD_CHAT_TEXT_MAX_CHARS + 1),
            },
            'report naming no peer': { t: 'report', line: 'mean words' },
            'report naming something that is not a peer id': { t: 'report', peer: 'p 7!', line: 'mean words' },
            'card naming no peer': { t: 'card' },
            'card naming something that is not a peer id': { t: 'card', peer: 'p 7!' },
            'an unknown frame': { t: 'roster' },
            'a server frame': { t: 'bye', reason: 'idle' },
        };

        for (const [name, frame] of Object.entries(malformed)) {
            it(`rejects ${name}`, () => {
                expect(WorldClientFrameSchema.safeParse(frame).success).toBe(false);
                expect(parseWorldClientFrame(JSON.stringify(frame))).toBeNull();
            });
        }

        it('rejects a frame over WORLD_MAX_FRAME_BYTES before parsing it', () => {
            // Every value within its own bound; only the whole is too big.
            const d = Object.fromEntries(
                Array.from({ length: 16 }, (_, i) => [`k${i}`, 'é'.repeat(200)]),
            );
            const text = JSON.stringify({ t: 'state', a: 'presence', d });
            expect(WorldClientFrameSchema.safeParse(JSON.parse(text)).success).toBe(true);
            expect(byteLength(text)).toBeGreaterThan(WORLD_MAX_FRAME_BYTES);
            expect(parseWorldClientFrame(text)).toBeNull();
        });

        it('rejects text that is not JSON', () => {
            expect(parseWorldClientFrame('{"t":"hello"')).toBeNull();
        });

        it('holds a report line to the same cap as the free text it reports', () => {
            // The client reports a line as shown, which the receive path has
            // already held to chatMaxChars; one the relay could not carry as
            // chat could never be shown, so it is never reported either.
            expect(WORLD_CHAT_TEXT_MAX_CHARS).toBe(BALANCE.chatMaxChars);
            const shape = WorldReportFrameSchema.shape;
            // `peer` for a room line, `from` for a friend's direct message (doc 84).
            expect(Object.keys(shape).sort()).toEqual(['from', 'line', 'peer', 't']);
        });

        it('fits the report WorldRoom really sends into one frame the relay parses', async () => {
            const socket = new FakeWorldSocket();
            const room = new WorldRoom({
                url: 'wss://world.test',
                getTicket: () => Promise.resolve('ticket'),
                build: 'test',
                createSocket: () => socket,
            });
            // The socket is made once the ticket has resolved.
            await vi.waitFor(() => expect(socket.onopen).not.toBeNull());
            socket.open();
            socket.frame({ t: 'welcome', self: 'me', world: { id: 'zosma', name: 'Zosma', capacity: 50 }, resume: 'r.tok' });
            // The widest line the cap allows, in two-byte characters.
            const line = 'é'.repeat(WORLD_CHAT_TEXT_MAX_CHARS);
            expect(room.report('p-7', line)).toBe(true);
            const sent = socket.framesOf('report');
            expect(sent).toEqual([{ t: 'report', peer: 'p-7', line }]);
            const text = JSON.stringify(sent[0]);
            expect(byteLength(text)).toBeLessThanOrEqual(WORLD_MAX_FRAME_BYTES);
            expect(parseWorldClientFrame(text)).toEqual(sent[0]);
            await room.leave();
        });

        it('fits the card request WorldRoom really sends into one frame the relay parses (#4541)', async () => {
            const socket = new FakeWorldSocket();
            const room = new WorldRoom({
                url: 'wss://world.test',
                getTicket: () => Promise.resolve('ticket'),
                build: 'test',
                createSocket: () => socket,
            });
            await vi.waitFor(() => expect(socket.onopen).not.toBeNull());
            socket.open();
            socket.frame({ t: 'welcome', self: 'me', world: { id: 'zosma', name: 'Zosma', capacity: 50 }, resume: 'r.tok' });
            // The longest peer id the contract allows.
            const peer = 'P'.repeat(32);
            const token = room.requestCard(peer);
            const sent = socket.framesOf('card');
            expect(sent).toEqual([{ t: 'card', peer }]);
            expect(parseWorldClientFrame(JSON.stringify(sent[0]))).toEqual(sent[0]);
            expect(Object.keys(WorldCardClientFrameSchema.shape).sort()).toEqual(['peer', 't']);
            // The widest answer the relay can send settles it, through the client's own parser.
            const widest = 'x'.repeat(WORLD_CARD_TOKEN_MAX_CHARS);
            const answer = JSON.stringify({ t: 'card', peer, token: widest });
            expect(byteLength(answer)).toBeLessThanOrEqual(WORLD_MAX_FRAME_BYTES);
            socket.raw(answer);
            await expect(token).resolves.toBe(widest);
            await room.leave();
        });

        it('fits the friends frame, the direct message and the Guild line WorldRoom really sends into frames the relay parses (doc 84, doc 102)', async () => {
            const socket = new FakeWorldSocket();
            const room = new WorldRoom({
                url: 'wss://world.test',
                getTicket: () => Promise.resolve('ticket'),
                build: 'test',
                createSocket: () => socket,
            });
            await vi.waitFor(() => expect(socket.onopen).not.toBeNull());
            socket.open();
            socket.frame({ t: 'welcome', self: 'me', world: { id: 'zosma', name: 'Zosma', capacity: 50 }, resume: 'r.tok' });
            // The widest token the contract allows: past an ordinary frame, inside the friends frame's own cap.
            const token = 'x'.repeat(WORLD_FRIENDS_TOKEN_MAX_CHARS);
            expect(room.sendFriends(token, true, true)).toBe(true);
            const friends = JSON.stringify(socket.framesOf('friends')[0]);
            expect(byteLength(friends)).toBeGreaterThan(WORLD_MAX_FRAME_BYTES);
            expect(byteLength(friends)).toBeLessThanOrEqual(WORLD_FRIENDS_FRAME_MAX_BYTES);
            expect(parseWorldClientFrame(friends)).toEqual({ t: 'friends', token, open: 1, guild: 1 });
            // The widest free text a chat line carries, in two-byte characters, to the longest account id.
            const to = '9'.repeat(64);
            const d = { k: 't', p: '', t: 'é'.repeat(WORLD_CHAT_TEXT_MAX_CHARS), ts: 1_727_600_000_000, seq: 99_999 };
            expect(room.sendDm(to, d)).toBe(true);
            const dm = JSON.stringify(socket.framesOf('dm')[0]);
            expect(byteLength(dm)).toBeLessThanOrEqual(WORLD_MAX_FRAME_BYTES);
            expect(parseWorldClientFrame(dm)).toEqual({ t: 'dm', to, d });
            socket.frame({ t: 'guildAround', mates: [] });
            expect(room.sendGuild(d)).toBe(true);
            const guild = JSON.stringify(socket.framesOf('guild')[0]);
            expect(byteLength(guild)).toBeLessThanOrEqual(WORLD_MAX_FRAME_BYTES);
            expect(parseWorldClientFrame(guild)).toEqual({ t: 'guild', d });
            await room.leave();
        });

        it('accepts another protocol version, so the server can refuse it by name', () => {
            expect(parseWorldClientFrame(JSON.stringify({ ...valid.hello, v: 2 }))).not.toBeNull();
        });
    });

    describe('server → client frames', () => {
        const valid = {
            welcome: {
                t: 'welcome',
                self: 'p-7',
                world: { id: 'zosma', name: 'Zosma', capacity: 50 },
                resume: 'r.tok',
            },
            refuse: { t: 'refuse', reason: 'full' },
            peers: {
                t: 'peers',
                room: 'hub',
                join: [{ id: 'p-2', d: { name: 'Brave Charizard #4821', x: 3, y: 4 } }],
                leave: ['p-3'],
            },
            leaveAll: { t: 'peers', room: null, join: [], leave: ['p-2', 'p-3'] },
            tick: { t: 'tick', s: { 'p-2': { x: 4 }, 'p-3': { dir: 'up', mv: 0 } } },
            msg: { t: 'msg', a: 'chat', d: QUICK_CHAT, from: 'p-2' },
            roster: {
                t: 'roster',
                full: 1,
                set: [
                    { id: 'p-2', alias: 'Brave Charizard #4821', room: 'hub', pt: '3fa' },
                    { id: 'p-3', alias: 'Calm Oddish #0007', room: null, away: 'tiny-woods', pt: '3fa' },
                    { id: 'p-4', alias: 'Shy Eevee #1200', room: null },
                ],
                drop: [],
            },
            rosterDelta: { t: 'roster', set: [], drop: ['p-4'] },
            bye: { t: 'bye', reason: 'moved' },
            card: { t: 'card', peer: 'p-2', token: 'header.claims.signature' },
            noCard: { t: 'card', peer: 'p-2', token: null },
        };

        for (const [name, frame] of Object.entries(valid)) {
            it(`round-trips ${name}`, () => {
                expect(WorldServerFrameSchema.parse(frame)).toEqual(frame);
                expect(parseWorldServerFrame(JSON.stringify(frame))).toEqual(frame);
            });
        }

        const crowd = Array.from({ length: WORLD_CAPACITY_MAX + 1 }, (_, i) => `p-${i}`);
        const malformed: Record<string, unknown> = {
            'welcome without resume': { ...valid.welcome, resume: undefined },
            'welcome over the capacity ceiling': {
                ...valid.welcome,
                world: { ...valid.welcome.world, capacity: WORLD_CAPACITY_MAX + 1 },
            },
            'peers into a dungeon': { ...valid.peers, room: 'dungeon' },
            'peers naming more than a world holds': { ...valid.peers, leave: crowd },
            'tick naming more than a world holds': {
                t: 'tick',
                s: Object.fromEntries(crowd.map(id => [id, { x: 1 }])),
            },
            'msg without a sender': { t: 'msg', a: 'chat', d: QUICK_CHAT },
            'roster dropping more than a world holds': { t: 'roster', set: [], drop: crowd },
            'card without a token (null says "no card")': { t: 'card', peer: 'p-2' },
            'card with an empty token': { t: 'card', peer: 'p-2', token: '' },
            'card with a token over WORLD_CARD_TOKEN_MAX_CHARS': {
                t: 'card',
                peer: 'p-2',
                token: 'x'.repeat(WORLD_CARD_TOKEN_MAX_CHARS + 1),
            },
            'card for something that is not a peer id': { t: 'card', peer: 'p 2!', token: 'h.c.s' },
            'a client frame': { t: 'room', key: 'hub' },
            'a frame type this build does not know': { t: 'brandNew', x: 1 },
        };

        for (const [name, frame] of Object.entries(malformed)) {
            it(`rejects ${name}`, () => {
                expect(WorldServerFrameSchema.safeParse(frame).success).toBe(false);
                expect(parseWorldServerFrame(JSON.stringify(frame))).toBeNull();
            });
        }

        // Audit LIB-32: what a NEWER relay may say. The schema still refuses
        // each, but the decoder keeps the frame and forgives the one value.
        const forgiven: Record<string, [frame: unknown, read: unknown]> = {
            'refuse for an unknown reason': [{ t: 'refuse', reason: 'nope' }, { t: 'refuse', reason: 'version' }],
            'bye for an unknown reason': [{ t: 'bye', reason: 'bored' }, { t: 'bye', reason: 'moved' }],
            'tick with a nested payload': [
                { t: 'tick', s: { 'p-2': { pos: { x: 1 } }, 'p-3': { x: 1 } } },
                { t: 'tick', s: { 'p-3': { x: 1 } } },
            ],
            'roster with a party tag that is not three hex digits': [
                { t: 'roster', set: [{ id: 'p-2', alias: 'Brave Charizard #4821', room: 'hub', pt: '3FA0' }], drop: [] },
                { t: 'roster', set: [], drop: ['p-2'] },
            ],
            'roster placing a peer in a room this build does not know': [
                { t: 'roster', set: [{ id: 'p-2', alias: 'Brave Charizard #4821', room: 'dungeon' }], drop: [] },
                { t: 'roster', set: [], drop: ['p-2'] },
            ],
            'roster without an alias': [
                { t: 'roster', set: [{ id: 'p-2', room: 'hub' }], drop: [] },
                { t: 'roster', set: [], drop: ['p-2'] },
            ],
        };

        for (const [name, [frame, read]] of Object.entries(forgiven)) {
            it(`forgives ${name}`, () => {
                expect(WorldServerFrameSchema.safeParse(frame).success).toBe(false);
                expect(parseWorldServerFrame(JSON.stringify(frame))).toEqual(read);
            });
        }

        it('reads a card answer with a key this build does not know, the key stripped (#4541)', () => {
            const frame = { t: 'card', peer: 'p-2', token: 'h.c.s', exp: 60 };
            expect(parseWorldServerFrame(JSON.stringify(frame))).toEqual({ t: 'card', peer: 'p-2', token: 'h.c.s' });
            // Its token is never forgiven into anything: a bad one costs the
            // frame, and the request it answers times out to "no card".
            expect(parseWorldServerFrame(JSON.stringify({ t: 'card', peer: 'p-2', token: 7 }))).toBeNull();
            expect(Object.keys(WorldCardServerFrameSchema.shape).sort()).toEqual(['peer', 't', 'token']);
        });
    });

    describe('frame names (#4541)', () => {
        /** A frame object, or a union of them (the café's client frames are one, inside the union). */
        interface FrameSchema { shape?: { t: { value: string } }; options?: readonly FrameSchema[] }
        const kinds = (schema: FrameSchema): string[] =>
            schema.shape ? [schema.shape.t.value] : [...new Set((schema.options ?? []).flatMap(kinds))];

        it('names every frame kind, both ways, the card and Friends chat frames among them', () => {
            const client = kinds(WorldClientFrameSchema as unknown as FrameSchema);
            const server = kinds(WorldServerFrameSchema as unknown as FrameSchema);
            expect(client).toEqual(['hello', 'room', 'state', 'msg', 'report', 'cafe', 'card', 'friends', 'dm', 'guild']);
            expect(client).toContain('card');
            expect(server).toEqual(expect.arrayContaining(['card', 'dm', 'dmRe', 'friendsOnline', 'guild', 'guildRe', 'guildAround']));
            // A frame's `t` is JSON on the relay's socket, so Trystero's
            // 12-byte action id cap is not its limit; short is still the habit.
            for (const t of [...client, ...server]) expect(byteLength(t), t).toBeLessThanOrEqual(16);
        });
    });

    describe('parties in the world (§6, §7a, #1114)', () => {
        it('projects presence onto town keys, never the party-only ones', () => {
            const keys: readonly string[] = WORLD_PRESENCE_KEYS;
            for (const partyOnly of [
                'floor',
                'hp',
                'maxHp',
                'st',
                'stg',
                'atk',
                'def',
                'spa',
                'spd',
                'rc',
                'homeOwner',
                'homeRoom',
                'wid',
                'wld',
                'mvs',
                'dsv',
                'ssv',
                'hsv',
                'scv',
                'pov',
                'lnv',
                'md',
                'mn',
                'ml',
            ]) {
                expect(keys, partyOnly).not.toContain(partyOnly);
            }
            expect(keys).toContain('pt');
            expect(keys.length).toBeLessThanOrEqual(WORLD_PAYLOAD_LIMITS.maxKeys);
        });

        it('carries the doc 73 pose: float x/y, hd and z beside dir, at protocol 2', () => {
            const keys: readonly string[] = WORLD_PRESENCE_KEYS;
            for (const key of ['x', 'y', 'z', 'hd', 'dir', 'mv']) expect(keys, key).toContain(key);
            // The owner's bump (doc 73 §4): a version-1 tab is refused, never half-drawn.
            expect(WORLD_PROTOCOL_VERSION).toBe(2);
            // The relay bounds `d` and nothing in it: a pose of floats is a valid state frame.
            const pose = { x: 412.25, y: 96.75, z: 12.5, hd: 225, dir: 'up-right', mv: 1 };
            expect(parseWorldClientFrame(JSON.stringify({ t: 'state', a: 'presence', d: pose }))).toEqual({
                t: 'state',
                a: 'presence',
                d: pose,
            });
        });

        it('takes the look string the client builds, with a nudge on every slot and facing (parent #7316)', () => {
            const longest = ACCESSORY_SLOTS.map(
                slot => ACCESSORIES.filter(def => def.slot === slot).sort((a, b) => b.id.length - a.id.length)[0].id,
            );
            const corner = {
                x: ACCESSORY_FIT_RULES.x.min,
                y: ACCESSORY_FIT_RULES.y.min,
                rotation: ACCESSORY_FIT_RULES.rotation.min,
                layer: 'behind' as const,
            };
            const facings = Object.fromEntries(ACCESSORY_FIT_FACINGS.map(facing => [facing, corner]));
            const fit = Object.fromEntries(ACCESSORY_FIT_SLOTS.map(slot => [slot, corner]));
            const packed = Object.fromEntries(ACCESSORY_FIT_SLOTS.map(slot => [slot, { ...corner, facings }]));
            const far = { ...corner, x: ACCESSORY_FIT_REACH.x.max, y: ACCESSORY_FIT_REACH.y.max, rotation: ACCESSORY_FIT_RULES.rotation.max };
            const farFacings = Object.fromEntries(ACCESSORY_FIT_FACINGS.map(facing => [facing, far]));
            const wide = Object.fromEntries(ACCESSORY_FIT_SLOTS.map(slot => [slot, { ...far, facings: farFacings }]));
            for (const [nudges, tokens] of [[fit, ACCESSORY_SLOTS.length], [packed, ACCESSORY_SLOTS.length], [wide, ACCESSORY_FIT_MAX_TOKENS]] as const) {
                const look = formatAccessoryLook(longest, nudges);
                expect(look.split(',')).toHaveLength(ACCESSORY_SLOTS.length + tokens);
                expect(isWorldPresenceValue('accessories', look), look).toBe(true);
            }
            expect(isWorldPresenceValue('accessories', formatAccessoryLook(longest, {}))).toBe(true);
            expect(isWorldPresenceValue('accessories', formatAccessoryLook([], fit))).toBe(true);
            for (const def of ACCESSORIES) {
                const one = formatAccessoryLook([def.id], { [def.slot]: { x: 1, y: -1, rotation: 5, layer: 'front' } });
                expect(isWorldPresenceValue('accessories', one), one).toBe(true);
            }
        });

        it('carries the body\'s look (lk) on exactly the values parsePresence reads', () => {
            expect(WORLD_PRESENCE_KEYS as readonly string[]).toContain('lk');
            const town = { name: 'Team', species: 'Eevee', badge: '', floor: 0, hp: 0, maxHp: 0, x: 0, y: 0 };
            for (let lk = 0; lk <= ALTCOLOR_LOOK_MAX; lk++) {
                expect(isWorldPresenceValue('lk', lk), String(lk)).toBe(true);
                expect(parsePresence({ ...town, lk })?.lk, String(lk)).toBe(lk);
            }
            for (const lk of [-1, ALTCOLOR_LOOK_MAX + 1, 1.5, Number.NaN, '1', null]) {
                expect(isWorldPresenceValue('lk', lk), String(lk)).toBe(false);
                expect(parsePresence({ ...town, lk }), String(lk)).toBeNull();
            }
        });

        it("reads the town form of a held item (tf) without ever dropping the record, and keeps tm to the Megas (doc 109)", () => {
            const town = { name: 'Team', species: 'Dialga', badge: '', floor: 0, hp: 0, maxHp: 0, x: 0, y: 0 };
            for (const tf of ['', ...TOWN_FORMES]) expect(parsePresence({ ...town, tf })?.tf).toBe(tf);
            expect(parsePresence({ ...town, tf: 'Eternamax' })?.tf).toBe('');
            // Crowned Zacian and Zamazenta share a word (doc 109 §12); the last four are fusions (doc 113).
            expect(TOWN_FORMES).toEqual([
                'Primal', 'Origin', 'Wellspring', 'Hearthflame', 'Cornerstone', 'Crowned', 'Black', 'White', 'Dusk-Mane', 'Dawn-Wings',
            ]);
            for (const suffix of TOWN_FORMES) expect(isWorldPresenceValue('tm', suffix)).toBe(false);
        });

        // Skipped until the pinned contract carries the key (doc 109 §8, `forms-in-town`).
        it.skipIf(!(WORLD_PRESENCE_KEYS as readonly string[]).includes('tf'))('carries tf to Zosma on every value a leader sends', () => {
            for (const tf of ['', ...TOWN_FORMES]) expect(isWorldPresenceValue('tf', tf), tf).toBe(true);
            expect(isWorldPresenceValue('tf', 'join my discord')).toBe(false);
        });

        // Skipped until the pinned contract carries `gd` (pmd-shared, then the relay, before Zosma strangers see it).
        it.skipIf(!(WORLD_PRESENCE_KEYS as readonly string[]).includes('gd'))('carries the gender (gd) on exactly the values parsePresence reads', () => {
            const town = { name: 'Team', species: 'Eevee', badge: '', floor: 0, hp: 0, maxHp: 0, x: 0, y: 0 };
            for (const gd of [0, 1, 2]) {
                expect(isWorldPresenceValue('gd', gd), String(gd)).toBe(true);
                expect(parsePresence({ ...town, gd })?.gd, String(gd)).toBe(gd);
            }
            for (const gd of [-1, 3, 1.5, Number.NaN, '1', null]) {
                expect(isWorldPresenceValue('gd', gd), String(gd)).toBe(false);
                expect(parsePresence({ ...town, gd }), String(gd)).toBeNull();
            }
        });

        // Skipped until the pinned contract carries the lake's keys (doc 108 §5).
        it.skipIf(!(WORLD_PRESENCE_KEYS as readonly string[]).includes('fl'))('carries the lake (fl, fc, fcs) on exactly the values parsePresence reads', () => {
            const town = { name: 'Team', species: 'Eevee', badge: '', floor: 0, hp: 0, maxHp: 0, x: 0, y: 0 };
            const read = (key: string, value: unknown) => (parsePresence({ ...town, [key]: value }) as Record<string, unknown> | null)?.[key];
            const taken: [string, unknown[]][] = [
                ['fl', [0, 1, 2, 3, 4, 5, 6]],
                ['fcs', [0, 1]],
                ['fc', ['', 'Magikarp', 'Feebas']],
            ];
            for (const [key, values] of taken) {
                for (const value of values) {
                    expect(isWorldPresenceValue(key, value), `${key}=${String(value)}`).toBe(true);
                    expect(read(key, value), `${key}=${String(value)}`).toBe(value);
                }
            }
            const refused: [string, unknown[]][] = [
                ['fl', [-1, 7, 1.5, Number.NaN, '1', null]],
                ['fcs', [-1, 2, 0.5, '1', null]],
                ['fc', [7, null, 'x'.repeat(65)]],
            ];
            for (const [key, values] of refused) {
                for (const value of values) {
                    expect(isWorldPresenceValue(key, value), `${key}=${String(value)}`).toBe(false);
                    expect(parsePresence({ ...town, [key]: value }), `${key}=${String(value)}`).toBeNull();
                }
            }
        });

        it('accepts every dungeon id as an away marker', () => {
            expect(DUNGEON_REGISTRY.length).toBeGreaterThan(0);
            for (const dungeon of DUNGEON_REGISTRY) expect(dungeon.id).toMatch(WORLD_AWAY_RE);
        });

        it('accepts the party tag every member computes from the code (§7a.3)', () => {
            const tagFor = (code: string) =>
                ((hashString(`pmd-party-tag:${code}`) >>> 0) & 0xfff).toString(16).padStart(3, '0');
            for (const code of ['ABCDEF', 'ZZZZZZ', '234567', 'QWERTY']) {
                expect(tagFor(code)).toMatch(WORLD_PARTY_TAG_RE);
            }
            expect('3FA').not.toMatch(WORLD_PARTY_TAG_RE);
            expect('3fa0').not.toMatch(WORLD_PARTY_TAG_RE);
        });
    });

    describe('chat kinds (§10.4; B, phase 2b, owner 2026-10-21)', () => {
        it('the relay carries Quick Chat and emotes, and nothing the client would not send', () => {
            // The relay's default went q,e → q,e,t with world talk (pmd-world,
            // `WORLD_CHAT_KINDS`); either one is a world this client handles,
            // because the client's own flag is the other half of the gate.
            const kinds: readonly string[] = WORLD_CHAT_KINDS_DEFAULT;
            expect(kinds).toEqual(expect.arrayContaining(['q', 'e']));
            expect(worldChatKinds()).toEqual(expect.arrayContaining([...kinds]));
        });

        it('names exactly the kinds the client’s chat protocol has', () => {
            // Type-level half: a world kind the client does not know fails to compile.
            const kinds: readonly ChatKind[] = WorldChatKindSchema.options;
            expect([...kinds].sort()).toEqual(['e', 'q', 't']);
        });
    });
    describe('the café (#4189, doc 75 §2.8)', () => {
        function cafeFlag(on: boolean): void {
            const flags = BALANCE as { worldCafe: boolean };
            const before = flags.worldCafe;
            flags.worldCafe = on;
            onTestFinished(() => void (flags.worldCafe = before));
        }

        /**
         * `ZosmaCafeService` over a stand-in party session: every café request
         * the client can build, recorded as the world room would be handed it.
         */
        function cafeClient() {
            const sent: WorldCafeClientFrame[] = [];
            const state = signal<WorldCafeServerFrame | null>(null);
            const self = signal<string | null>('w-me');
            const party = {
                worldCafe: state.asReadonly(),
                worldSelfId: self.asReadonly(),
                onWorldCafe: undefined as ((cafe: WorldCafeServerFrame | null) => void) | undefined,
                sendWorldCafe: (frame: WorldCafeClientFrame) => {
                    sent.push(frame);
                    return true;
                },
            };
            TestBed.configureTestingModule({ providers: [{ provide: PartySessionService, useValue: party }] });
            const cafe = TestBed.inject(ZosmaCafeService);
            const set = (next: WorldCafeServerFrame) => {
                state.set(next);
                party.onWorldCafe?.(next);
            };
            return { cafe, sent, set };
        }

        afterEach(() => TestBed.resetTestingModule());

        it('builds every op the contract names, and each one parses as the relay reads it', () => {
            cafeFlag(true);
            const { cafe, sent, set } = cafeClient();
            const menu = ['steak', 'hotcakes', 'apple_slices'];
            // A visitor, offered the café, with an order placed.
            set(
                fakeCafeState({
                    status: 'offering',
                    chef: { peer: 'w-bea', since: 1 },
                    crew: ['w-bea'],
                    waitlist: ['w-me'],
                    offer: { peer: 'w-me', until: 9 },
                    settings: { name: 'Bea', menu, theme: 'check', open: 1 },
                    orders: [{ id: 'o1', from: 'w-me', dish: 'steak', st: 'placed' }],
                }),
            );
            expect(cafe.withdraw()).toBe(true);
            expect(cafe.acceptOffer()).toBe(true);
            expect(cafe.declineOffer()).toBe(true);
            expect(cafe.requestCrew()).toBe(true);
            expect(cafe.cancelOrder('o1')).toBe(true);
            expect(cafe.reportName()).toBe(true);
            // A visitor of a held café, free to volunteer and order.
            set(fakeCafeState({ status: 'held', chef: { peer: 'w-bea', since: 1 }, crew: ['w-bea'], settings: { name: 'Bea', menu, theme: 'check', open: 1 } }));
            expect(cafe.volunteer()).toBe(true);
            expect(cafe.order('apple_slices')).toBe(true);
            // A cook.
            set(fakeCafeState({ status: 'held', chef: { peer: 'w-bea', since: 1 }, crew: ['w-bea', 'w-me'] }));
            expect(cafe.leaveCrew()).toBe(true);
            // The head chef, with an order cooking and a cook to remove.
            set(
                fakeCafeState({
                    status: 'held',
                    chef: { peer: 'w-me', since: 1 },
                    crew: ['w-me', 'w-cook'],
                    orders: [{ id: 'o2', from: 'w-amy', dish: 'steak', st: 'cooking' }],
                }),
            );
            expect(cafe.stillCooking()).toBe(true);
            // The widest name the wire carries: 24 UTF-16 units, three UTF-8 bytes each.
            expect(cafe.setSettings({ name: '€'.repeat(CAFE_LIMITS.nameMaxChars), menu, theme: 'navy', open: 1 })).toBe(true);
            expect(cafe.acceptCrew('w-amy')).toBe(true);
            expect(cafe.removeCrew('w-cook')).toBe(true);
            expect(cafe.markOrder('o2', 'ready')).toBe(true);

            const ops = WorldCafeClientFrameSchema.options.map(option => option.shape.op.value);
            expect(new Set(sent.map(frame => frame.op))).toEqual(new Set(ops));
            const crewActions = sent.flatMap(frame => (frame.op === 'crew' ? [frame.action] : []));
            expect(crewActions.sort()).toEqual(['accept', 'leave', 'remove', 'request']);
            for (const frame of sent) {
                const text = JSON.stringify(frame);
                expect(byteLength(text)).toBeLessThanOrEqual(WORLD_MAX_FRAME_BYTES);
                expect(parseWorldClientFrame(text)).toEqual(frame);
            }
        });

        it('sends what it builds through WorldRoom unchanged, in the café room only', async () => {
            cafeFlag(true);
            const socket = new FakeWorldSocket();
            const room = new WorldRoom({
                url: 'wss://world.test',
                getTicket: () => Promise.resolve('ticket'),
                build: 'test',
                createSocket: () => socket,
            });
            await vi.waitFor(() => expect(socket.onopen).not.toBeNull());
            room.setRoom(CAFE_ROOM);
            socket.open();
            socket.frame({ t: 'welcome', self: 'me', world: { id: 'zosma', name: 'Zosma', capacity: 50 }, resume: 'r.tok' });
            const frame: WorldCafeClientFrame = { t: 'cafe', op: 'orderState', order: 'o-1', st: 'served' };
            expect(room.sendCafe(frame)).toBe(true);
            expect(socket.framesOf('cafe')).toEqual([frame]);
            expect(parseWorldClientFrame(JSON.stringify(socket.framesOf('cafe')[0]))).toEqual(frame);
            await room.leave();
        });

        it('fits the client’s café numbers inside the contract’s', () => {
            // The crew is a service's chefs; the name is the R18 sign's.
            expect(CAFE_LIMITS.crewMax).toBe(BALANCE.restaurant.maxChefs);
            expect(CAFE_LIMITS.nameMaxChars).toBe(BALANCE.restaurant.run.signMaxChars);
            // A service's menu fits the café's (§5.1: the client never sends more than a service's).
            expect(BALANCE.restaurantLobby.menuMax).toBeLessThanOrEqual(CAFE_LIMITS.menuMax);
            expect(CAFE_LIMITS.ordersPerVisitor).toBe(1);
            expect(CAFE_TIMING_MS.activityMinInterval).toBeLessThan(CAFE_TIMING_MS.idle);
            // The café is a public room the client already walks into.
            expect(WORLD_PUBLIC_ROOMS).toContain(CAFE_ROOM);
            expect(PRESENCE_LOCATIONS).toContain(CAFE_ROOM);
        });

        it('names every dish the kitchen cooks in a form the café’s menu carries', () => {
            for (const dish of RECIPES) expect(dish.id, dish.id).toMatch(CAFE_DISH_RE);
        });

        it('fits the widest café state the relay can send in one frame the client parses', () => {
            const peer = (n: number) => `p${String(n).padStart(31, '0')}`;
            const time = 9_999_999_999_999;
            const dish = (n: number) => `d${String(n).padStart(31, '0')}`;
            const widest: WorldCafeServerFrame = {
                t: 'cafe',
                full: 1,
                status: 'offering',
                chef: { peer: peer(0), since: time, tenureEndsAt: time, lastOrdersAt: time },
                claimUntil: time,
                offer: { peer: peer(1), until: time },
                waitlist: Array.from({ length: CAFE_LIMITS.waitlistMax }, (_, i) => peer(100 + i)),
                settings: {
                    name: '€'.repeat(CAFE_LIMITS.nameMaxChars),
                    menu: Array.from({ length: CAFE_LIMITS.menuMax }, (_, i) => dish(i)),
                    theme: 't'.repeat(32),
                    open: 1,
                },
                crew: Array.from({ length: CAFE_LIMITS.crewMax }, (_, i) => peer(200 + i)),
                orders: Array.from({ length: CAFE_LIMITS.ordersMax }, (_, i) => ({
                    id: `o${String(i).padStart(15, '0')}`,
                    from: peer(300 + i),
                    dish: dish(i),
                    st: 'cooking' as const,
                })),
                prompt: { until: time },
                code: 'c'.repeat(64),
            };
            const text = JSON.stringify(widest);
            expect(byteLength(text)).toBeLessThanOrEqual(WORLD_MAX_FRAME_BYTES);
            expect(parseWorldServerFrame(text)).toEqual(widest);
        });
    });
});
