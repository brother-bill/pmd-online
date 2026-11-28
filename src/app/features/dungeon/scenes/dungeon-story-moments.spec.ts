import { of } from 'rxjs';
import { describe, expect, it, vi, type Mock } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { BossFloor } from './boss-floor';
import { GRAYPATCH_REVEAL_SFX } from '../../../shared/config/graypatch-sfx.config';
import type { StoryMomentAnswer } from '../../story/services/story-director.service';
import { emptyGateSnapshot } from '../../../shared/lib/progression-gate/gate';
import type { StoryMoment } from '../../story/lib/campaign';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../story/lib/campaigns';
import type { DueStoryBeat } from '../../story/lib/story-director';
import { runStoryMoment } from '../../story/lib/story-director';
import { emptyCampaignsRecord } from '../../story/lib/story-record';

/**
 * The dungeon's two story moments (doc 35 §2.1): `floor-enter`, which arms
 * the A1-5 graypatch room, and `boss-floor`, whose beat is written when the
 * guardian falls. Each is raised where the hand-written `hasBeat` check /
 * `markBeat` switch used to run, and the beat plays through the director.
 *
 * The director here is the REAL scheduling function over the shipped
 * campaigns (the built-in list, not the registry — a registry another spec
 * cleared would make this pass by playing nothing), behind a fake of the
 * service's two calls. So "the same beats on the same floors" is checked
 * against Act 1 as declared, not against a fixture that agrees with the
 * scene by construction.
 *
 * Private methods are driven through `DungeonScene.prototype[...].call` over
 * a hand-built stand-in, as `co-op-revive.spec.ts` does — a real
 * DungeonScene needs a Phaser game.
 */

/** A director over the shipped campaigns and a set of held beats. */
function fakeDirector(held: string[] = []) {
    const beats = new Set(held);
    const moments: StoryMoment[] = [];
    return {
        moments,
        beats,
        moment: vi.fn(async (moment: StoryMoment): Promise<StoryMomentAnswer> => {
            moments.push(moment);
            const result = runStoryMoment(
                moment,
                { ...emptyGateSnapshot(), beats: new Set(beats) },
                emptyCampaignsRecord(),
                BUILT_IN_STORY_CAMPAIGNS,
            );
            return { due: result.due, nudgeKeys: result.nudgeKeys };
        }),
        played: vi.fn(async (due: DueStoryBeat) => {
            beats.add(due.beat.id);
        }),
    };
}

type RunMode = 'story' | 'pit' | 'raid' | 'dojo' | 'inactive';

function makeScene(options: {
    dungeonId: string;
    floor: number;
    mode?: RunMode;
    held?: string[];
}) {
    const mode = options.mode ?? 'story';
    const director = fakeDirector(options.held);
    const marked: string[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        run: {
            isActive: () => mode !== 'inactive',
            isPit: () => mode === 'pit',
            isRaid: () => mode === 'raid',
            isDojo: () => mode === 'dojo',
            isStoryRun: () => false,
            runInstanceId: () => 'run-1',
            partyStory: () => null,
            dungeon: () => ({ id: options.dungeonId }),
        },
        session: { isActive: () => false },
        dungeonTurnStore: { floorNumber: () => options.floor },
        storyDirector: director,
        storyState: { markBeat: vi.fn(async (beat: string) => void marked.push(beat)) },
        // Spawn in room 1 (the left strip), so the patch lands in room 2 —
        // which also holds the stairs, the room the patch now prefers.
        roomIndexAt: (pos: { x: number }) => (pos.x < 4 ? 1 : 2),
        dungeonState: { getStairLocations: () => [{ x: 6, y: 0 }] },
        buildDungeonStoryScript: async () => ({ partner: (key: string) => ({ key }) }),
        dialogService: { open: vi.fn(() => ({ closed: of(undefined) })) },
        battleSfx: { preload: vi.fn(), play: vi.fn(async () => undefined) },
    }) as DungeonScene;
    return { scene, director, marked };
}

const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[
        method
    ].apply(scene, args);

/** The room controller `maybeArmGraypatch` left on the scene, if any. */
function graypatchOf(scene: DungeonScene) {
    return (scene as unknown as { graypatch?: { deps: { onExited: () => Promise<void>; revealCue?: () => void } } })
        .graypatch;
}

async function enterFloor(scene: DungeonScene, bossFloor = false): Promise<void> {
    await call(scene, 'maybeArmGraypatch', bossFloor, { x: 0, y: 0 });
}

/** The scene's boss floor (`boss-floor.ts`): a real controller over the stand-in. */
const bossFloorOf = (scene: DungeonScene) => (scene as unknown as { bossFloor: BossFloor }).bossFloor;

/** A private `BossFloor` method, called on the stand-in's controller. */
const callBoss = (scene: DungeonScene, method: string) =>
    (BossFloor.prototype as unknown as Record<string, () => unknown>)[method].apply(bossFloorOf(scene));

/** Stage a boss floor, then win it. */
async function clearBoss(scene: DungeonScene): Promise<void> {
    bossFloorOf(scene).askStoryBeat();
    await callBoss(scene, 'recordBossStoryBeat');
}

describe('DungeonScene floor-enter moment — the graypatch room (A1-5)', () => {
    it('raises floor-enter with the dungeon and floor, and arms the room on Mt. Thunder B3F', async () => {
        const { scene, director } = makeScene({ dungeonId: 'mt-thunder', floor: 3 });

        await enterFloor(scene);

        expect(director.moments).toEqual([{ kind: 'floor-enter', where: 'mt-thunder', floor: 3 }]);
        expect(graypatchOf(scene)).toBeDefined();
        expect((graypatchOf(scene) as unknown as { roomIndex: number }).roomIndex).toBe(2);
    });

    it('fetches the reveal cue as the room arms, and plays it through the battle sfx at its own level', async () => {
        const { scene } = makeScene({ dungeonId: 'mt-thunder', floor: 3 });
        await enterFloor(scene);
        const sfx = (scene as unknown as { battleSfx: { preload: Mock; play: Mock } }).battleSfx;
        expect(sfx.preload).toHaveBeenCalledWith(GRAYPATCH_REVEAL_SFX.key);
        expect(sfx.play).not.toHaveBeenCalled();

        graypatchOf(scene)!.deps.revealCue?.();
        expect(sfx.play).toHaveBeenCalledExactlyOnceWith(GRAYPATCH_REVEAL_SFX.key, { volume: GRAYPATCH_REVEAL_SFX.volume });
    });

    it("taking the stairs from inside the patch still plays the exit line on the next floor", async () => {
        const { scene, director } = makeScene({ dungeonId: 'mt-thunder', floor: 3 });
        await enterFloor(scene);
        const patch = graypatchOf(scene) as unknown as { update(pos: { x: number; y: number }): void };
        const rect = { setScrollFactor: () => rect, setDepth: () => rect, setAlpha: () => rect, destroy: vi.fn() };
        Object.assign(scene, {
            crashReports: { reportRejection: () => () => undefined },
            musicService: { stop: vi.fn(), play: vi.fn() },
            cameras: { main: { width: 320, height: 180 } },
            add: { rectangle: () => rect },
            tweens: { add: () => ({ stop: vi.fn() }) },
        });
        patch.update({ x: 6, y: 0 }); // into the stairs' room — the patch
        (scene as unknown as { dungeonTurnStore: { floorNumber: () => number } })
            .dungeonTurnStore.floorNumber = () => 4;

        await enterFloor(scene); // down the stairs without walking back out
        await vi.waitFor(() => expect(director.played).toHaveBeenCalledOnce());

        expect(director.played.mock.calls[0]![0].beat.id).toBe('act1.first-graypatch');
        expect(graypatchOf(scene)).toBeUndefined();
        expect(rect.destroy).toHaveBeenCalled(); // the wash went with the floor
    });

    it('plays the beat through the director when the player leaves the room', async () => {
        const { scene, director, marked } = makeScene({ dungeonId: 'mt-thunder', floor: 3 });
        await enterFloor(scene);

        await graypatchOf(scene)!.deps.onExited();

        expect(director.played.mock.calls.map(([due]) => due.beat.id)).toEqual([
            'act1.first-graypatch',
        ]);
        // The director marks it — the scene no longer writes the beat itself.
        expect(marked).toEqual([]);
        expect(graypatchOf(scene)).toBeUndefined();
    });

    it('arms nothing once the beat has played', async () => {
        const { scene, director } = makeScene({
            dungeonId: 'mt-thunder',
            floor: 3,
            held: ['act1.first-graypatch'],
        });

        await enterFloor(scene);

        expect(director.moments).toHaveLength(1);
        expect(graypatchOf(scene)).toBeUndefined();
    });

    it('arms nothing on any other floor, although the director offers the beat as a push there', async () => {
        for (const [dungeonId, floor] of [
            ['mt-thunder', 2],
            ['mt-thunder', 4],
            ['tiny-woods', 3],
        ] as const) {
            const { scene, director } = makeScene({ dungeonId, floor });

            await enterFloor(scene);

            // The declared `pushAt: ['floor-enter']` really does come back —
            // which is why the scene keeps only a `home` delivery.
            const answer = await director.moment.mock.results[0].value;
            expect(answer.due?.beat.id).toBe('act1.first-graypatch');
            expect(answer.due?.delivery).toBe('push');
            expect(graypatchOf(scene)).toBeUndefined();
        }
    });

    it('raises no moment in the pit, a raid, the dojo, off a run, or on a boss floor', async () => {
        for (const mode of ['pit', 'raid', 'dojo', 'inactive'] as const) {
            const { scene, director } = makeScene({ dungeonId: 'mt-thunder', floor: 3, mode });
            await enterFloor(scene);
            expect(director.moments, mode).toEqual([]);
            expect(graypatchOf(scene), mode).toBeUndefined();
        }

        const { scene, director } = makeScene({ dungeonId: 'mt-thunder', floor: 3 });
        await enterFloor(scene, true);
        expect(director.moments).toEqual([]);
    });
});

describe('DungeonScene boss-floor moment — the guardian beats', () => {
    it('raises boss-floor with the dungeon and floor', async () => {
        const { scene, director } = makeScene({ dungeonId: 'tiny-woods', floor: 5 });

        await clearBoss(scene);

        expect(director.moments).toEqual([{ kind: 'boss-floor', where: 'tiny-woods', floor: 5 }]);
    });

    it.each([
        ['tiny-woods', 'act1.bidoof', []],
        ['western-cave', 'act1.mewtwo', ['act1.bidoof']],
    ] as const)('%s plays %s through the director', async (dungeonId, beat, held) => {
        const { scene, director, marked } = makeScene({ dungeonId, floor: 5, held: [...held] });

        await clearBoss(scene);

        expect(director.played.mock.calls.map(([due]) => due.beat.id)).toEqual([beat]);
        expect(marked).toEqual([]);
    });

    it('Lugia plays through the director and still closes Act 1', async () => {
        const { scene, director, marked } = makeScene({
            dungeonId: 'surrounded-sea',
            floor: 5,
            held: ['act1.bidoof', 'act1.mewtwo'],
        });

        await clearBoss(scene);

        expect(director.played.mock.calls.map(([due]) => due.beat.id)).toEqual(['act1.lugia']);
        expect(marked).toEqual(['act1.complete']);
    });

    it('a guardian that is not a story beat plays nothing, though a push is offered', async () => {
        const { scene, director, marked } = makeScene({ dungeonId: 'mt-blaze', floor: 5 });

        await clearBoss(scene);

        const answer = await director.moment.mock.results[0].value;
        expect(answer.due?.delivery).toBe('push');
        expect(director.played).not.toHaveBeenCalled();
        expect(marked).toEqual([]);
    });

    it('plays nothing on a replay once the beat is held', async () => {
        const { scene, director } = makeScene({
            dungeonId: 'tiny-woods',
            floor: 5,
            held: ['act1.bidoof'],
        });

        await clearBoss(scene);

        expect(director.played).not.toHaveBeenCalled();
    });

    it('raises no moment in a raid or the pit, so a borrowed guardian writes no Act 1 beat', async () => {
        for (const mode of ['raid', 'pit'] as const) {
            const { scene, director, marked } = makeScene({ dungeonId: 'surrounded-sea', floor: 5, mode });

            await clearBoss(scene);

            expect(director.moments, mode).toEqual([]);
            expect(director.played, mode).not.toHaveBeenCalled();
            expect(marked, mode).toEqual([]);
        }
    });

    it('asks once per visit — the victory consumes the answer', async () => {
        const { scene, director } = makeScene({ dungeonId: 'tiny-woods', floor: 5 });

        await clearBoss(scene);
        await callBoss(scene, 'recordBossStoryBeat');

        expect(director.played).toHaveBeenCalledTimes(1);
    });
});

describe('DungeonScene arena graypatch (Lugia, Latios) — the reveal cue', () => {
    /** The stand-in plus what the fallback wash draws through; tweens land on `finish`. */
    function arenaScene() {
        const { scene } = makeScene({ dungeonId: 'mt-thunder', floor: 9 });
        const pending: (() => void)[] = [];
        const rect = { setScrollFactor: () => rect, setDepth: () => rect, setAlpha: () => rect, destroy: vi.fn() };
        Object.assign(scene, {
            cameras: { main: { width: 320, height: 180 } },
            add: { rectangle: () => rect },
            tweens: {
                add: (cfg: { targets: { value: number }; value: number; onComplete?: () => void }) => {
                    pending.push(() => {
                        cfg.targets.value = cfg.value;
                        cfg.onComplete?.();
                    });
                    return { stop: vi.fn() };
                },
            },
        });
        const sfx = (scene as unknown as { battleSfx: { preload: Mock; play: Mock } }).battleSfx;
        return { scene, sfx, finish: () => pending.shift()?.() };
    }

    it('fetches the cue as the arena goes gray, and plays it once as the heal starts', async () => {
        const { scene, sfx, finish } = arenaScene();
        call(scene, 'setGraypatch', true);
        expect(sfx.preload).toHaveBeenCalledWith(GRAYPATCH_REVEAL_SFX.key);
        expect(sfx.play).not.toHaveBeenCalled();

        const healed = call(scene, 'healGraypatch', 3000) as Promise<void>;
        expect(sfx.play).toHaveBeenCalledExactlyOnceWith(GRAYPATCH_REVEAL_SFX.key, { volume: GRAYPATCH_REVEAL_SFX.volume });
        finish();
        await healed;
        expect(scene.graypatchWash).toBeUndefined();
        expect(sfx.play).toHaveBeenCalledOnce();
    });

    it('a heal with no gray on screen, or the wash simply taken down, says nothing', async () => {
        const { scene, sfx } = arenaScene();
        await call(scene, 'healGraypatch', 3000);
        call(scene, 'setGraypatch', true);
        call(scene, 'setGraypatch', false);
        expect(sfx.play).not.toHaveBeenCalled();
    });
});
