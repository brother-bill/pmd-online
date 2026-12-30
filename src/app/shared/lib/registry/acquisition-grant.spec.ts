import {
    ACQUISITION_ERROR_CODES,
    type AcquisitionSlotGrant,
    type RegisteredPokemon,
} from '@singularity/pmd-contracts';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import {
    ACQUISITION_REFUSAL_KEYS,
    ACQUISITION_REFUSAL_UNKNOWN_KEY,
    acquisitionRefusalKey,
    grantAnswersAsk,
    grantMatchesEntry,
    parseAcquisitionCatalogVersion,
    parseAcquisitionCode,
    receiptFitsEntry,
    receiptMatchesGrant,
    rowRegistersReceipt,
    type SlotAsk,
} from './acquisition-grant';
import { redemptionExpired, REDEMPTION_GRACE_MS } from './registry-queue';

const KEY = '0b5f7c1e-8a2d-4c3b-9e6f-1a2b3c4d5e6f';

const grant = (overrides: Partial<AcquisitionSlotGrant> = {}): AcquisitionSlotGrant => ({
    protocolVersion: 1,
    catalogVersion: 'a'.repeat(64),
    runKey: '11111111-2222-4333-8444-555555555555',
    slotKey: '66666666-7777-4888-8999-aaaaaaaaaaaa',
    acquisitionKey: KEY,
    species: 'Whismur',
    dexNo: 293,
    shiny: false,
    gender: 'F',
    floor: 3,
    grantedAt: '2026-10-16T10:00:00.000Z',
    redeemBy: '2026-10-18T10:00:00.000Z',
    ...overrides,
});

const entry = (overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id: KEY,
    acquisitionKey: KEY,
    species: 'Whismur',
    dexNo: 293,
    level: 4,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    gender: 'F',
    origin: 'wild',
    recruitedAt: '2026-10-16T10:00:01.000Z',
    ...overrides,
});

const ask = (overrides: Partial<SlotAsk> = {}): SlotAsk => ({
    runKey: grant().runKey,
    floor: 3,
    species: 'Whismur',
    dexNo: 293,
    gender: { male: 0.5 },
    ...overrides,
});

describe('acquisition grant rules (doc 28 §3.1)', () => {
    describe('refusal lines', () => {
        it('names a line for every code the contract can send, and one for a code it cannot', () => {
            expect(Object.keys(ACQUISITION_REFUSAL_KEYS).sort()).toEqual([...ACQUISITION_ERROR_CODES].sort());
            for (const code of ACQUISITION_ERROR_CODES) {
                expect(acquisitionRefusalKey(code)).toBe(`story.register.${code}`);
            }
            expect(acquisitionRefusalKey(null)).toBe(ACQUISITION_REFUSAL_UNKNOWN_KEY);
        });

        it('reads the code from either body api-time answers with, and nothing else', () => {
            expect(parseAcquisitionCode({ statusCode: 400, message: 'acquisition.day-cap' })).toBe(
                'acquisition.day-cap',
            );
            expect(parseAcquisitionCode({ code: 'acquisition.grant-expired', message: 'Gone' })).toBe(
                'acquisition.grant-expired',
            );
            expect(parseAcquisitionCode({ message: 'Bad Request' })).toBeNull();
            expect(parseAcquisitionCode({ message: 'acquisition.something-new' })).toBeNull();
            expect(parseAcquisitionCode(null)).toBeNull();
            expect(parseAcquisitionCode('acquisition.day-cap')).toBeNull();
        });

        it('reads the server\'s catalog version out of a catalog-mismatch body (#7062), or null', () => {
            const catalog = 'e'.repeat(64);
            expect(
                parseAcquisitionCatalogVersion({ statusCode: 400, code: 'acquisition.catalog-mismatch', catalogVersion: catalog }),
            ).toBe(catalog);
            // An api-time from before #7062 sends none; anything not a catalog version is not repeated.
            expect(parseAcquisitionCatalogVersion({ statusCode: 400, message: 'acquisition.catalog-mismatch' })).toBeNull();
            expect(parseAcquisitionCatalogVersion({ catalogVersion: 'E'.repeat(64) })).toBeNull();
            expect(parseAcquisitionCatalogVersion({ catalogVersion: 'e'.repeat(63) })).toBeNull();
            expect(parseAcquisitionCatalogVersion({ catalogVersion: 42 })).toBeNull();
            expect(parseAcquisitionCatalogVersion(null)).toBeNull();
            expect(parseAcquisitionCatalogVersion(catalog)).toBeNull();
        });
    });

    describe('grantAnswersAsk — the offer shows only the grant for what was asked', () => {
        it('takes a grant for this run, floor, species and dex number', () => {
            expect(grantAnswersAsk(grant(), ask())).toBe(true);
        });

        it.each<[string, Partial<AcquisitionSlotGrant>]>([
            ['another run', { runKey: '99999999-2222-4333-8444-555555555555' }],
            ['another floor', { floor: 4 }],
            ['another species', { species: 'Loudred' }],
            ['another dex number', { dexNo: 294 }],
            ['one key for both slot and row', { acquisitionKey: grant().slotKey }],
        ])('drops a grant naming %s', (_label, overrides) => {
            expect(grantAnswersAsk(grant(overrides), ask())).toBe(false);
        });

        it('holds the gender to what the species can be', () => {
            expect(grantAnswersAsk(grant({ gender: null }), ask())).toBe(false);
            expect(grantAnswersAsk(grant({ gender: null }), ask({ gender: 'N' }))).toBe(true);
            expect(grantAnswersAsk(grant({ gender: 'F' }), ask({ gender: 'N' }))).toBe(false);
            expect(grantAnswersAsk(grant({ gender: 'F' }), ask({ gender: 'M' }))).toBe(false);
            expect(grantAnswersAsk(grant({ gender: 'M' }), ask({ gender: 'M' }))).toBe(true);
        });
    });

    describe('grantMatchesEntry — a grant seals only the Pokémon it was accepted as', () => {
        it('matches the entry written from the grant', () => {
            expect(grantMatchesEntry(grant(), entry())).toBe(true);
            expect(grantMatchesEntry(grant({ shiny: true }), entry({ shiny: true }))).toBe(true);
            expect(grantMatchesEntry(grant({ gender: null }), entry({ gender: undefined }))).toBe(true);
        });

        it.each<[string, Partial<PmdRosterEntry>]>([
            ['another species (evolved since)', { species: 'Loudred' }],
            ['another coat', { shiny: true }],
            ['another gender', { gender: 'M' }],
            ['no gender where one was granted', { gender: undefined }],
            ['no acquisitionKey (a local recruit)', { acquisitionKey: undefined }],
            ['another id', { id: 'whismur-1760000000000' }],
        ])('refuses an entry with %s', (_label, overrides) => {
            expect(grantMatchesEntry(grant(), entry(overrides))).toBe(false);
        });

        it('takes one that has evolved since, where asked to, and nothing else with it', () => {
            for (const species of ['Whismur', 'Loudred', 'Exploud']) {
                expect(grantMatchesEntry(grant(), entry({ species }), true)).toBe(true);
            }
            expect(grantMatchesEntry(grant(), entry({ species: 'Rattata' }), true)).toBe(false);
            expect(grantMatchesEntry(grant({ species: 'Loudred' }), entry({ species: 'Whismur' }), true)).toBe(false);
            expect(grantMatchesEntry(grant(), entry({ species: 'Loudred', shiny: true }), true)).toBe(false);
            expect(grantMatchesEntry(grant(), entry({ species: 'Loudred', gender: 'M' }), true)).toBe(false);
        });

        it('takes a Shedinja that lost its Nincada’s gender, and no other entry with none', () => {
            const nincada = grant({ species: 'Nincada', dexNo: 290 });
            expect(grantMatchesEntry(nincada, entry({ species: 'Shedinja', gender: undefined }), true)).toBe(true);
            // One from before the gender was cleared still says the granted one.
            expect(grantMatchesEntry(nincada, entry({ species: 'Shedinja' }), true)).toBe(true);
            expect(grantMatchesEntry(nincada, entry({ species: 'Shedinja', gender: 'M' }), true)).toBe(false);
            expect(grantMatchesEntry(nincada, entry({ species: 'Ninjask', gender: undefined }), true)).toBe(false);
            expect(grantMatchesEntry(nincada, entry({ species: 'Nincada', gender: undefined }), true)).toBe(false);
        });

        it('still takes a male Salazzle from before only females evolved', () => {
            const salandit = grant({ species: 'Salandit', dexNo: 757, gender: 'M' });
            expect(grantMatchesEntry(salandit, entry({ species: 'Salazzle', gender: 'M' }), true)).toBe(true);
        });
    });

    describe('receiptMatchesGrant', () => {
        const row = (overrides: Partial<RegisteredPokemon> = {}): RegisteredPokemon => ({
            id: KEY,
            holder: 'roster',
            species: 'Whismur',
            dexNo: 293,
            shiny: false,
            gender: 'F',
            origin: 'recruit',
            status: 'active',
            mirror: null,
            mirrorHash: null,
            releasedAt: null,
            createdAt: '2026-10-16T10:00:02.000Z',
            ...overrides,
        });

        it('takes the live recruit row the grant reserved', () => {
            expect(receiptMatchesGrant(row(), grant())).toBe(true);
            expect(receiptMatchesGrant(row({ holder: 'vault' }), grant())).toBe(true);
        });

        it.each<[string, Partial<RegisteredPokemon>]>([
            ['another id', { id: '0b5f7c1e-8a2d-4c3b-9e6f-000000000000' }],
            ['a released row', { status: 'released' }],
            ['a listed row', { holder: 'listing' }],
            ['another origin', { origin: 'raid' }],
            ['another species', { species: 'Loudred' }],
            ['another dex number', { dexNo: 294 }],
            ['another coat', { shiny: true }],
            ['another gender', { gender: 'M' }],
        ])('refuses %s', (_label, overrides) => {
            expect(receiptMatchesGrant(row(overrides), grant())).toBe(false);
        });
    });

    describe('redemptionExpired', () => {
        const queued = (redeemBy: string) => ({
            idempotencyKey: 'k',
            queuedAt: '2026-10-16T10:00:00.000Z',
            body: { redeemBy },
        });

        it('keeps a redemption until a full day past redeemBy, then retires it', () => {
            const by = Date.parse('2026-10-18T10:00:00.000Z');
            expect(redemptionExpired(queued('2026-10-18T10:00:00.000Z'), new Date(by + 1))).toBe(false);
            expect(
                redemptionExpired(queued('2026-10-18T10:00:00.000Z'), new Date(by + REDEMPTION_GRACE_MS)),
            ).toBe(false);
            expect(
                redemptionExpired(queued('2026-10-18T10:00:00.000Z'), new Date(by + REDEMPTION_GRACE_MS + 1)),
            ).toBe(true);
        });

        it('retires a redemption whose redeemBy is not a time', () => {
            expect(redemptionExpired(queued('soon'), new Date())).toBe(true);
        });
    });
});

describe('a receipt and its Pokémon (§3.1.17)', () => {
    const receipt = { entryId: 'a', species: 'Whismur', shiny: false };
    const entry = { id: 'a', species: 'Whismur' } as PmdRosterEntry;

    it('is the one it names, in its coat, as it joined or evolved since', () => {
        expect(receiptFitsEntry(receipt, entry)).toBe(true);
        expect(receiptFitsEntry(receipt, { ...entry, species: 'Exploud' })).toBe(true);
        expect(receiptFitsEntry(receipt, { ...entry, id: 'b' })).toBe(false);
        expect(receiptFitsEntry(receipt, { ...entry, shiny: true })).toBe(false);
        expect(receiptFitsEntry(receipt, { ...entry, species: 'Pikachu' })).toBe(false);
        // Never backwards: what joined as a Loudred is no Whismur
        expect(receiptFitsEntry({ ...receipt, species: 'Loudred' }, entry)).toBe(false);
    });

    it('is registered by a living row of ours that is that Pokémon', () => {
        const row = { species: 'Whismur', shiny: false, origin: 'recruit', status: 'active', holder: 'roster' } as RegisteredPokemon;
        expect(rowRegistersReceipt(row, receipt)).toBe(true);
        for (const over of [{ status: 'released' }, { holder: 'listing' }, { origin: 'raid' }, { shiny: true }, { species: 'Pikachu' }]) {
            expect(rowRegistersReceipt({ ...row, ...over } as RegisteredPokemon, receipt), JSON.stringify(over)).toBe(false);
        }
    });
});
