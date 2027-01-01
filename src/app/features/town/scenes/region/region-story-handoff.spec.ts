import { describe, expect, it, vi } from 'vitest';

import { Scenes } from '../../../../shared/enums/scenes';
import { belowTextureKey } from '../../../../core/scenes/district-kit/district-descriptor';
import type { MountedDistrictMap } from '../../../../core/scenes/district-kit/district-descriptor';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../../story/lib/campaigns';
import { ACT3_BEATS } from '../../../story/lib/campaigns/act3.campaign';
import { ACT4_BEATS } from '../../../story/lib/campaigns/act4.campaign';
import { SALTLIGHT_EPILOGUE_BEAT } from '../../../story/lib/campaigns/act2-epilogue.campaign';
import { DistrictScene, standArrivalAt } from '../district/district.scene';
import { LandingScene } from '../district/landing.scene';
import { HubWorldScene } from '../hub-world/hub-world.scene';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { regionCase } from '../../../../../testing/region-stage-cases';
import { regionStoryScript, regionStoryStaging, regionTellingDouble } from '../../../../../testing/region-story-staging.fake';
import type { RegionStoryContext } from './region-story-staging';
import { HARROWFIELD_MAP, REGION_MAPS, SALTLIGHT_MAP, SKYREACH_MAP } from './region-maps';
import { EvensongScene, HalfturnScene, HarrowfieldScene, HideoutSetScene, LastlightScene, ObservatoryScene, SaltlightScene, SkyreachStepsScene, TemporalSummitScene } from './region.scene';
import { HIDEOUT_SET, STORY_SETS } from './story-sets';
import { REFUSAL_CHOICE } from '../hub-world/act3-square-cutscenes';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import {
    REGION_STORIES,
    readRegionStoryHandOff,
    readStandAt,
    regionPaintingTextureKey,
    regionStoryHandOffData,
    regionStoryPainting,
    standAtData,
    type RegionStory,
    type RegionStoryBack,
    type RegionStoryBeat,
    type RegionStoryHandOff,
} from './region-story-handoff';
import { playSaltlightEpilogueOnMap, playSaltlightOnMap } from './saltlight-region-cutscenes';
import { playHarrowfieldOnMap } from './harrowfield-region-cutscene';
import { playHalfturnOnMap } from './halfturn-region-cutscene';
import { playObservatoryOnMap } from './observatory-region-cutscenes';
import { playLastlightOnMap, playMasksOnMap } from './lastlight-region-cutscenes';
import { playNibOnSet } from './hideout-set-cutscenes';
import { evensongMapAnimations } from './evensong-region-cutscene';
import { ACT4_SQUARE_LINES } from '../hub-world/act4-square-cutscenes';
import { EVENSONG_MAP } from './region-maps';

/**
 * R85: the story scenes a town map hands to the region map they happen on.
 *
 * - **The table:** each scene's region, its painting (the region map's own,
 *   under the region map's own texture key), and its beat's home, which the
 *   hand-off does not move.
 * - **The data:** a hand-off and the way back survive the transition, and
 *   nothing else reads as one.
 * - **The hand-off** (`DistrictScene.handOffRegionStory`): it waits for the
 *   region's painting where the home has a painted telling to fall back on,
 *   and does nothing without it.
 * - **The homes:** the Landing hands over A2-1a and A2-5e; the square A3-1a,
 *   A3-3b (with `rascal-report`), A3-4a, A3-7a, A3-7c (with its dragon),
 *   A4-1a, A4-2a, Kirlia's masks talk and A4-7c (with `blank-lantern`); each
 *   tells its painted version when the hand-off does not happen.
 * - **The region:** it tells the scene, records the choice the scene asked
 *   (once, before the beat), records the beat, and sends the player back
 *   where they stood; a failed scene records nothing and sends nobody
 *   anywhere. The hideout is a story set told the same way.
 */

const PLAIN_BEATS = [
    'act2.saltlight',
    SALTLIGHT_EPILOGUE_BEAT,
    ACT4_BEATS.harrowfield,
    ACT3_BEATS.halfturn,
    ACT3_BEATS.theRoadNorth,
    ACT4_BEATS.lastlight,
    ACT4_BEATS.masks,
    ACT3_BEATS.nib,
] as const;

/** A story with the fields its beat carries. */
const storyOf = (beat: RegionStoryBeat): RegionStory =>
    beat === ACT3_BEATS.longWalk
        ? { beat, night: false, tookEmber: false }
        : beat === ACT3_BEATS.charizardGoes
          ? { beat, dragon: 'zekrom' }
          : beat === ACT3_BEATS.stash
            ? { beat, rascalReport: 'report' }
            : beat === ACT3_BEATS.offer
              ? { beat, wellReply: null }
              : beat === 'epilogue.evensong'
                ? { beat, lantern: 'song' }
            : { beat };
const BACK: RegionStoryBack = { scene: Scenes.DistrictSouth, at: { x: 312, y: 248 }, facing: 'up-left' };
const HIDEOUT_ANCHORS = regionCase(HIDEOUT_SET).anchors;

describe('the region story table', () => {
    it('tells each scene on its region, and the ones that were painted go back home after', () => {
        expect(REGION_STORIES[ACT3_BEATS.longWalk]).toEqual({ scene: Scenes.RegionSkyreach, returns: false, waitsForPainting: false });
        const painted = (scene: Scenes) => ({ scene, returns: true, waitsForPainting: true });
        expect(REGION_STORIES['act2.saltlight']).toEqual(painted(Scenes.RegionSaltlight));
        expect(REGION_STORIES[SALTLIGHT_EPILOGUE_BEAT]).toEqual(painted(Scenes.RegionSaltlight));
        expect(REGION_STORIES[ACT4_BEATS.harrowfield]).toEqual(painted(Scenes.RegionHarrowfield));
        expect(REGION_STORIES[ACT3_BEATS.halfturn]).toEqual(painted(Scenes.RegionHalfturn));
        expect(REGION_STORIES[ACT3_BEATS.theRoadNorth]).toEqual(painted(Scenes.RegionObservatory));
        expect(REGION_STORIES[ACT3_BEATS.charizardGoes]).toEqual(painted(Scenes.RegionObservatory));
        expect(REGION_STORIES[ACT4_BEATS.lastlight]).toEqual(painted(Scenes.RegionLastlight));
        expect(REGION_STORIES[ACT4_BEATS.masks]).toEqual(painted(Scenes.RegionLastlight));
        // Team Rascal's hideout is a story set, told on the same terms (doc 70 §14 item 7).
        expect(REGION_STORIES[ACT3_BEATS.stash]).toEqual(painted(Scenes.SetHideout));
        expect(REGION_STORIES[ACT3_BEATS.nib]).toEqual(painted(Scenes.SetHideout));
        // A3-2a on the Temporal Tower summit, a story set (doc 70 §14 item 4).
        expect(REGION_STORIES[ACT3_BEATS.offer]).toEqual(painted(Scenes.SetTemporalSummit));
        // A4-7c in the Partner's town, a story place walked like a region (#6903).
        expect(REGION_STORIES['epilogue.evensong']).toEqual(painted(Scenes.RegionEvensong));
        expect(Object.keys(REGION_STORIES)).toHaveLength(13);
    });

    it('loads the region map\'s own painting under the region map\'s own texture key', () => {
        for (const beat of Object.keys(REGION_STORIES) as RegionStoryBeat[]) {
            const map = [...REGION_MAPS, ...STORY_SETS].find(region => region.descriptor.key === REGION_STORIES[beat].scene)!;
            expect(regionStoryPainting(beat), beat).toBe(map.descriptor.image);
            expect(regionPaintingTextureKey(beat), beat).toBe(belowTextureKey(map.descriptor));
        }
        expect(regionPaintingTextureKey('epilogue.evensong')).toBe(belowTextureKey(EVENSONG_MAP.descriptor));
        expect(regionStoryPainting('epilogue.evensong')).toBe(EVENSONG_MAP.descriptor.image);
    });

    it('leaves every beat\'s home where it was: the director still raises it at the town map', () => {
        const homeOf = (id: string) => BUILT_IN_STORY_CAMPAIGNS.flatMap(campaign => campaign.beats).find(beat => beat.id === id)?.home;
        expect(homeOf('act2.saltlight')).toEqual({ kind: 'district', id: Scenes.DistrictSouth });
        expect(homeOf(SALTLIGHT_EPILOGUE_BEAT)).toEqual({ kind: 'district', id: Scenes.DistrictSouth });
        for (const beat of [ACT4_BEATS.harrowfield, ACT3_BEATS.halfturn, ACT3_BEATS.stash, ACT3_BEATS.nib, ACT3_BEATS.offer, ACT3_BEATS.theRoadNorth, ACT3_BEATS.charizardGoes, ACT4_BEATS.lastlight, ACT4_BEATS.masks, 'epilogue.evensong']) {
            expect(homeOf(beat), beat).toEqual({ kind: 'hub' });
        }
        expect(homeOf(ACT3_BEATS.longWalk)).toEqual(expect.objectContaining({ kind: 'hub' }));
    });
});

describe('the hand-off data', () => {
    it('carries a story and the way back through the transition, by the gate\'s spawn', () => {
        for (const beat of PLAIN_BEATS) {
            const handOff: RegionStoryHandOff = { story: { beat }, back: BACK };
            const data = regionStoryHandOffData(handOff);
            expect(data.from).toBe('gate');
            expect(readRegionStoryHandOff(data, REGION_STORIES[beat].scene)).toEqual(handOff);
        }
    });

    it('carries Charizard\'s dragon with A3-7c, and nothing that is not a dragon', () => {
        for (const dragon of ['reshiram', 'zekrom'] as const) {
            const handOff: RegionStoryHandOff = { story: { beat: ACT3_BEATS.charizardGoes, dragon }, back: BACK };
            expect(readRegionStoryHandOff(regionStoryHandOffData(handOff), Scenes.RegionObservatory)).toEqual(handOff);
        }
        const bent = (story: unknown) => ({ regionStory: { story, back: null } });
        expect(readRegionStoryHandOff(bent({ beat: ACT3_BEATS.charizardGoes }), Scenes.RegionObservatory)).toBeNull();
        expect(readRegionStoryHandOff(bent({ beat: ACT3_BEATS.charizardGoes, dragon: 'kyurem' }), Scenes.RegionObservatory)).toBeNull();
        // Only its own fields cross.
        const data = regionStoryHandOffData({ story: { beat: ACT3_BEATS.charizardGoes, dragon: 'reshiram', extra: 1 } as unknown as RegionStory, back: null });
        expect(data.regionStory.story).toEqual({ beat: ACT3_BEATS.charizardGoes, dragon: 'reshiram' });
    });

    it('carries `rascal-report` with A3-3b, unanswered included, and nothing that is not an answer', () => {
        for (const rascalReport of ['report', 'let', null] as const) {
            const handOff: RegionStoryHandOff = { story: { beat: ACT3_BEATS.stash, rascalReport }, back: BACK };
            const data = regionStoryHandOffData(handOff);
            expect(data.from).toBe('gate');
            expect(readRegionStoryHandOff(data, Scenes.SetHideout)).toEqual(handOff);
        }
        const bent = (story: unknown) => ({ regionStory: { story, back: null } });
        expect(readRegionStoryHandOff(bent({ beat: ACT3_BEATS.stash }), Scenes.SetHideout)).toBeNull();
        expect(readRegionStoryHandOff(bent({ beat: ACT3_BEATS.stash, rascalReport: 'forgive' }), Scenes.SetHideout)).toBeNull();
        // Only its own fields cross, and only the hideout reads it.
        const data = regionStoryHandOffData({ story: { beat: ACT3_BEATS.stash, rascalReport: 'let', extra: 1 } as unknown as RegionStory, back: null });
        expect(data.regionStory.story).toEqual({ beat: ACT3_BEATS.stash, rascalReport: 'let' });
        expect(readRegionStoryHandOff(data, Scenes.RegionHalfturn)).toBeNull();
    });

    it('carries A3-4a to the hideout with nothing but its beat: its nickname is asked there', () => {
        const data = regionStoryHandOffData({ story: { beat: ACT3_BEATS.nib, nickname: 'tag' } as unknown as RegionStory, back: BACK });
        expect(data.regionStory.story).toEqual({ beat: ACT3_BEATS.nib });
        expect(readRegionStoryHandOff(data, Scenes.SetHideout)).toEqual({ story: { beat: ACT3_BEATS.nib }, back: BACK });
        expect(readRegionStoryHandOff(data, Scenes.RegionLastlight)).toBeNull();
    });

    it('carries the well\'s reply with A3-2a to the summit set, and nothing that is not one', () => {
        for (const wellReply of ['unwish', 'met', 'sit', null] as const) {
            const handOff: RegionStoryHandOff = { story: { beat: ACT3_BEATS.offer, wellReply }, back: BACK };
            expect(readRegionStoryHandOff(regionStoryHandOffData(handOff), Scenes.SetTemporalSummit)).toEqual(handOff);
        }
        const bent = (story: unknown) => ({ regionStory: { story, back: null } });
        expect(readRegionStoryHandOff(bent({ beat: ACT3_BEATS.offer }), Scenes.SetTemporalSummit)).toBeNull();
        expect(readRegionStoryHandOff(bent({ beat: ACT3_BEATS.offer, wellReply: 'wish' }), Scenes.SetTemporalSummit)).toBeNull();
        // Told on the set and nowhere else.
        expect(readRegionStoryHandOff(bent({ beat: ACT3_BEATS.offer, wellReply: 'met' }), Scenes.RegionSkyreach)).toBeNull();
        const data = regionStoryHandOffData({ story: { beat: ACT3_BEATS.offer, wellReply: 'sit', extra: 1 } as unknown as RegionStory, back: null });
        expect(data.regionStory.story).toEqual({ beat: ACT3_BEATS.offer, wellReply: 'sit' });
    });

    it('carries `blank-lantern` with A4-7c to Evensong, unanswered included, and nothing that is not an answer', () => {
        for (const lantern of ['name', 'song', 'fit', null] as const) {
            const handOff: RegionStoryHandOff = { story: { beat: 'epilogue.evensong', lantern }, back: BACK };
            const data = regionStoryHandOffData(handOff);
            expect(data.from).toBe('gate');
            expect(readRegionStoryHandOff(data, Scenes.RegionEvensong)).toEqual(handOff);
        }
        const bent = (story: unknown) => ({ regionStory: { story, back: null } });
        // A missing field is not the shape; null is a carried answer.
        expect(readRegionStoryHandOff(bent({ beat: 'epilogue.evensong' }), Scenes.RegionEvensong)).toBeNull();
        expect(readRegionStoryHandOff(bent({ beat: 'epilogue.evensong', lantern: 'bell' }), Scenes.RegionEvensong)).toBeNull();
        expect(readRegionStoryHandOff(bent({ beat: 'epilogue.evensong', lantern: 1 }), Scenes.RegionEvensong)).toBeNull();
        // Only its own fields cross, and only Evensong reads it.
        const data = regionStoryHandOffData({ story: { beat: 'epilogue.evensong', lantern: 'fit', extra: 1 } as unknown as RegionStory, back: null });
        expect(data.regionStory.story).toEqual({ beat: 'epilogue.evensong', lantern: 'fit' });
        expect(readRegionStoryHandOff(data, Scenes.RegionLastlight)).toBeNull();
    });

    it('is read only by the region that tells it, and only in its own shape', () => {
        const data = regionStoryHandOffData({ story: { beat: 'act2.saltlight' }, back: BACK });
        expect(readRegionStoryHandOff(data, Scenes.RegionHarrowfield)).toBeNull();
        expect(readRegionStoryHandOff({ from: 'gate' }, Scenes.RegionSaltlight)).toBeNull();
        expect(readRegionStoryHandOff({ regionStory: { story: { beat: 'act2.sea-sound' }, back: null } }, Scenes.RegionSaltlight)).toBeNull();
        const bent = (back: unknown) => ({ regionStory: { story: { beat: 'act2.saltlight' }, back } });
        expect(readRegionStoryHandOff(bent({ ...BACK, scene: 'Nowhere' }), Scenes.RegionSaltlight)).toBeNull();
        expect(readRegionStoryHandOff(bent({ ...BACK, facing: 'sideways' }), Scenes.RegionSaltlight)).toBeNull();
        expect(readRegionStoryHandOff(bent({ ...BACK, at: { x: Number.NaN, y: 1 } }), Scenes.RegionSaltlight)).toBeNull();
        expect(readRegionStoryHandOff(bent(undefined), Scenes.RegionSaltlight)).toEqual({ story: { beat: 'act2.saltlight' }, back: null });
    });

    it('stands the way back where the player stood, facing as they were; any other arrival is the map\'s own', () => {
        expect(readStandAt(standAtData(BACK))).toEqual({ at: BACK.at, facing: BACK.facing });
        expect(readStandAt({ from: 'gate' })).toBeNull();
        expect(readStandAt({ standAt: { x: 1, y: 2, facing: 'nowhere' } })).toBeNull();
        expect(readStandAt(undefined)).toBeNull();
    });

    it('moves a mounted arrival to the way back\'s point and facing, held inside the map', () => {
        const mounted = { data: { widthPx: 400, heightPx: 300 }, spawn: { x: 10, y: 20 }, facing: 'down' } as unknown as MountedDistrictMap;
        expect(standArrivalAt(mounted, null)).toBe(mounted);
        expect(standArrivalAt(mounted, { at: { x: 120, y: 90 }, facing: 'left' })).toEqual(expect.objectContaining({ spawn: { x: 120, y: 90 }, facing: 'left' }));
        expect(standArrivalAt(mounted, { at: { x: 900, y: -5 }, facing: 'up' }).spawn).toEqual({ x: 400, y: 0 });
    });
});

// ─── the hand-off from a town map ───

/** A town map double with a loader whose painting either arrives or 404s. */
function townMap(opts: { painting: 'held' | 'arrives' | 'missing'; leave?: 'during-load' | 'during-fade' } = { painting: 'arrives' }) {
    let active = true;
    const events: string[] = [];
    const textures = new Set<string>(opts.painting === 'held' ? [regionPaintingTextureKey('act2.saltlight')] : []);
    const listeners = new Map<string, ((file: { key?: string }) => void)[]>();
    const on = (event: string, fn: (file: { key?: string }) => void) => listeners.set(event, [...(listeners.get(event) ?? []), fn]);
    const load = {
        once: on,
        on,
        off: () => load,
        isLoading: () => false,
        start: () => {
            for (const [event, fns] of listeners) {
                const key = [...pending][0];
                if (opts.leave === 'during-load') active = false;
                if (opts.painting === 'arrives' && event === `filecomplete-image-${key}`) {
                    textures.add(key);
                    fns.forEach(fn => fn({ key }));
                }
                if (opts.painting === 'missing' && event === 'loaderror') fns.forEach(fn => fn({ key }));
            }
        },
        image: (key: string, url: string) => {
            events.push(`load:${url}`);
            pending.add(key);
        },
    };
    const pending = new Set<string>();
    const player = { inputLocked: false, sprite: { x: 140, y: 96 }, direction: 'left' };
    const scene = Object.assign(Object.create(DistrictScene.prototype) as object, {
        scene: { isActive: () => active, key: Scenes.DistrictSouth },
        textures: { exists: (key: string) => textures.has(key) },
        load,
        time: { delayedCall: () => undefined },
        assetUrl: (path: string) => `cdn/${path}`,
        player,
        fadeOut: vi.fn(async () => {
            events.push('fade-out');
            if (opts.leave === 'during-fade') active = false;
        }),
        transitionToLazy: vi.fn(async function (this: { leavingFor?: string }, key: string) {
            events.push(`hand-off:${key}`);
            this.leavingFor = key;
        }),
    }) as Record<string, any>;
    const handOff = (beat: RegionStoryBeat) =>
        (DistrictScene.prototype as unknown as Record<string, (story: unknown, alive: () => boolean) => Promise<boolean>>)['handOffRegionStory'].call(
            scene,
            storyOf(beat),
            () => active,
        );
    return { scene, events, player, handOff };
}

describe('the hand-off from a town map', () => {
    it('loads the region\'s painting first, then holds the walker, fades, and hands off with where it stood', async () => {
        const run = townMap({ painting: 'arrives' });
        expect(await run.handOff('act2.saltlight')).toBe(true);
        expect(run.events).toEqual([`load:cdn/${SALTLIGHT_MAP.descriptor.image}`, 'fade-out', `hand-off:${Scenes.RegionSaltlight}`]);
        expect(run.player.inputLocked).toBe(true);
        const data = run.scene['transitionToLazy'].mock.calls[0][1];
        expect(readRegionStoryHandOff(data, Scenes.RegionSaltlight)).toEqual({
            story: { beat: 'act2.saltlight' },
            back: { scene: Scenes.DistrictSouth, at: { x: 140, y: 96 }, facing: 'left' },
        });
    });

    it('does not fetch a painting the game already holds', async () => {
        const run = townMap({ painting: 'held' });
        expect(await run.handOff('act2.saltlight')).toBe(true);
        expect(run.events).toEqual(['fade-out', `hand-off:${Scenes.RegionSaltlight}`]);
    });

    it('does nothing at all when the painting will not load: the home tells it over its own painting', async () => {
        const run = townMap({ painting: 'missing' });
        expect(await run.handOff(ACT4_BEATS.harrowfield)).toBe(false);
        expect(run.events).toEqual([`load:cdn/${HARROWFIELD_MAP.descriptor.image}`]);
        expect(run.player.inputLocked).toBe(false);
        expect(run.scene['transitionToLazy']).not.toHaveBeenCalled();
    });

    it('hands off nothing when the map was left on the way, and tells nothing either', async () => {
        const loading = townMap({ painting: 'arrives', leave: 'during-load' });
        expect(await loading.handOff('act2.saltlight')).toBe(true);
        expect(loading.scene['fadeOut']).not.toHaveBeenCalled();
        const fading = townMap({ painting: 'arrives', leave: 'during-fade' });
        expect(await fading.handOff('act2.saltlight')).toBe(true);
        expect(fading.scene['transitionToLazy']).not.toHaveBeenCalled();
    });

    it('waits for the hideout set\'s own painting before handing A3-3b off, and hands off nothing without it', async () => {
        const run = townMap({ painting: 'arrives' });
        expect(await run.handOff(ACT3_BEATS.stash)).toBe(true);
        expect(run.events).toEqual([`load:cdn/${HIDEOUT_SET.descriptor.image}`, 'fade-out', `hand-off:${Scenes.SetHideout}`]);
        expect(readRegionStoryHandOff(run.scene['transitionToLazy'].mock.calls[0][1], Scenes.SetHideout)).toEqual({
            story: { beat: ACT3_BEATS.stash, rascalReport: 'report' },
            back: { scene: Scenes.DistrictSouth, at: { x: 140, y: 96 }, facing: 'left' },
        });
        const missing = townMap({ painting: 'missing' });
        expect(await missing.handOff(ACT3_BEATS.nib)).toBe(false);
        expect(missing.events).toEqual([`load:cdn/${HIDEOUT_SET.descriptor.image}`]);
        expect(missing.scene['transitionToLazy']).not.toHaveBeenCalled();
    });

    it('hands the Long Walk off without waiting for a painting, and with no way back', async () => {
        const run = townMap({ painting: 'missing' });
        expect(await run.handOff(ACT3_BEATS.longWalk)).toBe(true);
        expect(run.events).toEqual(['fade-out', `hand-off:${Scenes.RegionSkyreach}`]);
        expect(readRegionStoryHandOff(run.scene['transitionToLazy'].mock.calls[0][1], Scenes.RegionSkyreach)?.back).toBeNull();
    });
});

// ─── the homes: the Landing and the square ───

function landing(beat: string, handedOff: boolean) {
    const due = { campaignId: 'act2', beat: { id: beat }, delivery: 'home' };
    const scene = Object.assign(Object.create(LandingScene.prototype) as object, {
        descriptor: { key: Scenes.DistrictSouth },
        scene: { isActive: () => true },
        currentVisit: () => () => true,
        raiseStoryMoment: vi.fn(async () => due),
        handOffRegionStory: vi.fn(async () => handedOff),
        playAct2Landing: vi.fn(async () => undefined),
        playSaltlightEpilogue: vi.fn(async () => undefined),
        maybePlayPondUnlock: vi.fn(async () => undefined),
        pondUnlocked: false,
    }) as Record<string, any>;
    const arrive = () => (LandingScene.prototype as unknown as Record<string, () => Promise<void>>)['raiseArrivalMoment'].call(scene);
    return { scene, arrive, due };
}

describe('the Landing hands Saltlight\'s scenes to Saltlight', () => {
    it.each(['act2.saltlight', SALTLIGHT_EPILOGUE_BEAT])('%s: handed off, and not told here', async beat => {
        const run = landing(beat, true);
        await run.arrive();
        expect(run.scene['handOffRegionStory']).toHaveBeenCalledWith({ beat }, expect.any(Function));
        expect(run.scene['playAct2Landing']).not.toHaveBeenCalled();
        expect(run.scene['playSaltlightEpilogue']).not.toHaveBeenCalled();
    });

    it('tells A2-1a over the Saltlight painting, as before, when the hand-off does not happen', async () => {
        const run = landing('act2.saltlight', false);
        await run.arrive();
        expect(run.scene['playAct2Landing']).toHaveBeenCalledWith(run.due);
    });

    it('tells A2-5e over the Saltlight painting, as before, when the hand-off does not happen', async () => {
        const run = landing(SALTLIGHT_EPILOGUE_BEAT, false);
        await run.arrive();
        expect(run.scene['playSaltlightEpilogue']).toHaveBeenCalledWith(run.due);
    });

    it('never hands off the sea sound, which is told on the Landing itself', async () => {
        const run = landing('act2.sea-sound', true);
        await run.arrive();
        expect(run.scene['handOffRegionStory']).not.toHaveBeenCalled();
        expect(run.scene['playAct2Landing']).toHaveBeenCalledWith(run.due);
    });
});

function square(handedOff: boolean, beat: string = ACT4_BEATS.harrowfield, choices: Record<string, string> = {}) {
    const due = { campaignId: beat.split('.')[0], beat: { id: beat }, delivery: 'home' };
    const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        hubVisitId: 0,
        pleaUnanswered: false,
        crashReports: fakeCrashReports(),
        db: { saveGeneration: 0 },
        auth: { accountVersion: 0, isSignedIn: () => false },
        player: { inputLocked: false, sprite: { x: 0, y: 0 } },
        scene: { isActive: () => true },
        session: { isActive: () => false, hasCompany: () => false },
        progress: { whenLoaded: async () => undefined },
        buildStoryScript: async () => regionStoryScript(),
        buildLeaderStandInScript: async () => regionStoryScript(),
        raiseStoryMoment: vi.fn(async () => due),
        storyDirector: { played: vi.fn(async () => undefined), playedBeat: vi.fn(async () => undefined) },
        storyState: {
            hasBeat: async () => true,
            cast: async () => regionStoryScript().cast,
            getChoice: vi.fn(async (id: string) => choices[id] ?? null),
            setChoice: vi.fn(async () => undefined),
            markBeat: vi.fn(async () => undefined),
        },
        northDragon: vi.fn(async () => 'zekrom'),
        save: { getStoryFlag: async () => true },
        recordStoryBeat: vi.fn(async () => undefined),
        handOffRegionStory: vi.fn(async () => handedOff),
        playAct2Square: vi.fn(async () => undefined),
    }) as Record<string, any>;
    const enter = () => (HubWorldScene.prototype as unknown as Record<string, () => Promise<string | null>>)['maybePlayStoryCutscenes'].call(scene);
    return { scene, enter, due };
}

describe('the square hands Harrowfield to Harrowfield', () => {
    it('hands A4-1a off, and neither tells nor records it here', async () => {
        const run = square(true);
        expect(await run.enter()).toBe(ACT4_BEATS.harrowfield);
        expect(run.scene['handOffRegionStory']).toHaveBeenCalledWith({ beat: ACT4_BEATS.harrowfield }, expect.any(Function));
        expect(run.scene['playAct2Square']).not.toHaveBeenCalled();
        expect(run.scene['recordStoryBeat']).not.toHaveBeenCalled();
    });

    it('tells A4-1a over the Harrowfield painting and records it, as before, when the hand-off does not happen', async () => {
        const run = square(false);
        expect(await run.enter()).toBe(ACT4_BEATS.harrowfield);
        expect(run.scene['playAct2Square']).toHaveBeenCalledTimes(1);
        expect(run.scene['recordStoryBeat']).toHaveBeenCalledWith(run.due, ACT4_BEATS.harrowfield);
    });
});

describe('the square hands Halfturn, the Observatory and Lastlight to their maps', () => {
    const PLAIN = [ACT3_BEATS.halfturn, ACT3_BEATS.theRoadNorth, ACT4_BEATS.lastlight, ACT4_BEATS.masks];

    it.each(PLAIN)('%s: handed off, and neither told nor recorded here', async beat => {
        const run = square(true, beat);
        expect(await run.enter()).toBe(beat);
        expect(run.scene['handOffRegionStory']).toHaveBeenCalledWith({ beat }, expect.any(Function));
        expect(run.scene['playAct2Square']).not.toHaveBeenCalled();
        expect(run.scene['recordStoryBeat']).not.toHaveBeenCalled();
    });

    it.each(PLAIN)('%s: told over its painting and recorded, as before, when the hand-off does not happen', async beat => {
        const run = square(false, beat);
        expect(await run.enter()).toBe(beat);
        expect(run.scene['playAct2Square']).toHaveBeenCalledTimes(1);
        expect(run.scene['recordStoryBeat']).toHaveBeenCalledWith(run.due, beat);
    });

    it('records `north-dragon` before A3-7c, and hands the dragon over with it', async () => {
        const run = square(true, ACT3_BEATS.charizardGoes);
        expect(await run.enter()).toBe(ACT3_BEATS.charizardGoes);
        expect(run.scene['storyState'].setChoice).toHaveBeenCalledWith('north-dragon', 'zekrom');
        expect(run.scene['handOffRegionStory']).toHaveBeenCalledWith({ beat: ACT3_BEATS.charizardGoes, dragon: 'zekrom' }, expect.any(Function));
        expect(run.scene['storyState'].setChoice.mock.invocationCallOrder[0]).toBeLessThan(run.scene['handOffRegionStory'].mock.invocationCallOrder[0]);
        expect(run.scene['playAct2Square']).not.toHaveBeenCalled();
        expect(run.scene['recordStoryBeat']).not.toHaveBeenCalled();
    });

    it('tells A3-7c over the Observatory painting and records it when the hand-off does not happen', async () => {
        const run = square(false, ACT3_BEATS.charizardGoes);
        expect(await run.enter()).toBe(ACT3_BEATS.charizardGoes);
        expect(run.scene['playAct2Square']).toHaveBeenCalledTimes(1);
        expect(run.scene['recordStoryBeat']).toHaveBeenCalledWith(run.due, ACT3_BEATS.charizardGoes);
    });
});

describe('the square hands A4-7c to Evensong', () => {
    it.each([['name'], ['song'], ['fit'], [null]] as const)('hands it off with `blank-lantern` = %s, and neither tells nor records it here', async said => {
        const run = square(true, 'epilogue.evensong', said ? { 'blank-lantern': said } : {});
        expect(await run.enter()).toBe('epilogue.evensong');
        expect(run.scene['handOffRegionStory']).toHaveBeenCalledWith({ beat: 'epilogue.evensong', lantern: said }, expect.any(Function));
        expect(run.scene['playAct2Square']).not.toHaveBeenCalled();
        expect(run.scene['recordStoryBeat']).not.toHaveBeenCalled();
    });

    it('tells it over the `partner-town-dusk` painting and records it, as before, when the town\'s painting will not load', async () => {
        const run = square(false, 'epilogue.evensong', { 'blank-lantern': 'song' });
        expect(await run.enter()).toBe('epilogue.evensong');
        expect(run.scene['playAct2Square']).toHaveBeenCalledTimes(1);
        expect(run.scene['recordStoryBeat']).toHaveBeenCalledWith(run.due, 'epilogue.evensong');
    });
});

describe('the square hands the stash and Nib to Team Rascal\'s hideout', () => {
    it.each([['report'], ['let'], [null]] as const)('hands A3-3b off with `rascal-report` = %s, and neither tells nor records it here', async said => {
        const run = square(true, ACT3_BEATS.stash, said ? { 'rascal-report': said } : {});
        expect(await run.enter()).toBe(ACT3_BEATS.stash);
        expect(run.scene['handOffRegionStory']).toHaveBeenCalledWith({ beat: ACT3_BEATS.stash, rascalReport: said }, expect.any(Function));
        expect(run.scene['playAct2Square']).not.toHaveBeenCalled();
        expect(run.scene['recordStoryBeat']).not.toHaveBeenCalled();
    });

    it('hands A3-4a off, and records neither the nickname nor the beat here', async () => {
        const run = square(true, ACT3_BEATS.nib);
        expect(await run.enter()).toBe(ACT3_BEATS.nib);
        expect(run.scene['handOffRegionStory']).toHaveBeenCalledWith({ beat: ACT3_BEATS.nib }, expect.any(Function));
        expect(run.scene['playAct2Square']).not.toHaveBeenCalled();
        expect(run.scene['storyState'].setChoice).not.toHaveBeenCalled();
        expect(run.scene['recordStoryBeat']).not.toHaveBeenCalled();
    });

    it('tells A3-3b over the `hideout` painting and records it, as before, when the set\'s painting will not load', async () => {
        const run = square(false, ACT3_BEATS.stash, { 'rascal-report': 'report' });
        expect(await run.enter()).toBe(ACT3_BEATS.stash);
        expect(run.scene['playAct2Square']).toHaveBeenCalledTimes(1);
        expect(run.scene['recordStoryBeat']).toHaveBeenCalledWith(run.due, ACT3_BEATS.stash);
    });

    it('tells A3-4a over the `hideout` painting, records the nickname and then the beat, when the set\'s painting will not load', async () => {
        const run = square(false, ACT3_BEATS.nib);
        run.scene['playAct2Square'].mockResolvedValueOnce('tag');
        expect(await run.enter()).toBe(ACT3_BEATS.nib);
        expect(run.scene['playAct2Square']).toHaveBeenCalledTimes(1);
        expect(run.scene['storyState'].setChoice).toHaveBeenCalledWith('nib-nickname', 'tag');
        expect(run.scene['recordStoryBeat']).toHaveBeenCalledWith(run.due, ACT3_BEATS.nib);
        expect(run.scene['storyState'].setChoice.mock.invocationCallOrder[0]).toBeLessThan(run.scene['recordStoryBeat'].mock.invocationCallOrder[0]);
    });
});

describe('the square hands A3-2a to the Temporal Tower summit set', () => {
    it('hands it off with the well\'s reply, and neither tells it, saves the refusal nor records the beat here', async () => {
        const run = square(true, ACT3_BEATS.offer);
        run.scene['storyState'].getChoice.mockImplementation(async (id: string) => (id === 'well-reply' ? 'met' : null));
        expect(await run.enter()).toBe(ACT3_BEATS.offer);
        expect(run.scene['handOffRegionStory']).toHaveBeenCalledWith({ beat: ACT3_BEATS.offer, wellReply: 'met' }, expect.any(Function));
        expect(run.scene['playAct2Square']).not.toHaveBeenCalled();
        expect(run.scene['storyState'].setChoice).not.toHaveBeenCalled();
        expect(run.scene['recordStoryBeat']).not.toHaveBeenCalled();
    });

    it('hands a save that never answered the well off with no reply', async () => {
        const run = square(true, ACT3_BEATS.offer);
        await run.enter();
        expect(run.scene['handOffRegionStory']).toHaveBeenCalledWith({ beat: ACT3_BEATS.offer, wellReply: null }, expect.any(Function));
    });

    it('falls back to the door-of-dusk painting when the set\'s painting will not load: told, the refusal saved once, the beat recorded', async () => {
        const run = square(false, ACT3_BEATS.offer);
        run.scene['playAct2Square'].mockResolvedValueOnce('trade');
        expect(await run.enter()).toBe(ACT3_BEATS.offer);
        expect(run.scene['playAct2Square']).toHaveBeenCalledTimes(1);
        expect(run.scene['storyState'].setChoice.mock.calls).toEqual([[REFUSAL_CHOICE.id, 'trade']]);
        expect(run.scene['recordStoryBeat']).toHaveBeenCalledWith(run.due, ACT3_BEATS.offer);
    });
});

// ─── the region tells it, records it, and sends the player home ───

const regionProto = (proto: object) => proto as Record<string, (this: unknown, ...args: unknown[]) => unknown>;

describe('the region tells a handed-over scene', () => {
    it('Saltlight tells A2-1a and A2-5e; Harrowfield A4-1a; Skyreach the Long Walk; none tells another\'s', () => {
        const tell = (proto: object, beat: RegionStoryBeat) => regionProto(proto)['regionStory'].call({}, storyOf(beat)) as { where: string; play: unknown } | null;
        expect(tell(SaltlightScene.prototype, 'act2.saltlight')).toEqual(expect.objectContaining({ where: 'saltlight/saltlight', play: playSaltlightOnMap }));
        expect(tell(SaltlightScene.prototype, SALTLIGHT_EPILOGUE_BEAT)).toEqual(expect.objectContaining({ where: 'saltlight/epilogue', play: playSaltlightEpilogueOnMap }));
        expect(tell(HarrowfieldScene.prototype, ACT4_BEATS.harrowfield)).toEqual(expect.objectContaining({ where: 'harrowfield/harrowfield', play: playHarrowfieldOnMap }));
        expect(tell(SkyreachStepsScene.prototype, ACT3_BEATS.longWalk)).toEqual(expect.objectContaining({ where: 'skyreach/long-walk' }));
        expect(tell(SaltlightScene.prototype, ACT4_BEATS.harrowfield)).toBeNull();
        expect(tell(HarrowfieldScene.prototype, 'act2.saltlight')).toBeNull();
        expect(tell(SkyreachStepsScene.prototype, 'act2.saltlight')).toBeNull();
    });

    it('Halfturn tells A3-1a; the Observatory A3-7a and A3-7c; Lastlight A4-2a and the masks; none tells another\'s', () => {
        const tell = (proto: object, beat: RegionStoryBeat) => regionProto(proto)['regionStory'].call({}, storyOf(beat)) as { where: string; play: unknown } | null;
        expect(tell(HalfturnScene.prototype, ACT3_BEATS.halfturn)).toEqual(expect.objectContaining({ where: 'halfturn/halfturn', play: playHalfturnOnMap }));
        expect(tell(ObservatoryScene.prototype, ACT3_BEATS.theRoadNorth)).toEqual(expect.objectContaining({ where: 'observatory/the-road-north', play: playObservatoryOnMap }));
        expect(tell(ObservatoryScene.prototype, ACT3_BEATS.charizardGoes)).toEqual(expect.objectContaining({ where: 'observatory/charizard-goes' }));
        expect(tell(LastlightScene.prototype, ACT4_BEATS.lastlight)).toEqual(expect.objectContaining({ where: 'lastlight/lastlight', play: playLastlightOnMap }));
        expect(tell(LastlightScene.prototype, ACT4_BEATS.masks)).toEqual(expect.objectContaining({ where: 'lastlight/masks', play: playMasksOnMap }));
        // Each region tells exactly the beats the table hands it.
        const scenes = [
            [Scenes.RegionSaltlight, SaltlightScene],
            [Scenes.RegionSkyreach, SkyreachStepsScene],
            [Scenes.RegionHalfturn, HalfturnScene],
            [Scenes.RegionObservatory, ObservatoryScene],
            [Scenes.RegionHarrowfield, HarrowfieldScene],
            [Scenes.RegionLastlight, LastlightScene],
            [Scenes.SetHideout, HideoutSetScene],
            [Scenes.SetTemporalSummit, TemporalSummitScene],
            [Scenes.RegionEvensong, EvensongScene],
        ] as const;
        for (const [key, scene] of scenes) {
            for (const beat of Object.keys(REGION_STORIES) as RegionStoryBeat[]) {
                expect(tell(scene.prototype, beat) !== null, `${key} tells ${beat}`).toBe(REGION_STORIES[beat].scene === key);
            }
        }
    });

    it('plays A3-7c with the dragon it was handed', async () => {
        const telling = regionProto(ObservatoryScene.prototype)['regionStory'].call({}, { beat: ACT3_BEATS.charizardGoes, dragon: 'zekrom' }) as {
            play: (ctx: RegionStoryContext) => Promise<boolean>;
        };
        const run = regionStoryStaging({ anchor: () => null });
        await expect(telling.play(run.ctx)).resolves.toBe(true);
        expect(run.said).toContain('story.act3.charizard-goes.zekrom');
        expect(run.said).not.toContain('story.act3.charizard-goes.reshiram');
    });

    it('the hideout tells A3-3b with the `rascal-report` it was handed, and A3-4a', async () => {
        const tell = (story: RegionStory) => regionProto(HideoutSetScene.prototype)['regionStory'].call({}, story) as {
            where: string;
            play: (ctx: RegionStoryContext) => Promise<unknown>;
        } | null;
        expect(tell({ beat: ACT3_BEATS.nib })).toEqual(expect.objectContaining({ where: 'hideout/nib', play: playNibOnSet }));
        const anchor = (name: string) => HIDEOUT_ANCHORS.get(name) ?? null;
        for (const rascalReport of ['report', 'let', null] as const) {
            const telling = tell({ beat: ACT3_BEATS.stash, rascalReport })!;
            expect(telling.where).toBe('hideout/stash');
            const run = regionStoryStaging({ anchor });
            await expect(telling.play(run.ctx)).resolves.toBe(true);
            expect(run.said.includes('story.act3.stash.report.1'), String(rascalReport)).toBe(rascalReport === 'report');
        }
    });

    it('Evensong tells A4-7c, with the `blank-lantern` it was handed, and nothing else', async () => {
        const tell = (story: RegionStory) => regionProto(EvensongScene.prototype)['regionStory'].call({}, story) as {
            where: string;
            play: (ctx: RegionStoryContext) => Promise<unknown>;
        } | null;
        for (const beat of Object.keys(REGION_STORIES) as RegionStoryBeat[]) {
            if (beat !== 'epilogue.evensong') expect(tell(storyOf(beat)), beat).toBeNull();
        }
        const anchors = regionCase(EVENSONG_MAP).anchors;
        const L = ACT4_SQUARE_LINES.evensong;
        for (const lantern of ['name', 'song', 'fit', null] as const) {
            const telling = tell({ beat: 'epilogue.evensong', lantern })!;
            expect(telling.where).toBe('evensong/evensong');
            // On the map (`playEvensongOnMap`): its own cast declared, every line, the answer's alone.
            const run = regionStoryStaging({ anchor: name => anchors.get(name) ?? null });
            await expect(telling.play(run.ctx)).resolves.toBe(true);
            expect(run.stage.ensureLoaded).toHaveBeenCalledWith(evensongMapAnimations(run.raw.script));
            for (const answer of ['name', 'song', 'fit'] as const) {
                expect(run.said.includes(L[answer][0].key), `${lantern}: ${answer}`).toBe(answer === lantern);
            }
        }
    });

    it('the summit set tells A3-2a and nothing else', () => {
        const tell = (beat: RegionStoryBeat) => regionProto(TemporalSummitScene.prototype)['regionStory'].call({}, storyOf(beat)) as { where: string } | null;
        expect(tell(ACT3_BEATS.offer)).toEqual(expect.objectContaining({ where: 'temporal-summit/hour-before' }));
        for (const beat of Object.keys(REGION_STORIES) as RegionStoryBeat[]) {
            if (beat !== ACT3_BEATS.offer) expect(tell(beat), beat).toBeNull();
        }
    });

    it('takes the story off its own arrival only', () => {
        const data = regionStoryHandOffData({ story: { beat: 'act2.saltlight' }, back: BACK });
        const saltlight = { region: SALTLIGHT_MAP } as Record<string, unknown>;
        regionProto(SaltlightScene.prototype)['onInit'].call(saltlight, data);
        expect(saltlight['arrivalStory']).toEqual({ story: { beat: 'act2.saltlight' }, back: BACK });
        const skyreach = { region: SKYREACH_MAP } as Record<string, unknown>;
        regionProto(SkyreachStepsScene.prototype)['onInit'].call(skyreach, data);
        expect(skyreach['arrivalStory']).toBeNull();
    });

    const telling = (opts: { told?: unknown; throws?: boolean; recordThrows?: boolean } = {}) => {
        const setChoice = vi.fn(async () => undefined);
        const run = regionTellingDouble(SaltlightScene.prototype, {
            regionStory: () => ({
                where: 'saltlight/saltlight',
                dexNos: [171],
                play: async () => {
                    if (opts.throws) throw new Error('the scene threw');
                    return opts.told ?? true;
                },
            }),
            storyState: { setChoice },
        });
        if (opts.recordThrows) run.playedBeat.mockRejectedValueOnce(new Error('the save is closed'));
        const tell = (handOff: RegionStoryHandOff) => regionProto(SaltlightScene.prototype)['tellRegionStory'].call(run.scene, handOff) as Promise<boolean>;
        return { ...run, tell, setChoice };
    };

    const NICKNAMED = { choice: { id: 'nib-nickname', value: 'hey-you' } };
    const NIB: RegionStoryHandOff = { story: { beat: ACT3_BEATS.nib }, back: BACK };

    it('records the choice a scene resolves with, once, then the beat, then sends the player home', async () => {
        const run = telling({ told: NICKNAMED });
        expect(await run.tell(NIB)).toBe(true);
        expect(run.setChoice).toHaveBeenCalledTimes(1);
        expect(run.setChoice).toHaveBeenCalledWith('nib-nickname', 'hey-you');
        expect(run.playedBeat).toHaveBeenCalledTimes(1);
        expect(run.playedBeat).toHaveBeenCalledWith(ACT3_BEATS.nib, expect.any(Function));
        expect(run.setChoice.mock.invocationCallOrder[0]).toBeLessThan(run.playedBeat.mock.invocationCallOrder[0]);
        expect(run.playedBeat.mock.invocationCallOrder[0]).toBeLessThan(run.transitionTo.mock.invocationCallOrder[0]);
    });

    it('records no choice for a scene that asks none', async () => {
        const run = telling();
        expect(await run.tell({ story: { beat: 'act2.saltlight' }, back: BACK })).toBe(true);
        expect(run.setChoice).not.toHaveBeenCalled();
    });

    it('records neither the choice nor the beat when the scene throws, and sends nobody anywhere', async () => {
        const run = telling({ throws: true });
        expect(await run.tell(NIB)).toBe(false);
        expect(run.crashReports.wheres()).toEqual(['saltlight/saltlight']);
        expect(run.setChoice).not.toHaveBeenCalled();
        expect(run.playedBeat).not.toHaveBeenCalled();
        expect(run.transitionTo).not.toHaveBeenCalled();
        expect(run.fadeIn).not.toHaveBeenCalled();
    });

    it('records neither when the visit ends before the answer is written', async () => {
        const run = telling({ told: NICKNAMED });
        run.scene['runStoryScene'] = vi.fn(async () => {
            run.leave();
            return NICKNAMED;
        });
        expect(await run.tell(NIB)).toBe(false);
        expect(run.setChoice).not.toHaveBeenCalled();
        expect(run.playedBeat).not.toHaveBeenCalled();
    });

    it('records no beat when the choice could not be written (reported), and still sends the player home', async () => {
        const run = telling({ told: NICKNAMED });
        run.setChoice.mockRejectedValueOnce(new Error('the save is closed'));
        expect(await run.tell(NIB)).toBe(false);
        expect(run.crashReports.wheres()).toEqual(['saltlight/saltlight']);
        expect(run.playedBeat).not.toHaveBeenCalled();
        expect(run.transitionTo).toHaveBeenCalledTimes(1);
    });

    it('records the beat, then sends the player back where they stood, facing as they were', async () => {
        const run = telling();
        expect(await run.tell({ story: { beat: 'act2.saltlight' }, back: BACK })).toBe(true);
        expect(run.playedBeat).toHaveBeenCalledWith('act2.saltlight', expect.any(Function));
        expect(run.transitionTo).toHaveBeenCalledWith(Scenes.DistrictSouth, { standAt: { x: 312, y: 248, facing: 'up-left' } });
        expect(run.playedBeat.mock.invocationCallOrder[0]).toBeLessThan(run.transitionTo.mock.invocationCallOrder[0]);
        // The pair's portraits are warmed with the scene's own cast.
        const [, portraits] = (run.scene['runStoryScene'] as ReturnType<typeof vi.fn>).mock.calls[0];
        expect(portraits).toEqual([171, 25, 133]);
    });

    it('still sends the player home when the record failed (reported): the scene is over', async () => {
        const run = telling({ recordThrows: true });
        expect(await run.tell({ story: { beat: 'act2.saltlight' }, back: BACK })).toBe(false);
        expect(run.crashReports.wheres()).toEqual(['saltlight/saltlight']);
        expect(run.transitionTo).toHaveBeenCalledTimes(1);
    });

    it('records nothing and sends nobody anywhere when the scene throws (reported) or is not told', async () => {
        const threw = telling({ throws: true });
        expect(await threw.tell({ story: { beat: 'act2.saltlight' }, back: BACK })).toBe(false);
        expect(threw.crashReports.wheres()).toEqual(['saltlight/saltlight']);
        const untold = telling({ told: undefined as unknown as boolean });
        (untold.scene['runStoryScene'] as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
        expect(await untold.tell({ story: { beat: 'act2.saltlight' }, back: BACK })).toBe(false);
        for (const run of [threw, untold]) {
            expect(run.playedBeat).not.toHaveBeenCalled();
            expect(run.transitionTo).not.toHaveBeenCalled();
            expect(run.fadeIn).not.toHaveBeenCalled();
        }
    });

    it('fades the region back up for a scene that returns but was handed no way back', async () => {
        const run = telling();
        expect(await run.tell({ story: { beat: 'act2.saltlight' }, back: null })).toBe(true);
        expect(run.transitionTo).not.toHaveBeenCalled();
        expect(run.fadeIn).toHaveBeenCalledTimes(1);
    });

    it('goes nowhere once the visit has ended', async () => {
        const run = telling();
        run.scene['runStoryScene'] = vi.fn(async () => {
            run.leave();
            return true;
        });
        expect(await run.tell({ story: { beat: 'act2.saltlight' }, back: BACK })).toBe(false);
        expect(run.playedBeat).not.toHaveBeenCalled();
        expect(run.transitionTo).not.toHaveBeenCalled();
    });
});

describe('the summit set tells A3-2a, saves the refusal once, and sends the player home', () => {
    const OFFER: RegionStoryHandOff = { story: { beat: ACT3_BEATS.offer, wellReply: 'met' }, back: { scene: Scenes.HubWorld, at: { x: 40, y: 60 }, facing: 'up' } };

    /** The real telling on a scene double; the refusal box answers `answer` (undefined: closed without one). */
    const summit = (opts: { answer?: string; throws?: boolean } = {}) => {
        const staging = regionStoryStaging({ anchor: () => null });
        const say = staging.raw.say.getMockImplementation()!;
        const asked: StoryLine[] = [];
        staging.raw.say.mockImplementation(async (lines: (string | StoryLine)[]) => {
            const result = await say(lines);
            const choice = lines.find((line): line is StoryLine => typeof line !== 'string' && !!line.choice);
            if (choice) asked.push(choice);
            if (opts.throws && choice) throw new Error('the box threw');
            return choice && opts.answer ? { [REFUSAL_CHOICE.id]: opts.answer } : result;
        });
        const setChoice = vi.fn(async () => undefined);
        const run = regionTellingDouble(TemporalSummitScene.prototype, {
            storyState: { setChoice },
            regionStoryContext: () => staging.ctx,
        });
        const tell = () => regionProto(TemporalSummitScene.prototype)['tellRegionStory'].call(run.scene, OFFER) as Promise<boolean>;
        return { ...run, setChoice, asked, tell };
    };

    it('saves the refusal picked, once, before the beat, then goes home', async () => {
        const run = summit({ answer: 'well' });
        expect(await run.tell()).toBe(true);
        expect(run.setChoice.mock.calls).toEqual([[REFUSAL_CHOICE.id, 'well']]);
        expect(run.playedBeat).toHaveBeenCalledWith(ACT3_BEATS.offer, expect.any(Function));
        expect(run.setChoice.mock.invocationCallOrder[0]).toBeLessThan(run.playedBeat.mock.invocationCallOrder[0]);
        expect(run.transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, { standAt: { x: 40, y: 60, facing: 'up' } });
    });

    it('asks it in the Partner\'s voice, with the well\'s option labeled by the reply it was handed', async () => {
        const run = summit({ answer: 'trade' });
        await run.tell();
        expect(run.asked).toHaveLength(1);
        const [line] = run.asked;
        expect(line.choice?.options.map(option => option.key)).toEqual(['trade', 'well', 'door']);
        expect(line.choice?.options.find(option => option.key === 'well')?.label).toBe(`${REFUSAL_CHOICE.prompt}-opt.well-met`);
    });

    it('saves `door` for a box closed without an answer, as the square does', async () => {
        const run = summit();
        await run.tell();
        expect(run.setChoice.mock.calls).toEqual([[REFUSAL_CHOICE.id, 'door']]);
    });

    it('saves nothing and records nothing when the scene throws, or the visit ends before the record', async () => {
        const threw = summit({ answer: 'well', throws: true });
        expect(await threw.tell()).toBe(false);
        expect(threw.crashReports.wheres()).toEqual(['temporal-summit/hour-before']);
        const left = summit({ answer: 'well' });
        const play = left.scene['runStoryScene'] as ReturnType<typeof vi.fn>;
        play.mockImplementationOnce(async (_script: unknown, _portraits: unknown, run: () => Promise<unknown>) => {
            const told = await run();
            left.leave();
            return told;
        });
        expect(await left.tell()).toBe(false);
        for (const run of [threw, left]) {
            expect(run.setChoice).not.toHaveBeenCalled();
            expect(run.playedBeat).not.toHaveBeenCalled();
            expect(run.transitionTo).not.toHaveBeenCalled();
        }
    });
});
