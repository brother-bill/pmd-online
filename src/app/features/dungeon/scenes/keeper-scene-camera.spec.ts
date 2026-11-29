import FRAMES from '../../../../testing/fixtures/sprite-frame-sizes.json';
import { AUDIT_SCREENS, auditView, medianIdleFrame } from '../../../../testing/boss-scene-audit';
import type { SpriteFrameSizes } from '../../../../testing/sprite-frames';
import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { TerrainType } from '../../../shared/lib/floor-generator';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';
import { arenaFloorRect, buildBossArena } from '../lib/boss/boss-arena-builder';
import { bossCutsceneCenter, bossCutsceneFlanks, bossCutsceneTile } from '../lib/boss/boss-cutscene-staging';
import type { BossSceneCameraHost, SceneCamera } from '../lib/cutscene/boss-scene-camera';
import { BossSceneCamera } from '../lib/cutscene/boss-scene-camera';
import type { Cover, Rect } from '../lib/cutscene/cutscene-framing';
import { rectAround } from '../lib/cutscene/cutscene-framing';
import type { GridPosition } from '../lib/turn-system';
import { isFaceLead } from './floor-staging';
import {
    isKeeperDirection,
    isKeeperStagingDirection,
    isKeeperVariant,
    keeperSceneBeats,
    type KeeperBeat,
    type KeeperBlock,
    type KeeperSceneSpec,
} from './keeper-scene';
import { ACT1_KEEPER_SCENES } from './keeper-scenes.act1';
import { ACT2_KEEPER_SCENES } from './keeper-scenes.act2';
import { ACT3_KEEPER_SCENES } from './keeper-scenes.act3';
import { ACT4_KEEPER_SCENES } from './keeper-scenes.act4';

/**
 * Every Keeper scene of acts 1-4 (owner playtest 2026-11-29: "the camera in
 * Mew's cutscene pans offcenter off the map to the left"), as a table: each
 * scene staged on the boss arena it plays on, then its camera driven on
 * every audit screen (`boss-scene-audit.ts`) by the real `BossSceneCamera`
 * through every move a scene can ask of it: the opening frame, a line from
 * each body on stage (the speaker pan where the cast does not fit), each
 * `{ pan }` the scene directs, a story box measured as tall as a question's,
 * and the settle under the fight's white. Every frame of every ease is read.
 *
 * Two things are asserted:
 *
 * - **every camera target is real**: each body a direction names (a walk, a
 *   face, an emote, a pan, an animation, a ring, an entrance or an exit) is
 *   the hero, the Partner, the Keeper or one of the scene's own cast, and
 *   every tile a body stands on or walks to (a cast member's place, a
 *   `{ walk }`'s `to`, a fire's `at`) is a floor tile of the arena;
 * - **the view stays on the map**: on an axis the view fits inside the
 *   arena at the zoom the camera holds, nothing past the arena's tiles is
 *   ever on screen; on an axis it cannot fit (a desktop holding a whole
 *   party at zoom 3 sees 640 world px of a 504-px arena), the arena sits in
 *   the middle of the view, the same void either side, never more than that.
 *
 * What is modelled is the audit's (the box's height, the HUD corners), and
 * the Keeper is drawn the scene's own stand-in size, two tiles square
 * (`bossSceneBossRect`), since a spec does not name its dungeon. Mew's own
 * quiz (`mew-encounter.ts`) is not a Keeper spec and is driven in
 * `boss-scene-camera.spec.ts` ("Mew's quiz").
 */

const SCENES: Readonly<Record<string, KeeperSceneSpec>> = {
    ...ACT1_KEEPER_SCENES,
    ...ACT2_KEEPER_SCENES,
    ...ACT3_KEEPER_SCENES,
    ...ACT4_KEEPER_SCENES,
};

const TILE = DungeonConfig.TILE.TILE_SIZE;
const ARENA = buildBossArena(1);
const FLOOR = arenaFloorRect(ARENA)!;
const BOSS_TILE = bossCutsceneTile(ARENA);
const WALK_IN = bossCutsceneCenter(ARENA);
const PARTNER_TILE = bossCutsceneFlanks(WALK_IN, 1)[0];
const PARTY = medianIdleFrame(FRAMES as SpriteFrameSizes);
/** Half a view px of a pose rounds away on the screen-pixel grid. */
const SLACK_WORLD = 0.5;

/** Every beat a spec can play, its forme changes' too. */
function allBeats(spec: KeeperSceneSpec): KeeperBeat[] {
    const block = (b: KeeperBlock) => b.flatMap(e => (isKeeperVariant(e) ? [...e.lines, ...(e.otherwise ?? [])] : [e]));
    return [...keeperSceneBeats(spec), ...(spec.formeChanges ?? []).flatMap(change => block(change.beats))];
}

function isFloorTile(tile: GridPosition): boolean {
    return ARENA.tiles[tile.x]?.[tile.y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL;
}

const plus = (a: GridPosition, d: { x: number; y: number }): GridPosition => ({ x: a.x + d.x, y: a.y + d.y });

interface Staged {
    /** Every body by id, at every tile it stands on in the scene. */
    places: Map<string, GridPosition[]>;
    /** `<direction> → <id>` wherever a direction names a body nobody plays. */
    unknownBodies: string[];
    /** `<what> (x,y)` wherever a body stands or walks off the arena's floor. */
    offFloor: string[];
    /** The bodies a `{ pan }` aims at. */
    pans: string[];
}

/** Stage a spec on the arena, as the runner does: the Keeper on its tile, the cast at their offsets, walks to theirs. */
function stage(spec: KeeperSceneSpec): Staged {
    const places = new Map<string, GridPosition[]>([
        ['keeper', [BOSS_TILE]],
        ['hero', [WALK_IN]],
        ['partner', [PARTNER_TILE]],
    ]);
    for (const member of spec.cast ?? []) places.set(member.id, [plus(BOSS_TILE, member.offset)]);
    const unknownBodies: string[] = [];
    const offFloor: string[] = [];
    const pans: string[] = [];
    const known = (what: string, id: string) => {
        if (!places.has(id)) unknownBodies.push(`${what} → ${id}`);
    };
    for (const entry of allBeats(spec)) {
        if (!isKeeperDirection(entry)) {
            if (entry.who.startsWith('cast:')) known('line', entry.who.slice('cast:'.length));
            continue;
        }
        if ('enter' in entry) known('enter', entry.enter);
        else if ('leave' in entry) known('leave', entry.leave);
        else if ('fire' in entry && entry.fire === 'lit' && entry.at) {
            const at = plus(BOSS_TILE, entry.at);
            if (!isFloorTile(at)) offFloor.push(`fire (${at.x},${at.y})`);
        } else if (isKeeperStagingDirection(entry)) {
            if ('walk' in entry) {
                known('walk', entry.walk);
                const to = plus(BOSS_TILE, entry.to);
                places.get(entry.walk)?.push(to);
            } else if ('face' in entry) {
                known('face', entry.face);
                if (isFaceLead(entry.to)) known('face to', entry.to);
            } else if ('emote' in entry) known('emote', entry.emote);
            else if ('pan' in entry) {
                known('pan', entry.pan);
                pans.push(entry.pan);
            } else if ('anim' in entry) known('anim', entry.anim);
            else if ('rings' in entry) known('rings', entry.on ?? 'keeper');
        }
    }
    for (const [id, tiles] of places) {
        for (const tile of tiles) if (!isFloorTile(tile)) offFloor.push(`${id} (${tile.x},${tile.y})`);
    }
    return { places, unknownBodies, offFloor, pans };
}

/** A body's drawn frame on a tile: the Keeper two tiles square, everyone else the roster's median. */
function body(id: string, tile: GridPosition): Rect {
    const [w, h] = id === 'keeper' ? [TILE * 2, TILE * 2] : PARTY;
    return rectAround(tileToWorld(tile.x), tileToWorld(tile.y), w, h);
}

class FakeCamera implements SceneCamera {
    zoom: number = BALANCE.dungeonZoom.base;
    scrollX = 0;
    scrollY = 0;
    constructor(readonly width: number, readonly height: number) {}
    setZoom(zoom: number) {
        this.zoom = zoom;
    }
    centerOn(x: number, y: number) {
        this.scrollX = x - this.width / 2;
        this.scrollY = y - this.height / 2;
    }
    stopFollow() {}
}

/** What the view shows past the arena on one axis, or how far off-centre it sits where it cannot help showing some. */
function axisMiss(viewStart: number, viewSize: number, floorStart: number, floorSize: number): number {
    const before = floorStart - viewStart;
    const after = viewStart + viewSize - (floorStart + floorSize);
    if (viewSize <= floorSize + SLACK_WORLD) return Math.max(0, before, after);
    return Math.abs(before - after) / 2;
}

/** `where: dx,dy` for a camera pose that shows past the arena (or holds it off-centre). */
function offMap(camera: FakeCamera, where: string): string | null {
    const width = camera.width / camera.zoom;
    const height = camera.height / camera.zoom;
    const x = camera.scrollX + camera.width / 2 - width / 2;
    const y = camera.scrollY + camera.height / 2 - height / 2;
    const dx = axisMiss(x, width, FLOOR.x, FLOOR.width);
    const dy = axisMiss(y, height, FLOOR.y, FLOOR.height);
    return dx > SLACK_WORLD || dy > SLACK_WORLD ? `${where}: ${dx.toFixed(1)},${dy.toFixed(1)} world px at zoom ${camera.zoom.toFixed(2)}` : null;
}

/** Drive one scene's camera on one screen; every pose that leaves the map, named. */
function driveScene(staged: Staged, screen: (typeof AUDIT_SCREENS)[number]): string[] {
    const view = auditView(screen);
    const camera = new FakeCamera(view.width, view.height);
    const leader = body('hero', WALK_IN);
    camera.centerOn(leader.x + leader.width / 2, leader.y + leader.height / 2);
    const cast: Rect[] = [...staged.places].flatMap(([id, tiles]) => tiles.map(tile => body(id, tile)));
    let covers: Cover[] = [...view.covers];
    let speaker: Rect | null = null;
    const host: BossSceneCameraHost = {
        camera,
        reducedMotion: () => false,
        cast: () => cast,
        covers: () => covers,
        cssPerViewPx: () => view.cssPerViewPx,
        speaker: () => speaker,
        leader: () => ({ x: leader.x + leader.width / 2, y: leader.y + leader.height / 2 }),
        refollow: () => undefined,
        floor: () => FLOOR,
    };
    const rig = new BossSceneCamera(host, BALANCE.bossSceneCamera);
    const misses: string[] = [];
    const settle = (where: string) => {
        for (let t = 0; t < 1500; t += 1000 / 60) {
            rig.step(1000 / 60);
            const miss = offMap(camera, where);
            if (miss) {
                misses.push(miss);
                return;
            }
        }
    };
    rig.frame();
    settle('opening frame');
    for (const [id, tiles] of staged.places) {
        speaker = body(id, tiles[0]);
        rig.refresh();
        settle(`${id} speaks`);
    }
    for (const id of staged.pans) {
        const at = body(id, staged.places.get(id)![0]);
        const to = rig.clampTarget({ x: at.x + at.width / 2, y: at.y + at.height / 2 });
        camera.centerOn(to.x, to.y);
        const miss = offMap(camera, `{ pan: ${id} }`);
        if (miss) misses.push(miss);
        rig.refresh();
        settle(`after { pan: ${id} }`);
    }
    // A box as tall as Mew's questions (half the view): the most a framing is ever asked to clear.
    covers = [...covers, { x: 0, y: view.height / 2, width: view.width, height: view.height / 2, edge: 'bottom' }];
    speaker = body('keeper', BOSS_TILE);
    rig.refresh();
    settle('a half-screen box');
    rig.settle(body('hero', WALK_IN), body('keeper', BOSS_TILE));
    const miss = offMap(camera, 'settled');
    if (miss) misses.push(miss);
    return misses;
}

const ROWS = Object.entries(SCENES).map(([name, spec]) => ({ name, spec, staged: stage(spec) }));

describe('Keeper scenes keep the camera on the map (acts 1-4)', () => {
    it('stages every Keeper scene of the four acts', () => {
        expect(ROWS.length).toBeGreaterThan(60);
        expect(ROWS.map(row => row.name)).toContain('MEW_FIGHT_OUTRO');
    });

    it.each(ROWS)('$name: every body a direction names is on stage', ({ staged }) => {
        expect(staged.unknownBodies).toEqual([]);
    });

    it.each(ROWS)('$name: every body stands and walks on the arena floor', ({ staged }) => {
        expect(staged.offFloor).toEqual([]);
    });

    it.each(ROWS)('$name: the view never shows past the arena on any screen', ({ staged }) => {
        const misses = AUDIT_SCREENS.flatMap(screen => driveScene(staged, screen).map(miss => `${screen.name}: ${miss}`));
        expect(misses).toEqual([]);
    });
});
