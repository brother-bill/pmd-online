import type {
    MinecraftAccountLinkAssociation,
    MinecraftAccountLinkChallenge,
    MinecraftAccountLinkPendingConfirmation,
    MinecraftAccountLinkStartResponse,
    MinecraftAccountLinkState,
} from '@singularity/pmd-contracts';
import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * Readers for api-time's `/minecraft/account-link` answers, against the
 * contract's types (`MinecraftAccountLink*` in `@singularity/pmd-contracts`,
 * `http/minecraft-account-link/schemas.ts`).
 *
 * Hand-written rather than those zod schemas: the schemas are strict (an
 * unknown field refuses the whole answer, as api-time refuses one in a
 * request), while these readers keep the fields the contract names and drop
 * the rest, so a field api-time adds later does not turn every read into
 * "can't check". The patterns are the schemas', so anything these accept the
 * server could have sent; a malformed answer reads as null, which the store
 * shows as "can't check".
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DISPLAY_NAME = /^[A-Za-z0-9_]{1,16}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
/** 128 bits, RFC 4648 base32 without padding, canonical trailing bits. */
const CODE = /^[A-Z2-7]{25}[AEIMQUY4]$/;

const matches = (value: unknown, pattern: RegExp): value is string =>
    typeof value === 'string' && pattern.test(value);

function parseAssociation(value: unknown): MinecraftAccountLinkAssociation | null {
    if (!isRecord(value)) return null;
    const { minecraftUuid, displayName, linkedAt } = value;
    if (!matches(minecraftUuid, UUID) || !matches(displayName, DISPLAY_NAME) || !matches(linkedAt, INSTANT)) return null;
    return { minecraftUuid, displayName, linkedAt };
}

function parsePending(value: unknown): MinecraftAccountLinkPendingConfirmation | null {
    if (!isRecord(value)) return null;
    const { confirmationId, minecraftUuid, displayName, expiresAt } = value;
    if (!matches(confirmationId, UUID) || !matches(minecraftUuid, UUID) ||
        !matches(displayName, DISPLAY_NAME) || !matches(expiresAt, INSTANT)) return null;
    return { confirmationId, minecraftUuid, displayName, expiresAt };
}

function parseChallenge(value: unknown): MinecraftAccountLinkChallenge | null {
    if (!isRecord(value)) return null;
    const { challengeId, expiresAt, state } = value;
    if (!matches(challengeId, UUID) || !matches(expiresAt, INSTANT)) return null;
    if (state !== 'awaiting_proof' && state !== 'awaiting_confirmation') return null;
    const pendingConfirmation = value['pendingConfirmation'] === null ? null : parsePending(value['pendingConfirmation']);
    if (pendingConfirmation === null && value['pendingConfirmation'] !== null) return null;
    // A proof is what moves the challenge on; one without the other is not a state the server has.
    if ((state === 'awaiting_confirmation') !== (pendingConfirmation !== null)) return null;
    return { challengeId, expiresAt, state, pendingConfirmation };
}

/** `GET /minecraft/account-link`, and every write that answers with the state. */
export function parseMinecraftLinkState(body: unknown): MinecraftAccountLinkState | null {
    if (!isRecord(body)) return null;
    const { availability } = body;
    if (availability !== 'available' && availability !== 'unavailable') return null;
    const association = body['association'] === null ? null : parseAssociation(body['association']);
    if (association === null && body['association'] !== null) return null;
    const challenge = body['challenge'] === null ? null : parseChallenge(body['challenge']);
    if (challenge === null && body['challenge'] !== null) return null;
    return { availability, association, challenge };
}

/** `POST /minecraft/account-link/challenge`: the only answer that ever carries the code. */
export function parseMinecraftLinkStart(body: unknown): MinecraftAccountLinkStartResponse | null {
    if (!isRecord(body)) return null;
    const { challengeId, code, expiresAt } = body;
    if (!matches(challengeId, UUID) || !matches(code, CODE) || !matches(expiresAt, INSTANT)) return null;
    return { challengeId, code, expiresAt };
}

/** The `code` of an error body (`MinecraftAccountLinkError`), or null. */
export function minecraftLinkErrorCode(body: unknown): string | null {
    return isRecord(body) && typeof body['code'] === 'string' ? body['code'] : null;
}
