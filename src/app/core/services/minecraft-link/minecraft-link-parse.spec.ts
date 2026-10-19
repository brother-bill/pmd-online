import { describe, expect, it } from 'vitest';
import {
    minecraftLinkErrorCode,
    parseMinecraftLinkStart,
    parseMinecraftLinkState,
} from './minecraft-link-parse';

const UUID_A = '123e4567-e89b-42d3-a456-426614174000';
const UUID_B = '223e4567-e89b-42d3-a456-426614174000';
const AT = '2026-10-19T12:05:00.000Z';

const pending = { confirmationId: UUID_B, minecraftUuid: UUID_A, displayName: 'Steve', expiresAt: AT };

describe('parseMinecraftLinkState', () => {
    it('reads every state the contract can send', () => {
        const unlinked = { availability: 'available', association: null, challenge: null };
        expect(parseMinecraftLinkState(unlinked)).toEqual(unlinked);
        expect(parseMinecraftLinkState({ ...unlinked, availability: 'unavailable' })?.availability).toBe('unavailable');

        const linked = { ...unlinked, association: { minecraftUuid: UUID_A, displayName: 'Steve', linkedAt: AT } };
        expect(parseMinecraftLinkState(linked)).toEqual(linked);

        const waiting = { ...unlinked, challenge: { challengeId: UUID_B, expiresAt: AT, state: 'awaiting_proof', pendingConfirmation: null } };
        expect(parseMinecraftLinkState(waiting)).toEqual(waiting);

        const confirming = { ...unlinked, challenge: { challengeId: UUID_B, expiresAt: AT, state: 'awaiting_confirmation', pendingConfirmation: pending } };
        expect(parseMinecraftLinkState(confirming)).toEqual(confirming);
    });

    it('keeps only the fields the contract names', () => {
        const parsed = parseMinecraftLinkState({ availability: 'available', association: null, challenge: null, extra: 1 });
        expect(parsed).toEqual({ availability: 'available', association: null, challenge: null });
    });

    it.each([
        ['not an object', []],
        ['an unknown availability', { availability: 'on', association: null, challenge: null }],
        ['a missing association', { availability: 'available', challenge: null }],
        ['a display name Minecraft cannot have', { availability: 'available', challenge: null,
            association: { minecraftUuid: UUID_A, displayName: '<b>Steve</b>', linkedAt: AT } }],
        ['an upper-case UUID', { availability: 'available', challenge: null,
            association: { minecraftUuid: UUID_A.toUpperCase(), displayName: 'Steve', linkedAt: AT } }],
        ['a confirmation step with nobody to confirm', { availability: 'available', association: null,
            challenge: { challengeId: UUID_B, expiresAt: AT, state: 'awaiting_confirmation', pendingConfirmation: null } }],
        ['a proof still awaited that already has a player', { availability: 'available', association: null,
            challenge: { challengeId: UUID_B, expiresAt: AT, state: 'awaiting_proof', pendingConfirmation: pending } }],
        ['a local time', { availability: 'available', association: null,
            challenge: { challengeId: UUID_B, expiresAt: '2026-10-19T12:05:00', state: 'awaiting_proof', pendingConfirmation: null } }],
    ])('refuses %s', (_label, body) => {
        expect(parseMinecraftLinkState(body)).toBeNull();
    });
});

describe('parseMinecraftLinkStart', () => {
    it('reads a canonical 26-character code', () => {
        const body = { challengeId: UUID_B, code: 'AAAQEAYEAUDAOCAJBIFQYDIOB4', expiresAt: AT };
        expect(parseMinecraftLinkStart(body)).toEqual(body);
    });

    it.each([
        ['lower case', 'aaaqeayeaudaocajbifqydiob4'],
        ['too short', 'AAAQEAYEAUDAOCAJBIFQYDIOB'],
        ['non-canonical trailing bits', 'AAAQEAYEAUDAOCAJBIFQYDIOB5'],
        ['grouped', 'AAAQ-EAYE-AUDA-OCAJ-BIFQ-YDIO-B4'],
    ])('refuses a code that is %s', (_label, code) => {
        expect(parseMinecraftLinkStart({ challengeId: UUID_B, code, expiresAt: AT })).toBeNull();
    });
});

describe('minecraftLinkErrorCode', () => {
    it('reads the error body, and nothing else', () => {
        expect(minecraftLinkErrorCode({ statusCode: 409, code: 'expired', message: 'x' })).toBe('expired');
        expect(minecraftLinkErrorCode(null)).toBeNull();
        expect(minecraftLinkErrorCode({ code: 409 })).toBeNull();
    });
});
