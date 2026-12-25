import type { HttpRequest } from '@angular/common/http';
import {
    ACQUISITION_CATALOG_VERSION,
    acquisitionSpecies,
    type ReceiptRequestItem,
    type ReceiptResult,
} from '@singularity/pmd-contracts';
import type { PmdApiReply } from './pmd-api-testing';

const HOUR = 60 * 60 * 1000;

/**
 * api-time's side of receipts, for `answerPmdApiAsSent`: a run is one per
 * Idempotency-Key and a receipt one per roster entry, however often they are
 * asked for, as the contract says. Everything else is a 404.
 */
export function fakeReceiptRegister() {
    const runs = new Map<string, string>();
    const receipts = new Map<string, string>();
    const calls: { path: string; key: string | null; body: Record<string, unknown> }[] = [];
    const state = {
        online: true,
        /** Refuse every run with this body. */
        runRefusal: null as Record<string, unknown> | null,
        /** The code an item is refused with, or null for its receipt. */
        refuse: (_item: ReceiptRequestItem): string | null => null,
        /** Answer the receipts route with this status and nothing else. */
        receiptStatus: null as number | null,
        /** Issue the receipts, then lose the answer on its way back, once. */
        loseNextAnswer: false,
    };

    const reply = (request: HttpRequest<unknown>): PmdApiReply => {
        if (!state.online) return 'offline';
        const path = request.url.replace(/^.*?\/pmd\/registry\/acquisition\//, '');
        const key = request.headers.get('Idempotency-Key');
        const body = (request.body ?? {}) as Record<string, unknown>;
        calls.push({ path, key, body });
        if (path === 'runs') {
            if (state.runRefusal) return { status: 400, body: { statusCode: 400, ...state.runRefusal } };
            const runKey = runs.get(key!) ?? crypto.randomUUID();
            runs.set(key!, runKey);
            return { status: 201, body: {
                protocolVersion: 1, catalogVersion: body['catalogVersion'] ?? ACQUISITION_CATALOG_VERSION, runKey,
                dungeonId: body['dungeonId'], floors: 3, grantedAt: new Date().toISOString(),
                slotsUntil: new Date(Date.now() + 12 * HOUR).toISOString(),
            } };
        }
        if (path === 'receipts') {
            if (state.receiptStatus !== null) return { status: state.receiptStatus, body: {} };
            const results = (body['items'] as ReceiptRequestItem[]).map((item): ReceiptResult => {
                const code = state.refuse(item);
                if (code) return { outcome: 'refused', entryId: item.entryId, code };
                const receiptKey = receipts.get(item.entryId) ?? crypto.randomUUID();
                receipts.set(item.entryId, receiptKey);
                const wild = item as Extract<ReceiptRequestItem, { kind: 'wild' }>;
                return { outcome: 'issued', entryId: item.entryId, receipt: {
                    receiptKey, entryId: item.entryId, runKey: item.runKey, kind: item.kind, dungeonId: 'tiny-woods',
                    floor: wild.floor, species: wild.species, dexNo: acquisitionSpecies(wild.species)!.dexNo,
                    shiny: wild.coatDraw !== undefined, gender: item.gender, issuedAt: new Date().toISOString(),
                    registerBy: new Date(Date.now() + 720 * HOUR).toISOString(),
                } };
            });
            if (state.loseNextAnswer) {
                state.loseNextAnswer = false;
                return 'offline';
            }
            return { status: 201, body: { protocolVersion: 1, results } };
        }
        return { status: 404, body: {} };
    };

    return {
        state,
        reply,
        /** Every receipt issued, by roster id. */
        receipts,
        runsOpened: () => runs.size,
        asked: (path: 'runs' | 'receipts') => calls.filter(call => call.path === path),
        items: () => calls.filter(call => call.path === 'receipts').map(call => call.body['items'] as ReceiptRequestItem[]),
        calls,
    };
}
