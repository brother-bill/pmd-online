import { TestBed } from '@angular/core/testing';
import { pokemonName } from '../../../shared/lib/team/pokemon-nickname';
import { TranslationService } from '@singularity/ngx-utils';
import { vi } from 'vitest';
import { enInstant } from '../../../../testing/en-pack';
import type { StoryLine } from '../ui/dialog/story-text-dialog/story-text-dialog.component';
import { PortraitLoaderService } from '../../../shared/lib/portraits/portrait-loader.service';
import type { StandInSource } from '../lib/leader-stand-in';
import type { RewardSceneSpec, RewardSceneStaging } from '../lib/reward-scene';
import { speakerOf, type StoryScript } from '../lib/story-script';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';
import { BattleSfxService } from '../../../core/services/battle-sfx/battle-sfx.service';
import { StorySayService } from './story-say.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { SaveService } from '../../../core/services/save/save.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { REWARD_SCENE_SOUNDS, RewardSceneService } from './reward-scene.service';
import type { RewardSceneHost } from './reward-scene.service';
import { StoryStateService } from './story-state.service';

// BattleSfxService (faked below) imports Phaser at module level
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The entry point's half of the reward scene (owner brief 2026-10-13): it
 * picks the stage (a hosting map, else the story box alone), pays a handed
 * grant exactly once whatever happens to the show, and plays one scene at a
 * time. The beat order itself is `reward-scene.spec.ts`.
 */

const CAST = {
    hero: { rosterId: 'h', species: 'Charmander', dexNo: 4, name: 'Charmander' },
    partner: { rosterId: 'p', species: 'Pikachu', dexNo: 25, name: 'Pikachu' },
};

const SPEC: RewardSceneSpec = {
    thankers: [{ species: 'Whismur', lines: [{ key: 'story.reward.thanks.client.1' }] }],
    rewards: [
        { kind: 'money', amount: 300 },
        { kind: 'item', itemId: 'oran_berry' },
        { kind: 'rp', amount: 20 },
    ],
};

function textOf(line: string | StoryLine): string {
    return typeof line === 'string' ? line : line.text;
}

describe('RewardSceneService', () => {
    let current: unknown;
    let said: string[][];
    let sayHook: (() => Promise<void>) | null;
    let cast: typeof CAST | null;
    let leader: (StandInSource & { nickname?: string }) | undefined;
    let protagonist: string | null;
    let script: StoryScript | null;
    const playAsset = vi.fn(async () => undefined);
    const updateLocalStatus = vi.fn();
    const preloadPortraitsFor = vi.fn(async () => undefined);

    beforeEach(() => {
        current = undefined;
        said = [];
        sayHook = null;
        cast = { ...CAST };
        leader = undefined;
        protagonist = null;
        script = null;
        playAsset.mockClear();
        updateLocalStatus.mockClear();
        preloadPortraitsFor.mockClear();
        TestBed.configureTestingModule({
            providers: [
                { provide: SceneService, useValue: { getCurrentScene: () => current } },
                {
                    provide: StorySayService,
                    useValue: {
                        say: async (lines: (string | StoryLine)[]) => {
                            said.push(lines.map(textOf));
                            await sayHook?.();
                            return {};
                        },
                        hold: <T>(work: () => Promise<T>) => work(),
                    },
                },
                {
                    provide: StoryStateService,
                    useValue: {
                        cast: async () => (cast ? { current: cast, original: cast } : null),
                        speciesName: (species: string) => species,
                        memberName: (entry: { species: string; nickname?: string }) => pokemonName(entry),
                        protagonistName: async () => protagonist ?? (leader ? pokemonName(leader) : null),
                    },
                },
                { provide: SaveService, useValue: { getLeader: async () => leader } },
                {
                    provide: TranslationService,
                    useValue: {
                        instant: (key: string, params?: Record<string, unknown>) =>
                            enInstant(key, params),
                    },
                },
                { provide: BattleSfxService, useValue: { playAsset } },
                { provide: UiSettingsService, useValue: { reduceMotion: () => true } },
                { provide: PartySessionService, useValue: { updateLocalStatus } },
                { provide: PortraitLoaderService, useValue: { preloadPortraitsFor } },
            ],
        });
    });

    /** A map that stages it: records what it was asked, runs it on a fake stage. */
    function hostScene(opts: { busy?: boolean } = {}) {
        const calls: { dexNos: number[]; species: string[] }[] = [];
        const host: RewardSceneHost = {
            stageRewardScene(staged, dexNos, animations, play) {
                if (opts.busy) return null;
                script = staged;
                calls.push({ dexNos, species: animations.map(need => need.species) });
                const staging = {
                    stage: {
                        spawn: async () => null,
                        remove: () => undefined,
                    },
                    director: {},
                    playerSprite: { x: 0, y: 0 },
                } as unknown as RewardSceneStaging;
                return play(staging);
            },
        };
        current = host;
        return calls;
    }

    it('stages it on a map that hosts it, offering every reward in order with a ding, then the jingle', async () => {
        const calls = hostScene();
        const outcome = await TestBed.inject(RewardSceneService).play(SPEC);

        expect(calls).toEqual([{ dexNos: [293], species: ['Whismur'] }]);
        expect(said).toEqual([
            [enInstant('story.reward.thanks.client.1', { player: 'Charmander' })],
            [enInstant('story.reward.handout.money', { giver: 'Whismur', amount: '300' })],
            [enInstant('story.reward.handout.item', { giver: 'Whismur', item: 'Oran Berry' })],
            [enInstant('story.reward.handout.rp', { giver: 'Whismur', amount: '20' })],
        ]);
        expect(outcome.accepted).toEqual(SPEC.rewards);
        const { ding, jingle } = REWARD_SCENE_SOUNDS;
        expect(playAsset.mock.calls).toEqual([
            [ding.key, ding.path, { volume: ding.volume }],
            [ding.key, ding.path, { volume: ding.volume }],
            [jingle.key, jingle.path, { volume: jingle.volume }],
        ]);
        // The host raises the party's presence bit itself (runStoryScene)
        expect(updateLocalStatus).not.toHaveBeenCalled();
    });

    it('plays in the story box alone where nothing can stage it, raising inCutscene around it', async () => {
        hostScene({ busy: true });
        const outcome = await TestBed.inject(RewardSceneService).play(SPEC);

        expect(outcome.accepted).toEqual(SPEC.rewards);
        expect(said).toHaveLength(4);
        expect(preloadPortraitsFor).toHaveBeenCalledWith([293]);
        expect(updateLocalStatus.mock.calls).toEqual([[{ inCutscene: 1 }], [{ inCutscene: 0 }]]);
    });

    it('waits a bounded time for portraits that do not come, then plays', async () => {
        hostScene({ busy: true });
        preloadPortraitsFor.mockReturnValueOnce(new Promise<undefined>(() => undefined));
        vi.useFakeTimers();
        try {
            const played = TestBed.inject(RewardSceneService).play(SPEC);
            await vi.advanceTimersByTimeAsync(BALANCE.cutsceneAssets.portraitWaitMs - 1);
            expect(said).toEqual([]);
            await vi.advanceTimersByTimeAsync(1);
            expect(said).toHaveLength(4);
            await played;
        } finally {
            vi.useRealTimers();
        }
    });

    it('calls a handed grant once, before the first reward is offered', async () => {
        hostScene();
        const order: string[] = [];
        sayHook = async () => void order.push('say');
        const grant = vi.fn(async () => void order.push('grant'));
        await TestBed.inject(RewardSceneService).play({ ...SPEC, grant });

        expect(grant).toHaveBeenCalledTimes(1);
        expect(order).toEqual(['say', 'grant', 'say', 'say', 'say']);
    });

    it('still pays — once — when the scene falls over before reaching the grant', async () => {
        hostScene();
        sayHook = async () => {
            throw new Error('box would not open');
        };
        const grant = vi.fn(async () => undefined);
        await expect(TestBed.inject(RewardSceneService).play({ ...SPEC, grant })).rejects.toThrow(
            'box would not open',
        );
        expect(grant).toHaveBeenCalledTimes(1);
    });

    it('never pays twice when the scene falls over after the grant', async () => {
        hostScene();
        let says = 0;
        sayHook = async () => {
            if (++says === 3) throw new Error('mid-handout');
        };
        const grant = vi.fn(async () => undefined);
        await expect(TestBed.inject(RewardSceneService).play({ ...SPEC, grant })).rejects.toThrow(
            'mid-handout',
        );
        expect(grant).toHaveBeenCalledTimes(1);
    });

    it('plays one scene at a time, in the order asked', async () => {
        hostScene();
        const service = TestBed.inject(RewardSceneService);
        let release!: () => void;
        const gate = new Promise<void>(resolve => (release = resolve));
        sayHook = () => gate;

        const first = service.play(SPEC);
        const second = service.play({
            thankers: [{ species: 'Arcanine', lines: [{ key: 'story.reward.thanks.rescued.1' }] }],
            rewards: [],
        });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(said).toHaveLength(1);

        release();
        await Promise.all([first, second]);
        expect(said.at(-1)).toEqual([enInstant('story.reward.thanks.rescued.1')]);
        expect(said).toHaveLength(5);
    });

    it('thanks the leader by name on a save with no Partner', async () => {
        hostScene();
        cast = null;
        leader = { id: 'l', species: 'Bulbasaur', dexNo: 1, moves: [] };
        await TestBed.inject(RewardSceneService).play({ ...SPEC, rewards: [] });

        expect(said).toEqual([[enInstant('story.reward.thanks.client.1', { player: 'Bulbasaur' })]]);
    });

    it('thanks a nicknamed leader by its nickname (owner 2026-12-06)', async () => {
        hostScene();
        cast = null;
        leader = { id: 'l', species: 'Bulbasaur', dexNo: 1, moves: [], nickname: 'Bulby' };
        await TestBed.inject(RewardSceneService).play({ ...SPEC, rewards: [] });

        expect(said).toEqual([[enInstant('story.reward.thanks.client.1', { player: 'Bulby' })]]);
    });

    it("thanks by the story's protagonist name, whoever leads (owner 2027-01-02)", async () => {
        hostScene();
        cast = null;
        protagonist = 'Ash';
        leader = { id: 'l', species: 'Bulbasaur', dexNo: 1, moves: [], nickname: 'Bulby' };
        await TestBed.inject(RewardSceneService).play({ ...SPEC, rewards: [] });

        expect(said).toEqual([[enInstant('story.reward.thanks.client.1', { player: 'Ash' })]]);
        expect(script!.cast.hero.species).toBe('Bulbasaur');
    });

    it.each<[string, Partial<StandInSource>, object]>([
        ['Marowak-Alola', { species: 'Marowak-Alola', dexNo: 105 }, { variantId: '0001' }],
        ['an arrived Unown-B', { species: 'Unown', dexNo: 201, arrivedAs: { id: 'unownb', name: 'Unown-B' } }, { variantId: '0001' }],
        ['a shiny in alternate colors', { look: 1, shiny: true }, { shiny: true, variantId: '0001' }],
    ])('%s leading with no Partner stands in for both in its own look', async (_name, look, face) => {
        hostScene();
        cast = null;
        leader = { id: 'l', species: 'Bulbasaur', dexNo: 1, moves: [], ...look };
        await TestBed.inject(RewardSceneService).play({ ...SPEC, rewards: [] });

        expect(speakerOf(script!.cast.hero, 'Happy').variant).toEqual(face);
        expect(speakerOf(script!.cast.partner, 'Happy').variant).toEqual(face);
        expect(spriteVariantFor(script!.cast.hero)).toEqual(spriteVariantFor(leader));
    });
});
