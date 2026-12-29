import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { DungeonScene } from '../../dungeon/scenes/dungeon.scene';
import { EntityGrid } from '../../dungeon/lib/turn-system/entity-grid';
import type { DungeonEntity } from '../../dungeon/lib/turn-system/entity-types';
import { StoryStateService } from '../../story/services/story-state.service';
import type { StoryScript } from '../../story/lib/story-script';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { SaveService } from '../../../core/services/save/save.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdProfile, PmdProgress, PmdRosterEntry } from '../../../core/services/database/database.service';
import { FakeCollection, fakeDatabaseService } from '../../../core/services/database/database.testing';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';

/**
 * A guest who puts the Partner in the lead during the tutorial (in-game
 * report 2026-12-27: Quaxly, then Chespin). The welcome on the plot cast the
 * recorded pair around the live leader, so a second Chespin walked beside
 * the player and the Quaxly was only a face in the box. Each of the two keeps
 * its own species, name and sprite in town, in the box and in a dungeon.
 *
 * The save, the cast and the script builders are the real ones, over a
 * device-local save nobody has signed in to; only the stage is a recorder.
 */
type Row = Record<string, unknown>;
type Call = (...args: unknown[]) => unknown;
const method = (scene: { prototype: object }, name: string): Call => Reflect.get(scene.prototype, name) as Call;

const HERO = 'Quaxly';
const PARTNER = 'Chespin';

async function guest(swapped: boolean) {
    const profile = { id: 'main', teamName: '', money: 0, rankPoints: 0, storyFlags: {},
        updatedAt: '2026-12-27T00:00:00.000Z' } as unknown as PmdProfile;
    const progress: PmdProgress = { id: 'main', highestUnlockedIndex: 1, clearedIds: [], updatedAt: profile.updatedAt };
    const collections = {
        pmdRoster: new FakeCollection<PmdRosterEntry & Row>('id', []),
        pmdProfile: new FakeCollection<PmdProfile & Row>('id', [profile as PmdProfile & Row]),
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
    };
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: { saveGeneration: 1, collections: async () => collections,
                listRunStates: async () => [], getProgress: async () => progress } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    const save = TestBed.inject(SaveService);
    const storyState = TestBed.inject(StoryStateService);
    const hero = await save.completeQuiz('Docile', HERO);
    const partner = await save.recruitPartner(PARTNER);
    // What Chansey's list and the dungeon's own leader switch both write.
    if (swapped) await save.setLeader(partner.id);
    return { save, storyState, hero, partner };
}

/** The first arrival home, through the plot's own thanks and welcome. */
async function arriveHome({ save, storyState }: Awaited<ReturnType<typeof guest>>) {
    await save.setStoryFlag('tutorial-child-found');
    await storyState.markBeat('square.plot');
    const spawned: string[] = [];
    const said: StoryLine[] = [];
    const warmed: number[][] = [];
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        stagingGeneration: 1,
        interactionDb: fakeDatabaseService().service,
        interactionAuth: { accountVersion: 0, isSignedIn: () => false },
        save, storyState,
        trans: { instant: (key: string) => key },
        home3d: { isOpen: () => false }, home3dWalk: { isOpen: () => false }, roomScene: false,
        visits: { operation: () => 0, readOnly: () => false },
        scene: { isActive: () => true },
        homeDeeds: { healGrantedPlot: vi.fn(async () => false) },
        exitRects: new Map([['hub', { x: 180, y: 30, w: 8, h: 32 }]]),
        player: { sprite: { x: 160, y: 40 } },
        sceneStage: { spawn: vi.fn(async (species: string) => { spawned.push(species); return null; }), remove: vi.fn() },
        sceneDirector: {
            emote: vi.fn(async () => undefined), panTo: vi.fn(async () => undefined),
            sparkle: vi.fn(async () => undefined), flashWhite: vi.fn(async () => undefined),
        },
        sayStory: vi.fn(async (lines: (string | StoryLine)[]) => {
            said.push(...lines.map(line => (typeof line === 'string' ? { text: line } : line)));
            return {};
        }),
        storySay: { close: vi.fn(), hold: (work: () => Promise<unknown>) => work() },
        ambienceSettings: { reduceMotion: () => true },
        battleSfx: { playAsset: vi.fn(async () => undefined) },
        tutorialReward: { pay: vi.fn(async () => []) },
        runStoryScene: vi.fn(async (_script: StoryScript, portraits: number[], play: () => Promise<unknown>) => {
            warmed.push(portraits);
            return play();
        }),
    });
    const ticket = { generation: 1, owner: 0 };
    const act = async (name: string) => {
        spawned.length = said.length = warmed.length = 0;
        await method(PlotScene, name).call(scene, ticket);
        return { spawned: [...spawned], said: [...said], warmed: warmed.flat() };
    };
    return { thanks: await act('maybeThankForRescue'), welcome: await act('maybeWelcomeHome') };
}

/** Who speaks, as the box shows them: cast slot, name and face. */
const cast = (lines: StoryLine[], who: 'hero' | 'partner') =>
    [...new Set(lines.filter(line => line.speaker?.who === who)
        .map(line => `${line.speaker!.species}/${line.speaker!.name}/${line.speaker!.dexNo}`))];
const face = (entry: PmdRosterEntry) => `${entry.species}/${entry.species}/${entry.dexNo}`;

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe.each([
    ['the starter still leads', false],
    ['the Partner was put in the lead during the tutorial', true],
] as const)('a guest\'s pair, when %s', (_label, swapped) => {
    it('stands and speaks at home as the two Pokémon they are', async () => {
        const team = await guest(swapped);
        const [leader, beside] = swapped ? [team.partner, team.hero] : [team.hero, team.partner];
        // The live walker the plot draws the player as.
        expect((await team.save.getTownLook()).look?.species).toBe(leader.species);

        const { thanks, welcome } = await arriveHome(team);
        expect(thanks.spawned).toContain(beside.species);
        expect(thanks.spawned).not.toContain(leader.species);
        expect(cast(thanks.said, 'partner')).toEqual([face(beside)]);

        expect(welcome.spawned).toEqual([beside.species]);
        expect(cast(welcome.said, 'partner')).toEqual([face(beside)]);
        expect(cast(welcome.said, 'hero')).toEqual([face(leader)]);
        expect(welcome.warmed).toEqual([leader.dexNo, beside.dexNo]);
    });

    it('enters a dungeon and speaks there as the same two', async () => {
        const team = await guest(swapped);
        const [leader, beside] = swapped ? [team.partner, team.hero] : [team.hero, team.partner];
        const sprite = { setPosition: vi.fn() };
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({
            sprite, shadow: sprite,
        } as unknown as ReturnType<PMDAnimationDriver['initSprites']>);
        for (const name of ['ensureAnimations', 'setIdle'] as const) {
            vi.spyOn(PMDAnimationDriver.prototype, name).mockImplementation(() => undefined);
        }
        vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockImplementation(() => []);
        const grid = new EntityGrid();
        const body = { id: 'player', position: { x: 2, y: 2 }, isPlayer: true, isAlly: true } as DungeonEntity;
        grid.add(body);
        const loadPokemon = vi.fn(async (..._args: unknown[]) => ({}));
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            entityGrid: grid, playerAdapter: body, saveService: team.save, storyState: team.storyState,
            trans: { instant: (key: string) => key },
            leaderEntry: await team.save.getLeader(),
            allyCarry: new Map(), allyRoster: new Map(), firstClearCap: null,
            run: { isPit: () => false, dojoBout: () => null },
            session: { isActive: () => false },
            tweens: { killTweensOf: vi.fn() },
            pokemonLoader: { loadPokemon },
            appearance: { getLook: async () => ({ ids: [], fit: {} }), bind: async () => () => undefined },
            mayFieldLocalAllies: () => true,
            findAdjacentFreeTile: (at: { x: number; y: number }) => ({ x: at.x + 1, y: at.y }),
        });
        await method(DungeonScene, 'spawnPartyAllies').call(scene, true);

        expect((await team.save.getLeader())?.id).toBe(leader.id);
        const allies = grid.getAllAllies().filter(ally => ally.id !== 'player');
        expect(allies.map(ally => [ally.id, ally.speciesName])).toEqual([[beside.id, beside.species]]);
        expect(loadPokemon.mock.calls.map(([, id, species]) => [id, species]))
            .toEqual([[String(beside.dexNo).padStart(4, '0'), beside.species]]);

        const script = await method(DungeonScene, 'buildDungeonStoryScript').call(scene) as StoryScript;
        expect(script.cast.hero).toMatchObject({ rosterId: leader.id, species: leader.species, name: leader.species });
        expect(script.cast.partner).toMatchObject({ rosterId: beside.id, species: beside.species, name: beside.species });
    });
});
