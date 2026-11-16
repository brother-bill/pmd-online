import { TestBed } from '@angular/core/testing';
import { HomeArrivalService } from './home-arrival.service';
import { SaveService } from '../../../core/services/save/save.service';
import { StoryStateService } from '../../../core/services/story/story-state.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { installBuiltInStoryCampaigns } from '../../../shared/lib/story/campaigns';
import { emptyCampaignsRecord, migrateStoryRecord } from '../../../shared/lib/story/story-record';
import { storyCampaigns } from '../../../shared/lib/story/campaign-registry';
import { runStoryMoment } from '../../../shared/lib/story/story-director';
import { buildGateSnapshot } from '../../../core/services/progression/gate-snapshot';
import { heroStarterTheme } from './home.service';
import { drawableHouse, homeStructureFor } from '../../../shared/config/house-registry';
import type { HouseDef } from '../../../shared/config/house-registry';
import { houseSheetUsable } from '../lib/house-visual';
import type { SheetEntry } from '../../../shared/lib/dungeon/sheets/sheet-manifest';

function setup(held: string[], cleared: string[] = [], home: { tier?: number } = { tier: 0 }, storyFlags: Record<string, boolean> = {}, tutorialSettled = true) {
    const profile = {
        rankPoints: 0, storyFlags,
        story: { v: 3, beats: Object.fromEntries([...held, ...(tutorialSettled ? ['act1.tutorial'] : [])].map(id => [`spine.${id}`, true])) as Record<string, boolean> },
    };
    const getProfile = vi.fn(async () => profile);
    TestBed.configureTestingModule({ providers: [
        // Reads only: a preview that tried to write would throw on the missing method.
        { provide: SaveService, useValue: { getHome: async () => home, getProfile } },
        { provide: ProgressService, useValue: {
            whenLoaded: async () => undefined, clearedIds: () => new Set(cleared),
            arrivedRegionIds: () => new Set(['eastern-isles']),
        } },
    ] });
    return { service: TestBed.inject(HomeArrivalService), profile, getProfile };
}

afterEach(() => TestBed.resetTestingModule());

describe('HomeArrivalService', () => {
    it.each([undefined, 1, 2, 3])('previews the same record-v%s beats as the real story reader without changing progress', async v => {
        installBuiltInStoryCampaigns();
        const profile = { rankPoints: 0, storyFlags: { 'tutorial-child-found': true }, story: { v, beats: {
            'spine.act1.awakening': true, 'spine.home.arrival': true, 'spine.square.plot': true,
        }, choices: { kept: 'yes' }, witnessed: { old: true }, legacyExtra: 'kept' } };
        const original = structuredClone(profile);
        const save = { getHome: async () => ({ tier: 0 }), getProfile: async () => profile };
        // The real story reader, not a mocked migration result.
        const reader = Object.create(StoryStateService.prototype) as StoryStateService;
        Object.assign(reader, { save });
        TestBed.configureTestingModule({ providers: [
            { provide: SaveService, useValue: save },
            { provide: ProgressService, useValue: {
                whenLoaded: async () => undefined, clearedIds: () => new Set(['tiny-woods']),
                arrivedRegionIds: () => new Set(['eastern-isles']),
            } },
        ] });
        expect(await reader.hasBeat('act1.tutorial')).toBe((v ?? 1) < 3);
        // Current-v3 saves still owe the tutorial's thanks at home; only legacy versions are grandfathered.
        expect(await TestBed.inject(HomeArrivalService).coldStartAtHome()).toBe(v === 3);
        expect(profile).toEqual(original);
        expect(migrateStoryRecord(profile.story).beats['spine.act1.awakening']).toBe(true);
    });

    it('leaves legacy saves in the square', async () => {
        const { service } = setup(['act1.awakening', 'square.plot']);
        expect(await service.coldStartAtHome()).toBe(false);
    });

    it.each([0, 1, 4])('starts a welcomed tier-%s owner in the plaza, not on the plot', async tier => {
        const { service, profile } = setup(['act1.awakening', 'home.arrival', 'square.plot'], [], { tier });
        const before = structuredClone(profile);
        expect(await service.coldStartAtHome()).toBe(false);
        expect(profile).toEqual(before);
    });

    it('keeps an unowned save in the square without reading its story', async () => {
        const { service, getProfile } = setup(['act1.awakening', 'home.arrival', 'square.plot'], [], {}, { 'tutorial-child-found': true }, false);
        expect(await service.coldStartAtHome()).toBe(false);
        expect(getProfile).not.toHaveBeenCalled();
    });

    it('leaves a pending plaza scene unspent for the square to play', async () => {
        installBuiltInStoryCampaigns();
        const { service, profile } = setup(['act1.awakening', 'home.arrival', 'square.plot'], ['tiny-woods']);
        const before = structuredClone(profile);
        expect(await service.coldStartAtHome()).toBe(false);
        // The save is untouched, so the square's own hub-enter still hands it the plaza scene.
        expect(profile).toEqual(before);
        expect(profile.story.beats['spine.act1.alakazam-sighting']).toBeUndefined();
        const snapshot = buildGateSnapshot({
            profile: { ...profile, story: migrateStoryRecord(profile.story) },
            clearedIds: new Set(['tiny-woods']), arrivedRegionIds: new Set(['eastern-isles']),
        });
        const due = runStoryMoment({ kind: 'hub-enter' }, snapshot, emptyCampaignsRecord(), storyCampaigns()).due;
        expect(due?.beat.id).toBe('act1.alakazam-sighting');
        expect(due?.beat.spawn).toBe('plaza');
    });
});

/**
 * The seeds `e2e/tests/home-arrival.spec.ts` used to boot four times, decided
 * here instead. The browser keeps only the owner's row (the reload into the
 * plaza, and the plot one road west); the menu's routing on this answer is
 * `home-start.spec.ts`.
 */
describe('cold Play destination for the e2e seeds', () => {
    // `HUB_ENTRY_BEATS` (e2e/helpers/boot.ts), which every e2e save spends.
    const ENTRY = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];
    const WELCOME = ['square.plot', 'home.arrival'];
    it.each([
        { name: 'a legacy save stays in the square', held: ENTRY, home: {}, cleared: [], atHome: false },
        { name: 'an imported welcome flag with no home stays in the square', held: [...ENTRY, ...WELCOME], home: {}, cleared: [], atHome: false },
        { name: 'a welcomed owner of a tier-1 home starts in the plaza', held: [...ENTRY, ...WELCOME], home: { tier: 1 }, cleared: [], atHome: false },
        { name: 'a welcomed owner with a pending plaza beat starts in the plaza', held: [...ENTRY, ...WELCOME], home: { tier: 1 }, cleared: ['tiny-woods'], atHome: false },
    ])('$name', async ({ held, home, cleared, atHome }) => {
        const { service, profile } = setup(held, cleared, home);
        const before = structuredClone(profile);
        expect(await service.coldStartAtHome()).toBe(atHome);
        expect(profile).toEqual(before);
    });
});

/**
 * `e2e/tests/home-arrival.spec.ts`'s plot, from its seed: the fixture's reset
 * stamps the quiz starter (`DEFAULT_STARTER`, Charmander) as the story hero,
 * the test recruits Pikachu as Partner and sets tier 1. Read through the real
 * cast reader, that is Charmander's line, and tier 1 stands its house (#1365),
 * not the plain one the e2e expected until 2026-11-14 (build-sites run
 * 43572939467). The plain house there could only come from a manifest
 * without the hero row, which the last case pins.
 */
describe('the e2e seed\'s tier-1 house', () => {
    const roster = [
        { id: 'hero', species: 'Charmander', dexNo: 4, partySlot: 0, recruitedAt: '2026-11-14T08:00:00.000Z' },
        { id: 'partner', species: 'Pikachu', dexNo: 25, partySlot: 1, recruitedAt: '2026-11-14T08:00:00.001Z' },
    ];
    const profile = { heroRosterId: 'hero', partnerRosterId: 'partner' };

    function reader(): StoryStateService {
        // The real cast reader over the seeded save; a write would throw on the missing method.
        const story = Object.create(StoryStateService.prototype) as StoryStateService;
        Object.assign(story, {
            save: { getProfile: async () => profile, getRoster: async () => roster },
            trans: { instant: (key: string) => key },
        });
        return story;
    }

    /** A manifest row on the accepted 448×336 grid, as the CDN's objects manifest carries it. */
    function row(key: string): SheetEntry {
        return {
            key, name: key.split('.')[0], suffix: key.split('.')[1], image: `${key}.png`, json: `${key}.json`,
            width: 448, height: 336, rows: 3, frames_per_row: 4, frame_width: 112, frame_height: 112,
            row_directions: ['closed', 'ajar', 'open'], flip_hint: false,
        } as SheetEntry;
    }

    /** What the plot draws (`drawableOnCdn`) against a manifest of these keys. */
    function onCdn(def: HouseDef, keys: string[]): string {
        const rows = new Map(keys.map(key => [key, row(key)]));
        return drawableHouse(def, sheet => houseSheetUsable(def, sheet, key => rows.get(key))).id;
    }

    it('is Charmander\'s line, whose house is h1s02', async () => {
        const theme = await heroStarterTheme(reader());
        expect(theme).toBe('charmander');
        expect(homeStructureFor('house', 1, theme).id).toBe('h1s02');
        // Tier 0 would have been the hero's tent, which is what the deed replaces.
        expect(homeStructureFor('house', 0, theme).id).toBe('tent_charmander');
    });

    it('draws h1s02 on a CDN carrying its sheets, and the plain house only on one without them', async () => {
        const standing = homeStructureFor('house', 1, await heroStarterTheme(reader()));
        const plain = ['House_Normal_V2.None', 'House_Normal_V2.Night'];
        expect(onCdn(standing, [...plain, 'House_Hero_Charmander_V1.None', 'House_Hero_Charmander_V1.Night'])).toBe('h1s02');
        expect(onCdn(standing, plain)).toBe('house');
    });
});

describe('tutorial first-visit seam reload', () => {
    it('routes a paid tutorial with a granted plot to its still-unspent home welcome', async () => {
        const { service } = setup(['act1.awakening', 'square.plot'], [], { tier: 0 }, { 'tutorial-reward-paid': true });
        expect(await service.coldStartAtHome()).toBe(true);
    });

    it('sends a paid tutorial whose welcome already played to the plaza, like any owner', async () => {
        const { service } = setup(['act1.awakening', 'square.plot', 'home.arrival'], [], { tier: 0 }, { 'tutorial-reward-paid': true });
        expect(await service.coldStartAtHome()).toBe(false);
    });

    it.each([false, true])('routes a found child still owed its thanks home, where the family waits (paid: %s)', async paid => {
        // The thanks plays at home now (PlotScene), and records act1.tutorial
        // only once it has; a reload part-way, paid or not, goes back there.
        const { service, profile } = setup(['act1.awakening', 'square.plot'], [], { tier: 0 },
            { 'tutorial-child-found': true, ...(paid ? { 'tutorial-reward-paid': true } : {}) }, false);
        const before = structuredClone(profile);
        expect(await service.coldStartAtHome()).toBe(true);
        expect(profile).toEqual(before);
    });

    // A home tier without the grant beat is not the tutorial's plot either.
    it.each([{ home: {} }, { home: { tier: 0 } }])('leaves a found child with no plot grant to the square, which grants it and sends the team home: $home', async ({ home }) => {
        const { service } = setup(['act1.awakening'], [], home, { 'tutorial-child-found': true }, false);
        expect(await service.coldStartAtHome()).toBe(false);
    });
});


describe('unpaid tutorial skip home destination is a read-only preview', () => {
    it.each([false, true])('owes the actual granted welcome even when historic arrival is %s', async historic => {
        const { service } = setup(['act1.awakening', 'square.plot', ...(historic ? ['home.arrival'] : [])], [], { tier: 0 }, { 'tutorial-skip-home-pending': true });
        expect(await service.coldStartAtHome()).toBe(true);
    });
    it('does not manufacture an unowned home from a pending marker', async () => {
        const { service } = setup(['act1.awakening', 'square.plot'], [], {}, { 'tutorial-skip-home-pending': true });
        expect(await service.coldStartAtHome()).toBe(false);
    });
    it('still requires the actual plot grant beat', async () => {
        const { service } = setup(['act1.awakening'], [], { tier: 0 }, { 'tutorial-skip-home-pending': true });
        expect(await service.coldStartAtHome()).toBe(false);
    });
});
