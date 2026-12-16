import Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { loadStoryImage, STORY_PROPS, storyPropTextureKey } from '../../../story/scenes/story-backdrops';
import { LANTERN_ART } from '../../../story/scenes/story-lantern-art';
import type { InvertedArenaPropArt, InvertedArenaRow } from '../../config/inverted-arena.config';

/**
 * Giratina's world over its fight (doc 70 §14 item 11): the inverted
 * graypatch. Three things, all on this client's screen and nowhere else:
 *
 * - **The colors go negative.** A Phaser 4 camera ColorMatrix set to
 *   `negative()` on the main camera's internal filter list, as
 *   `graypatch-wash.ts` builds its grayscale, faded in by its `alpha`. Under
 *   the Canvas renderer, or the jsdom Phaser mock, it falls back to a flat
 *   wash as the graypatch does: a screen rectangle of
 *   `INVERTED_ARENA_WASH_COLOR` at `0.45 x` the inversion.
 * - **The view turns.** The main camera turns in quarter steps by the boss's
 *   remaining HP share (`quarterTurnAt` in `inverted-arena.config.ts`):
 *   90°, then 180°, eased at one quarter turn per
 *   `BALANCE.invertedArena.quarterTurnMs`. The turn only goes forward while
 *   the boss stands (a heal does not turn it back), and it turns back to 0°
 *   when the boss falls or `end()` is called. Under Reduce motion the view
 *   never turns at all, and only the colors change. Phaser turns a camera
 *   around its viewport's center at render time; its scroll, zoom, bounds
 *   and world point stay world-space, so the dungeon's follow, its room
 *   clamp and `BossSceneCamera`'s framing work unchanged under it, and a
 *   click walk's target (`getWorldPoint`) already undoes the turn.
 * - **Props hang on nothing.** The door, the paper lanterns, the kite and
 *   the teapot (the last three from the furniture pack's objects sheet),
 *   loaded through `loadStoryImage`, hung from tiles in the walls' dark,
 *   swinging slowly from their top edge (held still under Reduce motion).
 *   The swing has no art yet (ordered in
 *   `docs/art/orders/2026-12-16-inverted-arena-swing.md`) and stays in the
 *   lines.
 *
 * Each frame the leader's input is told how many quarter turns the view
 * shows (`InvertedArenaHost.turnInput`, `DungeonPlayer.setViewQuarterTurns`),
 * so "up" walks up the screen. It switches at the halfway point of a turn.
 *
 * Pure presentation: no state, no RNG, no wire. A co-op party's clients each
 * turn their own view from the HP their own board shows.
 */

/** What the arena reads from the floor, fresh every frame. */
export interface InvertedArenaHost {
    /**
     * The boss's remaining HP share, 0 to 1, or null when there is nothing
     * to read (no engine, or no boss on the board: between a rebuild's
     * teardown and its respawn, or once the fallen boss has left the board).
     * The view holds its turn on a null; a 0 is the boss falling.
     */
    bossHpShare(): number | null;
    /** The in-game Reduce motion setting: no turn, no sway. */
    reducedMotion(): boolean;
    /** The quarter turns the view shows now, every frame: the leader's input follows them. */
    turnInput(quarterTurns: number): void;
}

/** What the diagnostics and the specs read: primitives only. */
export interface InvertedArenaSnapshot {
    active: boolean;
    mode: 'filter' | 'overlay';
    /** 0 (true colors) to 1 (all negative). */
    inversion: number;
    /** The quarter turns the view is headed for. */
    targetTurns: number;
    /** The camera's turn now, in quarter turns (fractional mid-ease). */
    turns: number;
    /** The quarter turns the input follows now. */
    inputTurns: number;
    /** Props hanging now (their art loaded). */
    props: number;
    ending: boolean;
}

type FilterList = Phaser.GameObjects.Components.FilterList;
const QUARTER = Math.PI / 2;
/** Above every floor tile (0 and 1), under every body. */
const PROP_DEPTH = 2;
/** The fallback wash's color: the Distortion World's cold violet. */
export const INVERTED_ARENA_WASH_COLOR = 0x3a2a5c;
/** The fallback wash's alpha at full inversion. */
const OVERLAY_ALPHA_AT_FULL = 0.45;
/** The fallback wash: over the whole world, as the graypatch's is. */
const OVERLAY_DEPTH = 8990;
const PROP_LOAD_TIMEOUT_MS = 6000;

/** The texture and CDN path each prop's art is loaded under. */
const PROP_ART: Readonly<Record<InvertedArenaPropArt, { key: string; path: string }>> = {
    door: { key: storyPropTextureKey('doorDusk'), path: `objects/${STORY_PROPS.doorDusk}.png` },
    lantern: { key: LANTERN_ART.texture, path: LANTERN_ART.path },
    kite: { key: 'inverted-arena-kite', path: 'objects/Toys_Kite.None.png' },
    teapot: { key: 'inverted-arena-teapot', path: 'objects/Extra_Teapot.None.png' },
};

/**
 * The quarter turns a boss at `share` of its HP has earned: one per
 * threshold it is at or below. A share of 0 (or less) is a fallen boss: 0.
 */
export function quarterTurnsForShare(row: Pick<InvertedArenaRow, 'quarterTurnAt'>, share: number): number {
    if (!(share > 0)) return 0;
    return row.quarterTurnAt.filter(at => share <= at).length;
}

/**
 * The main camera's internal filter list, when filters will actually render
 * (WebGL), as `graypatch-wash.ts` reads it.
 */
function cameraFilters(scene: Phaser.Scene): FilterList | null {
    const renderer = (scene as { renderer?: { gl?: unknown } }).renderer;
    const internal = scene.cameras?.main?.filters?.internal;
    if (!renderer?.gl || !internal || typeof internal.addColorMatrix !== 'function') return null;
    return internal;
}

interface HungProp {
    image: Phaser.GameObjects.Image;
    swayPhase: number;
}

export class InvertedArena {
    readonly mode: 'filter' | 'overlay';
    /** Resolves once every prop has loaded (or failed to): for the specs and the diagnostics. */
    readonly propsHung: Promise<void>;

    private readonly filters: FilterList | null;
    private colorMatrix?: Phaser.Filters.ColorMatrix;
    private overlay?: Phaser.GameObjects.Rectangle;
    private readonly props: HungProp[] = [];

    /** 0 to 1, eased toward 1 (or 0 once ending) over `invertMs`. */
    private inversion = 0;
    /** The camera's turn, radians. */
    private angle = 0;
    /** The most quarter turns the boss's HP has earned (the ratchet). */
    private earned = 0;
    private fallen = false;
    private ending = false;
    private destroyed = false;
    private elapsedMs = 0;

    private readonly onUpdate = (_time: number, delta: number): void => this.step(delta);
    private readonly onShutdown = (): void => this.destroy();

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly row: InvertedArenaRow,
        private readonly host: InvertedArenaHost,
    ) {
        this.filters = cameraFilters(scene);
        this.mode = this.filters ? 'filter' : 'overlay';
        this.mountInversion();
        this.applyInversion();
        this.propsHung = this.hangProps();
        scene.events?.on('update', this.onUpdate);
        scene.events?.once(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown);
    }

    get active(): boolean {
        return !this.destroyed;
    }

    snapshot(): InvertedArenaSnapshot {
        return {
            active: this.active,
            mode: this.mode,
            inversion: this.inversion,
            targetTurns: this.targetTurns(),
            turns: this.angle / QUARTER,
            inputTurns: this.inputTurns(),
            props: this.props.length,
            ending: this.ending,
        };
    }

    /**
     * The fight is over (the outro): turn the view back to 0°, give the
     * colors back, and take everything down once both have landed. At once
     * under Reduce motion, where the view never turned.
     */
    end(): void {
        if (this.destroyed || this.ending) return;
        this.ending = true;
        if (this.host.reducedMotion()) this.destroy();
    }

    /** Take everything down now: the camera's turn back to 0°, the input as pressed. */
    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.scene.events?.off('update', this.onUpdate);
        this.scene.events?.off(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown);
        this.angle = 0;
        this.setCameraRotation(0);
        this.host.turnInput(0);
        this.unmountInversion();
        for (const prop of this.props) prop.image.destroy();
        this.props.length = 0;
    }

    /** One frame (`update`): read the boss, ease the turn and the colors, swing the props. */
    step(deltaMs: number): void {
        if (this.destroyed) return;
        const tuning = BALANCE.invertedArena;
        const dt = Math.max(0, deltaMs);
        this.elapsedMs += dt;
        this.readBoss();
        const reduced = this.host.reducedMotion();

        const towardInversion = this.ending ? 0 : 1;
        this.inversion = approach(this.inversion, towardInversion, dt / Math.max(1, tuning.invertMs));
        this.applyInversion();

        const targetAngle = this.targetTurns() * QUARTER;
        this.angle = reduced ? targetAngle : approach(this.angle, targetAngle, (dt / Math.max(1, tuning.quarterTurnMs)) * QUARTER);
        this.setCameraRotation(this.angle);
        this.host.turnInput(this.inputTurns());

        this.swing(reduced);

        if (this.ending && this.inversion === 0 && this.angle === 0) this.destroy();
    }

    // ─── internals ───

    private readBoss(): void {
        const share = this.host.bossHpShare();
        if (share === null || this.fallen) return;
        if (!(share > 0)) {
            this.fallen = true;
            return;
        }
        this.earned = Math.max(this.earned, quarterTurnsForShare(this.row, share));
    }

    /** No turn under Reduce motion, once the boss fell, or as the arena ends. */
    private targetTurns(): number {
        if (this.ending || this.fallen || this.host.reducedMotion()) return 0;
        return this.earned;
    }

    /** The turn the view shows, to the nearest quarter: the input switches at a turn's halfway point. */
    private inputTurns(): number {
        return ((Math.round(this.angle / QUARTER) % 4) + 4) % 4;
    }

    private setCameraRotation(radians: number): void {
        const camera = this.scene.cameras?.main;
        if (typeof camera?.setRotation === 'function') camera.setRotation(radians);
    }

    private swing(reduced: boolean): void {
        const { swayPeriodMs, swayDegrees } = BALANCE.invertedArena;
        for (const prop of this.props) {
            const turn = this.elapsedMs / Math.max(1, swayPeriodMs) + prop.swayPhase;
            prop.image.setAngle(reduced ? 0 : swayDegrees * Math.sin(turn * Math.PI * 2));
        }
    }

    private mountInversion(): void {
        if (this.filters) {
            this.colorMatrix = this.filters.addColorMatrix();
            this.colorMatrix.colorMatrix.negative();
            return;
        }
        const camera = this.scene.cameras?.main;
        if (!camera || typeof this.scene.add?.rectangle !== 'function') return;
        // A square twice the long side, on the viewport's center: it still
        // covers the view whichever way the camera has turned.
        const side = Math.max(camera.width, camera.height) * 2;
        this.overlay = this.scene.add
            .rectangle(camera.width / 2, camera.height / 2, side, side, INVERTED_ARENA_WASH_COLOR)
            .setScrollFactor(0)
            .setDepth(OVERLAY_DEPTH);
    }

    private applyInversion(): void {
        if (this.colorMatrix) this.colorMatrix.colorMatrix.alpha = this.inversion;
        this.overlay?.setAlpha(this.inversion * OVERLAY_ALPHA_AT_FULL);
    }

    private unmountInversion(): void {
        const filters = this.filters;
        // A camera torn down first (scene shutdown order) has a null list
        const live = !!filters && Array.isArray((filters as { list?: unknown }).list);
        if (this.colorMatrix && live) filters.remove(this.colorMatrix);
        this.overlay?.destroy();
        this.colorMatrix = undefined;
        this.overlay = undefined;
    }

    private async hangProps(): Promise<void> {
        await Promise.all(this.row.props.map(async prop => {
            const art = PROP_ART[prop.art];
            const loaded = await loadStoryImage(this.scene, art.key, art.path, PROP_LOAD_TIMEOUT_MS);
            if (!loaded || this.destroyed || this.ending) return;
            const image = this.scene.add
                .image(tileToWorld(prop.tile.x), tileToWorld(prop.tile.y), art.key)
                .setOrigin(0.5, 0)
                .setScale(prop.scale)
                .setDepth(PROP_DEPTH);
            this.props.push({ image, swayPhase: prop.swayPhase });
        }));
        this.swing(this.host.reducedMotion());
    }
}

/** `from` moved toward `to` by at most `by`, landing exactly. */
function approach(from: number, to: number, by: number): number {
    if (from < to) return Math.min(to, from + by);
    if (from > to) return Math.max(to, from - by);
    return to;
}
