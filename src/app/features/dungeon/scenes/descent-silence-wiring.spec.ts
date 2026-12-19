import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { DungeonScene } from './dungeon.scene';
import { bgmForDungeon, MONSTER_HOUSE_BGM } from '../../../shared/config/music-registry';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { GRAYPATCH_WASH_COLOR } from '../../story/lib/graypatch-wash';

/**
 * The Chasm's deep floors in the scene (doc 71 §8, `descent-silence.ts`):
 * the floor build puts up a whole-view graypatch wash and leaves the floor
 * music off where the descent has silenced it, and every way back to the
 * floor's track (a floor encounter letting go, a Monster House calming)
 * stays silent there too. Driven through the private methods over a bare
 * scene, as `dungeon-story-moments.spec.ts` does.
 */

interface SceneOptions {
    dungeonId?: string;
    floor: number;
    descent?: boolean;
    bossFloor?: boolean;
    current?: string | null;
}

function makeScene(options: SceneOptions) {
    const dungeonId = options.dungeonId ?? 'silent-chasm';
    const def = getDungeonById(dungeonId)!;
    let current = options.current ?? null;
    const music = {
        play: vi.fn(async (track: string) => {
            current = track;
            return 'playing' as const;
        }),
        stop: vi.fn(async () => {
            current = null;
        }),
        current: () => current,
    };
    const overlays: { setAlpha: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[] = [];
    const rectangle = vi.fn(() => {
        const overlay = {
            setScrollFactor: vi.fn().mockReturnThis(),
            setDepth: vi.fn().mockReturnThis(),
            setAlpha: vi.fn().mockReturnThis(),
            destroy: vi.fn(),
        };
        overlays.push(overlay);
        return overlay;
    });
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        run: {
            isActive: () => true,
            onBossFloor: () => !!options.bossFloor,
            descent: () => (options.descent === false ? null : { dungeonId, beat: 'act4.pecharunt', floors: 40 }),
            dungeon: () => def,
            floorTileset: () => def.tileset,
        },
        dungeonTurnStore: { floorNumber: () => options.floor },
        musicService: music,
        // No renderer: the wash takes its overlay fallback, a full-view rectangle.
        events: new EventEmitter(),
        cameras: { main: { width: 320, height: 240 } },
        add: { rectangle },
        tweens: { add: vi.fn() },
    }) as DungeonScene;
    return { scene, music, overlays, rectangle, def };
}

const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

const washOf = (scene: DungeonScene) =>
    (scene as unknown as { descentWash?: { amount: number; active: boolean } }).descentWash;

describe('the descent silence on a floor build', () => {
    it('starts the Chasm track on B29F of the descent, in color', () => {
        const h = makeScene({ floor: 29 });
        call(h.scene, 'applyDescentWash', false);
        call(h.scene, 'playFloorBgm', { crossfadeMs: 500 });
        expect(h.music.play).toHaveBeenCalledWith(bgmForDungeon(h.def), { crossfadeMs: 500 });
        expect(washOf(h.scene)?.amount).toBeCloseTo(0.3 + (0.7 * 4) / 14, 10);
        expect(h.rectangle).toHaveBeenCalledWith(160, 120, 640, 480, GRAYPATCH_WASH_COLOR);
    });

    it('never starts the floor BGM on B30F, and fades out the track still playing from above', () => {
        const h = makeScene({ floor: 30, current: bgmForDungeon(getDungeonById('silent-chasm')!) });
        call(h.scene, 'playFloorBgm', { crossfadeMs: 500 });
        expect(h.music.play).not.toHaveBeenCalled();
        expect(h.music.stop).toHaveBeenCalledTimes(1);
        // B31F: already silent, nothing to stop or start
        const below = makeScene({ floor: 31 });
        call(below.scene, 'playFloorBgm', { crossfadeMs: 500 });
        expect(below.music.play).not.toHaveBeenCalled();
        expect(below.music.stop).not.toHaveBeenCalled();
    });

    it('keeps a silent floor silent when a Monster House calms down', () => {
        const h = makeScene({ floor: 33, current: MONSTER_HOUSE_BGM });
        Object.assign(h.scene, { monsterHouseAmbush: true });
        call(h.scene, 'endMonsterHouseAmbush');
        expect(h.music.play).not.toHaveBeenCalled();
        expect(h.music.stop).toHaveBeenCalledTimes(1);
    });

    it('keeps a silent floor silent when a floor encounter lets go of the music', () => {
        const h = makeScene({ floor: 35 });
        const host = (DungeonScene as unknown as Record<string, (s: DungeonScene) => { holdMusic: (held: boolean) => void }>)
            ['floorEncounterHost'](h.scene);
        host.holdMusic(false);
        expect(h.music.play).not.toHaveBeenCalled();
    });

    it('washes B39F all gray, and takes the wash down on the next floor build that has none', () => {
        const h = makeScene({ floor: 39 });
        call(h.scene, 'applyDescentWash', false);
        expect(washOf(h.scene)?.amount).toBe(1);
        expect(h.overlays[0].setAlpha).toHaveBeenLastCalledWith(0.4);
        // The Keeper's floor: its own scene, its own music, no descent wash
        Object.assign(h.scene, { dungeonTurnStore: { floorNumber: () => 40 } });
        call(h.scene, 'applyDescentWash', true);
        expect(washOf(h.scene)).toBeUndefined();
        expect(h.overlays[0].destroy).toHaveBeenCalled();
    });

    it('does nothing in free play: the Chasm keeps its color and its music', () => {
        const h = makeScene({ floor: 35, descent: false });
        call(h.scene, 'applyDescentWash', false);
        call(h.scene, 'playFloorBgm', { crossfadeMs: 500 });
        expect(washOf(h.scene)).toBeUndefined();
        expect(h.rectangle).not.toHaveBeenCalled();
        expect(h.music.play).toHaveBeenCalledWith(bgmForDungeon(h.def), { crossfadeMs: 500 });
    });

    it('does nothing on another story descent\'s deep floors', () => {
        const h = makeScene({ dungeonId: 'tiny-woods', floor: 35 });
        call(h.scene, 'applyDescentWash', false);
        call(h.scene, 'playFloorBgm', { crossfadeMs: 500 });
        expect(washOf(h.scene)).toBeUndefined();
        expect(h.music.play).toHaveBeenCalledWith(bgmForDungeon(h.def), { crossfadeMs: 500 });
    });
});
