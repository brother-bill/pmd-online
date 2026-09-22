/**
 * "Is this the same save?", answered on CONTENT rather than on a clock.
 *
 * Every snapshot carries a `savedAt` stamped at the moment it was built, so
 * two blobs holding an identical save never compare equal as objects. Blank
 * that one field and the rest is the save itself — the thing a restore/keep
 * prompt is actually asking the player to choose between. Two blobs that
 * canonicalise the same leave the player nothing to decide, so there is
 * nothing to ask (doc 09 §2; the repeating-prompt fix, owner 2026-09-22).
 *
 * `canonicalJson` comes from `@singularity/pmd-contracts` — the one
 * implementation the client and api-time share. Never re-inline it: a
 * serialiser that exists twice is one that will eventually disagree with
 * itself, and this comparison's whole job is to agree.
 */
import { canonicalJson } from '@singularity/pmd-contracts';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';

/**
 * The blob's canonical form with `savedAt` removed, or null when it cannot be
 * serialised.
 *
 * `canonicalJson` THROWS on an `undefined` property rather than dropping it
 * (dropping is how two sides come to hash the same object differently), and
 * every caller here is a guard whose failure mode must be "do not claim a
 * match" — so an unserialisable blob reads as "not comparable", never as
 * "equal".
 */
export function saveContentJson(blob: PmdSaveBlob): string | null {
    const { savedAt: _savedAt, ...content } = blob;
    try {
        return canonicalJson(content);
    } catch {
        return null;
    }
}

/** True when two snapshots hold the same save, ignoring when each was built. */
export function sameSaveContent(a: PmdSaveBlob, b: PmdSaveBlob): boolean {
    const left = saveContentJson(a);
    return left !== null && left === saveContentJson(b);
}

/**
 * A short digest of `saveContentJson`, for the local "what did we last sync"
 * stamp (`last-synced.ts`).
 *
 * A digest rather than the string itself because the string is the whole save
 * — a thousand roster rows — and localStorage is a 5 MB shared budget. FNV-1a
 * twice over, with different offset bases, for 64 bits: this decides whether a
 * boot with nothing new can skip its PUT, so a collision costs one deferred
 * backup (the next checkpoint pushes anyway), not a lost save. Non-crypto and
 * synchronous on purpose — `canonicalHash` is WebCrypto and therefore async,
 * and nothing here is defending against a forged digest.
 */
export function saveContentHash(blob: PmdSaveBlob): string | null {
    const json = saveContentJson(blob);
    return json === null ? null : `${fnv1a(json, 0x811c9dc5)}${fnv1a(json, 0x01000193)}`;
}

function fnv1a(text: string, basis: number): string {
    let hash = basis;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        // The 32-bit FNV prime, as shifts: `hash * 16777619` overflows a
        // double's exact-integer range, and Math.imul does not.
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36).padStart(7, '0');
}
