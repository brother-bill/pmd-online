import { fillWithDefaultSettings } from 'rxdb';
import { checkSchema } from 'rxdb/plugins/dev-mode';
import {
    foldRank,
    pmdHomeSchema,
    pmdLocalSchema,
    RETIRED_SAVE_COLLECTIONS,
    type PmdLocalKind,
    pmdProfileSchema,
    pmdStorageSchema,
    pmdRunStateSchema,
} from './database.schema';
import { SAVE_LIMITS } from '@singularity/pmd-contracts';
import { MOVE_RANK_POINTS_CAP } from '../../../shared/lib/pokemon-data';
import { saveCollections, saveFolds } from './database.service';
import { saveSchemaValidator, type SaveSchema } from './save-validation';
import { RETIRED_SAVE_SCHEMAS, SAVE_SCHEMA_FIXTURE } from './save-schema.fixture';
import type { SaveFold } from './save-fold';

describe('pmdRunStateSchema', () => {
    it('stores theft value without requiring it on legacy saves', () => {
        expect(pmdRunStateSchema.properties.shopTheftValue).toEqual({ type: 'number' });
        expect(pmdRunStateSchema.required).not.toContain('shopTheftValue');
    });

    it('versions shop hostility without requiring it on legacy saves', () => {
        expect(pmdRunStateSchema.properties.shopHostile).toEqual({ type: 'boolean' });
        expect(pmdRunStateSchema.required).not.toContain('shopHostile');
    });

    it('carries an offline SOS code since v9, still optional (doc 16 tier 3)', () => {
        // A new top-level property moves the schema hash, and RxDB refuses
        // to open a stored collection whose hash moved without the version
        // moving too — which is why the version is asserted here and not
        // left to a comment. A save written before codes existed simply has
        // no code, which is exactly what it means.
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(9);
        expect(pmdRunStateSchema.properties.rescueCode).toEqual({ type: ['string', 'null'] });
        expect(pmdRunStateSchema.required).not.toContain('rescueCode');
    });

    it('carries Well rested’s belly bonus since v10, still optional (doc 58 §4.2)', () => {
        // A run parked before Well rested existed was not rested: absent = 0.
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(10);
        expect(pmdRunStateSchema.properties.restedBellyBonus).toEqual({ type: 'number' });
        expect(pmdRunStateSchema.required).not.toContain('restedBellyBonus');
    });
    it('versions frozen-run settlement identity at v11 without requiring it on legacy runs', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(11);
        expect(pmdRunStateSchema.properties.collapseSettlementId).toEqual({ type: 'string', maxLength: 64 });
        expect(pmdRunStateSchema.required).not.toContain('collapseSettlementId');
    });
    it('holds the wallet of a team waiting on an SOS at v23, required of no row (owner 2026-12-23)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(23);
        expect(pmdRunStateSchema.properties.walletAtCollapse).toEqual({ type: 'number', minimum: 0 });
        expect(pmdRunStateSchema.required).not.toContain('walletAtCollapse');
    });
    it('records a parked run’s story descent (v13) without requiring it on legacy runs', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(13);
        expect(pmdRunStateSchema.properties.storyDescentBeat).toEqual({ type: ['string', 'null'] });
        expect(pmdRunStateSchema.required).not.toContain('storyDescentBeat');
    });

    it('records the floors\' coat salt and the shinies knocked out at v20, required of no row (owner 2026-12-19)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(20);
        expect(pmdRunStateSchema.properties.coatSalt).toEqual({ type: 'integer', minimum: 1, maximum: 2147483647 });
        expect(pmdRunStateSchema.properties.coatsTaken.maxItems).toBe(256);
        expect(pmdRunStateSchema.properties.coatsTaken.items).toEqual({ type: 'integer', minimum: 0, maximum: 100000 });
        expect(pmdRunStateSchema.required).not.toContain('coatSalt');
        expect(pmdRunStateSchema.required).not.toContain('coatsTaken');
    });

    it('records the key of the run\'s number at v25, required of no row (doc 28 §3.1.4)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(25);
        expect(pmdRunStateSchema.properties.numberKey).toEqual({ type: 'string', minLength: 36, maxLength: 36 });
        expect(pmdRunStateSchema.required).not.toContain('numberKey');
    });

    it('records a number that came on the way, or from when to ask for one, at v29, required of no row (doc 28 §3.1.4)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(29);
        expect(pmdRunStateSchema.properties.lateNumber.required).toEqual(['numberKey', 'coatSalt', 'fromFloor']);
        for (const field of ['lateNumber', 'numberAskDay']) expect(pmdRunStateSchema.required).not.toContain(field);
    });

    it('records the boss already taken on this run at v21, required of no row (owner 2026-12-23)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(21);
        expect(pmdRunStateSchema.properties.bossTakenFloor).toEqual({ type: 'integer', minimum: 1, maximum: 100000 });
        expect(pmdRunStateSchema.required).not.toContain('bossTakenFloor');
    });

    it('records the floors its shortcuts skipped at v26, required of no row (doc 105)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(26);
        const { shortcuts } = pmdRunStateSchema.properties;
        expect(shortcuts.properties).toEqual({
            skipped: { type: 'integer', minimum: 1, maximum: 100000 },
            landing: { type: 'integer', minimum: 3, maximum: 100000 },
        });
        expect(shortcuts.required).toEqual(['skipped', 'landing']);
        expect(shortcuts.additionalProperties).toBe(false);
        expect(pmdRunStateSchema.required).not.toContain('shortcuts');
    });

    it('records the order a Pit run set out in at v27, required of no row (doc 106 §5.3)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(27);
        const { pitOrder } = pmdRunStateSchema.properties;
        expect(pitOrder.properties).toEqual({
            pitDay: { type: 'string', minLength: 10, maxLength: 10 },
            pitRule: { type: 'integer', minimum: 0, maximum: 1000 },
        });
        expect(pitOrder.required).toEqual(['pitRule']);
        expect(pitOrder.additionalProperties).toBe(false);
        expect(pmdRunStateSchema.required).not.toContain('pitOrder');
    });

    it('records the story guest standing at the park at v19, null for none, without requiring it (bug #7010)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(19);
        const guest = pmdRunStateSchema.properties.storyGuest;
        expect(guest.type).toEqual(['object', 'null']);
        expect(guest.additionalProperties).toBe(false);
        expect(guest.required).toEqual(['id', 'level', 'hp', 'maxHp', 'moves', 'pp']);
        expect(guest.properties.level).toEqual({ type: 'integer', minimum: 1, maximum: 100 });
        expect(guest.properties.moves.maxItems).toBe(4);
        expect(guest.properties.pp.maxItems).toBe(4);
        expect(guest.properties.moveLinks.maxItems).toBe(3);
        expect(guest.properties.id.maxLength).toBe(64);
        expect(pmdRunStateSchema.required).not.toContain('storyGuest');
    });

    it('records a parked run’s café meal at v14 without requiring it on legacy runs (doc 75 §4.3)', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(14);
        expect(pmdRunStateSchema.properties.cafeMeal.required).toEqual(['dish', 'floorsLeft']);
        expect(pmdRunStateSchema.properties.cafeMeal.additionalProperties).toBe(false);
        expect(pmdRunStateSchema.required).not.toContain('cafeMeal');
    });

    it('records the parked floor’s spent trap uses at v15 without requiring them on legacy runs', () => {
        // The Summon Trap is spent after `BALANCE.trapSummonUses` springs
        // (owner 2026-12-02). A resumed floor is rebuilt from its seed, so
        // the count has to be in the row, or the trap comes back armed. A
        // run parked before v15 has no count, which reads as none sprung.
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(15);
        expect(pmdRunStateSchema.properties.trapUses).toEqual({
            type: 'object',
            additionalProperties: { type: 'integer', minimum: 1, maximum: 99 },
        });
        expect(pmdRunStateSchema.required).not.toContain('trapUses');
    });

    it('records the apples\' max-belly raise at v16 without requiring it on legacy runs', () => {
        // Eaten with a full belly, an apple raises the run's max belly (owner
        // 2026-12-06); a resume keeps it. A run parked before v16 had none.
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(16);
        expect(pmdRunStateSchema.properties.maxBellyRaise).toEqual({ type: 'integer', minimum: 0, maximum: 1000 });
        expect(pmdRunStateSchema.required).not.toContain('maxBellyRaise');
    });

    it('carries the unbanked move rank points since v17 without requiring them on legacy runs', () => {
        // Rank points a run earned and has not banked yet ride the quicksave
        // (doc 87 §5), so a reload loses none. A run parked before v17 earned none.
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(17);
        expect(pmdRunStateSchema.properties.moveRankPoints).toEqual({
            type: 'object',
            additionalProperties: { type: 'integer', minimum: 1, maximum: 250 },
        });
        expect(pmdRunStateSchema.required).not.toContain('moveRankPoints');
    });

    it('carries the public seed and its source at v18 (doc 87 §9.2.3), required of no row', () => {
        expect(pmdRunStateSchema.version).toBeGreaterThanOrEqual(18);
        expect(pmdRunStateSchema.properties.publicSeed).toEqual({ type: 'integer', minimum: -2147483648, maximum: 2147483647 });
        expect(pmdRunStateSchema.properties.layoutSource).toEqual({ type: 'string', enum: ['salted', 'offline'] });
        expect(pmdRunStateSchema.required).not.toContain('publicSeed');
        expect(pmdRunStateSchema.required).not.toContain('layoutSource');
    });
});

describe('pmdStorageSchema', () => {
    it('versions durable collapse receipts at v2 without requiring them on legacy storage', () => {
        expect(pmdStorageSchema.version).toBe(3);
        expect(pmdStorageSchema.properties.collapseReceipts).toEqual({ type: 'object', additionalProperties: { type: 'boolean' } });
        expect(pmdStorageSchema.required).toEqual(['itemId', 'qty']);
    });
});

describe('pmdHomeSchema (doc 22 §4)', () => {
    it('is version 2 with id as the only required field', () => {
        // v1 (T2b) retyped `residents` to roster ids (doc 22 §7); nothing
        // had written the field, so the migration is the identity.
        // v2 (W5a) added `terrain`/`house`/`seededTerrains` (doc 33 §3). A new
        // TOP-LEVEL property moves the schema hash, and RxDB will not open a
        // stored collection whose hash moved without the version moving too —
        // which is the whole reason this assertion is here rather than in a
        // comment.
        expect(pmdHomeSchema.version).toBe(2);
        expect(pmdHomeSchema.primaryKey).toBe('id');
        // Everything beyond the id is optional so T2b/T2c writes need no
        // migration — a required field added later would break old saves.
        expect(pmdHomeSchema.required).toEqual(['id']);
    });

    it('carries every doc-22 field, plus doc 33\'s ground', () => {
        expect(Object.keys(pmdHomeSchema.properties)).toEqual([
            'id',
            'tier',
            'visibility',
            'terrain',
            'house',
            'seededTerrains',
            'rooms',
            'placed',
            'residents',
            'updatedAt',
        ]);
    });

    it('stores residents as roster ids, not records (doc 22 §7)', () => {
        expect(pmdHomeSchema.properties.residents.items).toEqual({ type: 'string' });
    });
});

/**
 * The six local-only collections are `pmdLocal` kinds since doc 74's switch.
 * Each kind's sub-schema is what its collection's schema was, so the
 * assertions those collections carried are made on the sub-schema now, and
 * "a fresh collection at version 0" on the schema a pre-merge save holds
 * (the fixture's retired section, which the fold reads such a save under).
 */
const transferRowSchema = pmdLocalSchema.properties.transfer;
const tradeRowSchema = pmdLocalSchema.properties.trade;
const installRowSchema = pmdLocalSchema.properties.install;

describe('pmdLocal kind transfer (doc 22 §5.4; pmdFurnitureTransfers until doc 74)', () => {
    it('was a fresh collection at version 0, keyed by id, which the fold reads as it is', () => {
        expect(RETIRED_SAVE_SCHEMAS['pmdFurnitureTransfers'].schema.version).toBe(0);
        expect(RETIRED_SAVE_SCHEMAS['pmdFurnitureTransfers'].schema.primaryKey).toBe('id');
    });

    it('requires both halves of the read a resumed transfer depends on', () => {
        // `instanceId` answers "did the home write land", `expectOwned`
        // answers "did the inventory write land". A row missing either is a
        // transfer that can only be guessed at, which is the failure this
        // collection exists to remove — so both are required, not optional.
        expect(transferRowSchema.required).toEqual([
            'id',
            'itemId',
            'direction',
            'instanceId',
            'expectOwned',
            'status',
            'createdAt',
        ]);
    });

    it('stores direction, status and outcome as free strings', () => {
        // Same reason `pmdHome.visibility` is a string: a row written by a
        // later build may name an outcome this one has never heard of, and
        // the clamp belongs in code, not in a stored schema.
        for (const field of ['direction', 'status', 'outcome'] as const) {
            expect(transferRowSchema.properties[field]).toEqual({ type: 'string' });
        }
    });
});

describe('pmdLocal kind trade (doc 54 §4.1; pmdTrades until doc 74)', () => {
    it('was a fresh collection at version 0, keyed by id, which the fold reads as it is', () => {
        expect(RETIRED_SAVE_SCHEMAS['pmdTrades'].schema.version).toBe(0);
        expect(RETIRED_SAVE_SCHEMAS['pmdTrades'].schema.primaryKey).toBe('id');
    });

    it('requires the facts a reload reads to roll a trade forward', () => {
        // `out` and `expectOut` are how a reload tells which removals landed,
        // `in` is what the grants credit, `h` what a repeated `give` is
        // answered against. A row missing any of them could only be guessed at.
        expect(tradeRowSchema.required).toEqual([
            'id', 'role', 'phase', 'h', 'out', 'in', 'expectOut', 'peerName', 'peerSpecies', 'createdAt',
        ]);
    });

    it('stores role and phase as free strings', () => {
        // The clamp belongs in code (TradeLedgerService leaves a row it
        // cannot read alone), as `pmdFurnitureTransfers.status` does.
        for (const field of ['role', 'phase'] as const) {
            expect(tradeRowSchema.properties[field]).toEqual({ type: 'string' });
        }
    });
});

describe('pmdLocal kind install (#3524; pmdInstall until doc 74)', () => {
    it('was a fresh collection at version 0, keyed by id, which the fold reads as it is', () => {
        expect(RETIRED_SAVE_SCHEMAS['pmdInstall'].schema.version).toBe(0);
        expect(RETIRED_SAVE_SCHEMAS['pmdInstall'].schema.primaryKey).toBe('id');
    });

    it('requires the id and when it was minted, and lets sentAt be null until it is acknowledged', () => {
        expect(installRowSchema.required).toEqual(['id', 'installId', 'createdAt']);
        expect(installRowSchema.properties.sentAt).toEqual({ type: ['string', 'null'] });
    });
});

describe('pmdProfileSchema (doc 22 §1.1: the deed receipt; #2027: the thank-you journal)', () => {
    it('is version 7 and requires neither receipt nor rank points of older saves', () => {
        // A new TOP-LEVEL property moves the schema hash, and RxDB refuses to
        // open a stored collection whose hash moved without the version — the
        // same reason pmdHome asserts its own. v5 added `deedPurchase` and v6
        // `rescueThanksJournal`, so a save that predates either migrates by
        // the identity: no deed loan in flight and no thank-you ever sent or
        // received, which is exactly what "absent" means.
        // v7 added `moveRanks` (doc 87 §5): absent = no rank points.
        expect(pmdProfileSchema.version).toBe(7);
        expect(pmdProfileSchema.required).not.toContain('deedPurchase');
        expect(pmdProfileSchema.required).not.toContain('rescueThanksJournal');
        expect(pmdProfileSchema.required).not.toContain('moveRanks');
    });

    it('stores move rank points as whole numbers up to rank 5\'s threshold, the cloud contract\'s bound', () => {
        expect(pmdProfileSchema.properties.moveRanks).toEqual({
            type: 'object',
            additionalProperties: { type: 'integer', minimum: 0, maximum: SAVE_LIMITS.moveRankPointsMax },
        });
        expect(MOVE_RANK_POINTS_CAP).toBe(SAVE_LIMITS.moveRankPointsMax);
    });

    it('stores the thank-you journal free-form; the contracts schema validates it on read', () => {
        expect(pmdProfileSchema.properties.rescueThanksJournal).toEqual({ type: 'object' });
    });

    it('stores the receipt as a free-form object, like storyFlags', () => {
        // Declared sub-properties would cost a profile version for each field
        // the receipt ever grows, and the clamp belongs in code:
        // `readDeedReceipt` validates every record before it credits money.
        expect(pmdProfileSchema.properties.deedPurchase).toEqual({ type: 'object' });
    });
});

describe('pmdLocalSchema v0 (doc 74 §4.2)', () => {
    const AT = '2026-12-20T00:00:00.000Z';
    /** One valid row per kind, a field its sub-schema requires, and a field given the wrong type. */
    const KINDS: { kind: PmdLocalKind; row: Record<string, unknown>; required: string; wrongType: [string, unknown] }[] = [
        {
            kind: 'grant',
            row: { id: 'mission:m1:reward', itemId: 'oran_berry', qty: 2, source: 'loot', status: 'queued', createdAt: AT },
            required: 'status',
            wrongType: ['qty', '2'],
        },
        {
            kind: 'unlock',
            row: { id: 'u1', kind: 'zone', unlockId: 'tiny-woods', occurredAt: AT, snapshot: {}, status: 'queued' },
            required: 'snapshot',
            wrongType: ['snapshot', 'none'],
        },
        {
            kind: 'transfer',
            row: { id: 't1', itemId: 'lamp', direction: 'to-home', instanceId: 'i1', expectOwned: 2, status: 'open', createdAt: AT },
            required: 'expectOwned',
            wrongType: ['expectOwned', '2'],
        },
        {
            kind: 'trade',
            row: {
                id: 'abcdefghijklmnopqrstuv', role: 'partner', phase: 'committing', h: 7, out: [], in: [['oran_berry', 1]],
                expectOut: {}, peerName: 'Pip', peerSpecies: 'pikachu', createdAt: 1_766_188_800_000,
            },
            required: 'expectOut',
            // A grant's and a transfer's `createdAt` is ISO; a trade's is epoch ms.
            wrongType: ['createdAt', AT],
        },
        {
            kind: 'install',
            row: { id: 'main', installId: '3f6c1f7e-0000-4000-8000-000000000000', createdAt: AT, sentAt: null },
            required: 'installId',
            wrongType: ['sentAt', 5],
        },
        {
            kind: 'quiz',
            row: { id: 'q1-1', questionId: 'q1', selectedOption: 2, timestamp: AT },
            required: 'selectedOption',
            wrongType: ['selectedOption', '2'],
        },
    ];
    /** The save's own validator (z-schema), on the schema as a storage instance receives it. */
    const validate = saveSchemaValidator(fillWithDefaultSettings(pmdLocalSchema as unknown as SaveSchema));
    const stored = (kind: string, ref: string, body: Record<string, unknown>): Record<string, unknown> => ({
        key: `${kind}|${ref}`,
        kind,
        ref,
        ...body,
        _deleted: false,
        _rev: '1-a',
        _meta: { lwt: 1 },
        _attachments: {},
    });

    it('passes RxDB dev-mode\'s schema check, composite key and field names included', () => {
        expect(() => checkSchema(pmdLocalSchema as Parameters<typeof checkSchema>[0])).not.toThrow();
        expect(pmdLocalSchema.version).toBe(0);
        expect(pmdLocalSchema.primaryKey).toEqual({ key: 'key', fields: ['kind', 'ref'], separator: '|' });
        expect(pmdLocalSchema.required).toEqual(['key', 'kind', 'ref']);
        expect(pmdLocalSchema.indexes).toEqual(['kind']);
    });

    it('has one sub-object per retired collection\'s kind, plus the free-form orphan', () => {
        expect(Object.keys(pmdLocalSchema.properties)).toEqual([
            'key', 'kind', 'ref', 'grant', 'unlock', 'transfer', 'trade', 'install', 'quiz', 'orphan',
        ]);
        expect(RETIRED_SAVE_COLLECTIONS.map(c => c.kind).sort()).toEqual(KINDS.map(k => k.kind).sort());
        expect(pmdLocalSchema.properties.orphan).toEqual({ type: 'object' });
    });

    it.each(KINDS)('$kind: the save\'s validator takes a valid row', ({ kind, row }) => {
        expect(validate(stored(kind, String(row['id']), { [kind]: row }))).toEqual([]);
    });

    it.each(KINDS)('$kind: the validator enforces the sub-object\'s required ($required)', ({ kind, row, required }) => {
        const { [required]: _dropped, ...missing } = row;
        expect(validate(stored(kind, String(row['id']), { [kind]: missing }))).not.toEqual([]);
    });

    it.each(KINDS)('$kind: the validator rejects a wrong type ($wrongType.0)', ({ kind, row, wrongType: [field, value] }) => {
        expect(validate(stored(kind, String(row['id']), { [kind]: { ...row, [field]: value } }))).not.toEqual([]);
    });

    it.each(KINDS)('$kind: a row with no $kind sub-object still validates, so localRows must be the only writer (doc 74 §4.2)', ({ kind, row }) => {
        // Nothing in the schema ties `kind` to its sub-object, and the form
        // that would (oneOf over the kinds) is a keyword save-validation.spec
        // refuses. local-rows.spec.ts pins that every row localRows writes
        // carries its kind's sub-object, and that the fake refuses one without.
        expect(validate(stored(kind, String(row['id']), {}))).toEqual([]);
    });

    it('the top level still needs its key, kind and ref; an orphan is free-form', () => {
        const { ref: _ref, ...noRef } = stored('orphan', 'pmdTrades:1a2b3c4d', { orphan: { from: 'pmdTrades', raw: { x: 1 } } });
        expect(validate(noRef)).not.toEqual([]);
        expect(validate(stored('orphan', 'pmdTrades:1a2b3c4d', { orphan: { from: 'pmdTrades', raw: { x: 1 } } }))).toEqual([]);
    });
});

describe('RETIRED_SAVE_COLLECTIONS (doc 74 §4.4, §5.2, §5.3)', () => {
    it('names the six local-only collections in fold order, grants last', () => {
        expect(RETIRED_SAVE_COLLECTIONS.map(c => [c.name, c.kind])).toEqual([
            ['quizAnswers', 'quiz'],
            ['pmdInstall', 'install'],
            ['pmdUnlockLedger', 'unlock'],
            ['pmdFurnitureTransfers', 'transfer'],
            ['pmdTrades', 'trade'],
            ['pmdPendingGrants', 'grant'],
        ]);
    });

    it('the switch registered pmdLocal in their place, and none of the six (doc 74 §8.4)', () => {
        const registered = Object.keys(saveCollections({ info: () => undefined }));
        expect(registered).toContain('pmdLocal');
        expect(RETIRED_SAVE_COLLECTIONS.map(c => c.name).filter(name => registered.includes(name))).toEqual([]);
    });

    it('the fixture\'s retired section holds each, in the same order (else: pnpm run generate:save-schema-fixture)', () => {
        expect(Object.entries(RETIRED_SAVE_SCHEMAS).map(([name, entry]) => [name, entry.kind])).toEqual(
            RETIRED_SAVE_COLLECTIONS.map(c => [c.name, c.kind]),
        );
        // Retired, so no longer a collection the fixture tracks today; each
        // schema is the one a commit last held (a save from before the switch
        // was written with it), not one the generator could not find.
        expect(RETIRED_SAVE_COLLECTIONS.map(c => c.name).filter(name => name in SAVE_SCHEMA_FIXTURE)).toEqual([]);
        expect(Object.entries(RETIRED_SAVE_SCHEMAS).filter(([, entry]) => !entry.commit).map(([name]) => name)).toEqual([]);
    });

    it('each kind\'s sub-schema is the retired schema\'s own properties and required, so every stored row folds', () => {
        for (const { name, kind } of RETIRED_SAVE_COLLECTIONS) {
            const retired = RETIRED_SAVE_SCHEMAS[name].schema;
            expect(pmdLocalSchema.properties[kind], name).toEqual({
                type: 'object',
                properties: retired.properties,
                required: retired['required'],
            });
        }
    });

    it('saveFolds() is a SaveFold into pmdLocal for each, in fold order (quiz, install, unlock, transfer, trade, grant)', () => {
        const folds: SaveFold[] = saveFolds();
        expect(folds.map(f => [f.from, f.into, f.kind])).toEqual(RETIRED_SAVE_COLLECTIONS.map(c => [c.name, 'pmdLocal', c.kind]));
        expect(folds.map(f => f.ref({ id: 'r1', status: 'queued' }))).toEqual(Array(6).fill('r1'));
        expect(folds.map(f => f.precedence({ status: 'settled', phase: 'done' }))).toEqual([0, 0, Number.NaN, 1, 2, 2]);
    });

    const precedenceOf = (kind: PmdLocalKind) => RETIRED_SAVE_COLLECTIONS.find(c => c.kind === kind)!.precedence;
    /** The fold engine's own test (`settleConflict` in `save-fold.ts`): strictly higher replaces. */
    const replaces = (precedence: Parameters<typeof foldRank>[0], incoming: Record<string, unknown>, existing: Record<string, unknown>) =>
        foldRank(precedence)(incoming) > foldRank(precedence)(existing);

    it.each([
        ['grant', 'status', 'queued', 'delivering', true],
        ['grant', 'status', 'delivering', 'settled', true],
        ['grant', 'status', 'queued', 'settled', true],
        ['grant', 'status', 'settled', 'queued', false],
        ['grant', 'status', 'settled', 'settled', false],
        ['transfer', 'status', 'open', 'settled', true],
        ['transfer', 'status', 'settled', 'open', false],
        ['unlock', 'status', 'queued', 'sent', true],
        ['unlock', 'status', 'sent', 'queued', false],
        ['trade', 'phase', 'escrowing', 'escrowed', true],
        ['trade', 'phase', 'committing', 'committed', true],
        ['trade', 'phase', 'escrowed', 'refunded', true],
        ['trade', 'phase', 'committed', 'void', true],
        ['trade', 'phase', 'escrowing', 'committing', false],
        ['trade', 'phase', 'done', 'reclaimed', false],
        ['trade', 'phase', 'done', 'escrowing', false],
    ] as const)('%s: %s %s, then a fold brings %s: replaced = %s', (kind, field, existing, incoming, replaced) => {
        expect(replaces(precedenceOf(kind), { [field]: incoming }, { [field]: existing })).toBe(replaced);
    });

    it('an install id or a quiz answer already there is kept, whatever comes in', () => {
        expect(precedenceOf('install')).toBeNull();
        expect(precedenceOf('quiz')).toBeNull();
        expect(replaces(null, { installId: 'b' }, { installId: 'a' })).toBe(false);
    });

    it('a value this build does not rank keeps the existing row, either way round', () => {
        const grant = precedenceOf('grant');
        expect(replaces(grant, { status: 'settled' }, { status: 'escheated' })).toBe(false);
        expect(replaces(grant, { status: 'escheated' }, { status: 'queued' })).toBe(false);
        expect(replaces(grant, { status: 'toString' }, { status: 'queued' })).toBe(false);
        expect(replaces(grant, {}, { status: 'queued' })).toBe(false);
    });
});
