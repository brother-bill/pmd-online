import { describe, expect, it } from 'vitest';
import { ChatLog } from './chat-log';
import { hashTeamName } from './chat-protocol';
import type { ChatPayload } from './chat-protocol';

const PEER_A = 'aaa-peer';
const PEER_B = 'bbb-peer';
const SENDER_A = { name: 'Team Aurora', badge: '🥉', rankTier: 2 };
// No tier: a teammate on a build that predates the field, whose rank the
// log still carries as the glyph alone (see `ChatSenderInfo`).
const SENDER_B = { name: 'Team Bramble', badge: '⚪', rankTier: 0 };

const makeLog = () => new ChatLog(id => `[${id}]`, 10);

const quick = (phraseId: string, ts: number, seq: number): ChatPayload => ({
    k: 'q',
    p: phraseId,
    t: '',
    ts,
    seq,
});

const talk = (text: string, ts: number, seq: number): ChatPayload => ({
    k: 't',
    p: '',
    t: text,
    ts,
    seq,
});

describe('chat session log (doc 23) — two-peer in-memory sim', () => {
    it('two observers receiving the same messages in different orders agree', () => {
        // The floor-sim pattern: same event set, independent replays, one answer
        const wire: [string, typeof SENDER_A, ChatPayload][] = [
            [PEER_A, SENDER_A, quick('social.hello', 100, 0)],
            [PEER_B, SENDER_B, quick('context.wait', 100, 0)], // same ts — peerId breaks the tie
            [PEER_A, SENDER_A, quick('context.follow-me', 250, 1)],
            [PEER_B, SENDER_B, quick('social.thanks', 180, 1)],
        ];

        const observerOne = makeLog();
        for (const [peer, sender, payload] of wire) {
            observerOne.addRemote(payload, peer, sender);
        }

        const observerTwo = makeLog();
        for (const [peer, sender, payload] of [...wire].reverse()) {
            observerTwo.addRemote(payload, peer, sender);
        }

        const shape = (log: ChatLog) =>
            log.list().map(e => `${e.peerId}:${e.ts}:${e.seq}:${e.text}`);
        expect(shape(observerOne)).toEqual(shape(observerTwo));
        expect(shape(observerOne)).toEqual([
            `${PEER_A}:100:0:[social.hello]`,
            `${PEER_B}:100:0:[context.wait]`,
            `${PEER_B}:180:1:[social.thanks]`,
            `${PEER_A}:250:1:[context.follow-me]`,
        ]);
    });

    it('drops duplicate (peer, seq) deliveries', () => {
        const log = makeLog();
        expect(log.addRemote(quick('social.hello', 100, 0), PEER_A, SENDER_A)).not.toBeNull();
        expect(log.addRemote(quick('social.hello', 100, 0), PEER_A, SENDER_A)).toBeNull();
        expect(log.list()).toHaveLength(1);
    });

    it('drops unknown phrase ids (modified client)', () => {
        const log = makeLog();
        expect(log.addRemote(quick('social.own-the-libs', 1, 0), PEER_A, SENDER_A)).toBeNull();
    });

    it('renders Team Talk by default — the switch is ON until turned off', () => {
        // Regression (2026-09-12 playtest): this defaulted OFF, so a fresh
        // profile dropped every teammate's free text on receive and showed
        // no input to send any. Doc 23 §7: on whenever you are in a party.
        const log = makeLog();
        expect(log.teamTalkEnabled).toBe(true);
        expect(log.addRemote(talk('hi!', 1, 0), PEER_A, SENDER_A)).not.toBeNull();
    });

    it('drops Team Talk once the LOCAL player switches it off (both-sides rule)', () => {
        const log = makeLog();
        log.teamTalkEnabled = false;
        expect(log.addRemote(talk('hi!', 1, 0), PEER_A, SENDER_A)).toBeNull();
        log.teamTalkEnabled = true;
        expect(log.addRemote(talk('hi!', 1, 1), PEER_A, SENDER_A)).not.toBeNull();
    });

    it('filters Team Talk on receive — a modified sender cannot bypass it', () => {
        const log = makeLog();
        log.teamTalkEnabled = true;
        const entry = log.addRemote(talk('eat shit', 1, 0), PEER_A, SENDER_A);
        expect(entry?.text).toBe('eat ♪♪♪');
    });

    it('filters Team Talk on send too', () => {
        const log = makeLog();
        const entry = log.addLocal('t', { text: 'oh shit' }, SENDER_A, 1, 0);
        expect(entry?.text).toBe('oh ♪♪♪');
    });

    it('mute drops a peer Team Talk and strips Quick Chat to the glyph', () => {
        const log = makeLog();
        log.teamTalkEnabled = true;
        log.setMutes([hashTeamName(SENDER_A.name)]);
        expect(log.addRemote(talk('hello', 1, 0), PEER_A, SENDER_A)).toBeNull();
        const quickEntry = log.addRemote(quick('social.hello', 2, 1), PEER_A, SENDER_A);
        expect(quickEntry?.text).toBe('');
        expect(quickEntry?.glyph).toBe('💬');
        // The other, unmuted peer still comes through whole
        const other = log.addRemote(quick('social.hello', 3, 0), PEER_B, SENDER_B);
        expect(other?.text).toBe('[social.hello]');
    });

    it('caps the log and keeps the newest lines', () => {
        const log = makeLog(); // cap 10
        for (let i = 0; i < 15; i++) {
            log.addRemote(quick('social.hello', 100 + i, i), PEER_A, SENDER_A);
        }
        expect(log.list()).toHaveLength(10);
        expect(log.list()[0].ts).toBe(105);
        expect(log.list()[9].ts).toBe(114);
    });

    it('clear() wipes the session log (no history across parties)', () => {
        const log = makeLog();
        log.addRemote(quick('social.hello', 1, 0), PEER_A, SENDER_A);
        log.clear();
        expect(log.list()).toHaveLength(0);
    });
});

/**
 * An emote is not a log line (owner 2026-12-03). The log still does the
 * checks it does for every line (a known id, the mute, the duplicate), and
 * hands the entry back for the scene to perform and announce.
 */
describe('chat session log — emotes are checked, never logged', () => {
    const emote = (id: string, ts: number, seq: number): ChatPayload => ({ k: 'e', p: id, t: '', ts, seq });
    const SELF = { name: 'Team Me', badge: '⚪', rankTier: 1 };

    it('hands back our own emote, named, without logging it', () => {
        const log = makeLog();
        const entry = log.addLocal('e', { phraseId: 'anim.nap' }, SELF, 1, 0);
        expect(entry).toMatchObject({ kind: 'e', phraseId: 'anim.nap', text: 'story.emote.anim.nap', glyph: '😴' });
        expect(log.list()).toEqual([]);
    });

    it("hands back a peer's emote once, however many rooms carried it", () => {
        const log = makeLog();
        expect(log.addRemote(emote('portrait.happy', 1, 3), PEER_A, SENDER_A)).toMatchObject({ name: 'Team Aurora' });
        expect(log.addRemote(emote('portrait.happy', 1, 3), PEER_A, SENDER_A), 'the second copy').toBeNull();
        expect(log.list()).toEqual([]);
    });

    it('drops an unknown emote and a muted sender\'s emote outright', () => {
        const log = makeLog();
        expect(log.addRemote(emote('anim.moonwalk', 1, 0), PEER_A, SENDER_A)).toBeNull();
        log.setMutes([hashTeamName(SENDER_B.name)]);
        expect(log.addRemote(emote('emoji.heart', 1, 0), PEER_B, SENDER_B)).toBeNull();
    });

    it('leaves the lines around it in their places', () => {
        const log = makeLog();
        log.addRemote(quick('social.hello', 1, 0), PEER_A, SENDER_A);
        log.addRemote(emote('emoji.heart', 2, 1), PEER_A, SENDER_A);
        log.addRemote(talk('hi', 3, 2), PEER_A, SENDER_A);
        expect(log.list().map(line => line.kind)).toEqual(['q', 't']);
    });
});

describe('chat session log — direct messages (doc 84 §4)', () => {
    const SELF = { name: 'Team Me', badge: '⚪', rankTier: 1 };
    const to = (log: ReturnType<typeof makeLog>, friend: number, ts: number) => {
        const entry = log.addLocal('t', { text: `line ${ts}` }, SELF, ts, ts)!;
        entry.direct = { friend, name: `Friend ${friend}`, undelivered: false, kept: false };
        return entry;
    };

    it('marks the latest line to that friend, and no other, as not delivered', () => {
        const log = makeLog();
        const first = to(log, 42, 1);
        const latest = to(log, 42, 2);
        const other = to(log, 43, 3);
        expect(log.markUndelivered(42)).toBe(true);
        expect([first, latest, other].map(entry => entry.direct?.undelivered)).toEqual([false, true, false]);
        expect(log.markUndelivered(42), 'answered already').toBe(false);
        expect(log.markUndelivered(99)).toBe(false);
    });

    it('a clear can keep some lines, and forgets having seen the rest', () => {
        const log = makeLog();
        const kept = to(log, 42, 1);
        log.addRemote(quick('social.hello', 2, 0), PEER_A, SENDER_A);
        log.clear(entry => entry.direct !== undefined);
        expect(log.list()).toEqual([kept]);
        expect(log.addRemote(quick('social.hello', 2, 0), PEER_A, SENDER_A), 'replayed on the way back in').not.toBeNull();
    });
});
