import type { HttpRequest } from '@angular/common/http';
import {
    ACQUISITION_CATALOG,
    ACQUISITION_CATALOG_VERSION,
    acquisitionBossIn,
    acquisitionBossOnFloorIn,
    acquisitionPitBossIn,
    acquisitionSpecies,
    type ReceiptKind,
    type ReceiptRequestItem,
    type ReceiptResult,
    type RecruitReceipt,
    type RegisterReceiptResult,
} from '@singularity/pmd-contracts';
import type { PmdApiReply } from './pmd-api-testing';

const HOUR = 60 * 60 * 1000;

/** Who an item says joined, as the contract's catalog has it. */
function joinedAs(item: ReceiptRequestItem, dungeonId: string): Pick<RecruitReceipt, 'floor' | 'species' | 'dexNo' | 'shiny'> {
    if (item.kind === 'wild') {
        const { floor, species, coatDraw } = item;
        return { floor, species, dexNo: acquisitionSpecies(species)!.dexNo, shiny: coatDraw !== undefined };
    }
    if (item.kind === 'pit') {
        const { species, dexNo } = acquisitionPitBossIn(ACQUISITION_CATALOG, item.floor)!;
        return { floor: item.floor, species, dexNo, shiny: true };
    }
    if (item.kind === 'pit-mini') {
        const { floor, species, shiny } = item;
        return { floor, species, dexNo: acquisitionSpecies(species)!.dexNo, shiny };
    }
    // One that names no floor is the dungeon's own
    const { species, dexNo, floors } = item.floor === undefined
        ? acquisitionBossIn(ACQUISITION_CATALOG, dungeonId)!
        : acquisitionBossOnFloorIn(ACQUISITION_CATALOG, dungeonId, item.floor)!;
    return { floor: floors + 1, species, dexNo, shiny: item.shiny };
}

/**
 * api-time's side of receipts, for `answerPmdApiAsSent`: a run is one per
 * Idempotency-Key and a receipt one per roster entry, however often they are
 * asked for, and a receipt is registered once, as the contract says.
 * Everything else is a 404.
 */
export function fakeReceiptRegister() {
    const runs = new Map<string, string>();
    /** What dungeon each run was opened for, by its key. */
    const dungeons = new Map<string, string>();
    const receipts = new Map<string, string>();
    /** Every receipt, by its key, in the order they were issued. */
    const issued = new Map<string, RecruitReceipt>();
    /** The register row of each receipt that was registered. */
    const rows = new Map<string, Record<string, unknown>>();
    const calls: { path: string; key: string | null; body: Record<string, unknown> }[] = [];
    const state = {
        online: true,
        /** Open every run without the number it names, as a late one on a Pit run of another day. */
        dropsNumber: false,
        /** The coat number given out next, or null for no answer. */
        coatNumber: null as number | null,
        /** Refuse every run with this body. */
        runRefusal: null as Record<string, unknown> | null,
        /** The code an item is refused with, or null for its receipt. */
        refuse: (_item: ReceiptRequestItem): string | null => null,
        /** Answer the receipts route with this status and nothing else. */
        receiptStatus: null as number | null,
        /** The kinds a server from before them does not know: a request that holds one is refused whole. */
        unknownKinds: [] as ReceiptKind[],
        /** Issue the receipts, then lose the answer on its way back, once. */
        loseNextAnswer: false,
        /** Places left today, and how many of them a boss that is not shiny may take. */
        places: 8,
        bossPlaces: 2,
        /** Receipts a page of the list holds. */
        pageSize: 100,
        /** The code a receipt is not registered with, or null for its row. */
        refuseRegister: (_receipt: RecruitReceipt): string | null => null,
        /** Refuse the whole register request with this status and body. */
        registerRefusal: null as { status: number; body: Record<string, unknown> } | null,
    };
    const lost = (): boolean => {
        const lose = state.loseNextAnswer;
        state.loseNextAnswer = false;
        return lose;
    };
    const places = () => ({ left: state.places, ordinaryBossesLeft: Math.min(state.bossPlaces, state.places) });

    const reply = (request: HttpRequest<unknown>): PmdApiReply => {
        if (!state.online) return 'offline';
        const path = request.url.replace(/^.*?\/pmd\/registry\/acquisition\//, '');
        const key = request.headers.get('Idempotency-Key');
        const body = (request.body ?? {}) as Record<string, unknown>;
        calls.push({ path, key, body });
        if (request.method === 'GET' && path === 'receipts') {
            const open = [...issued.values()].reverse().filter(({ receiptKey }) => !rows.has(receiptKey));
            const from = Number(request.params.get('cursor') ?? 0);
            const to = from + state.pageSize;
            return { status: 200, body: {
                items: open.slice(from, to), hasMore: to < open.length, nextCursor: to < open.length ? String(to) : null, places: places(),
            } };
        }
        if (path === 'register') {
            if (state.registerRefusal) return state.registerRefusal;
            const results = (body['receiptKeys'] as string[]).map((receiptKey): RegisterReceiptResult => {
                const receipt = issued.get(receiptKey);
                if (!receipt) return { outcome: 'refused', receiptKey, code: 'acquisition.receipt-unknown' };
                const had = rows.get(receiptKey);
                const ordinaryBoss = receipt.kind === 'boss' && !receipt.shiny;
                const code = had
                    ? null
                    : state.places === 0
                    ? 'acquisition.day-cap'
                    : ordinaryBoss && state.bossPlaces === 0
                    ? 'acquisition.boss-day-cap'
                    : state.refuseRegister(receipt);
                if (code) return { outcome: 'refused', receiptKey, code };
                if (!had) state.places--;
                if (!had && ordinaryBoss) state.bossPlaces--;
                const row = had ?? {
                    id: crypto.randomUUID(), species: receipt.species, dexNo: receipt.dexNo, shiny: receipt.shiny, gender: receipt.gender,
                    origin: 'recruit', status: 'active', holder: 'roster', createdAt: new Date().toISOString(),
                    mirror: null, mirrorHash: null, releasedAt: null,
                };
                rows.set(receiptKey, row);
                return {
                    outcome: 'registered', receiptKey, entryId: receipt.entryId, alreadyRegistered: had !== undefined,
                    pokemon: row as unknown as Extract<RegisterReceiptResult, { outcome: 'registered' }>['pokemon'],
                };
            });
            if (lost()) return 'offline';
            return { status: 201, body: { protocolVersion: 1, results, places: places() } };
        }
        if (path === 'numbers') {
            if (state.coatNumber === null) return { status: 503, body: {} };
            return { status: 201, body: {
                protocolVersion: 1, numberKey: crypto.randomUUID(), dungeonId: body['dungeonId'], coatNumber: state.coatNumber,
                issuedAt: new Date().toISOString(), ...(body['fromFloor'] ? { fromFloor: body['fromFloor'] } : {}),
            } };
        }
        if (path === 'runs') {
            if (state.runRefusal) return { status: 400, body: { statusCode: 400, ...state.runRefusal } };
            const runKey = runs.get(key!) ?? crypto.randomUUID();
            runs.set(key!, runKey);
            dungeons.set(runKey, body['dungeonId'] as string);
            return { status: 201, body: {
                protocolVersion: 1, catalogVersion: body['catalogVersion'] ?? ACQUISITION_CATALOG_VERSION, runKey,
                dungeonId: body['dungeonId'], floors: 3, grantedAt: new Date().toISOString(),
                slotsUntil: new Date(Date.now() + 12 * HOUR).toISOString(),
                ...(body['numberKey'] && !state.dropsNumber ? { numberKey: body['numberKey'] } : {}),
            } };
        }
        if (path === 'receipts') {
            if (state.receiptStatus !== null) return { status: state.receiptStatus, body: {} };
            const asked = body['items'] as ReceiptRequestItem[];
            if (asked.some(({ kind }) => state.unknownKinds.includes(kind))) return { status: 400, body: { statusCode: 400, message: 'Validation failed' } };
            const results = asked.map((item): ReceiptResult => {
                const code = state.refuse(item);
                if (code) return { outcome: 'refused', entryId: item.entryId, code };
                const receiptKey = receipts.get(item.entryId) ?? crypto.randomUUID();
                receipts.set(item.entryId, receiptKey);
                const dungeonId = dungeons.get(item.runKey) ?? 'tiny-woods';
                const receipt: RecruitReceipt = {
                    receiptKey, entryId: item.entryId, runKey: item.runKey, dungeonId,
                    // A Pit mini boss's comes back a boss's, as the server sends it.
                    kind: item.kind === 'pit-mini' ? 'boss' : item.kind,
                    ...joinedAs(item, dungeonId), gender: item.gender, issuedAt: new Date().toISOString(),
                    registerBy: new Date(Date.now() + 720 * HOUR).toISOString(),
                };
                if (!issued.has(receiptKey)) issued.set(receiptKey, receipt);
                return { outcome: 'issued', entryId: item.entryId, receipt: issued.get(receiptKey)! };
            });
            if (lost()) return 'offline';
            return { status: 201, body: { protocolVersion: 1, results } };
        }
        return { status: 404, body: {} };
    };

    return {
        state,
        reply,
        /** Every receipt issued, by roster id. */
        receipts,
        issued,
        rows,
        runsOpened: () => runs.size,
        asked: (path: 'numbers' | 'runs' | 'receipts' | 'register') => calls.filter(call => call.path === path),
        items: () => calls.filter(call => call.path === 'receipts' && call.body['items']).map(call => call.body['items'] as ReceiptRequestItem[]),
        calls,
    };
}
