import Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { setViewTurn } from '../../../../shared/lib/pokemon-sprite/view-turn';
import { loadStoryImage, STORY_PROPS, storyPropTextureKey } from '../../../story/scenes/story-backdrops';
import { LANTERN_ART } from '../../../story/scenes/story-lantern-art';
import type { InvertedArenaPropArt, InvertedArenaRow } from '../../config/inverted-arena.config';
import type { RotationGridLook } from '../dungeon-player/dungeon-player';
import { floorRect, paintArena, paintProp, type ArenaTiles } from './arena-paint';

/**
 * Giratina's world over its fight (doc 70 §14 item 11): the inverted
 * graypatch. Three things, all on this client's screen and nowhere else:
 *
 * - **The place changes color, the fighters do not** (owner 2026-12-24; until
 *   then a camera filter turned everything negative, so the team's yellow
 *   circles were blue and a foe's black shadow white). The floor's tiles are
 *   painted again in the row's tones, violet floor in dark inverted walls
 *   with a line round it (`arena-paint.ts`), and laid over the real ones,
 *   under everything that stands there. It fades in as the fight opens.
 *   Where a picture cannot be painted, the floor stays as it was.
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
 *   click walk's target (`getWorldPoint`) already undoes the turn. The
 *   scene is told the turn (`setViewTurn`), and the bodies in it stay
 *   upright, with what hangs over their heads.
 * - **Props hang on nothing.** The door, the paper lanterns, the kite, the
 *   teapot (those three from the furniture pack's objects sheet) and the
 *   swing (`Swing_Rope.None`, painted for it), loaded through
 *   `loadStoryImage`, dimmed to the walls' dark, hung from tiles in it and
 *   swinging slowly from their top edge (held still under Reduce motion).
 *
 * Each frame the leader is told how many quarter turns the view shows
 * (`InvertedArenaHost.turnInput`, `DungeonPlayer.setViewQuarterTurns`), so
 * "up" walks up the screen, switching at the halfway point of a turn, and
 * how its Face grid is drawn here (`gridLook`).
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
    /** The floor's drawn tiles now, or null between a rebuild's teardown and its redraw. */
    tiles(): ArenaTiles | null;
    /** How the leader's Face grid is drawn, every frame; null once the arena is gone. */
    gridLook(look: RotationGridLook | null): void;
}

/** What the diagnostics and the specs read: primitives only. */
export interface InvertedArenaSnapshot {
    active: boolean;
    /** Is the arena's own floor painted over the tiles? */
    painted: boolean;
    /** 0 (the plain floor) to 1 (the arena's own colors). */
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

const QUARTER = Math.PI / 2;
/** Above every floor tile (0 and 1), under every body. */
const PROP_DEPTH = 2;
const PROP_LOAD_TIMEOUT_MS = 6000;

/** The texture and CDN path each prop's art is loaded under. */
const PROP_ART: Readonly<Record<InvertedArenaPropArt, { key: string; path: string }>> = {
    door: { key: storyPropTextureKey('doorDusk'), path: `objects/${STORY_PROPS.doorDusk}.png` },
    lantern: { key: LANTERN_ART.texture, path: LANTERN_ART.path },
    kite: { key: 'inverted-arena-kite', path: 'objects/Toys_Kite.None.png' },
    teapot: { key: 'inverted-arena-teapot', path: 'objects/Extra_Teapot.None.png' },
    swing: { key: 'inverted-arena-swing', path: 'objects/Swing_Rope.None.png' },
};

/**
 * The quarter turns a boss at `share` of its HP has earned: one per
 * threshold it is at or below. A share of 0 (or less) is a fallen boss: 0.
 */
export function quarterTurnsForShare(row: Pick<InvertedArenaRow, 'quarterTurnAt'>, share: number): number {
    if (!(share > 0)) return 0;
    return row.quarterTurnAt.filter(at => share <= at).length;
}

interface HungProp {
    image: Phaser.GameObjects.Image;
    swayPhase: number;
}

export class InvertedArena {
    /** Resolves once every prop has loaded (or failed to): for the specs and the diagnostics. */
    readonly propsHung: Promise<void>;

    /** The tiles last painted over, and the picture laid on them (null: it could not be painted). */
    private tiles: ArenaTiles | null = null;
    private picture: Phaser.GameObjects.Image | null = null;
    private grid: RotationGridLook | null = null;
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
        this.paintFloor();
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
            painted: !!this.picture,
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
        this.host.gridLook(null);
        this.picture?.destroy();
        this.picture = null;
        this.tiles = null;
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
        this.paintFloor();
        const reduced = this.host.reducedMotion();

        const towardInversion = this.ending ? 0 : 1;
        this.inversion = approach(this.inversion, towardInversion, dt / Math.max(1, tuning.invertMs));
        this.applyInversion();

        const targetAngle = this.targetTurns() * QUARTER;
        this.angle = reduced ? targetAngle : approach(this.angle, targetAngle, (dt / Math.max(1, tuning.quarterTurnMs)) * QUARTER);
        this.setCameraRotation(this.angle);
        this.host.turnInput(this.inputTurns());
        this.host.gridLook(this.grid);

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
        setViewTurn(this.scene, radians);
    }

    private swing(reduced: boolean): void {
        const { swayPeriodMs, swayDegrees } = BALANCE.invertedArena;
        for (const prop of this.props) {
            const turn = this.elapsedMs / Math.max(1, swayPeriodMs) + prop.swayPhase;
            prop.image.setAngle(reduced ? 0 : swayDegrees * Math.sin(turn * Math.PI * 2));
        }
    }

    /** Paint the floor drawn now, once for each time it is drawn (a rebuild draws a new one). */
    private paintFloor(): void {
        const tiles = this.host.tiles();
        if (!tiles || tiles === this.tiles) return;
        this.tiles = tiles;
        this.picture?.destroy();
        this.picture = paintArena(this.scene, tiles, this.row);
        const rect = floorRect(tiles.drawnCells());
        this.grid = rect && { ...this.row.grid, tiles: rect };
    }

    private applyInversion(): void {
        this.picture?.setAlpha(this.inversion);
        for (const { image } of this.props) image.setAlpha(this.inversion);
    }

    private async hangProps(): Promise<void> {
        await Promise.all(this.row.props.map(async prop => {
            const art = PROP_ART[prop.art];
            const loaded = await loadStoryImage(this.scene, art.key, art.path, PROP_LOAD_TIMEOUT_MS);
            if (!loaded || this.destroyed || this.ending) return;
            const image = this.scene.add
                .image(tileToWorld(prop.tile.x), tileToWorld(prop.tile.y), paintProp(this.scene, art.key, this.row.hanging))
                .setOrigin(0.5, 0)
                .setScale(prop.scale)
                .setDepth(PROP_DEPTH)
                .setAlpha(this.inversion);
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
