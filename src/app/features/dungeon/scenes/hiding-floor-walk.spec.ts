import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import { StoryScript } from '../../story/lib/story-script';
import type { StoryLine } from '../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import type { FloorSceneState } from '../../multiplayer/lib/scene-sync';
import { HIDING_FLOORS } from '../config/hiding-floor.config';
import { BossFloor, type BossFloorHost } from './boss-floor';

/**
 * Ogerpon's Hiding floor (doc 71 §15 item 7), driven through a real
 * `BossFloor` over a stand-in host: the walk opens without the boss, each
 * peek stands its bush and says its line once, the authority counts a peek
 * when any walker on its board reaches it and orders the step, a guest
 * follows the host's step, and the last peek hands over to the intro.
 */

const ROW = HIDING_FLOORS['uproar-forest'];
const PEEKS = ROW.peeks;

interface Image {
    x: number;
    y: number;
    active: boolean;
    displayHeight: number;
    setOrigin(): Image;
    setDepth(): Image;
    setScale(): Image;
    setAlpha(): Image;
    destroy(): void;
}

function harness(opts: { party?: 'host' | 'guest'; reduceMotion?: boolean; dungeonId?: string } = {}) {
    const def = getDungeonById(opts.dungeonId ?? 'uproar-forest')!;
    const images: Image[] = [];
    const tweened: unknown[] = [];
    const said: string[][] = [];
    const announced: [string, string, number][] = [];
    const shared: { current: FloorSceneState | null } = { current: null };
    const peers: { peerId: string; inCutscene?: number; ssv?: number; hsv?: number }[] =
        opts.party ? [{ peerId: 'peer', ssv: 1, hsv: 1 }] : [];
    const remote = { isRemotePeer: true, position: { x: 10, y: 12 }, stats: { hp: 20 } };
    const player = { currentGridPosition: { x: 10, y: 12 } };
    const engine = { recheckAnnihilation: vi.fn() };
    const release = vi.fn();
    const stage = {
        scene: { isActive: () => true },
        assetUrl: (path: string) => `https://cdn/${path}`,
        load: {},
        textures: { exists: () => true },
        add: {
            image: (x: number, y: number) => {
                const image: Image = {
                    x, y, active: true, displayHeight: 24,
                    setOrigin: () => image, setDepth: () => image, setScale: () => image, setAlpha: () => image,
                    destroy: () => void (image.active = false),
                };
                images.push(image);
                return image;
            },
        },
        tweens: {
            add: (config: { targets: unknown; onComplete?: () => void }) => {
                tweened.push(config.targets);
                config.onComplete?.();
            },
            killTweensOf: () => undefined,
        },
        events: { on: vi.fn(), off: vi.fn(), once: vi.fn() },
    };
    const speaker = { rosterId: 'hero', dexNo: 1, name: 'Bulbasaur', species: 'Bulbasaur' };
    const host = {
        stage,
        run: {
            dungeon: () => def,
            isRaid: () => false,
            isPit: () => false,
            partyVotesEnabled: () => true,
            runInstanceId: () => 'run',
            partyStory: () => null,
        },
        session: {
            isActive: () => peers.length > 0,
            supportsPartyVotes: () => true,
            peers: () => peers,
            peersOnFloor: () => peers,
            updateLocalStatus: vi.fn(),
        },
        floorSync: {
            isSyncing: () => !!opts.party,
            isHosting: () => opts.party === 'host',
            scene: () => shared.current,
            partySpeaksHiding: () => peers.every(peer => peer.hsv === 1),
            hostAnnounceScenePhase: (sceneId: string, phase: string, step: number) => {
                announced.push([sceneId, phase, step]);
                return true;
            },
            currentHostId: () => 'peer',
            resync: vi.fn(async () => true),
        },
        dungeonTurnStore: { floorNumber: () => 7 },
        turnEngine: engine,
        player,
        entityGrid: { getAllAllies: () => (opts.party ? [remote] : []) },
        playerAdapter: { holdPrompt: () => release },
        cutsceneActive: false,
        uiSettings: { reduceMotion: () => opts.reduceMotion ?? false },
        storySay: {
            say: vi.fn(async (lines: StoryLine[]) => {
                said.push(lines.map(line => line.text));
                return {};
            }),
            close: vi.fn(),
        },
        buildDungeonStoryScript: async () => new StoryScript({ instant: (key: string) => key }, { hero: speaker, partner: speaker }),
        battleSfx: { play: vi.fn() },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        floorStage: () => null,
    } as unknown as BossFloorHost;
    const boss = new BossFloor(host);
    // The scene this floor plays: the Keeper row's own beat (the first visit).
    let sceneBeat: string | null = 'act4.ogerpon';
    Object.assign(boss, { sceneStoryBeat: async () => sceneBeat });
    const intro = vi.fn(async () => undefined);
    const settle = async () => {
        for (let i = 0; i < 40; i++) await Promise.resolve();
    };
    /** One frame of the scene's poll, and the staging it starts. */
    const frame = async (canStage = true) => {
        boss.pollHiding(() => canStage);
        await settle();
    };
    return {
        boss, host, engine, player, remote, peers, images, tweened, said, announced, shared, intro, release, frame,
        setSceneBeat: (beat: string | null) => { sceneBeat = beat; },
        bushes: () => images.filter(image => image.active),
    };
}

/** Where a bush on `peek` stands: its bottom on the tile's lower edge. */
const at = (peek: { x: number; y: number }) => ({ x: tileToWorld(peek.x), y: tileToWorld(peek.y) + DungeonConfig.TILE.TILE_SIZE / 2 });

describe('a Hiding floor’s walk (doc 71 §15 item 7)', () => {
    describe('hidingFloorDue', () => {
        it('plays on the first visit’s scene in Uproar Forest', async () => {
            const h = harness();
            await expect(h.boss.hidingFloorDue()).resolves.toBe(true);
        });

        it('keeps the ordinary floor for any other scene, and any other arena', async () => {
            const h = harness();
            h.setSceneBeat(null);
            await expect(h.boss.hidingFloorDue()).resolves.toBe(false);
            h.setSceneBeat('act4.terapagos');
            await expect(h.boss.hidingFloorDue()).resolves.toBe(false);
            await expect(harness({ dungeonId: 'crystal-cave-depths' }).boss.hidingFloorDue()).resolves.toBe(false);
        });

        it('keeps the ordinary floor in a party with a build that does not speak the phase', async () => {
            const h = harness({ party: 'host' });
            await expect(h.boss.hidingFloorDue()).resolves.toBe(true);
            h.peers.push({ peerId: 'older', ssv: 1 });
            await expect(h.boss.hidingFloorDue()).resolves.toBe(false);
        });

        it('sends a guest whose host is already in its intro straight to its own', async () => {
            const h = harness({ party: 'guest' });
            h.shared.current = { sceneId: 'boss:7', phase: 'hiding', step: 2 };
            await expect(h.boss.hidingFloorDue()).resolves.toBe(true);
            h.shared.current = { sceneId: 'boss:7', phase: 'intro', step: 0 };
            await expect(h.boss.hidingFloorDue()).resolves.toBe(false);
        });
    });

    it('walks three peeks solo: each bush and line once, in order, then the intro from the last', async () => {
        const h = harness();
        h.boss.beginHiding(h.engine as never, h.intro);
        expect(h.boss.sceneSnapshot().local).toBe('hiding');
        // No fight on the walk.
        expect(h.boss.mayEndFight()).toBe(false);

        await h.frame();
        expect(h.bushes().map(bush => ({ x: bush.x, y: bush.y }))).toEqual([at(PEEKS[0])]);
        expect(h.said).toEqual([['story.act4.ogerpon.first.hide.0']]);
        expect(h.release).toHaveBeenCalled();
        await h.frame();
        expect(h.said).toHaveLength(1);

        for (let peek = 0; peek < PEEKS.length - 1; peek++) {
            h.player.currentGridPosition = { x: PEEKS[peek].x + 1, y: PEEKS[peek].y };
            await h.frame();
            expect(h.boss.hidingSnapshot()).toMatchObject({ step: peek + 1, shown: peek + 1 });
            expect(h.bushes().map(bush => ({ x: bush.x, y: bush.y }))).toEqual([at(PEEKS[peek + 1])]);
            expect(h.said.at(-1)).toEqual([`story.act4.ogerpon.first.hide.${peek + 1}`]);
        }
        expect(h.intro).not.toHaveBeenCalled();

        const last = PEEKS[PEEKS.length - 1];
        h.player.currentGridPosition = { x: last.x, y: last.y + 1 };
        await h.frame();
        // The last bush goes, and the boss's intro begins there.
        expect(h.bushes()).toEqual([]);
        expect(h.intro).toHaveBeenCalledOnce();
        expect(h.boss.hidingSnapshot()).toMatchObject({ step: 3, over: true });
        expect(h.boss.hidingWalkOpen()).toBe(false);
        await h.frame();
        expect(h.intro).toHaveBeenCalledOnce();
        expect(h.said).toHaveLength(3);
    });

    it('stages nothing while a dialog, menu or step holds the floor, and catches up in order after', async () => {
        const h = harness();
        h.boss.beginHiding(h.engine as never, h.intro);
        h.player.currentGridPosition = { ...PEEKS[0] };
        await h.frame(false);
        // Counted on the board, but nothing shown or said.
        expect(h.boss.hidingSnapshot()).toMatchObject({ step: 1, shown: -1 });
        expect(h.said).toEqual([]);
        await h.frame();
        await h.frame();
        expect(h.said).toEqual([['story.act4.ogerpon.first.hide.0'], ['story.act4.ogerpon.first.hide.1']]);
    });

    it('pops the bush in and out, and under Reduce motion lays and lifts it with no tween', async () => {
        const moving = harness();
        moving.boss.beginHiding(moving.engine as never, moving.intro);
        await moving.frame();
        expect(moving.tweened).toContain(moving.images[0]);

        const still = harness({ reduceMotion: true });
        still.boss.beginHiding(still.engine as never, still.intro);
        await still.frame();
        still.player.currentGridPosition = { ...PEEKS[0] };
        await still.frame();
        expect(still.images).toHaveLength(2);
        expect(still.images[0].active).toBe(false);
        expect(still.tweened).toEqual([]);
        expect(BALANCE.hidingFloor.bushInMs).toBeGreaterThan(0);
    });

    it('as the host: a teammate’s marker on our board reaching the peek counts, and each step is ordered', async () => {
        const h = harness({ party: 'host' });
        h.boss.beginHiding(h.engine as never, h.intro);
        expect(h.announced).toEqual([['boss:7', 'hiding', 0]]);
        await h.frame();
        h.remote.position = { x: PEEKS[0].x - 1, y: PEEKS[0].y - 1 };
        await h.frame();
        expect(h.announced.at(-1)).toEqual(['boss:7', 'hiding', 1]);
        expect(h.said.at(-1)).toEqual(['story.act4.ogerpon.first.hide.1']);
    });

    it('as a guest: follows the host’s step and orders nothing, then goes into its intro once the host has', async () => {
        const h = harness({ party: 'guest' });
        h.boss.beginHiding(h.engine as never, h.intro);
        // Our own walker on a peek is not ours to count.
        h.player.currentGridPosition = { ...PEEKS[0] };
        await h.frame();
        expect(h.boss.hidingSnapshot()).toMatchObject({ step: 0, shown: 0 });
        expect(h.announced).toEqual([]);

        h.shared.current = { sceneId: 'boss:7', phase: 'hiding', step: 2 };
        await h.frame();
        await h.frame();
        expect(h.said).toEqual([0, 1, 2].map(i => [`story.act4.ogerpon.first.hide.${i}`]));
        expect(h.intro).not.toHaveBeenCalled();

        h.shared.current = { sceneId: 'boss:7', phase: 'intro', step: 0 };
        await h.frame();
        expect(h.intro).toHaveBeenCalledOnce();
        expect(h.announced).toEqual([]);
    });

    it('keeps the peeks reached and the lines said over a same-floor rebuild, and stands the bush up again quietly', async () => {
        const h = harness();
        h.boss.beginHiding(h.engine as never, h.intro);
        await h.frame();
        h.player.currentGridPosition = { ...PEEKS[0] };
        await h.frame();
        expect(h.said).toHaveLength(2);

        const rebuilt = { recheckAnnihilation: vi.fn() };
        Object.assign(h.host, { turnEngine: rebuilt });
        await expect(h.boss.hidingFloorDue()).resolves.toBe(true);
        h.boss.beginHiding(rebuilt as never, h.intro);
        expect(h.bushes()).toEqual([]);
        await h.frame();
        expect(h.bushes().map(bush => ({ x: bush.x, y: bush.y }))).toEqual([at(PEEKS[1])]);
        expect(h.said).toHaveLength(2);
    });

    it('drops the walk and its bush when the scene goes down', async () => {
        const h = harness();
        h.boss.beginHiding(h.engine as never, h.intro);
        await h.frame();
        h.boss.shutdown();
        expect(h.bushes()).toEqual([]);
        expect(h.boss.hidingSnapshot()).toBeNull();
    });
});
