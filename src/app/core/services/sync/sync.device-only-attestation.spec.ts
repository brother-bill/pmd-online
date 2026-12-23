import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
    PmdSaveBlobSchema,
    REGISTER_CONFIG,
    SAVE_LIMITS,
    serializedSaveBytes,
    type AttestationPayload,
    type AttestationResponse,
    type PmdSaveBlob,
} from '@singularity/pmd-contracts';
import { DatabaseService } from '../database/database.service';
import { SaveService } from '../save/save.service';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { provideFakeAuthSession, type FakeAuthServer } from '../../../../testing/fake-auth-session';
import { provideFakePmdSave } from '../../../../testing/fake-pmd-save';
import { FakeCollection, FakeDatabaseService } from './restore-db.testing';
import { sameSaveContent } from './save-content';
import { SyncService } from './sync.service';

/**
 * The cached guild attestation stays on this device (doc 93 §3.1, §6 A0).
 *
 * `RegistryService` caches the signed attestation in `pmdTownRecords`, and it
 * lists every sealed Pokémon, about 315 bytes each once stored. Sent inside the
 * save's `townRecords` it alone outgrew `SAVE_LIMITS.townRecordsBytes` at about
 * 830 sealed, and the contract refused the whole save. Over the real
 * `SyncService` and `SaveService` (an in-memory database):
 *
 * - a save built with a full attestation cached (`rosterCap` rows) parses, and
 *   carries every other town record but not the attestation;
 * - the same town records with it in are refused, which is the bug;
 * - a cloud copy from a client before this, attestation and all, is the same
 *   save, and restoring it leaves no cloud attestation on the device.
 */

type Row = Record<string, unknown>;

const uuid = (n: number) => `${n.toString(16).padStart(8, '0')}-1234-4abc-8def-0123456789ab`;

/**
 * A holder-key attestation as api-time signs it, at its real size: the
 * payload is base64 of canonical JSON, one row per sealed Pokémon, and the
 * signature base64 of 64 Ed25519 bytes. Not signed: nothing here verifies it.
 */
function fullAttestation(sealed: number): AttestationResponse {
    const payload: AttestationPayload = {
        user: 7,
        teamName: 'T'.repeat(32),
        rankTier: 9,
        issuedAt: '2026-12-21T12:00:00.000Z',
        expiresAt: '2026-12-22T12:00:00.000Z',
        pokemon: Array.from({ length: sealed }, (_, i) => ({
            id: uuid(i),
            species: 'Urshifu-Rapid-Strike-Gmax',
            dexNo: 892,
            shiny: true,
            mirrorHash: 'f'.repeat(64),
            level: 100,
            moves: ['ten_million_volt_thunderbolt', 'genesis_supernova', 'clangorous_soulblaze', 'splintered_stormshards'],
        })),
        holder: { alg: 'Ed25519', key: `${'A'.repeat(43)}=` },
    };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return { payload: btoa(binary), sig: `${'S'.repeat(86)}==` };
}

describe('SyncService: the cached attestation stays on the device (doc 93 §6 A0)', () => {
    let server: FakeAuthServer;
    let db: FakeDatabaseService;

    beforeEach(() => {
        localStorage.clear();
        server = { user: null, refreshStatus: 401 };
        db = new FakeDatabaseService();
        db.extras['pmdTownRecords'] = new FakeCollection('id');
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                ...provideFakeAuthSession(server),
                ...provideFakePmdSave(() => ({ status: 503, body: {} })),
                { provide: PAGE_RELOAD, useValue: vi.fn() },
                { provide: DatabaseService, useValue: db },
            ],
        });
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        localStorage.clear();
    });

    const save = () => TestBed.inject(SaveService);
    const sync = () => TestBed.inject(SyncService);
    const mainDoc = (blob: PmdSaveBlob) => (blob.townRecords as Row[]).find(doc => doc['id'] === 'main')!;

    async function seedWithAttestation(sealed: number): Promise<AttestationResponse> {
        const attestation = fullAttestation(sealed);
        await save().updateProfile({ teamName: 'Team Local', quizCompletedAt: '2026-11-01T10:00:00.000Z' });
        await save().updateTownRecords({ mutedPeers: ['peer-1'], attestation });
        return attestation;
    }

    it(`builds a save that parses with a ${REGISTER_CONFIG.rosterCap}-row attestation cached`, async () => {
        const attestation = await seedWithAttestation(REGISTER_CONFIG.rosterCap);
        // The device still has it: the registry reads it back from here.
        expect((await save().getTownRecords()).attestation).toEqual(attestation);
        // The evidence of doc 93 §3.1: ~315 bytes a row once stored.
        expect(serializedSaveBytes(attestation)).toBeGreaterThan(300 * REGISTER_CONFIG.rosterCap);

        const blob = await sync().buildSaveBlob();

        expect(PmdSaveBlobSchema.safeParse(blob).success).toBe(true);
        const main = mainDoc(blob);
        expect('attestation' in main).toBe(false);
        expect(main['mutedPeers']).toEqual(['peer-1']);
        expect(serializedSaveBytes(blob.townRecords)).toBeLessThan(SAVE_LIMITS.townRecordsBytes / 2);
    });

    it('would be refused with the attestation in its town records (the bug A0 fixes)', async () => {
        const attestation = await seedWithAttestation(REGISTER_CONFIG.rosterCap);
        const blob = await sync().buildSaveBlob();
        const withIt = (blob.townRecords as Row[]).map(doc => (doc['id'] === 'main' ? { ...doc, attestation } : doc));

        expect(serializedSaveBytes(withIt)).toBeGreaterThan(SAVE_LIMITS.townRecordsBytes);
        expect(PmdSaveBlobSchema.safeParse({ ...blob, townRecords: withIt }).success).toBe(false);
    });

    it('reads a cloud copy that still carries an attestation as the same save', async () => {
        await seedWithAttestation(50);
        const blob = await sync().buildSaveBlob();
        const old = fullAttestation(40);
        const fromOldClient = PmdSaveBlobSchema.parse({
            ...blob,
            townRecords: (blob.townRecords as Row[]).map(doc => (doc['id'] === 'main' ? { ...doc, attestation: old } : doc)),
        });

        expect(sameSaveContent(blob, fromOldClient)).toBe(true);
    });

    it('restores a cloud copy without its attestation, and keeps the rest of the town records', async () => {
        await seedWithAttestation(50);
        const blob = await sync().buildSaveBlob();
        const fromOldClient = PmdSaveBlobSchema.parse({
            ...blob,
            townRecords: (blob.townRecords as Row[]).map(doc =>
                doc['id'] === 'main' ? { ...doc, mutedPeers: ['peer-2'], attestation: fullAttestation(40) } : doc,
            ),
        });

        await save().importBlob(fromOldClient);

        const records = await save().getTownRecords();
        expect(records.attestation ?? null).toBeNull();
        expect(records.mutedPeers).toEqual(['peer-2']);
    });
});
