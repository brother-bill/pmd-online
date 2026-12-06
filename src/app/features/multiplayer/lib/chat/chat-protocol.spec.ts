import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    ChatSendThrottle,
    compareChatEntries,
    hashTeamName,
    parseChatPayload,
} from './chat-protocol';
import type { ChatEntry } from './chat-protocol';

const entry = (over: Partial<ChatEntry>): ChatEntry => ({
    peerId: 'aaa',
    name: 'Team A',
    badge: '⚪',
    rankTier: 1,
    kind: 'q',
    phraseId: 'social.hello',
    text: 'Hello!',
    glyph: '💬',
    ts: 1000,
    seq: 0,
    ...over,
});

describe('chat payload validation (doc 23 transport)', () => {
    it('accepts a well-formed Quick Chat payload', () => {
        expect(
            parseChatPayload({ k: 'q', p: 'social.hello', t: '', ts: 1, seq: 0 }),
        ).not.toBeNull();
    });

    it('accepts a well-formed Team Talk payload', () => {
        expect(
            parseChatPayload({ k: 't', p: '', t: 'hi there', ts: 1, seq: 0 }),
        ).not.toBeNull();
    });

    it('keeps the party-only marker (doc 84) and nothing else of an unknown key', () => {
        expect(parseChatPayload({ k: 't', p: '', t: 'just us', ts: 1, seq: 0, c: 'p' })).toEqual({
            k: 't', p: '', t: 'just us', ts: 1, seq: 0, c: 'p',
        });
        // A marker this build does not know leaves a plain line, never a drop.
        const later = parseChatPayload({ k: 'q', p: 'social.hello', t: '', ts: 1, seq: 0, c: 'friends', x: 1 });
        expect(later).toEqual({ k: 'q', p: 'social.hello', t: '', ts: 1, seq: 0 });
        expect(later).not.toHaveProperty('c');
    });

    it('drops unknown kinds, junk shapes and missing fields', () => {
        expect(parseChatPayload(null)).toBeNull();
        expect(parseChatPayload('chat')).toBeNull();
        expect(parseChatPayload({ k: 'x', p: '', t: 'hi', ts: 1, seq: 0 })).toBeNull();
        expect(parseChatPayload({ k: 't', p: '', t: 'hi', ts: 'now', seq: 0 })).toBeNull();
        expect(parseChatPayload({ k: 't', p: '', t: 'hi', ts: 1 })).toBeNull();
        expect(parseChatPayload({ k: 't', p: '', t: 5, ts: 1, seq: 0 })).toBeNull();
    });

    it('drops oversize Team Talk on receive instead of truncating', () => {
        const oversize = 'a'.repeat(BALANCE.chatMaxChars + 1);
        expect(parseChatPayload({ k: 't', p: '', t: oversize, ts: 1, seq: 0 })).toBeNull();
        const atCap = 'a'.repeat(BALANCE.chatMaxChars);
        expect(parseChatPayload({ k: 't', p: '', t: atCap, ts: 1, seq: 0 })).not.toBeNull();
    });

    it('drops empty/whitespace Team Talk and empty phrase ids', () => {
        expect(parseChatPayload({ k: 't', p: '', t: '   ', ts: 1, seq: 0 })).toBeNull();
        expect(parseChatPayload({ k: 'q', p: '', t: '', ts: 1, seq: 0 })).toBeNull();
    });
});

describe('chat ordering (ts, peerId, seq)', () => {
    it('orders by timestamp first', () => {
        expect(
            compareChatEntries(entry({ ts: 1 }), entry({ ts: 2 })),
        ).toBeLessThan(0);
    });

    it('breaks timestamp ties by peer id — every client agrees', () => {
        expect(
            compareChatEntries(
                entry({ ts: 5, peerId: 'aaa' }),
                entry({ ts: 5, peerId: 'bbb' }),
            ),
        ).toBeLessThan(0);
    });

    it('breaks (ts, peer) ties by sequence', () => {
        expect(
            compareChatEntries(entry({ seq: 1 }), entry({ seq: 2 })),
        ).toBeLessThan(0);
    });
});

describe('chat send throttle', () => {
    it('allows a send only after the interval', () => {
        const throttle = new ChatSendThrottle(1000);
        expect(throttle.tryAcquire(0)).toBe(true);
        expect(throttle.tryAcquire(500)).toBe(false);
        expect(throttle.tryAcquire(999)).toBe(false);
        expect(throttle.tryAcquire(1000)).toBe(true);
        expect(throttle.tryAcquire(1500)).toBe(false);
    });
});

describe('team-name hash (mute storage key)', () => {
    it('is stable and name-sensitive', () => {
        expect(hashTeamName('Team Rocket')).toBe(hashTeamName('Team Rocket'));
        expect(hashTeamName('Team Rocket')).not.toBe(hashTeamName('Team Socket'));
    });
});
