import {
    OpenAcquisitionRunRequestSchema,
    ReceiptRequestItemSchema,
    RecruitReceiptSchema,
    type OpenAcquisitionRunRequest,
    type PrizeSource,
    type ReceiptRequestItem,
    type RecruitReceipt,
    type UnlockRunRef,
} from '@singularity/pmd-contracts';
import { isRecord } from '../util/is-record';
import { mintId } from '../util/mint-id';

/**
 * Every yes to a Pokémon, as the save keeps it until it is settled
 * (`PmdTownRecords.pendingReceipts`, doc 28 §3.1.16), as plain list
 * operations. A list of its own beside `pendingAcquisitions`: a tab still on
 * an older build retires from that one whatever it cannot read.
 *
 * A yes has two halves, and its row goes with the second of them:
 *
 * - `join`: all that writes the Pokémon, kept until it stands on the roster,
 *   so a page that closes right after the yes has lost nothing;
 * - `receipt`: what the Guild Register is asked for it, kept until the
 *   register has answered.
 *
 * A run the register has not opened yet waits in the same list, for as long
 * as a receipt needs it. So does a receipt the player picked to register,
 * until the register has answered for it.
 */
export type WaitingRow = KeptRecruit | WaitingRun | WaitingPick;

/** What writes a Pokémon that said yes: `SaveService.addToRoster`'s own words, less the id. */
export interface RecruitJoin {
    species: string;
    level: number;
    moves: string[];
    origin: 'wild' | 'boss';
    /** Null for a genderless species. Rolled as the yes is kept, so it is the same whichever page writes it. */
    gender?: 'M' | 'F' | null;
    shiny?: boolean;
    spotSeed?: number;
    toStorage?: boolean;
    isBossRecruit?: boolean;
    /** Set for a prize: with no room on the roster it is held at the register instead. */
    prizeSource?: PrizeSource;
    run?: UnlockRunRef;
}

type AskOf<T> = T extends unknown ? Omit<T, 'entryId' | 'runKey'> : never;
/** A receipt request (pmd-contracts) before it has a run key; the row's id is its `entryId`. */
export type ReceiptAsk = AskOf<ReceiptRequestItem>;

export interface WaitingReceipt {
    /** The account that said yes. No other one asks for it. */
    account: number;
    /** The run it joined on, by the Idempotency-Key that run is opened under. */
    run: string;
    /** That run's key, once the register has opened it. */
    runKey?: string;
    ask: ReceiptAsk;
}

export interface KeptRecruit {
    kind: 'recruit';
    /** The roster id it joins under. */
    id: string;
    /** When the player said yes. */
    at: string;
    join?: RecruitJoin;
    receipt?: WaitingReceipt;
}

/** What opens a run again later. Not its bag: that says what was carried in at the entry. */
export type WaitingRunBody = Omit<OpenAcquisitionRunRequest, 'protocolVersion' | 'loadout'>;

export interface WaitingRun {
    kind: 'run';
    account: number;
    /** Its Idempotency-Key, minted once at the entry. */
    run: string;
    body: WaitingRunBody;
}

/** A receipt the player picked to register: the choice is stored before it is sent, and sent again until it is answered. */
export interface WaitingPick {
    kind: 'pick';
    /** The account that picked it. No other one sends it. */
    account: number;
    /** As the register listed it; its `entryId` is the Pokémon that takes the seal. */
    receipt: RecruitReceipt;
}

/** The most receipts that wait at once. Past it the oldest go; a Pokémon never does. */
export const WAITING_RECEIPTS_MAX = 300;

/** A roster id for a Pokémon no run and draw name (`shinyRosterId` does a shiny's). */
export function newRecruitId(species: string): string {
    return `${species.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${mintId()}`;
}

/** The stored list read back; a row that does not read is left out. */
export function waitingRowsOf(stored: unknown): WaitingRow[] {
    if (!Array.isArray(stored)) return [];
    return (stored as unknown[]).flatMap(row => rowOf(row) ?? []);
}

export function recruitRows(rows: readonly WaitingRow[]): KeptRecruit[] {
    return rows.filter(row => row.kind === 'recruit');
}

/** The picks `account` still has to send, in the order they were made. */
export function picksToSend(rows: readonly WaitingRow[], account: number): WaitingPick[] {
    return rows.filter((row): row is WaitingPick => row.kind === 'pick' && row.account === account);
}

/** The rows whose Pokémon is not written yet, oldest first. */
export function rowsToJoin(rows: readonly WaitingRow[]): (KeptRecruit & { join: RecruitJoin })[] {
    return recruitRows(rows).filter((row): row is KeptRecruit & { join: RecruitJoin } => row.join !== undefined);
}

/** The receipts `account` still has to ask for, oldest first. */
export function receiptsToAsk(rows: readonly WaitingRow[], account: number): (KeptRecruit & { receipt: WaitingReceipt })[] {
    return recruitRows(rows).filter(
        (row): row is KeptRecruit & { receipt: WaitingReceipt } => row.receipt?.account === account,
    );
}

/** `row` as the request names it, or null while its run has no key. */
export function receiptItemOf({ id, receipt }: KeptRecruit): ReceiptRequestItem | null {
    return receipt?.runKey ? { ...receipt.ask, entryId: id, runKey: receipt.runKey } : null;
}

/** `rows` with a new yes, and the run its receipt waits for when that has no key yet. A yes already kept stands as it is. */
export function withRecruit(rows: readonly WaitingRow[], recruit: KeptRecruit, run?: WaitingRun): WaitingRow[] {
    if (recruitRows(rows).some(row => row.id === recruit.id)) return [...rows];
    const known = !run || rows.some(row => row.kind === 'run' && isRun(row, run.account, run.run));
    return tidy([...rows, ...(known ? [] : [run]), recruit]);
}

/** Those Pokémon are on the roster (or held): nothing is left to write. */
export function withJoined(rows: readonly WaitingRow[], ids: readonly string[]): WaitingRow[] {
    return withoutHalf(rows, ids, 'join');
}

/** The register has answered for those, one way or the other. */
export function withReceiptsSettled(rows: readonly WaitingRow[], ids: readonly string[]): WaitingRow[] {
    return withoutHalf(rows, ids, 'receipt');
}

/** The register opened that run as `runKey`, or (null) never will, and then no receipt of it is to be had. */
export function withRunSettled(rows: readonly WaitingRow[], account: number, run: string, runKey: string | null): WaitingRow[] {
    return tidy(rows.map(row => {
        if (row.kind !== 'recruit' || !row.receipt || row.receipt.runKey || !isRun(row.receipt, account, run)) return row;
        const { receipt, ...rest } = row;
        return runKey === null ? rest : { ...rest, receipt: { ...receipt, runKey } };
    }));
}

/** `rows` with those receipts picked by `account`, each once. */
export function withPicks(rows: readonly WaitingRow[], account: number, receipts: readonly RecruitReceipt[]): WaitingRow[] {
    const picked = new Set(picksToSend(rows, account).map(row => row.receipt.receiptKey));
    const fresh = receipts.filter(receipt => !picked.has(receipt.receiptKey));
    return [...rows, ...fresh.map((receipt): WaitingPick => ({ kind: 'pick', account, receipt }))];
}

/** The register answered for those picks. */
export function withPicksSettled(rows: readonly WaitingRow[], receiptKeys: readonly string[]): WaitingRow[] {
    return rows.filter(row => row.kind !== 'pick' || !receiptKeys.includes(row.receipt.receiptKey));
}

/**
 * The roster ids with a registration on its way: a mint or a wild recruit's
 * redemption in the queue, a receipt still asked for, or one the player
 * picked that the register has not answered for.
 */
export function idsWaitingToRegister(records: {
    readonly pendingRegistrations: readonly { readonly body: { readonly localId: string } }[];
    readonly pendingAcquisitions?: readonly { readonly body: { readonly acquisitionKey: string }; readonly replaces?: string }[];
    readonly pendingReceipts?: unknown;
}): ReadonlySet<string> {
    return new Set([
        ...records.pendingRegistrations.map(({ body }) => body.localId),
        ...(records.pendingAcquisitions ?? []).flatMap(({ body, replaces }) => [body.acquisitionKey, ...(replaces ? [replaces] : [])]),
        ...waitingRowsOf(records.pendingReceipts).flatMap(row => {
            if (row.kind === 'pick') return [row.receipt.entryId];
            return row.kind === 'recruit' && row.receipt ? [row.id] : [];
        }),
    ]);
}

function withoutHalf(rows: readonly WaitingRow[], ids: readonly string[], half: 'join' | 'receipt'): WaitingRow[] {
    return tidy(rows.map(row => {
        if (row.kind !== 'recruit' || !ids.includes(row.id)) return row;
        const { [half]: _settled, ...rest } = row;
        return rest;
    }));
}

function isRun(row: { account: number; run: string }, account: number, run: string): boolean {
    return row.account === account && row.run === run;
}

/** Without the receipts past the bound, the rows with nothing left to do, and the runs no receipt waits for. */
function tidy(rows: readonly WaitingRow[]): WaitingRow[] {
    let over = recruitRows(rows).filter(row => row.receipt).length - WAITING_RECEIPTS_MAX;
    const kept = rows.map((row): WaitingRow => {
        if (over <= 0 || row.kind !== 'recruit' || !row.receipt) return row;
        over--;
        const { receipt: _oldest, ...rest } = row;
        return rest;
    });
    const waits = recruitRows(kept).flatMap(({ receipt }) => (receipt && !receipt.runKey ? [receipt] : []));
    return kept.filter(row => {
        if (row.kind === 'pick') return true;
        if (row.kind === 'run') return waits.some(receipt => isRun(receipt, row.account, row.run));
        return row.join !== undefined || row.receipt !== undefined;
    });
}

// ─── reading a stored row ───

/** Stands in for the keys a waiting ask does not have, to read it with the request's own schema. */
const ANY_KEY = '00000000-0000-4000-8000-000000000000';

function rowOf(value: unknown): WaitingRow | null {
    if (!isRecord(value)) return null;
    if (value['kind'] === 'run') return runOf(value);
    if (value['kind'] === 'pick') return pickOf(value);
    if (value['kind'] !== 'recruit' || !isText(value['id']) || !isText(value['at'])) return null;
    const join = joinOf(value['join']);
    const receipt = receiptOf(value['receipt']);
    if (!join && !receipt) return null;
    return { kind: 'recruit', id: value['id'], at: value['at'], ...(join ? { join } : {}), ...(receipt ? { receipt } : {}) };
}

function runOf({ account, run, body }: Record<string, unknown>): WaitingRun | null {
    const parsed = OpenAcquisitionRunRequestSchema.safeParse({ ...(isRecord(body) ? body : {}), protocolVersion: 1 });
    if (!isAccount(account) || !isText(run) || !parsed.success) return null;
    const { protocolVersion: _protocol, loadout: _bag, ...rest } = parsed.data;
    return { kind: 'run', account, run, body: rest };
}

function pickOf({ account, receipt }: Record<string, unknown>): WaitingPick | null {
    const parsed = RecruitReceiptSchema.safeParse(receipt);
    return isAccount(account) && parsed.success ? { kind: 'pick', account, receipt: parsed.data } : null;
}

function receiptOf(value: unknown): WaitingReceipt | null {
    if (!isRecord(value) || !isAccount(value['account']) || !isText(value['run'])) return null;
    const parsed = ReceiptRequestItemSchema.safeParse({
        ...(isRecord(value['ask']) ? value['ask'] : {}),
        entryId: 'any',
        runKey: value['runKey'] ?? ANY_KEY,
    });
    if (!parsed.success) return null;
    const { entryId: _id, runKey, ...ask } = parsed.data;
    return { account: value['account'], run: value['run'], ...(value['runKey'] === undefined ? {} : { runKey }), ask };
}

function joinOf(value: unknown): RecruitJoin | null {
    if (!isRecord(value)) return null;
    const { species, level, moves, origin } = value;
    if (!isText(species) || typeof level !== 'number' || !Array.isArray(moves) || !moves.every(isText)) return null;
    if (origin !== 'wild' && origin !== 'boss') return null;
    // Written by `withRecruit` alone, and `addToRoster` reads each of the rest defensively.
    return { ...(value as unknown as RecruitJoin), species, level, moves: [...moves], origin };
}

function isText(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0;
}

function isAccount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value);
}
