import type { DatabaseService } from '../../../core/services/database/database.service';
import { signal } from '@angular/core';
import { makeDb } from '../../../../testing/fake-save-db';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { StoryStateService } from './story-state.service';
import { SaveService } from '../../../core/services/save/save.service';
import { UnlockLedgerStore } from '../../../core/services/unlock-ledger/unlock-ledger.store';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';
import type { PmdProfile, PmdRosterEntry } from '../../../core/services/database/database.service';

/**
 * `cast()` two ways (owner 2026-09-23): after a leader swap the boss
 * cutscenes still cast the quiz starter, because the cast only knew the
 * recorded anchors. `current` is the party; `original` is the record.
 */

function entry(
    id: string,
    species: string,
    dexNo: number,
    partySlot: number,
    recruitedAt: string,
): PmdRosterEntry {
    return { id, species, dexNo, partySlot, recruitedAt } as PmdRosterEntry;
}

function setup(
    roster: PmdRosterEntry[],
    anchors: Partial<PmdProfile> = {},
    beforeMutation?: () => void,
) {
    let profile = { id: 'main', ...anchors } as PmdProfile;
    const save = {
        getProfile: async () => profile,
        getRoster: async () => roster.map(r => ({ ...r })),
        mutateProfile: async <T>(
            mutator: (current: PmdProfile) => { patch: Partial<PmdProfile>; result: T },
        ): Promise<T> => {
            beforeMutation?.();
            const { patch, result } = mutator(profile);
            profile = { ...profile, ...patch };
            return result;
        },
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: UnlockLedgerStore, useValue: {} },
            {
                provide: TranslationService,
                // Species keys resolve to a marked name so the test can tell
                // an i18n display name from a raw species string.
                useValue: { instant: (key: string) => key.replace('species.', 'i18n:') },
            },
        ],
    });
    return { story: TestBed.inject(StoryStateService), profile: () => profile };
}

describe('StoryStateService.markBeat()', () => {
    it('does not write when ownership retires before the serialized profile mutation', async () => {
        let owned = true;
        const { story, profile } = setup([], {}, () => { owned = false; });

        await story.markBeat('act1.wrongness-posted', () => owned);

        expect(profile().story?.beats?.['spine.act1.wrongness-posted']).toBeUndefined();
        expect(profile().storyFlags?.['act1-wrongness-posted']).toBeUndefined();
    });
});

const STARTER = entry('hero', 'Charmander', 4, 0, '2026-09-01T00:00:00Z');
const PICK = entry('pick', 'Pikachu', 25, 1, '2026-09-01T00:01:00Z');
const RECRUIT = entry('recruit', 'Riolu', 447, -1, '2026-09-10T00:00:00Z');
const ANCHORS = { heroRosterId: 'hero', partnerRosterId: 'pick' };

describe('StoryStateService.beatsSeen()', () => {
    it('counts the beats seen and names the one marked last, never one taken back', async () => {
        const service = Object.create(StoryStateService.prototype) as StoryStateService;
        const beats = { 'spine.square.pond': true, 'spine.act1.tutorial': true, 'spine.act1.undone': false };
        Object.assign(service, { save: { getProfile: async () => ({ story: { v: 2, beats, choices: {} } }) } });
        expect(await service.beatsSeen()).toEqual({ last: 'spine.act1.tutorial', seen: 2 });
    });
});

describe('StoryStateService.cast()', () => {
    it('removes the Moltres quarrel choice when resetting Act 1', async () => {
        const { story } = setup([STARTER, PICK], { ...ANCHORS, storyFlags: {} });
        await story.setChoice('mt-blaze-quarrel', 'moltres');
        await story.setChoice('other-act-choice', 'keep');
        await story.resetStory('act1');
        expect(await story.getChoice('mt-blaze-quarrel')).toBeNull();
        expect(await story.getChoice('other-act-choice')).toBe('keep');
    });

    it('before any swap, current and original are the same pair', async () => {
        const { story } = setup([STARTER, PICK], ANCHORS);
        const cast = (await story.cast())!;
        expect(cast.current).toEqual(cast.original);
        expect(cast.current.hero).toEqual({
            rosterId: 'hero',
            species: 'Charmander',
            dexNo: 4,
            name: 'i18n:charmander',
            shiny: false,
        });
    });

    it("carries a cast member's coat, so a shiny hero is shiny in their cutscenes", async () => {
        const { story } = setup([{ ...STARTER, shiny: true }, PICK], ANCHORS);
        const cast = (await story.cast())!;
        expect(cast.current.hero.shiny).toBe(true);
        expect(cast.current.partner.shiny).toBe(false);
    });

    it("carries everything a cast member's body is drawn from: form, forme, look, spots and gender", async () => {
        const looks: Partial<PmdRosterEntry>[] = [
            { species: 'Marowak-Alola', dexNo: 105 },
            { species: 'Unown', dexNo: 201, arrivedAs: { id: 'unownb', name: 'Unown-B' } },
            { species: 'Meloetta', dexNo: 648, forme: 'Pirouette', moves: ['Relic Song'] },
            { look: 1 },
            { species: 'Spinda', dexNo: 327, spotSeed: 0x2c5e91a7 },
            { species: 'Combusken', dexNo: 256, gender: 'F' },
            // Saved before seeds: its spots derive from its roster id.
            { species: 'Spinda', dexNo: 327 },
        ];
        for (const look of looks) {
            TestBed.resetTestingModule();
            const hero = { ...STARTER, ...look };
            const cast = (await setup([hero, PICK], ANCHORS).story.cast())!;
            const drawn = spriteVariantFor(hero);
            expect(drawn).not.toEqual({});
            expect(spriteVariantFor(cast.current.hero), JSON.stringify(look)).toEqual(drawn);
        }
    });

    it('names a nicknamed cast member by its nickname, the rest by species (owner 2026-12-06)', async () => {
        const { story } = setup([{ ...STARTER, nickname: 'Sparky' }, PICK], ANCHORS);
        const cast = (await story.cast())!;
        expect(cast.current.hero.name).toBe('Sparky');
        expect(cast.current.hero.species).toBe(STARTER.species);
        expect(cast.current.partner.name).toBe(`i18n:${PICK.species.toLowerCase()}`);
    });

    it('after a leader + partner swap, current is the party and original the record', async () => {
        const { story } = setup(
            [
                { ...STARTER, partySlot: -1 },
                { ...PICK, partySlot: 1 },
                { ...RECRUIT, partySlot: 0 },
            ],
            ANCHORS,
        );
        const cast = (await story.cast())!;
        expect(cast.current.hero.rosterId).toBe('recruit');
        expect(cast.current.hero.dexNo).toBe(447);
        // The body is the recruit's; the name is the protagonist's (owner 2027-01-02).
        expect(cast.current.hero.species).toBe('Riolu');
        expect(cast.current.hero.name).toBe('i18n:charmander');
        expect(cast.current.partner.rosterId).toBe('pick');
        expect(cast.original.hero.rosterId).toBe('hero');
        expect(cast.original.partner.rosterId).toBe('pick');
    });

    it('a re-assigned partner (slot 1) is the current Partner', async () => {
        const { story } = setup(
            [STARTER, { ...PICK, partySlot: -1 }, { ...RECRUIT, partySlot: 1 }],
            ANCHORS,
        );
        const cast = (await story.cast())!;
        expect(cast.current.hero.rosterId).toBe('hero');
        expect(cast.current.partner.rosterId).toBe('recruit');
        expect(cast.current.partner.dexNo).toBe(447);
        expect(cast.original.partner.rosterId).toBe('pick');
    });

    it('leading as the story Partner swaps the two recorded roles', async () => {
        const { story } = setup(
            [
                { ...STARTER, partySlot: 1 },
                { ...PICK, partySlot: 0 },
            ],
            ANCHORS,
        );
        const cast = (await story.cast())!;
        expect(cast.current.hero.rosterId).toBe('pick');
        expect(cast.current.partner.rosterId).toBe('hero');
    });

    it('a solo party borrows the recorded pair for the missing Partner voice', async () => {
        const recruitSolo = setup(
            [
                { ...STARTER, partySlot: -1 },
                { ...PICK, partySlot: -1 },
                { ...RECRUIT, partySlot: 0 },
            ],
            ANCHORS,
        );
        const solo = (await recruitSolo.story.cast())!;
        expect(solo.current.hero.rosterId).toBe('recruit');
        expect(solo.current.partner.rosterId).toBe('pick');

        TestBed.resetTestingModule();
        const partnerSolo = setup(
            [
                { ...STARTER, partySlot: -1 },
                { ...PICK, partySlot: 0 },
            ],
            ANCHORS,
        );
        const asPartner = (await partnerSolo.story.cast())!;
        expect(asPartner.current.hero.rosterId).toBe('pick');
        // Never the same Pokémon in both slots
        expect(asPartner.current.partner.rosterId).toBe('hero');
    });

    it('backfills the anchors from roster age and never re-stamps them on a swap', async () => {
        const { story, profile } = setup([
            { ...STARTER, partySlot: -1 },
            { ...PICK, partySlot: 1 },
            { ...RECRUIT, partySlot: 0 },
        ]);
        const cast = (await story.cast())!;
        expect(profile().heroRosterId).toBe('hero');
        expect(profile().partnerRosterId).toBe('pick');
        expect(cast.original.hero.rosterId).toBe('hero');
        expect(cast.current.hero.rosterId).toBe('recruit');
    });

    it('is null with an empty roster', async () => {
        const { story } = setup([]);
        expect(await story.cast()).toBeNull();
    });
});

describe("the story's own two names (owner 2027-01-02)", () => {
    const SWAPPED = [
        { ...STARTER, partySlot: -1, nickname: 'Sparky' },
        { ...PICK, partySlot: -1 },
        { ...RECRUIT, partySlot: 0, nickname: 'Rio' },
        { ...RECRUIT, id: 'second', partySlot: 1, nickname: 'Duo' },
    ];

    it('a save from before starts from the ORIGINAL pair, whoever leads, and nothing is written', async () => {
        const { story, profile } = setup(SWAPPED, ANCHORS);
        const cast = (await story.cast())!;
        expect([cast.current.hero.rosterId, cast.current.hero.name]).toEqual(['recruit', 'Sparky']);
        expect([cast.current.partner.rosterId, cast.current.partner.name]).toEqual(['second', 'i18n:pikachu']);
        expect(await story.storyNames()).toEqual({
            player: { name: 'Sparky', own: null, byDefault: 'Sparky' },
            partner: { name: 'i18n:pikachu', own: null, byDefault: 'i18n:pikachu' },
        });
        expect(profile().story).toBeUndefined();
    });

    it('names the two roles in both casts and the read-only cast, and the Pokémon keep their own names', async () => {
        const { story } = setup(SWAPPED, ANCHORS);
        expect(await story.setStoryNames({ player: ' Ash ', partner: 'Misty' })).toBe(true);
        for (const cast of [(await story.cast())!, (await story.peekCast())!])
            for (const pair of [cast.current, cast.original])
                expect([pair.hero.name, pair.partner.name]).toEqual(['Ash', 'Misty']);
        expect(story.memberName(SWAPPED[2])).toBe('Rio');
        expect(story.memberName(SWAPPED[0])).toBe('Sparky');
    });

    it('leading as the story Partner: the Partner speaks as the protagonist, under the protagonist name', async () => {
        const { story } = setup([{ ...STARTER, partySlot: 1 }, { ...PICK, partySlot: 0 }], ANCHORS);
        const { current } = (await story.cast())!;
        expect([current.hero.rosterId, current.hero.name]).toEqual(['pick', 'i18n:charmander']);
        expect([current.partner.rosterId, current.partner.name]).toEqual(['hero', 'i18n:pikachu']);
    });

    it('one cleared goes back to its default, both cleared leave no field, and the rest of the record is kept', async () => {
        const story0 = { v: 3, beats: { 'spine.act1.lugia': true }, choices: {}, witnessed: {}, fromALaterBuild: { x: 1 } };
        const { story, profile } = setup(SWAPPED, { ...ANCHORS, story: story0 as never });
        await story.setStoryNames({ player: 'Ash', partner: 'Misty' });
        expect(profile().story).toMatchObject({ ...story0, names: { player: 'Ash', partner: 'Misty' } });
        await story.setStoryNames({ player: 'Ash', partner: '' });
        expect((profile().story as { names?: unknown }).names).toEqual({ player: 'Ash' });
        expect((await story.storyNames())!.partner.name).toBe('i18n:pikachu');
        await story.setStoryNames({ player: null, partner: null });
        expect('names' in profile().story!).toBe(false);
        expect(profile().story).toMatchObject(story0);
    });

    it('keeps the names through every other write of the record', async () => {
        const { story } = setup(SWAPPED, { ...ANCHORS, storyFlags: {} });
        await story.setStoryNames({ player: 'Ash', partner: 'Misty' });
        await story.setChoice('bell-response', 'kind');
        await story.markWitnessed('act1.lugia');
        await story.setClockDay('act2.jirachi-day-1', '2027-01-02');
        await story.resetStory('act1');
        expect((await story.cast())!.current.hero.name).toBe('Ash');
    });

    it('refuses what a nickname refuses, writing neither name', async () => {
        const { story, profile } = setup(SWAPPED, ANCHORS);
        expect(await story.setStoryNames({ player: 'Ash', partner: 'ElevenChars' })).toBe(false);
        expect(await story.setStoryNames({ player: 'A\u202Esh', partner: 'Misty' })).toBe(false);
        expect(profile().story).toBeUndefined();
    });

    it.each([['ElevenChars'], [7], [null], ['']])('a stored name that is not one (%j) says the default', async bad => {
        const { story } = setup(SWAPPED, { ...ANCHORS, story: { beats: {}, names: { player: bad, partner: 'Misty' } } as never });
        const { current } = (await story.cast())!;
        expect([current.hero.name, current.partner.name]).toEqual(['Sparky', 'Misty']);
    });

    it('has a protagonist, and no pair to name, before there is a Partner', async () => {
        const { story } = setup([{ ...STARTER, nickname: 'Sparky' }], { heroRosterId: 'hero' });
        expect(await story.storyNames()).toBeNull();
        expect(await story.protagonistName()).toBe('Sparky');
        TestBed.resetTestingModule();
        expect(await setup([]).story.protagonistName()).toBeNull();
    });

    it('tells the square to re-read its townsfolk', async () => {
        const { story } = setup(SWAPPED, ANCHORS);
        const before = story.revision();
        await story.setStoryNames({ player: 'Ash', partner: null });
        expect(story.revision()).toBe(before + 1);
    });
});

describe('owned NPC choice persistence', () => {
    it('rechecks ownership inside the actual queued profile mutation', async () => {
        const { service: rawDb, collections } = makeDb();
        const db: DatabaseService = rawDb;
        const save: SaveService = Object.assign(Object.create(SaveService.prototype),
            { db, profileWrites: Promise.resolve() });
        const story: StoryStateService = Object.assign(Object.create(StoryStateService.prototype),
            { save, _revision: signal(0) });
        let release!: () => void;
        await save.getProfile();
        let entered!: () => void;
        const started = new Promise<void>(resolve => { entered = resolve; });
        const held = new Promise<void>(resolve => { release = resolve; });
        const upsert = collections.pmdProfile.upsert.bind(collections.pmdProfile);
        vi.spyOn(collections.pmdProfile, 'upsert').mockImplementation(async row => {
            entered(); await held; return upsert(row);
        });
        const blocker = save.updateProfile({ money: 42 });
        await started;
        let current = true;
        const answer = story.setChoiceOwned('square-anthony-name', 'yes', () => current);
        current = false; release(); await blocker;
        expect(await answer).toBe(false);
        expect(collections.pmdProfile.rows.get('main')?.['story']).toBeUndefined();
        expect((Reflect.get(story, '_revision') as () => number)()).toBe(0);
    });

    it('drops a queued old answer after actual save replacement and retains legacy choices', async () => {
        const { service: rawDb, collections } = makeDb();
        const db: DatabaseService = rawDb;
        const save: SaveService = Object.assign(Object.create(SaveService.prototype),
            { db, profileWrites: Promise.resolve() });
        const story: StoryStateService = Object.assign(Object.create(StoryStateService.prototype),
            { save, _revision: signal(0) });
        await story.setChoice('awakening-anthony', 'yes');
        const generation = db.saveGeneration;
        let release!: () => void; let started!: () => void;
        const entered = new Promise<void>(resolve => { started = resolve; });
        const held = new Promise<void>(resolve => { release = resolve; });
        const blocker = db.withSaveMutation(generation, () => true, async () => { started(); await held; });
        await entered;
        const answer = db.withSaveMutation(generation, () => true,
            owned => story.setChoiceOwned('square-anthony-name', 'yes', owned));
        const replacement = db.replaceSave(async () => { collections.pmdProfile.rows.clear(); });
        release(); await blocker; await replacement;
        expect(await answer).toBeNull();
        expect(await story.getChoice('square-anthony-name')).toBeNull();
        await story.setChoice('awakening-anthony', 'yes');
        expect(await story.setChoiceOwned('square-anthony-name', 'no', () => true)).toBe(true);
        expect(await story.getChoice('awakening-anthony')).toBe('yes');
        expect(await story.getChoice('square-anthony-name')).toBe('no');
        await story.resetStory('act1');
        expect(await story.getChoice('awakening-anthony')).toBeNull();
        expect(await story.getChoice('square-anthony-name')).toBeNull();
    });
});
