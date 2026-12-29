import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { NEVER, of } from 'rxjs';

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
import { DungeonRunService } from '../services/dungeon-run.service';
import type { BossFloor } from './boss-floor';
import { DungeonScene } from './dungeon.scene';

/**
 * The second question to a recruit that said yes (owner, 2026-12-29): along,
 * or home to Kangaskhan Storage. The scene's seams, the run and the save are
 * the real ones; signed out, so no register is asked.
 */

const BOSS = getDungeonById('mt-thunder')!;
const WILD = { species: 'Whismur', level: 4, moves: ['Pound'], position: { x: 3, y: 3 } };
const SHINY = { ...WILD, shiny: true, coat: { floor: 2, draw: 9 } };
const JOIN = ['story.dungeon.recruit.accept', 'story.dungeon.recruit.decline'].map(key => enInstant(key));
const PLACE = ['story.dungeon.recruit.place.along', 'story.dungeon.recruit.place.home'].map(key => enInstant(key));

let db: FakeDatabaseService;
let save: SaveService;

type Any = Record<string, (...args: unknown[]) => unknown>;
interface Asked {
    data: ConfirmData;
    answer(yes: boolean): void;
    /** Who was on the roster the moment it was asked, by party slot. */
    slots: number[];
}

const recruits = async () => (await save.getRoster()).filter(entry => entry.id !== 'hero' && !entry.id.startsWith('mate'));

/** One client on a floor: `party` has a teammate in the run, `pit` is the Pit. */
async function client({ where = 'wild', party = false, pit = false }: { where?: 'wild' | 'boss'; party?: boolean; pit?: boolean } = {}) {
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    if (pit) run.startPitRun(7);
    else run.startRun(where === 'boss' ? BOSS : getDungeonById('tiny-woods')!, 7);
    run.setCoatSalt(99, crypto.randomUUID());
    const floor = where === 'boss' ? run.totalFloors() + 1 : 2;
    const asked: Asked[] = [];
    const bodies: string[] = [];
    const log: string[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run, db, saveService: save, guildRegistry: TestBed.inject(RegistryService), recruitReceipts: TestBed.inject(RecruitReceiptsService),
        registerList: { sayNoAccount: async () => undefined, askLine: () => undefined },
        entityGrid: new EntityGrid(), playerAdapter: { id: 'player', position: { x: 4, y: 3 } },
        session: { selfId: 'me', isActive: () => party, peers: () => (party ? [{ peerId: 'them', location: 'dungeon' }] : []) },
        trans: { instant: enInstant },
        dungeonTurnStore: { addMessage: (key: string) => log.push(key), floorNumber: () => floor, inventory: () => [] },
        dialogService: {
            confirm: async (data: ConfirmData) => {
                const slots = (await recruits()).map(entry => entry.partySlot);
                return new Promise<boolean>(answer => asked.push({ data, answer, slots }));
            },
            open: () => ({ closed: of(undefined) }),
        },
        battleSfx: { play: async () => undefined },
        auth: TestBed.inject(PmdAuthService),
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        acquisitionRun: null, acquisitionRefusalsSaid: new Set<string>(),
        spawnAllyEntity: async (entry: PmdRosterEntry) => bodies.push(entry.id) > 0,
        noteTeammateJoined: async () => undefined,
    });
    const boss = (scene as unknown as { bossFloor: BossFloor }).bossFloor;
    boss.shinySlots = [0];
    let seen = 0;
    return {
        asked, bodies, log,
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
    async function asked() {
        const one = await client({ where });
        const done = recruit ? one.offer(recruit) : one.askBoss();
        const join = await one.next();
        expect(join.data.confirmLabel).toBe(JOIN[0]);
        join.answer(true);
        return { ...one, done, place: await one.next() };
    }

    it('is asked whether it comes along, and already stands in storage by then', async () => {
        const { place } = await asked();
        expect(buttons(place)).toEqual(PLACE);
        expect(place.slots).toEqual([-1]);
        // Where a boss falls the run is over: it comes along from the next one
        expect(place.data.note).toEqual(where === 'boss' ? expect.stringContaining('from your next expedition') : undefined);
        expect(JSON.stringify(place.data)).not.toContain('{{');
    });

    it('comes along', async () => {
        const { place, done, bodies, log } = await asked();
        place.answer(true);
        const placement = await done;
        const [entry, ...more] = await recruits();
        expect(more).toEqual([]);
        expect(entry.partySlot).toBe(2);
        if (!recruit) return;
        expect(placement).toBe('party');
        expect(bodies).toEqual([entry.id]);
        expect(log).toEqual([]);
    });

    // `confirm` answers false for a dialog closed without a pick, too
    it('goes home, on the button and on a dialog closed without one', async () => {
        const { place, done, bodies } = await asked();
        place.answer(false);
        const placement = await done;
        expect((await recruits()).map(entry => entry.partySlot)).toEqual([-1]);
        expect(bodies).toEqual([]);
        if (recruit) expect(placement).toBe('storage');
    });

    it('a page that closes on the question leaves it at home', async () => {
        await asked();
        expect((await recruits()).map(entry => entry.partySlot)).toEqual([-1]);
    });
});

describe('one question only', () => {
    it.each(['wild', 'boss'] as const)('a no to a %s', async where => {
        const one = await client({ where });
        const done = where === 'wild' ? one.offer() : one.askBoss();
        (await one.next()).answer(false);
        await done;
        expect(one.asked).toHaveLength(1);
        expect(await recruits()).toEqual([]);
    });

    it.each(['wild', 'boss'] as const)('a full team: a %s goes to storage', async where => {
        await mate('mate-2', 2);
        const one = await client({ where });
        const done = where === 'wild' ? one.offer() : one.askBoss();
        (await one.next()).answer(true);
        await done;
        expect(one.asked).toHaveLength(1);
        expect((await recruits()).map(entry => entry.partySlot)).toEqual([-1]);
    });

    it('one whose Friend Area is not owned cannot come along', async () => {
        await save.updateProfile({ storyFlags: {} });
        const one = await client();
        const done = one.offer();
        (await one.next()).answer(true);
        expect(await done).toBe('storage');
        expect(one.asked).toHaveLength(1);
    });

    it('a shiny of the Pit always goes to storage', async () => {
        const one = await client({ pit: true });
        const done = one.offer(SHINY);
        (await one.next()).answer(true);
        expect(await done).toBe('storage');
        expect(one.asked).toHaveLength(1);
    });
});

describe('in a party', () => {
    it.each(['wild', 'boss'] as const)('a %s is told to come along on the next solo expedition, and has no body here', async where => {
        const one = await client({ where, party: true });
        const done = where === 'wild' ? one.offer() : one.askBoss();
        (await one.next()).answer(true);
        const place = await one.next();
        expect(place.data.note).toContain('on your next solo expedition');
        place.answer(true);
        await done;
        expect((await recruits()).map(entry => entry.partySlot)).toEqual([2]);
        expect(one.bodies).toEqual([]);
    });
});
