import { afterEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { DUNGEON_REGISTRY, type DungeonDef } from '../../../shared/config/dungeon-registry';
import type { JointBody } from '../../../shared/lib/sprites/body-joints';
import { SKYREACH_BELL_ID, STORY_RUNS, storyRun } from '../../story/config/story-runs.config';
import { crewFightChains } from './boss-fight-chain';
import { BossFloor, type BossFloorHost } from './boss-floor';
import { KeeperChains } from './keeper-chains';
import { CHIME_BELL } from './keeper-scenes.act3';

/**
 * `BossFloor`'s hold on a story crew member's chain of light in the live
 * fight (doc 70 §14 item 8, `boss-fight-chain.ts`): Chime's, mounted on the
 * Skyreach run only, taut on the live boss body for the whole fight,
 * rebound to a rebuilt body, and dropped when the outro begins (whose own
 * `{ chains }` binds it again) or with the floor. The chains' own drawing
 * is `keeper-chains.spec.ts`.
 */

/** A body on the board, as `EnemyEntity` lends its joints. */
function body(id: string) {
    const sprite = { active: true, visible: true };
    const joints = { sprite, offsets: () => undefined } as unknown as JointBody;
    return { id, sprite, joints, cinematicJoints: () => (sprite.active ? joints : null) };
}

function harness(def: DungeonDef | undefined, opts: { story?: string; reduced?: boolean } = {}) {
    const events = new TestEventEmitter();
    // No `add.graphics`: the chains keep their states and draw nothing.
    const scene = {
        events,
        time: { now: 0, addEvent: () => ({ remove: vi.fn() }), delayedCall: vi.fn() },
        cameras: { main: { worldView: { x: 0, y: 0, width: 800, height: 450 } } },
    } as unknown as Phaser.Scene;
    const chime = body('boss-0');
    const board: object[] = [chime];
    const host = {
        stage: scene,
        run: { dungeon: () => def, storyRun: () => storyRun(opts.story ?? def?.id) },
        uiSettings: { reduceMotion: () => opts.reduced ?? false },
        turnEngine: { getAllEnemies: () => board },
        session: { isActive: () => false },
        floorSync: { isSyncing: () => false, isHosting: () => false, hostAnnounceScenePhase: vi.fn() },
        dungeonTurnStore: { floorNumber: () => 2 },
    } as unknown as BossFloorHost;
    const floor = new BossFloor(host);
    const frame = () => events.emit('update', 0, 16);
    return { floor, events, chime, board, frame };
}

const SKYREACH = STORY_RUNS[SKYREACH_BELL_ID].def;

describe('Chime\'s chain in the fight under the bell', () => {
    afterEach(() => vi.restoreAllMocks());

    it('binds only the crew member whose row says so: Chime, from up, on the Skyreach run', () => {
        for (const [id, run] of Object.entries(STORY_RUNS)) {
            const links = crewFightChains(run.crew);
            if (id === SKYREACH_BELL_ID) expect(links, id).toEqual([{ id: 'boss-0', from: 'up' }]);
            else expect(links, id).toEqual([]);
        }
        expect(crewFightChains(undefined)).toEqual([]);
    });

    it('comes from where the Keeper scene\'s chain comes from', () => {
        const binds = [...CHIME_BELL.intro, ...CHIME_BELL.outro].filter(
            (beat): beat is { chains: string; from: string } => 'chains' in beat && 'from' in beat,
        );
        expect(binds.length).toBeGreaterThan(0);
        for (const bind of binds) expect(bind.from).toBe(STORY_RUNS[SKYREACH_BELL_ID].crew[0].chain?.from);
    });

    it('mounts on the Skyreach run, taut on the live Chime, there at once', () => {
        const bind = vi.spyOn(KeeperChains.prototype, 'bind');
        const h = harness(SKYREACH);
        expect(h.floor.fightChainSnapshot()).toBeNull();
        h.floor.mountFightChain();
        expect(h.floor.fightChainSnapshot()).toEqual([{ id: 'boss-0', state: 'taut' }]);
        expect(bind).toHaveBeenCalledTimes(1);
        expect(bind).toHaveBeenCalledWith('boss-0', h.chime.joints, { offView: 'up' }, { state: 'taut', reach: false });
    });

    it('stays taut for the whole fight, binding once', () => {
        const bind = vi.spyOn(KeeperChains.prototype, 'bind');
        const h = harness(SKYREACH);
        h.floor.mountFightChain();
        for (let i = 0; i < 600; i++) h.frame();
        expect(h.floor.fightChainSnapshot()).toEqual([{ id: 'boss-0', state: 'taut' }]);
        expect(bind).toHaveBeenCalledTimes(1);
    });

    it('is still under Reduce motion, and still taut', () => {
        const h = harness(SKYREACH, { reduced: true });
        h.floor.mountFightChain();
        h.frame();
        expect(h.floor.fightChainSnapshot()).toEqual([{ id: 'boss-0', state: 'taut' }]);
    });

    it('mounts nothing on the chase or on any registry dungeon', () => {
        const chase = harness(STORY_RUNS['rascal-chase'].def);
        chase.floor.mountFightChain();
        expect(chase.floor.fightChainSnapshot()).toBeNull();
        expect(chase.events.listenerCount('update')).toBe(0);
        expect(DUNGEON_REGISTRY.length).toBeGreaterThan(50);
        for (const def of DUNGEON_REGISTRY) {
            const h = harness(def);
            h.floor.mountFightChain();
            expect(h.floor.fightChainSnapshot(), def.id).toBeNull();
            expect(h.events.listenerCount('update'), def.id).toBe(0);
        }
    });

    it('holds nothing while Chime is off the board, and binds a rebuilt Chime\'s new body', () => {
        const bind = vi.spyOn(KeeperChains.prototype, 'bind');
        const h = harness(SKYREACH);
        h.board.length = 0;
        h.floor.mountFightChain();
        h.frame();
        expect(h.floor.fightChainSnapshot()).toEqual([]);
        h.board.push(h.chime);
        h.frame();
        expect(h.floor.fightChainSnapshot()).toEqual([{ id: 'boss-0', state: 'taut' }]);

        // A same-floor rebuild: the old body goes, a new one stands under the same id.
        h.chime.sprite.active = false;
        const rebuilt = body('boss-0');
        h.board.splice(0, 1, rebuilt);
        h.frame();
        expect(bind).toHaveBeenLastCalledWith('boss-0', rebuilt.joints, { offView: 'up' }, { state: 'taut', reach: false });
        expect(h.floor.fightChainSnapshot()).toEqual([{ id: 'boss-0', state: 'taut' }]);
    });

    it('is dropped when the outro begins, so the outro\'s own chain takes over', async () => {
        const h = harness(SKYREACH);
        h.floor.mountFightChain();
        // The outro with no scene to play still drops the fight's chain first.
        (h.floor as unknown as { buildBossCutsceneCtx: () => Promise<null> }).buildBossCutsceneCtx = async () => null;
        await h.floor.runBossOutroCinematic();
        expect(h.floor.fightChainSnapshot()).toBeNull();
        expect(h.events.listenerCount('update')).toBe(0);
        // And the outro binds Chime's chain again, from the same place.
        expect(CHIME_BELL.outro[0]).toMatchObject({ chains: 'keeper', from: 'up', reach: false });
    });

    it('is dropped with the floor, and a second mount replaces the first', () => {
        const destroy = vi.spyOn(KeeperChains.prototype, 'destroy');
        const h = harness(SKYREACH);
        h.floor.mountFightChain();
        h.floor.mountFightChain();
        expect(destroy).toHaveBeenCalledTimes(1);
        expect(h.events.listenerCount('update')).toBe(1);
        h.floor.shutdown();
        expect(h.floor.fightChainSnapshot()).toBeNull();
        expect(h.events.listenerCount('update')).toBe(0);
        expect(destroy).toHaveBeenCalledTimes(2);
    });

    it('comes down with the scene itself', () => {
        const h = harness(SKYREACH);
        h.floor.mountFightChain();
        h.events.emit('shutdown');
        expect(h.events.listenerCount('update')).toBe(0);
    });
});
