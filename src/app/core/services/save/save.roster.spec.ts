import { TestBed } from '@angular/core/testing';
import { PmdSaveBlobSchema, registerEvolution } from '@singularity/pmd-contracts';
import type { AcquisitionSlotGrant, Withdrawal } from '@singularity/pmd-contracts';
import { RosterFullError, SaveService } from './save.service';
import { DatabaseService } from '../database/database.service';
import { FakeCollection } from '../database/database.testing';
import { BALANCE } from '../../../shared/config/balance.config';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import {
    applyRosterQuery,
    defaultRosterFilters,
    ROSTER_SORTS,
} from '../../../shared/lib/roster/roster-query';
import type { RosterFilters } from '../../../shared/lib/roster/roster-query';
import { speciesOfType } from '../../../shared/lib/roster/species-filter';
import type { PmdProfile, PmdRosterEntry } from '../database/database.service';
import { RosterIdentityService } from './roster-identity.service';
import { createRosterStats } from '../../../features/dungeon/lib/turn-system/entity-stats-factory';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';
import { hourFormFixedFlag } from '../../../shared/config/hour-form-rule';

const entry = (overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id: 'pikachu-1',
    species: 'Pikachu',
    dexNo: 25,
    level: 12,
    xp: 0,
    moves: [],
    heldItem: null,
    partySlot: -1,
    isBossRecruit: false,
    recruitedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
});

const profile = (overrides: Partial<PmdProfile> = {}): PmdProfile => ({
    id: 'main',
    teamName: 'Rescue Team',
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
});

function setup(roster: PmdRosterEntry[], p: PmdProfile = profile()) {
    const collections = {
        pmdRoster: new FakeCollection<PmdRosterEntry & Record<string, unknown>>(
            'id',
            roster as (PmdRosterEntry & Record<string, unknown>)[],
        ),
        pmdProfile: new FakeCollection<PmdProfile & Record<string, unknown>>('id', [
            p as PmdProfile & Record<string, unknown>,
        ]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
    };
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => collections, listRunStates: async () => [] },
            },
        ],
    });
    return { save: TestBed.inject(SaveService), collections };
}

describe('SaveService — roster cap (doc 28 §4)', () => {
    it('has room below the cap and none at it', async () => {
        const nearlyFull = Array.from({ length: BALANCE.rosterCap - 1 }, (_, i) =>
            entry({ id: `mon-${i}` }),
        );
        const { save } = setup(nearlyFull);

        expect(await save.getRosterCount()).toBe(BALANCE.rosterCap - 1);
        expect(await save.canAddToRoster()).toBe(true);

        await save.addToRoster('Eevee', 5, { origin: 'wild' });
        expect(await save.getRosterCount()).toBe(BALANCE.rosterCap);
        expect(await save.canAddToRoster()).toBe(false);
    });

    it('never writes a Pokémon above MAX_LEVEL, whatever level it joins at (Discord 2026-12-12)', async () => {
        const { save } = setup([]);

        const prize = await save.addToRoster('Giratina', 105, { origin: 'boss', toStorage: true });
        const wild = await save.addToRoster('Eevee', 42, { origin: 'wild' });

        expect(prize.level).toBe(MAX_LEVEL);
        expect(wild.level).toBe(42);
        expect((await save.getRoster()).find(r => r.id === prize.id)?.level).toBe(MAX_LEVEL);
    });

    describe('the paths that used to skip the check (doc 93 §5.3)', () => {
        const fullRoster = () => Array.from({ length: BALANCE.rosterCap }, (_, i) => entry({ id: `mon-${i}` }));
        const vaultPikachu = (id = 'srv-7f3a-pikachu'): Withdrawal => ({
            id: 9,
            kind: 'pokemon',
            status: 'claimed',
            claimedAt: '2026-12-21T00:00:00.000Z',
            ackedAt: null,
            payload: {
                kind: 'pokemon',
                pokemon: {
                    id,
                    holder: 'vault',
                    species: 'Pikachu',
                    dexNo: 25,
                    shiny: false,
                    gender: 'F',
                    origin: 'raid',
                    status: 'active',
                    mirror: null,
                    mirrorHash: null,
                    releasedAt: null,
                    createdAt: '2026-12-20T00:00:00.000Z',
                },
            },
        });

        it('a Trade Post or parcel Pokémon waits at the Post, its ack unclaimed', async () => {
            const { save } = setup(fullRoster());
            expect(await save.applyVaultWithdrawal(vaultPikachu())).toEqual({ applied: false, reason: 'roster-full' });
            expect(await save.getRosterCount()).toBe(BALANCE.rosterCap);
            // Unclaimed here, so the recovery list brings it back once there is room.
            expect(await save.hasCollected(9)).toBe(false);
        });

        it('a withdrawal this roster already holds takes no room, so its replay lands', async () => {
            const roster = fullRoster();
            roster[0] = entry({ id: 'srv-7f3a-pikachu' });
            const { save } = setup(roster);
            expect(await save.applyVaultWithdrawal(vaultPikachu())).toEqual({
                applied: true,
                kind: 'pokemon',
                rosterId: 'srv-7f3a-pikachu',
            });
            expect(await save.getRosterCount()).toBe(BALANCE.rosterCap);
        });

        it('lands once a place is free', async () => {
            const { save } = setup(fullRoster().slice(1));
            expect(await save.applyVaultWithdrawal(vaultPikachu())).toMatchObject({ applied: true, kind: 'pokemon' });
            expect(await save.getRosterCount()).toBe(BALANCE.rosterCap);
        });

        it('a quiz retake brings no starter, and writes nothing', async () => {
            const hero = profile({ heroRosterId: 'mon-0', quizCompletedAt: '2026-09-01T00:00:00.000Z', quizNature: 'Brave' });
            const { save } = setup(fullRoster(), hero);
            await expect(save.completeQuiz('Sassy', 'Riolu')).rejects.toBeInstanceOf(RosterFullError);
            expect(await save.getRosterCount()).toBe(BALANCE.rosterCap);
            expect(await save.getProfile()).toMatchObject({ heroRosterId: 'mon-0', quizNature: 'Brave' });
        });

        it('a retake below the cap still brings its starter', async () => {
            const hero = profile({ heroRosterId: 'mon-0', quizCompletedAt: '2026-09-01T00:00:00.000Z', quizNature: 'Brave' });
            const { save } = setup(fullRoster().slice(1), hero);
            const riolu = await save.completeQuiz('Sassy', 'Riolu');
            expect(riolu.species).toBe('Riolu');
            // It leads, from storage when the party was full.
            expect(riolu.partySlot).toBe(0);
            expect((await save.getLeader())?.id).toBe(riolu.id);
            expect(await save.getRosterCount()).toBe(BALANCE.rosterCap);
        });
    });

    it('reports usage for the cap meter', async () => {
        const { save } = setup([entry({ id: 'a' }), entry({ id: 'b' })]);
        expect(await save.getRosterUsage()).toEqual({
            used: 2,
            cap: BALANCE.rosterCap,
            free: BALANCE.rosterCap - 2,
        });
    });

    it('stamps the origin so the Register page can say where it came from', async () => {
        const { save } = setup([]);
        const wild = await save.addToRoster('Eevee', 5, { origin: 'wild' });
        expect(wild.origin).toBe('wild');
        // Absent origin stays absent — 'unfiled' is derived, never written
        const legacy = await save.addToRoster('Bulbasaur', 5);
        expect(legacy.origin).toBeUndefined();
    });
});

describe('SaveService — evolution identity and fresh-run stats', () => {
    it('replaces Squirtle with canonical Wartortle everywhere and survives a reload', async () => {
        const original = entry({
            id: 'starter',
            species: 'Squirtle',
            dexNo: 7,
            level: 16,
            xp: 4096,
            moves: ['Tackle', 'Tail Whip', 'Water Gun'],
            heldItem: 'power_band',
            partySlot: 0,
            iq: 0,
            statBoosts: { atk: 3, def: 2, maxHp: 5 },
        });
        const { save } = setup([original]);
        const originalBefore = {
            ...original,
            moves: [...original.moves],
            statBoosts: { ...original.statBoosts },
        };
        const identity = TestBed.inject(RosterIdentityService);
        const changes: Parameters<RosterIdentityService['publish']>[0][] = [];
        identity.changes.subscribe(change => changes.push(change));

        // The caller's number is deliberately wrong: species data owns this
        // pair, so no evolution path can persist "Wartortle, dex 999".
        const evolved = await save.applyEvolution('starter', 'Wartortle', 999);

        expect(evolved).toEqual({ ...originalBefore, species: 'Wartortle', dexNo: 8 });
        expect(changes).toEqual([{ before: originalBefore, after: evolved }]);

        // A new service instance models reload: no in-memory evolution state
        // is needed to recover either the identity or its earned bonuses.
        const reloaded = TestBed.runInInjectionContext(() => new SaveService());
        expect(await reloaded.getLeader()).toEqual(evolved);

        const before = createRosterStats(originalBefore);
        const after = createRosterStats(evolved!);
        // Gen-9's current stat calculator at level 16 (IV 15, EV 0), then the
        // persisted +3 Atk/+2 Def/+5 HP. Evolution is not a level-up and does
        // not invent a second growth rule.
        expect(before).toMatchObject({
            hp: 47,
            maxHp: 47,
            atk: 25,
            def: 30,
            spAtk: 23,
            spDef: 27,
            speed: 21,
            level: 16,
            xp: 4096,
        });
        expect(after).toMatchObject({
            hp: 52,
            maxHp: 52,
            atk: 30,
            def: 35,
            spAtk: 28,
            spDef: 33,
            speed: 25,
            level: 16,
            xp: 4096,
        });
        // HP policy: town saves no current combat HP, so a subsequent dungeon
        // starts the evolved maximum full. Damage is only a floor carry value.
        expect(after.hp).toBe(after.maxHp);
    });

    it.each([
        ['Bulbasaur', 1, 'Ivysaur', 2],
        ['Charmander', 4, 'Charmeleon', 5],
    ] as const)(
        'uses the same identity path for %s (dex %i) -> %s (dex %i)',
        async (from, dexNo, to, toDexNo) => {
            const member = entry({ id: from, species: from, dexNo, partySlot: 1 });
            const { save } = setup([member]);

            await save.applyEvolution(member.id, to, -1);

            expect((await save.getRoster())[0]).toEqual({
                ...member,
                species: to,
                dexNo: toDexNo,
            });
            // A nonleader stays in its active slot; it will be built from this
            // row as an ally on the next dungeon entry, without changing presence.
            expect((await save.getParty())[0]?.partySlot).toBe(1);
        },
    );
});

describe('SaveService — a shiny stays shiny when it evolves (owner 2026-11-04)', () => {
    it('keeps the coat, gender, moves, level and held item, and publishes the shiny body', async () => {
        // Evolution patches species and dexNo and nothing else, so the coat
        // is the row's own flag carried across. Whether the evolved species
        // HAS shiny art is the loader's question (sprite-variant.ts falls
        // back to the base coat); the save never forgets the flag.
        const member = entry({
            id: 'shiny-charmander',
            species: 'Charmander',
            dexNo: 4,
            level: 16,
            xp: 4096,
            moves: ['Scratch', 'Growl', 'Ember'],
            heldItem: 'power_band',
            partySlot: 0,
            shiny: true,
            gender: 'F',
        });
        const { save } = setup([member]);
        const identity = TestBed.inject(RosterIdentityService);
        const changes: Parameters<RosterIdentityService['publish']>[0][] = [];
        identity.changes.subscribe(change => changes.push(change));

        const evolved = await save.applyEvolution(member.id, 'Charmeleon', 5);

        const kept = {
            shiny: true,
            gender: 'F',
            level: 16,
            xp: 4096,
            moves: ['Scratch', 'Growl', 'Ember'],
            heldItem: 'power_band',
            partySlot: 0,
        };
        expect(evolved).toEqual({ ...member, species: 'Charmeleon', dexNo: 5 });
        expect(evolved).toMatchObject(kept);
        // What the party and the district re-skin from: 'after' carries the
        // coat, so a peer sees a shiny Charmeleon rather than a plain one.
        expect(changes).toHaveLength(1);
        expect(changes[0].before).toMatchObject({ species: 'Charmander', shiny: true });
        expect(changes[0].after).toMatchObject({ species: 'Charmeleon', dexNo: 5, ...kept });
        expect(spriteVariantFor(changes[0].after)).toEqual({ shiny: true, female: true });

        // And it is the persisted row, not just the returned copy.
        const reloaded = TestBed.runInInjectionContext(() => new SaveService());
        expect(await reloaded.getLeader()).toMatchObject({ species: 'Charmeleon', ...kept });
    });
});

describe('SaveService — the form a Minecraft arrival came as (arrivedAs)', () => {
    const arrivedAs = { id: 'flabebeblue', name: 'Flabébé-Blue' };

    it('stores it on a new entry, and nothing for one shown as itself', async () => {
        const { save } = setup([]);
        const blue = await save.addToRoster('Flabébé', 10, { id: 'blue', arrivedAs, toStorage: true });
        const plain = await save.addToRoster('Flabébé', 10, { id: 'plain', arrivedAs: null, toStorage: true });

        expect(blue.arrivedAs).toEqual(arrivedAs);
        expect(plain).not.toHaveProperty('arrivedAs');
        const stored = await save.getRoster();
        expect(stored.find(row => row.id === 'blue')?.arrivedAs).toEqual(arrivedAs);
        expect(stored.find(row => row.id === 'plain')).not.toHaveProperty('arrivedAs');
    });

    it('drops it on evolution: the form belonged to the species it was', async () => {
        const member = entry({ id: 'blue', species: 'Flabébé', dexNo: 669, level: 19, arrivedAs });
        const { save } = setup([member]);
        const identity = TestBed.inject(RosterIdentityService);
        const changes: Parameters<RosterIdentityService['publish']>[0][] = [];
        identity.changes.subscribe(change => changes.push(change));

        const evolved = await save.applyEvolution('blue', 'Floette', 670);

        const { arrivedAs: _gone, ...rest } = member;
        expect(evolved).toEqual({ ...rest, species: 'Floette', dexNo: 670 });
        expect((await save.getRoster())[0]).not.toHaveProperty('arrivedAs');
        expect((await save.getRoster())[0]).toMatchObject({ species: 'Floette', dexNo: 670, level: 19 });
        expect(changes[0].before.arrivedAs).toEqual(arrivedAs);
        expect(changes[0].after).not.toHaveProperty('arrivedAs');
    });
});

describe('SaveService — evolving a registered Pokémon (doc 12 × doc 28)', () => {
    it('keeps everything the register matches on, and lands on an identity it accepts', async () => {
        // Prod, 2026-09-28: a registered Pokémon evolved here, the register
        // still held its old species, and every save after it was refused.
        // The register learns evolutions from the save, so what this writes
        // has to be one: same id, same seal, same coat, and a species/dex
        // pair the shared edge table agrees with.
        const REGISTER_ID = '3230c6b7-39c7-4270-be76-27c2f8243a2e';
        const member = entry({
            id: REGISTER_ID,
            species: 'Charmander',
            dexNo: 4,
            shiny: true,
            registered: true,
            registeredAt: '2026-09-20T00:00:00.000Z',
            partySlot: 1,
        });
        const { save } = setup([member]);

        const evolved = await save.applyEvolution(REGISTER_ID, 'Charmeleon', 5);

        expect(evolved).toMatchObject({
            id: REGISTER_ID,
            registered: true,
            registeredAt: '2026-09-20T00:00:00.000Z',
            shiny: true,
        });
        expect(registerEvolution('Charmander', evolved!.species)).toEqual({
            species: evolved!.species,
            dexNo: evolved!.dexNo,
        });
    });

    it.each(['M', 'F'] as const)('a registered %s Nincada has no gender as a Shedinja, and is otherwise the row it was', async gender => {
        // The row api-time holds may still say M or F. It lets go of it for a
        // species with none (api-time#1043, `registerGender`), so what this
        // writes is a save it takes: same id, seal and coat, on a known edge.
        const member = entry({
            id: '3230c6b7-39c7-4270-be76-27c2f8243a2e',
            species: 'Nincada',
            dexNo: 290,
            level: 20,
            gender,
            registered: true,
            registeredAt: '2026-09-20T00:00:00.000Z',
        });
        const { save } = setup([member]);

        const evolved = await save.applyEvolution(member.id, 'Shedinja', 292);

        const { gender: _gone, ...rest } = member;
        expect(evolved).toEqual({ ...rest, species: 'Shedinja', dexNo: 292 });
        expect(evolved).not.toHaveProperty('gender');
        const [row] = await save.getRoster();
        expect(row).toEqual(evolved);
        expect(row).not.toHaveProperty('gender');
        expect(registerEvolution('Nincada', row.species)).toEqual({ species: 'Shedinja', dexNo: 292 });
        expect(PmdSaveBlobSchema.shape.roster.element.safeParse(row).success).toBe(true);
    });

    it.each([
        ['Nincada', 'Ninjask', 291],
        ['Espurr', 'Meowstic-F', 678],
        ['Lechonk', 'Oinkologne-F', 916],
        ['Basculin-White-Striped', 'Basculegion-F', 902],
        ['Salandit', 'Salazzle', 758],
    ])('a registered female %s is still female as %s', async (from, to, dexNo) => {
        const member = entry({ id: 'sealed', species: from, gender: 'F', registered: true });
        const { save } = setup([member]);
        expect(await save.applyEvolution('sealed', to, dexNo)).toEqual({ ...member, species: to, dexNo });
        expect((await save.getRoster())[0]).toEqual({ ...member, species: to, dexNo });
        expect(registerEvolution(from, to)).toEqual({ species: to, dexNo });
    });
});

describe('SaveService — a recruit takes the identity it was granted (takeGrantedIdentity)', () => {
    it.each([
        ['Nincada', 'F'],
        ['Ninjask', 'F'],
        ['Shedinja', undefined],
    ] as const)('a %s has the granted gender %s', async (species, gender) => {
        const { save } = setup([entry({ id: 'local', species, ...(gender ? { gender: 'M' } : {}) })]);
        const grant = { acquisitionKey: 'granted', species: 'Nincada', shiny: false, gender: 'F' } as AcquisitionSlotGrant;
        const taken = await save.takeGrantedIdentity('local', grant);
        expect(taken?.gender).toBe(gender);
        expect((await save.getRoster()).map(row => [row.id, row.gender])).toEqual([['granted', gender]]);
    });
});

describe('SaveService — Set free (doc 28 §4)', () => {
    it('frees ordinary Pokémon and reports them for the release call', async () => {
        const { save, collections } = setup([
            entry({ id: 'a', registered: true }),
            entry({ id: 'b' }),
            entry({ id: 'c' }),
        ]);

        const outcome = await save.removeFromRoster(['a', 'b']);

        expect(outcome.freed.map(f => f.id)).toEqual(['a', 'b']);
        expect(outcome.refused).toEqual([]);
        // The registered one is reported WITH its seal — only then does the
        // caller know it owes the register a release.
        expect(outcome.freed[0].registered).toBe(true);
        expect(collections.pmdRoster.rows.map(r => r.id)).toEqual(['c']);
    });

    it('refuses the hero and the partner — the story is anchored to them', async () => {
        const { save, collections } = setup(
            [entry({ id: 'hero' }), entry({ id: 'partner' }), entry({ id: 'other' })],
            profile({ heroRosterId: 'hero', partnerRosterId: 'partner' }),
        );

        const outcome = await save.removeFromRoster(['hero', 'partner', 'other']);

        expect(outcome.refused).toEqual([
            { id: 'hero', reason: 'hero' },
            { id: 'partner', reason: 'partner' },
        ]);
        expect(outcome.freed.map(f => f.id)).toEqual(['other']);
        // The whole point: they are still there afterwards
        expect(collections.pmdRoster.rows.map(r => r.id)).toEqual(['hero', 'partner']);
    });

    it('reports an id that is already gone instead of pretending it freed it', async () => {
        const { save } = setup([entry({ id: 'a' })]);
        const outcome = await save.removeFromRoster(['ghost']);
        expect(outcome.freed).toEqual([]);
        expect(outcome.refused).toEqual([{ id: 'ghost', reason: 'missing' }]);
    });
});

describe('SaveService — adopting the register uuid (doc 28 §1)', () => {
    it('rewrites the id, sets the seal, and keeps everything else', async () => {
        const { save, collections } = setup([
            entry({ id: 'pikachu-1', level: 30, moves: ['Thunderbolt'], partySlot: 0 }),
        ]);

        const adopted = await save.adoptRegisteredId(
            'pikachu-1',
            'b3f1c0de-0000-4000-8000-000000000001',
            '2026-09-10T12:00:00.000Z',
        );

        expect(adopted?.id).toBe('b3f1c0de-0000-4000-8000-000000000001');
        expect(adopted?.registered).toBe(true);
        expect(adopted?.registeredAt).toBe('2026-09-10T12:00:00.000Z');
        expect(adopted?.level).toBe(30);
        expect(adopted?.moves).toEqual(['Thunderbolt']);
        expect(adopted?.partySlot).toBe(0);
        expect(collections.pmdRoster.rows.map(r => r.id)).toEqual([
            'b3f1c0de-0000-4000-8000-000000000001',
        ]);
    });

    it('moves the cast anchors with the id — the hero must stay the hero', async () => {
        const { save } = setup(
            [entry({ id: 'hero-local' }), entry({ id: 'partner-local' })],
            profile({ heroRosterId: 'hero-local', partnerRosterId: 'partner-local' }),
        );

        await save.adoptRegisteredId('hero-local', 'uuid-hero', '2026-09-10T12:00:00.000Z');
        expect((await save.getProfile()).heroRosterId).toBe('uuid-hero');
        expect((await save.getProfile()).partnerRosterId).toBe('partner-local');

        await save.adoptRegisteredId('partner-local', 'uuid-partner', '2026-09-10T12:00:00.000Z');
        expect((await save.getProfile()).partnerRosterId).toBe('uuid-partner');
    });

    it('moves a Lycanroc\'s spent change of form with the id, so registering never gives it back (owner 2026-12-19)', async () => {
        const { save } = setup(
            [entry({ id: 'lycanroc-local', species: 'Lycanroc-Midnight', dexNo: 745 })],
            profile({ storyFlags: { [hourFormFixedFlag('lycanroc-local')]: true, 'other-flag': true } }),
        );

        await save.adoptRegisteredId('lycanroc-local', 'uuid-lycanroc', '2026-12-20T12:00:00.000Z');
        expect((await save.getProfile()).storyFlags).toEqual({
            [hourFormFixedFlag('uuid-lycanroc')]: true,
            'other-flag': true,
        });
    });

    it('is a no-op for a Pokémon freed while the mint was in flight', async () => {
        const { save } = setup([entry({ id: 'a' })]);
        expect(await save.adoptRegisteredId('gone', 'uuid-x', '2026-09-10T12:00:00.000Z')).toBeNull();
    });

    it('keeps both entries when the register id is already another entry (#5850 duplicate lead)', async () => {
        const { save, collections } = setup(
            [
                entry({ id: 'uuid-hero', partySlot: 0, registered: true }),
                entry({ id: 'retake-local', partySlot: 1 }),
            ],
            profile({ heroRosterId: 'uuid-hero' }),
        );

        expect(await save.adoptRegisteredId('retake-local', 'uuid-hero', '2026-12-07T00:00:00.000Z')).toBeNull();

        // Before: the retake was removed and the insert of a second
        // 'uuid-hero' failed, so the roster lost it.
        expect(collections.pmdRoster.rows.map(r => [r.id, r.partySlot, r.registered])).toEqual([
            ['uuid-hero', 0, true],
            ['retake-local', 1, undefined],
        ]);
        expect((await save.getProfile()).heroRosterId).toBe('uuid-hero');
    });

    it('just seals in place when the server echoes the same id', async () => {
        const { save, collections } = setup([entry({ id: 'same' })]);
        await save.adoptRegisteredId('same', 'same', '2026-09-10T12:00:00.000Z');
        expect(collections.pmdRoster.rows[0].registered).toBe(true);
        expect(collections.pmdRoster.rows).toHaveLength(1);
    });
});

describe('SaveService — paged roster query through the database', () => {
    const roster = Array.from({ length: 120 }, (_, i) =>
        entry({
            id: `mon-${String(i).padStart(3, '0')}`,
            level: (i % 50) + 1,
            recruitedAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
            ...(i % 2 === 0 ? { registered: true } : {}),
        }),
    );

    it('serves one page at a time with the true total', async () => {
        const { save } = setup(roster);
        const page = await save.queryRoster({
            page: 1,
            pageSize: 50,
            sort: 'recruited-asc',
            filters: defaultRosterFilters(),
        });
        expect(page.rows).toHaveLength(50);
        expect(page.total).toBe(120);
        expect(page.pageCount).toBe(3);
        expect(page.rows[0].id).toBe('mon-050');
    });

    it('counts and pages the SAME filtered set', async () => {
        const { save } = setup(roster);
        const page = await save.queryRoster({
            page: 0,
            pageSize: 50,
            sort: 'recruited-asc',
            filters: { ...defaultRosterFilters(), registered: 'registered' },
        });
        expect(page.total).toBe(60);
        expect(page.rows.every(r => r.registered === true)).toBe(true);
    });

    it('answers "nothing matches" when the species filter matches no species', async () => {
        const { save } = setup(roster);
        const page = await save.queryRoster({
            page: 0,
            pageSize: 50,
            sort: 'recruited-desc',
            filters: { ...defaultRosterFilters(), species: 'zzzz-not-a-pokemon' },
        });
        expect(page.rows).toEqual([]);
        expect(page.total).toBe(0);
    });
});

describe('SaveService — duplicates (#7371)', () => {
    const SPECIES = ['Pikachu', 'Eevee', 'Squirtle', 'Psyduck'];
    const roster = Array.from({ length: 120 }, (_, i) =>
        entry({
            id: `mon-${String(i).padStart(3, '0')}`,
            species: SPECIES[i % SPECIES.length],
            level: (i % 50) + 1,
            partySlot: i < 2 ? i : -1,
            recruitedAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
            origin: 'wild',
            ...(i % 9 === 0 ? { shiny: true } : {}),
            ...(i % 17 === 0 ? { favorite: true as const } : {}),
        }),
    ).concat(entry({ id: 'mew', species: 'Mew', origin: 'wild' }));
    const filters = (overrides: Partial<RosterFilters> = {}): RosterFilters => ({
        ...defaultRosterFilters(),
        duplicates: true,
        ...overrides,
    });

    it('answers every page as the pure query does', async () => {
        const { save } = setup(roster);
        const water = new Set(speciesOfType('Water'));
        const cases = [
            filters(),
            filters({ shelf: 'storage' }),
            filters({ shiny: true }),
            filters({ type: 'Water' }),
            filters({ species: 'duck', levelMin: 10 }),
            filters({ species: 'zzzz-not-a-pokemon' }),
        ];
        for (const f of cases) {
            for (const sort of ROSTER_SORTS) {
                const q = { page: 1, pageSize: 10, sort, filters: f };
                expect(await save.queryRoster(q)).toEqual(
                    applyRosterQuery(roster, q, f.type ? water : null),
                );
            }
        }
        const typed = await save.queryRoster({
            page: 0,
            pageSize: 200,
            sort: 'dex-asc',
            filters: filters({ type: 'Water' }),
        });
        expect(typed.total).toBe(60);
        expect(typed.rows.every(r => r.species === 'Squirtle' || r.species === 'Psyduck')).toBe(true);
    });

    it('leaves the RxDB path without counts when the filter is off', async () => {
        const { save } = setup(roster);
        const page = await save.queryRoster({
            page: 0,
            pageSize: 10,
            sort: 'level-desc',
            filters: defaultRosterFilters(),
        });
        expect(page.total).toBe(roster.length);
        expect(page.copies).toBeUndefined();
    });

    it('offers the spares of every page, never an anchor from the profile', async () => {
        const boxed = Array.from({ length: 130 }, (_, i) =>
            entry({ id: `box-${String(i).padStart(3, '0')}`, level: 1, origin: 'wild' }),
        );
        const { save } = setup(
            [entry({ id: 'keeper', partySlot: 1 }), ...boxed],
            profile({ heroRosterId: 'box-000', partnerRosterId: 'box-001' }),
        );
        const spares = await save.spareDuplicates(filters());
        expect(spares).toHaveLength(128);
        expect(spares.some(r => ['keeper', 'box-000', 'box-001'].includes(r.id))).toBe(false);
    });

    it('narrows the spares by the filters, with the keeper chosen before them', async () => {
        const { save } = setup([
            entry({ id: 'best', level: 50, origin: 'wild' }),
            entry({ id: 'low', level: 5, origin: 'wild' }),
            entry({ id: 'duck-best', species: 'Psyduck', level: 50, origin: 'wild' }),
            entry({ id: 'duck-low', species: 'Psyduck', level: 5, origin: 'wild' }),
        ]);
        const found = async (f: Partial<RosterFilters>) =>
            (await save.spareDuplicates(filters(f))).map(r => r.id).sort();
        expect(await found({})).toEqual(['duck-low', 'low']);
        expect(await found({ type: 'Water' })).toEqual(['duck-low']);
        // The level band hides both keepers; the lower copies are still spares…
        expect(await found({ levelMax: 10 })).toEqual(['duck-low', 'low']);
        // …and a band that shows only the keepers offers nobody.
        expect(await found({ levelMin: 40 })).toEqual([]);
    });
});
