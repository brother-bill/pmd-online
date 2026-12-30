import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { NEVER, from, of } from 'rxjs';

import { enInstant } from '../../../../testing/en-pack';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';
import type { ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { provideGameClock } from '../../../core/services/clock/game-clock';
import { DatabaseService, type PmdRosterEntry } from '../../../core/services/database/database.service';
import { RecruitReceiptsService } from '../../../core/services/registry/recruit-receipts.service';
import { RegistryService } from '../../../core/services/registry/registry.service';
import { SaveService } from '../../../core/services/save/save.service';
import { FakeCollection, FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { SyncService } from '../../../core/services/sync/sync.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { campOwnedFlag, habitatOf } from '../../../shared/lib/camp-housing/camp-housing';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { NicknameDialogComponent } from '../ui/dialog/nickname-dialog/nickname-dialog.component';
import { DungeonRunService } from '../services/dungeon-run.service';
import type { BossFloor } from './boss-floor';
import { DungeonScene } from './dungeon.scene';

/**
 * The second question to a Pokémon that joined (owner, 2026-12-29): give it a
 * nickname? It joins at once where the team has an open place, and stands on
 * the roster before the question. The scene's seams, the run and the save are
 * the real ones; signed out, so no register is asked.
 */

const BOSS = getDungeonById('mt-thunder')!;
const WILD = { species: 'Whismur', level: 4, moves: ['Pound'], position: { x: 3, y: 3 } };
const SHINY = { ...WILD, shiny: true, coat: { floor: 2, draw: 9 } };
const JOIN = ['story.dungeon.recruit.accept', 'story.dungeon.recruit.decline'].map(key => enInstant(key));
const NAME = ['story.dungeon.recruit.nickname.yes', 'story.dungeon.recruit.nickname.no'].map(key => enInstant(key));

let db: FakeDatabaseService;
let save: SaveService;

type Any = Record<string, (...args: unknown[]) => unknown>;
interface Asked {
    data: ConfirmData;
    answer(yes: boolean): void;
    /** Who was on the roster the moment it was asked, by party slot. */
    slots: number[];
}
/** What the name field is left with: a name saved, or Cancel. */
type Typed = string | null;

const recruits = async () => (await save.getRoster()).filter(entry => entry.id !== 'hero' && !entry.id.startsWith('mate'));

/** One client on a floor: `party` has a teammate in the run, `pit` is the Pit. */
async function client({ where = 'wild', party = false, pit = false, typed = null }: { where?: 'wild' | 'boss'; party?: boolean; pit?: boolean; typed?: Typed } = {}) {
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    if (pit) run.startPitRun(7);
    else run.startRun(where === 'boss' ? BOSS : getDungeonById('tiny-woods')!, 7);
    run.setCoatSalt(99, crypto.randomUUID());
    const floor = where === 'boss' ? run.totalFloors() + 1 : 2;
    const asked: Asked[] = [];
    const bodies: { id: string; nickname?: string; isAlly: boolean }[] = [];
    const fields: { data: unknown; options: unknown }[] = [];
    const log: string[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run, db, saveService: save, guildRegistry: TestBed.inject(RegistryService), recruitReceipts: TestBed.inject(RecruitReceiptsService),
        registerList: { sayNoAccount: async () => undefined, askLine: () => undefined, shinyLine: () => undefined },
        allyRoster: new Map<string, PmdRosterEntry>(),
        entityGrid: Object.assign(new EntityGrid(), { getAllAllies: () => bodies }), playerAdapter: { id: 'player', position: { x: 4, y: 3 } },
        session: { selfId: 'me', isActive: () => party, peers: () => (party ? [{ peerId: 'them', location: 'dungeon' }] : []) },
        trans: { instant: enInstant },
        dungeonTurnStore: { addMessage: (key: string) => log.push(key), floorNumber: () => floor, inventory: () => [] },
        dialogService: {
            confirm: async (data: ConfirmData) => {
                const slots = (await recruits()).map(entry => entry.partySlot);
                return new Promise<boolean>(answer => asked.push({ data, answer, slots }));
            },
            open: (component: unknown, config: { data: { rosterId: string } }, options: unknown) => {
                if (component !== NicknameDialogComponent) return { closed: of(undefined) };
                fields.push({ data: config.data, options });
                return { closed: from(typed === null ? Promise.resolve(undefined) : save.setNickname(config.data.rosterId, typed).then(() => ({ nickname: typed }))) };
            },
        },
        battleSfx: { play: async () => undefined },
        auth: TestBed.inject(PmdAuthService),
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        acquisitionRun: null, acquisitionRefusalsSaid: new Set<string>(),
        spawnAllyEntity: async (entry: PmdRosterEntry) => {
            (scene as unknown as { allyRoster: Map<string, PmdRosterEntry> }).allyRoster.set(entry.id, entry);
            return bodies.push({ id: entry.id, isAlly: true }) > 0;
        },
        noteTeammateJoined: async () => undefined,
    });
    const boss = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
    boss.shinySlots = [0];
    let seen = 0;
    return {
        asked, bodies, log, fields,
        offer: (recruit: object = WILD) => ((DungeonScene.prototype as unknown as Any)['offerWildRecruit'].call(scene, recruit)) as Promise<'party' | 'storage' | null>,
        askBoss: () => boss.maybeRecruitBoss(BOSS),
        /** The next question on the screen. */
        next: async () => {
            seen += 1;
            await vi.waitFor(() => expect(asked).toHaveLength(seen));
            return asked[seen - 1];
        },
    };
}

const buttons = ({ data }: Asked) => [data.confirmLabel, data.cancelLabel];

async function mate(id: string, partySlot: number): Promise<void> {
    await db.store['pmdRoster'].insert({
        id, species: 'Pikachu', dexNo: 25, level: 8, xp: 0, moves: [], heldItem: null, partySlot,
        isBossRecruit: false, recruitedAt: '2026-12-01T00:00:00.000Z',
    });
}

useRecruitReceipts(true);
beforeEach(async () => {
    db = new FakeDatabaseService();
    db.extras['pmdTownRecords'] = new FakeCollection('id');
    TestBed.configureTestingModule({ providers: [
        provideGameClock(),
        { provide: DatabaseService, useValue: db },
        { provide: PmdAuthService, useValue: { user: () => null, accountId: () => null, accountVersion: 0, isSignedIn: () => false, sessionStarted$: NEVER } },
        { provide: SyncService, useValue: { pushSnapshot: async () => true } },
        { provide: RegistryService, useValue: {} },
    ] });
    save = TestBed.inject(SaveService);
    await mate('hero', 0);
    await mate('mate', 1);
    await save.updateProfile({
        heroRosterId: 'hero',
        storyFlags: Object.fromEntries(['Whismur', BOSS.boss.species].map(species => [campOwnedFlag(habitatOf(species)), true])),
    });
});
afterEach(() => vi.restoreAllMocks());

describe.each([
    ['a wild', 'wild', WILD],
    ['a shiny', 'wild', SHINY],
    ['a boss', 'boss', null],
] as const)('%s that said yes, with an open place on the team', (_who, where, recruit) => {
    async function joined(typed: Typed = null) {
        const one = await client({ where, typed });
        const done = recruit ? one.offer(recruit) : one.askBoss();
        const join = await one.next();
        expect(join.data.confirmLabel).toBe(JOIN[0]);
        join.answer(true);
        return { ...one, done, name: await one.next() };
    }

    it('is on the team already when its nickname is asked, and nothing else is asked', async () => {
        const { name, asked, done, bodies } = await joined();
        expect(name.data.title).toBe(enInstant('story.dungeon.recruit.nickname.title'));
        expect(buttons(name)).toEqual(NAME);
        expect(name.data.defaultTo).toBe('cancel');
        expect(name.data.body).toContain('joined the party');
        expect(name.data.body).toContain((await recruits())[0].species);
        expect(name.slots).toEqual([2]);
        expect(bodies).toHaveLength(recruit ? 1 : 0);
        name.answer(false);
        await done;
        expect(asked).toHaveLength(2);
    });

    it('yes opens the name field, and the name is its body\'s at once', async () => {
        const { name, done, fields, bodies } = await joined('Biscuit');
        name.answer(true);
        const placement = await done;
        const [entry, ...more] = await recruits();
        expect(more).toEqual([]);
        expect(entry).toMatchObject({ partySlot: 2, nickname: 'Biscuit' });
        // Behind the held-press guard: the Enter or A that said yes is not Save's
        expect(fields).toEqual([{ data: expect.objectContaining({ rosterId: entry.id, species: entry.species }), options: { prompt: true } }]);
        if (!recruit) return;
        expect(placement).toBe('party');
        expect(bodies.map(body => body.nickname)).toEqual(['Biscuit']);
    });

    // `confirm` answers false for a dialog closed without a pick, too
    it.each([[false], [true]])('no (or Cancel in the field: %s) keeps the species name', async opensField => {
        const { name, done, fields } = await joined();
        name.answer(opensField);
        await done;
        expect(fields).toHaveLength(opensField ? 1 : 0);
        const [entry] = await recruits();
        expect(entry.partySlot).toBe(2);
        expect(entry).not.toHaveProperty('nickname');
    });

    it('a page that closes on the question leaves it on the team', async () => {
        await joined();
        expect((await recruits()).map(entry => entry.partySlot)).toEqual([2]);
    });
});

describe('one that goes to storage is asked the same', () => {
    const storedThen = async (one: Awaited<ReturnType<typeof client>>, done: Promise<unknown>) => {
        (await one.next()).answer(true);
        const name = await one.next();
        expect(name.data.body).toContain('sent to Kangaskhan Storage');
        expect(name.slots).toEqual([-1]);
        name.answer(true);
        await done;
        expect((await recruits())[0]).toMatchObject({ partySlot: -1, nickname: 'Biscuit' });
        expect(one.bodies).toEqual([]);
    };

    it.each(['wild', 'boss'] as const)('a %s that meets a full team', async where => {
        await mate('mate-2', 2);
        const one = await client({ where, typed: 'Biscuit' });
        await storedThen(one, where === 'wild' ? one.offer() : one.askBoss());
    });

    it('one whose Friend Area is not owned', async () => {
        await save.updateProfile({ storyFlags: {} });
        const one = await client({ typed: 'Biscuit' });
        await storedThen(one, one.offer());
    });

    it('a shiny of the Pit', async () => {
        const one = await client({ pit: true, typed: 'Biscuit' });
        await storedThen(one, one.offer(SHINY));
    });
});

it.each(['wild', 'boss'] as const)('a no to a %s asks nothing more', async where => {
    const one = await client({ where });
    const done = where === 'wild' ? one.offer() : one.askBoss();
    (await one.next()).answer(false);
    await done;
    expect(one.asked).toHaveLength(1);
    expect(await recruits()).toEqual([]);
});

describe('in a party', () => {
    it('the turn waits for the join question only: the nickname is asked once the offer is over', async () => {
        const one = await client({ party: true, typed: 'Biscuit' });
        const done = one.offer();
        (await one.next()).answer(true);
        // Settled with the second question still on the screen
        expect(await done).toBe('party');
        expect(one.bodies).toEqual([]);
        const name = await one.next();
        expect((await recruits())[0]).not.toHaveProperty('nickname');
        name.answer(true);
        await vi.waitFor(async () => expect((await recruits())[0]).toMatchObject({ partySlot: 2, nickname: 'Biscuit' }));
    });

    it('a boss joins once the run is over, so its question may be waited for', async () => {
        const one = await client({ where: 'boss', party: true });
        const done = one.askBoss();
        (await one.next()).answer(true);
        (await one.next()).answer(false);
        await done;
        expect((await recruits()).map(entry => entry.partySlot)).toEqual([2]);
    });
});

it('a recruit the Guild Register names anew while its name is typed still gets it', async () => {
    const recruit = await save.addToRoster('Whismur', 4, { origin: 'wild' });
    await save.adoptRegisteredId(recruit.id, 'srv-1', '2026-12-29T00:00:00.000Z');
    expect(await save.setNickname(recruit.id, 'Biscuit')).toEqual({ ok: true, nickname: 'Biscuit' });
    expect((await save.getRosterEntry(recruit.id))).toMatchObject({ id: 'srv-1', nickname: 'Biscuit' });
});
