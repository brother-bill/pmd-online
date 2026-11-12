import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import type { joinRoom } from 'trystero';
import {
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
    WORLD_CHAT_TEXT_MAX_CHARS,
    WorldChatKindSchema,
    WorldClientFrameSchema,
    WorldReportFrameSchema,
    WorldServerFrameSchema,
    hashString,
    parseWorldClientFrame,
    parseWorldServerFrame,
} from '@singularity/pmd-contracts';
import {
    JOIN_ROOM,
    PartySessionService,
    WORLD_ROOM,
} from '../../../core/services/party/party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import { DUNGEON_REGISTRY } from '../../config/dungeon-registry';
import { PRESENCE_LOCATIONS } from '../../config/scene-registry';
import type { ChatKind } from '../chat/chat-protocol';
import { worldChatKinds } from '../chat/chat-protocol';
import { BALANCE } from '../../config/balance.config';
import { FakeWorldSocket } from '../../../../testing/fake-world-socket';
import { WorldRoom } from './world-room';
import { RHYTHM_ACTIONS } from './rhythm-protocol';

/**
 * Pins `libs/pmd-contracts/src/world.ts` — the Zosma wire (doc 50 §13) —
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

describe('world contract (doc 50 §13, shared with apps/pmd-world)', () => {
    describe('rooms', () => {
        it('are all presence locations the client can broadcast', () => {
            for (const room of WORLD_PUBLIC_ROOMS) expect(PRESENCE_LOCATIONS).toContain(room);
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
            expect(Object.keys(shape).sort()).toEqual(['line', 'peer', 't']);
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
                'mvs',
                'dsv',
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
});
