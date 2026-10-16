import { toBase64 } from '@singularity/pmd-contracts';
import type { SparSeal } from '../../../shared/lib/multiplayer/dojo-seal';
import { decodeSparLobby, encodeSparLobby, SparLobbyLinks } from './spar-lobby-link';
import type { SparLinkStamp, SparLobbyAction, SparLobbyMessage, SparLobbyTransport } from './spar-lobby-link';

/**
 * Doc 62 §10.2 on the lobby link: `seats.n`, the `seal` and `refuse` kinds,
 * the strict start fields, and the rule that a seal carries its attestation
 * bytes until a seal that carried them is ACKED on the current epoch.
 */

const NONCE = toBase64(new Uint8Array(16).fill(3));
const OTHER_NONCE = toBase64(new Uint8Array(16).fill(4));
const SIG = toBase64(new Uint8Array(64).fill(5));
const REF_A = 'a'.repeat(64);
const REF_B = 'b'.repeat(64);

const seal = (attRef = REF_A, pokemonId = 'row-a'): SparSeal => ({
    n: NONCE,
    attRef,
    att: { payload: toBase64(new TextEncoder().encode(`roster ${attRef.slice(0, 1)}`)), sig: SIG },
    decl: {
        pokemonId,
        species: 'pikachu',
        dexNo: 25,
        shiny: false,
        mirror: {
            level: 12, xp: 340, moves: ['thunder-shock'], iq: 5, heldItem: null,
            statBoosts: { atk: 0, def: 0, spAtk: 0, spDef: 0, speed: 0, maxHp: 0 },
        },
    },
    proof: SIG,
});

/** Through the encoder, JSON (what Trystero does to it), and back. */
function wire(message: SparLobbyMessage, stamp: SparLinkStamp | null = { ep: 1, seq: 1 }) {
    const { action, payload } = encodeSparLobby(message, stamp);
    return { action, payload: JSON.parse(JSON.stringify(payload)) as Record<string, unknown> };
}

/**
 * `decodeSparLobby` as it shipped before doc 62 §10 (pmd-online 4793a72f2),
 * frozen here as the LEGACY reader: what an older build makes of our frames.
 */
function legacyDecode(action: SparLobbyAction, payload: Record<string, unknown>): unknown {
    if (action === 'sparRdy') return { k: 'rdy', ready: payload['ready'] === 1 };
    if (action === 'dojoStart') {
        const { ep: _ep, seq: _seq, ...start } = payload;
        return { k: 'start', start };
    }
    switch (payload['k']) {
        case 'seats': {
            const raw = payload['seats'];
            if (!Array.isArray(raw) || raw.length > 16) return null;
            return { k: 'seats', seats: [...new Set(raw as string[])] };
        }
        case 'abort': {
            const seed = payload['seed'];
            if (typeof seed !== 'number' || !Number.isFinite(seed)) return null;
            return { k: 'abort', seed };
        }
        default:
            return null;
    }
}

/** What an older build's `receiveStart` keeps of a start: the four fields it knows. */
const legacyReceiveStart = (start: Record<string, unknown>) => ({
    seed: start['seed'],
    ruleset: start['ruleset'],
    seats: start['seats'],
    ...(start['bettingPoolId'] !== undefined && { bettingPoolId: start['bettingPoolId'] }),
});

describe('spar lobby wire — §10.2 kinds', () => {
    it('round-trips seats with n, both seal forms, and refuse', () => {
        const messages: SparLobbyMessage[] = [
            { k: 'seats', seats: ['a', 'b'], n: NONCE },
            { k: 'seats', seats: ['a'] },
            { k: 'seal', seal: seal() },
            { k: 'seal', seal: null },
            { k: 'refuse', seed: 42, reason: 'stale' },
            { k: 'refuse', seed: 42, reason: 'unattested' },
        ];
        for (const message of messages) {
            const { action, payload } = wire(message);
            expect(action).toBe('sparLobby');
            expect(decodeSparLobby(action, payload)).toEqual({ message, stamp: { ep: 1, seq: 1 } });
        }
    });

    it('round-trips an abort with and without its cause; an older build reads the seed alone', () => {
        for (const message of [{ k: 'abort', seed: 7 }, { k: 'abort', seed: 7, why: 'refused' }] as const) {
            const { action, payload } = wire(message);
            expect(decodeSparLobby(action, payload)?.message).toEqual(message);
            expect(legacyDecode(action, payload)).toEqual({ k: 'abort', seed: 7 });
        }
        // An unknown cause is no cause: the plain line, never a dropped abort.
        expect(decodeSparLobby('sparLobby', { k: 'abort', seed: 7, why: 'other' })?.message).toEqual({
            k: 'abort',
            seed: 7,
        });
    });

    it('round-trips a start with n and seals, and leaves a legacy start exactly as it was', () => {
        const start = { seed: 9, ruleset: {} as never, seats: ['a', 'b'], n: NONCE, seals: { a: REF_A, b: REF_B } };
        const { action, payload } = wire({ k: 'start', start });
        expect(action).toBe('dojoStart');
        expect(decodeSparLobby(action, payload)?.message).toEqual({ k: 'start', start });
        const legacy = { seed: 12, ruleset: {}, seats: ['a', 'b'] };
        expect(decodeSparLobby('dojoStart', legacy)).toEqual({ message: { k: 'start', start: legacy }, stamp: null });
    });

    it('a malformed n drops the whole message, on seats and on a start', () => {
        for (const n of [OTHER_NONCE.slice(0, 22), 'x'.repeat(24), 16, null]) {
            expect(decodeSparLobby('sparLobby', { k: 'seats', seats: ['a'], n })).toBeNull();
            expect(decodeSparLobby('dojoStart', { seed: 1, ruleset: {}, seats: ['a'], n })).toBeNull();
        }
    });

    it('malformed seals drop the start', () => {
        const base = { seed: 1, ruleset: {}, seats: ['a'], n: NONCE };
        expect(decodeSparLobby('dojoStart', { ...base, seals: { a: 'nope' } })).toBeNull();
        expect(decodeSparLobby('dojoStart', { ...base, seals: [REF_A] })).toBeNull();
        const crowd = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`p${i}`, REF_A]));
        expect(decodeSparLobby('dojoStart', { ...base, seals: crowd })).toBeNull();
    });

    it('a malformed seal or refuse is null; a seal message must say seal', () => {
        expect(decodeSparLobby('sparLobby', { k: 'seal' })).toBeNull();
        expect(decodeSparLobby('sparLobby', { k: 'seal', seal: { ...seal(), attRef: 'short' } })).toBeNull();
        expect(decodeSparLobby('sparLobby', { k: 'refuse', seed: 1, reason: 'nope' })).toBeNull();
        expect(decodeSparLobby('sparLobby', { k: 'nonce', n: NONCE })).toBeNull();
    });

    it('a legacy decoder ignores n and the new start fields', () => {
        const seats = wire({ k: 'seats', seats: ['a', 'b'], n: NONCE });
        expect(legacyDecode(seats.action, seats.payload)).toEqual({ k: 'seats', seats: ['a', 'b'] });

        const start = wire({
            k: 'start',
            start: { seed: 9, ruleset: { mode: 'duel' } as never, seats: ['a', 'b'], n: NONCE, seals: { a: REF_A } },
        });
        const decoded = legacyDecode(start.action, start.payload) as { start: Record<string, unknown> };
        expect(legacyReceiveStart(decoded.start)).toEqual({ seed: 9, ruleset: { mode: 'duel' }, seats: ['a', 'b'] });

        // …and the two new kinds are ones it cannot read, which is why they go to dsv peers only.
        for (const message of [{ k: 'seal', seal: seal() }, { k: 'refuse', seed: 1, reason: 'stale' }] as const) {
            const frame = wire(message);
            expect(legacyDecode(frame.action, frame.payload)).toBeNull();
        }
    });
});

describe('spar lobby link — carrying att until acked (§10.2c)', () => {
    function harness(timing = { intervalMs: 10, maxTries: 2 }) {
        const sent: { to: string; message: SparLobbyMessage; stamp: SparLinkStamp | null }[] = [];
        const transport: SparLobbyTransport = {
            send: (to, message, stamp) => sent.push({ to, message, stamp }),
            ack: () => undefined,
        };
        const links = new SparLobbyLinks(transport, timing);
        const carried = (index = sent.length - 1) => {
            const message = sent[index].message;
            return message.k === 'seal' && message.seal?.att !== undefined;
        };
        return { links, sent, carried };
    }

    it('drops att only once a seal that carried it is acked', () => {
        const { links, sent, carried } = harness();
        const first = links.send('bob', { k: 'seal', seal: seal() }, 0)!;
        expect(carried()).toBe(true);
        expect(links.attDelivered('bob', REF_A)).toBe(false);
        links.acked('bob', { ep: 1, seq: first });
        expect(links.attDelivered('bob', REF_A)).toBe(true);
        links.send('bob', { k: 'seal', seal: seal(REF_A, 'row-b') }, 1);
        expect(carried()).toBe(false);
        expect(sent.at(-1)?.message).toMatchObject({ k: 'seal', seal: { attRef: REF_A, decl: { pokemonId: 'row-b' } } });
        // Bytes are per recipient: Carol has never been sent them.
        links.send('carol', { k: 'seal', seal: seal() }, 1);
        expect(carried()).toBe(true);
        // A withdrawal carries nothing and changes nothing.
        links.send('bob', { k: 'seal', seal: null }, 2);
        expect(links.attDelivered('bob', REF_A)).toBe(true);
    });

    it('carries att again after a superseded, unacked seal', () => {
        const { links, sent, carried } = harness();
        links.send('bob', { k: 'seal', seal: seal() }, 0);
        // Sent once, never acked: the next seal still carries the bytes…
        links.send('bob', { k: 'seal', seal: seal(REF_A, 'row-b') }, 1);
        expect(carried()).toBe(true);
        // …so the rewritten first entry's resend carries them too.
        sent.length = 0;
        links.sweep(20);
        expect(sent.map(s => s.stamp?.seq)).toEqual([1, 2]);
        expect(sent.every((_, i) => carried(i))).toBe(true);
        expect(sent.every(s => s.message.k === 'seal' && s.message.seal?.decl.pokemonId === 'row-b')).toBe(true);
    });

    it('does not credit bytes the peer may never have held: a seq rewritten from one attRef to another', () => {
        const { links, carried } = harness();
        const first = links.send('bob', { k: 'seal', seal: seal(REF_A) }, 0)!;
        // A refreshed attestation supersedes the unacked first seal in place.
        links.send('bob', { k: 'seal', seal: seal(REF_B) }, 1);
        // The ack for seq 1 may be for the REF_A version that went out first.
        links.acked('bob', { ep: 1, seq: first });
        expect(links.attDelivered('bob', REF_B)).toBe(false);
        expect(links.attDelivered('bob', REF_A)).toBe(false);
        links.send('bob', { k: 'seal', seal: seal(REF_B, 'row-b') }, 2);
        expect(carried()).toBe(true);
    });

    it('a seq every version of which carried the same bytes is credited when acked', () => {
        const { links } = harness();
        const first = links.send('bob', { k: 'seal', seal: seal(REF_A) }, 0)!;
        links.send('bob', { k: 'seal', seal: seal(REF_A, 'row-b') }, 1);
        links.acked('bob', { ep: 1, seq: first });
        expect(links.attDelivered('bob', REF_A)).toBe(true);
    });

    it('an ack from another epoch credits nothing', () => {
        const { links } = harness();
        const first = links.send('bob', { k: 'seal', seal: seal() }, 0)!;
        links.acked('bob', { ep: 2, seq: first });
        expect(links.attDelivered('bob', REF_A)).toBe(false);
    });

    it('a give-up resets it: the next epoch carries att again', () => {
        const { links, carried } = harness({ intervalMs: 10, maxTries: 1 });
        const first = links.send('bob', { k: 'seal', seal: seal() }, 0)!;
        links.acked('bob', { ep: 1, seq: first });
        expect(links.attDelivered('bob', REF_A)).toBe(true);
        // Something else on the link runs out of tries.
        links.send('bob', { k: 'rdy', ready: true }, 1);
        expect(links.sweep(11)).toHaveLength(1);
        expect(links.attDelivered('bob', REF_A)).toBe(false);
        links.send('bob', { k: 'seal', seal: seal(REF_A, 'row-b') }, 12);
        expect(carried()).toBe(true);
    });

    it('forgetting a peer, or leaving, resets it', () => {
        const { links, carried } = harness();
        for (const drop of [(l: SparLobbyLinks) => l.forget('bob'), (l: SparLobbyLinks) => l.reset()]) {
            const seq = links.send('bob', { k: 'seal', seal: seal() }, 0)!;
            links.acked('bob', { ep: 1, seq });
            expect(links.attDelivered('bob', REF_A)).toBe(true);
            drop(links);
            expect(links.attDelivered('bob', REF_A)).toBe(false);
            links.send('bob', { k: 'seal', seal: seal() }, 1);
            expect(carried()).toBe(true);
            links.reset();
        }
    });

    it('seal supersedes under one key: only the newest statement, withdrawal included, is in flight', () => {
        const { links, sent } = harness();
        links.send('bob', { k: 'seal', seal: seal() }, 0);
        links.send('bob', { k: 'rdy', ready: true }, 0);
        links.send('bob', { k: 'seal', seal: null }, 1);
        sent.length = 0;
        links.sweep(20);
        expect(sent.map(s => [s.stamp?.seq, s.message])).toEqual([
            [1, { k: 'seal', seal: null }],
            [2, { k: 'rdy', ready: true }],
            [3, { k: 'seal', seal: null }],
        ]);
    });
});
