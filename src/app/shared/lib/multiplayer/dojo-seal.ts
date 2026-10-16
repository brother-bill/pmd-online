import {
    canonicalHash,
    canonicalJson,
    fromBase64,
    PMD_REGISTRY_PUBLIC_KEY,
    toBase64,
    toHex,
    utf8,
    verifyAttestation,
} from '@singularity/pmd-contracts';
import type { AttestationCheck, AttestationResponse, RegisterMirror } from '@singularity/pmd-contracts';

/**
 * The Dojo seat seal — doc 62 §4 and §10.2–§10.4, the pure half.
 *
 * A seat's eligibility is one seal with three layers, verified in order:
 *
 * 1. the server's attestation, which names an account, its roster and a
 *    device key (`holder.key`);
 * 2. a seat proof by that device key over `{ peer, n, att, decl }`, which
 *    binds the device to the Trystero peer a frame arrived from, the lobby's
 *    current nonce, those exact attestation bytes and one declared Pokémon;
 * 3. the declaration itself, which must be a row of that attestation with a
 *    synced, equal mirror.
 *
 * Check 4, one account one seat, needs every seat at once, so it is the
 * book's (`SealBook.statusOf`), judged at read time.
 *
 * What a verified seal says, exactly: "the device that account U registered
 * in the last 24 h is, in this lobby, the peer labelled P, and fields the
 * row the server last synced as D." It is not proof of a fight or a result
 * (doc 62 §8), and there is no revocation inside the 24 h.
 *
 * No Angular, no timers, no clock of its own: `now` is a parameter, and the
 * crypto is WebCrypto, so specs drive it with real ephemeral keys. The
 * service wiring is lane 4b's.
 */

/** The domain separator inside every seat proof. A new shape is a new string. */
export const DOJO_SEAT_CTX = 'pmd-dojo-seat/1';

/** Bytes in a lobby nonce (§10.2b): 16, so 24 base64 characters. */
export const SPAR_NONCE_BYTES = 16;

/** The Pokémon a seat fields, exactly as it crosses the wire (§10.2c). */
export interface SealDeclaration {
    pokemonId: string;
    species: string;
    dexNo: number;
    shiny: boolean;
    mirror: RegisterMirror;
}

/** A `seal` message's body; `null` on the wire is the withdrawal. */
export interface SparSeal {
    /** The nonce this proof is over. */
    n: string;
    /** sha256 hex of the attestation payload BYTES. */
    attRef: string;
    /** The attestation itself, until the link has seen it acked (`SparLobbyLinks`). */
    att?: AttestationResponse;
    decl: SealDeclaration;
    /** base64 Ed25519 signature by `holder.key` over `proofBytes`. */
    proof: string;
}

/** Why a seat refused a `dojoStart` (§10.2d). A diagnostic, never shown verbatim. */
export const SPAR_REFUSE_REASONS = ['unattested', 'stale'] as const;
export type SparRefuseReason = (typeof SPAR_REFUSE_REASONS)[number];

/** What `proofBytes` covers, every field already reduced to a string. */
export interface SeatProofFields {
    /** The SENDER's own Trystero id. */
    peer: string;
    n: string;
    /** `attRef` of the attestation. */
    att: string;
    /** `declDigest` of the declaration. */
    decl: string;
}

// ─── canonical bytes (§10.3) ───

/** A fresh lobby nonce. Security randomness, never the seeded gameplay stream. */
export function mintSparNonce(): string {
    return toBase64(globalThis.crypto.getRandomValues(new Uint8Array(SPAR_NONCE_BYTES)));
}

/** hex(sha256(the signed bytes)) — the bytes as received, never a re-serialisation. */
export async function attRef(payload: string): Promise<string> {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', fromBase64(payload));
    return toHex(new Uint8Array(digest));
}

/** The digest `seals` in the start payload names: identity and whole mirror in one. */
export function declDigest(decl: SealDeclaration): Promise<string> {
    return canonicalHash(decl);
}

export function proofBytes(fields: SeatProofFields): Uint8Array<ArrayBuffer> {
    return utf8(canonicalJson({
        ctx: DOJO_SEAT_CTX,
        peer: fields.peer,
        n: fields.n,
        att: fields.att,
        decl: fields.decl,
    }));
}

export async function signSeatProof(privateKey: CryptoKey, fields: SeatProofFields): Promise<string> {
    const sig = await globalThis.crypto.subtle.sign({ name: 'Ed25519' }, privateKey, proofBytes(fields));
    return toBase64(new Uint8Array(sig));
}

/** Never throws: a key or signature that will not import is simply not a proof. */
export async function verifySeatProof(
    holderKey: string,
    fields: SeatProofFields,
    proof: string,
): Promise<boolean> {
    try {
        const key = await globalThis.crypto.subtle.importKey(
            'raw',
            fromBase64(holderKey),
            { name: 'Ed25519' },
            false,
            ['verify'],
        );
        return await globalThis.crypto.subtle.verify(
            { name: 'Ed25519' },
            key,
            fromBase64(proof),
            proofBytes(fields),
        );
    } catch {
        return false;
    }
}

/** Our own seal over `n`, carrying `att` (the link decides when to stop carrying it). */
export async function makeSeal(input: {
    privateKey: CryptoKey;
    /** Our own `session.selfId`. */
    peer: string;
    n: string;
    att: AttestationResponse;
    decl: SealDeclaration;
}): Promise<SparSeal> {
    const ref = await attRef(input.att.payload);
    const digest = await declDigest(input.decl);
    const proof = await signSeatProof(input.privateKey, {
        peer: input.peer,
        n: input.n,
        att: ref,
        decl: digest,
    });
    return { n: input.n, attRef: ref, att: input.att, decl: input.decl, proof };
}

// ─── checks 1–3 (§4) ───

/** Why checks 1–3 refused a seal. */
export type SealRefusal =
    /** Check 1: the attestation's own verdict. */
    | Extract<AttestationCheck, { ok: false }>['reason']
    /** Check 1: no bytes for this `attRef` — never sent, or not cached. */
    | 'no-attestation'
    /** Check 1: a GET-era attestation with no `holder`; unusable for a seat. */
    | 'legacy-attestation'
    /** Check 2: `attRef` is not the hash of the bytes. */
    | 'att-mismatch'
    /** Check 2: not over the lobby's current nonce. */
    | 'stale-nonce'
    /** Check 2: not signed by `holder.key` for THIS sender — a copied attestation lands here. */
    | 'bad-proof'
    /** Check 3: the attestation has no row with the declared id. */
    | 'no-row'
    /** Check 3: the row's species, dexNo or shiny disagree with the declaration. */
    | 'row-mismatch'
    /** Check 3: the row was never synced (`mirrorHash: null`). */
    | 'unsynced-row'
    /** Check 3: the declared mirror is not the one the server signed. */
    | 'mirror-mismatch';

/** What a verified seal establishes about a seat. */
export interface SealedSeat {
    user: number;
    /** `expiresAt` in ms; the book re-checks it on every read. */
    expiresAt: number;
    attRef: string;
    declDigest: string;
    decl: SealDeclaration;
}

export type SealCheck = { ok: true; seat: SealedSeat } | { ok: false; reason: SealRefusal };

export interface SealCheckContext {
    /** `context.peerId`: the connection the frame arrived on. */
    from: string;
    /** The lobby's current nonce; null when the host never sent one (a legacy host). */
    nonce: string | null;
    /** `seal.att`, or the bytes cached for (`from`, `seal.attRef`). */
    att: AttestationResponse | undefined;
    /** Specs pass an ephemeral key; production reads the shipped one. */
    publicKey?: string;
    /** The verifier's clock — the only one it can trust. */
    now?: Date;
}

const sameMoves = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((move, i) => move === b[i]);

/** §4 checks 1–3, in order. Never throws. */
export async function checkSeal(seal: SparSeal, ctx: SealCheckContext): Promise<SealCheck> {
    // 1. The attestation verifies, is unexpired by our clock, and has a holder.
    if (!ctx.att) return { ok: false, reason: 'no-attestation' };
    const attestation = await verifyAttestation(
        ctx.att,
        ctx.publicKey ?? PMD_REGISTRY_PUBLIC_KEY,
        ctx.now ?? new Date(),
    );
    if (!attestation.ok) return { ok: false, reason: attestation.reason };
    const { payload } = attestation;
    if (!payload.holder) return { ok: false, reason: 'legacy-attestation' };

    // 2. The proof binds holder.key to this sender, this nonce, these bytes.
    if ((await attRef(ctx.att.payload)) !== seal.attRef) return { ok: false, reason: 'att-mismatch' };
    if (ctx.nonce === null || seal.n !== ctx.nonce) return { ok: false, reason: 'stale-nonce' };
    const digest = await declDigest(seal.decl);
    const fields = { peer: ctx.from, n: seal.n, att: seal.attRef, decl: digest };
    if (!(await verifySeatProof(payload.holder.key, fields, seal.proof))) {
        return { ok: false, reason: 'bad-proof' };
    }

    // 3. The declaration is a row of that attestation, synced and equal.
    const { decl } = seal;
    const row = payload.pokemon.find(entry => entry.id === decl.pokemonId);
    if (!row) return { ok: false, reason: 'no-row' };
    if (row.species !== decl.species || row.dexNo !== decl.dexNo || row.shiny !== decl.shiny) {
        return { ok: false, reason: 'row-mismatch' };
    }
    if (row.mirrorHash === null) return { ok: false, reason: 'unsynced-row' };
    // Level and moves are redundant with the hash; they are the cheap first look.
    if (row.level !== decl.mirror.level || !sameMoves(row.moves, decl.mirror.moves)) {
        return { ok: false, reason: 'mirror-mismatch' };
    }
    if ((await canonicalHash(decl.mirror)) !== row.mirrorHash) return { ok: false, reason: 'mirror-mismatch' };

    return {
        ok: true,
        seat: {
            user: payload.user,
            expiresAt: Date.parse(payload.expiresAt),
            attRef: seal.attRef,
            declDigest: digest,
            decl,
        },
    };
}

// ─── the eligibility book (§6, §10.5) ───

/**
 * What a verification captured when it started. A result is written only
 * while its token is still the one on file: same room epoch, same lobby
 * nonce, and no newer seal (a new `declDigest`) from that peer since.
 */
export interface SealToken {
    readonly peerId: string;
    readonly epoch: number;
    readonly n: string | null;
    readonly declDigest: string;
}

type SealRecord =
    /** Arrived; its digest is not known yet. */
    | { state: 'arriving'; token: null }
    | { state: 'pending'; token: SealToken }
    | { state: 'verified'; token: SealToken; seat: SealedSeat }
    | { state: 'refused'; token: SealToken; reason: SealRefusal };

/** A seat's standing, as `statusOf` reads it. Only `eligible` lets it fight. */
export type SealStatus =
    | 'eligible'
    /** No seal, or a withdrawn or voided one. */
    | 'none'
    /** A verification is still running. Counts as not eligible (§10.5). */
    | 'pending'
    | 'expired'
    /** Check 4: another seat's verified seal names the same account. */
    | 'duplicate-user'
    | SealRefusal;

/** Attestations kept per peer: the current one and the one it replaced. */
const MAX_ATTS_PER_PEER = 2;

export class SealBook {
    private epoch = 0;
    private nonce: string | null = null;
    private readonly records = new Map<string, SealRecord>();
    /** The newest arrival per peer; an older one may not `begin`. */
    private readonly arrivals = new Map<string, number>();
    private arrivalSeq = 0;
    /** Attestation bytes by peer, then `attRef` — content-addressed. */
    private readonly atts = new Map<string, Map<string, AttestationResponse>>();
    private gen = 0;

    /** Moves on every change that can alter a seat's status — `start()` compares it across an await. */
    get generation(): number {
        return this.gen;
    }

    get currentNonce(): string | null {
        return this.nonce;
    }

    /** `session.connectionEpoch()`. A move clears the whole book. */
    setEpoch(epoch: number): void {
        if (epoch === this.epoch) return;
        this.clear();
        this.epoch = epoch;
    }

    /** A seat list was adopted or published. A new nonce voids EVERY seal. */
    setNonce(n: string | null): void {
        if (n === this.nonce) return;
        this.nonce = n;
        this.records.clear();
        this.arrivals.clear();
        this.gen++;
    }

    /**
     * A seal from `peerId` arrived: its old record stops counting at once,
     * before any hashing. Returns the arrival to hand to `begin`.
     */
    arrive(peerId: string): number {
        const arrival = ++this.arrivalSeq;
        this.arrivals.set(peerId, arrival);
        this.records.set(peerId, { state: 'arriving', token: null });
        this.gen++;
        return arrival;
    }

    /** The digest is known: capture the token. Null when a newer arrival (or a void) overtook it. */
    begin(peerId: string, arrival: number, digest: string): SealToken | null {
        if (this.arrivals.get(peerId) !== arrival) return null;
        const token: SealToken = { peerId, epoch: this.epoch, n: this.nonce, declDigest: digest };
        this.records.set(peerId, { state: 'pending', token });
        return token;
    }

    isCurrent(token: SealToken): boolean {
        return (
            token.epoch === this.epoch &&
            token.n === this.nonce &&
            this.records.get(token.peerId)?.token === token
        );
    }

    /** Write a verification's result — only while its token is current. */
    settle(token: SealToken, check: SealCheck): boolean {
        if (!this.isCurrent(token)) return false;
        this.records.set(
            token.peerId,
            check.ok
                ? { state: 'verified', token, seat: check.seat }
                : { state: 'refused', token, reason: check.reason },
        );
        this.gen++;
        return true;
    }

    /** `seal: null`, or our own stand-up: the peer no longer stands behind a seal. */
    withdraw(peerId: string): void {
        this.arrivals.delete(peerId);
        if (this.records.delete(peerId)) this.gen++;
    }

    /** The peer left the room: its record and its attestation bytes go. */
    peerLeft(peerId: string): void {
        this.withdraw(peerId);
        this.atts.delete(peerId);
    }

    /** `leftParty`, dispose, or an epoch move. */
    clear(): void {
        this.records.clear();
        this.arrivals.clear();
        this.atts.clear();
        this.gen++;
    }

    /** Keep a peer's attestation bytes. Only call once they hash to `ref`. */
    rememberAtt(peerId: string, ref: string, att: AttestationResponse): void {
        const kept = this.atts.get(peerId) ?? new Map<string, AttestationResponse>();
        kept.delete(ref);
        kept.set(ref, att);
        for (const oldest of kept.keys()) {
            if (kept.size <= MAX_ATTS_PER_PEER) break;
            kept.delete(oldest);
        }
        this.atts.set(peerId, kept);
    }

    attFor(peerId: string, ref: string): AttestationResponse | undefined {
        return this.atts.get(peerId)?.get(ref);
    }

    /** §4 check 4 lives here: one account, one seat, judged at `now`. */
    statusOf(peerId: string, now: number): SealStatus {
        const record = this.records.get(peerId);
        if (!record) return 'none';
        if (record.state === 'arriving' || record.state === 'pending') return 'pending';
        if (!this.isCurrent(record.token)) return 'none';
        if (record.state === 'refused') return record.reason;
        if (record.seat.expiresAt <= now) return 'expired';
        for (const [other, entry] of this.records) {
            if (other === peerId || entry.state !== 'verified' || !this.isCurrent(entry.token)) continue;
            if (entry.seat.expiresAt > now && entry.seat.user === record.seat.user) return 'duplicate-user';
        }
        return 'eligible';
    }

    isEligible(peerId: string, now: number): boolean {
        return this.statusOf(peerId, now) === 'eligible';
    }

    /** The verified seat, or null unless it is eligible at `now`. */
    sealOf(peerId: string, now: number): SealedSeat | null {
        const record = this.records.get(peerId);
        return record?.state === 'verified' && this.isEligible(peerId, now) ? record.seat : null;
    }

    /**
     * The expiry timer fired: drop every verified record whose `expiresAt`
     * has passed at `now`, so the next `earliestExpiry` is a later one.
     * Returns whose went.
     */
    expire(now: number): string[] {
        const lapsed: string[] = [];
        for (const [peerId, record] of this.records) {
            if (record.state === 'verified' && record.seat.expiresAt <= now) lapsed.push(peerId);
        }
        for (const peerId of lapsed) this.withdraw(peerId);
        return lapsed;
    }

    /** The earliest `expiresAt` on file — where lane 4b's one timer goes. */
    earliestExpiry(): number | null {
        let earliest: number | null = null;
        for (const record of this.records.values()) {
            if (record.state !== 'verified') continue;
            if (earliest === null || record.seat.expiresAt < earliest) earliest = record.seat.expiresAt;
        }
        return earliest;
    }
}

/**
 * Apply one received `seal` to the book: the whole of §10.5's "a peer's
 * seal arrives" row. Synchronously voids the peer's old record, caches the
 * bytes when they hash to `attRef`, verifies, and writes only if the token
 * is still current when verification resolves. Resolves to whether it wrote.
 */
export async function admitSeal(
    book: SealBook,
    from: string,
    seal: SparSeal | null,
    options: { publicKey?: string; now?: () => Date } = {},
): Promise<boolean> {
    if (seal === null) {
        book.withdraw(from);
        return true;
    }
    const arrival = book.arrive(from);
    if (seal.att && (await attRef(seal.att.payload).catch(() => null)) === seal.attRef) {
        book.rememberAtt(from, seal.attRef, seal.att);
    }
    const token = book.begin(from, arrival, await declDigest(seal.decl));
    if (!token) return false;
    const check = await checkSeal(seal, {
        from,
        nonce: token.n,
        att: book.attFor(from, seal.attRef),
        publicKey: options.publicKey,
        now: options.now?.() ?? new Date(),
    });
    return book.settle(token, check);
}
