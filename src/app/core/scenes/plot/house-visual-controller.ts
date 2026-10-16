import Phaser from 'phaser';

import { BALANCE } from '../../../shared/config/balance.config';
import type { HouseDoorPose } from '../../../shared/config/house-registry';
import { houseDoorRow, houseDoorRowAt, houseFrameAt, houseFrameName } from '../../../shared/lib/home/house-visual';
import type { HouseDoorMotion, ResolvedHouseVisual } from '../../../shared/lib/home/house-visual';

/**
 * The authored house's door and night flicker for ONE staging of a plot
 * scene (`house-visual.ts` holds the maths; this holds the clock and the
 * sprites).
 *
 * Both 2D mounts of the house go through it: the structure standing on the
 * camp (`PlotScene.createStructure`) and the yard pane's facade in the room
 * scene (`interior-set.ts`). Each `attach`es its sprite with the visual it
 * resolved, and from then on the controller picks the frame — door row and
 * flicker column — on the scene's `update`, before the lighting's
 * `postupdate` maps the frame on screen to its night twin. A sprite with no
 * authored sheets is never attached, so a held painting is left alone.
 *
 * `play` swings the door and resolves when the swing is over. It never
 * rejects: the door is cosmetic, so a door that cannot play (no visible
 * mount, a missing frame) is `skipped` at once and navigation carries on.
 * Every pending swing SETTLES — `cancelled` — when the swing is replaced,
 * the door is re-staged, or the controller is disposed. Once it `listen`s,
 * the scene's `shutdown` and `destroy` dispose it, so a stopped, restarted
 * or replaced scene can never strand an await on a door that will not tick
 * again; the scene's own teardown disposes it as well.
 *
 * Local rendering state only. Nothing here is saved, sent or drawn from
 * gameplay RNG, and the controller never adds or removes a texture: the
 * sheets are the loader's, shared by every scene that holds them.
 */

/** How a door swing ended. */
export type HouseDoorPlayback =
    /** The door stepped through every pose to the one asked for. */
    | 'played'
    /** Reduced motion: the door is at the pose asked for, without the swing. */
    | 'snapped'
    /** Nothing to play on — no visible authored house, or a door frame missing. */
    | 'skipped'
    /** Replaced, re-staged or disposed before it finished. */
    | 'cancelled';

/** The scene's clock and preferences, read as they are now — never at construction. */
export interface HouseVisualHost {
    /** The scene's clock, in ms (`scene.time.now`). */
    now(): number;
    /** The app's reduced-motion preference. */
    reducedMotion(): boolean;
}

/** The scene's own event emitter: `update`, `shutdown`, `destroy`. */
export type HouseVisualEvents = Pick<Phaser.Events.EventEmitter, 'on' | 'once' | 'off'>;

/** What a mount needs of its sprite. */
export type HouseVisualSprite = Pick<
    Phaser.GameObjects.Sprite, 'frame' | 'texture' | 'visible' | 'setFrame' | 'once' | 'off'
> & { readonly active?: boolean };

/** The two halves of `attach`: the two mounts both implement this. */
export interface HouseVisualMounts {
    /** Drive `sprite`'s frame from now on; the returned function lets it go. */
    attach(sprite: HouseVisualSprite, visual: ResolvedHouseVisual): () => void;
}

interface Mount {
    readonly sprite: HouseVisualSprite;
    readonly visual: ResolvedHouseVisual;
    readonly release: () => void;
}

export class HouseVisualController implements HouseVisualMounts {
    private readonly mounts = new Set<Mount>();
    /** Every staging starts closed: only a return from the room stages it open. */
    private door: HouseDoorMotion = { from: 'closed', to: 'closed', startedAt: 0 };
    private pending?: (result: HouseDoorPlayback) => void;
    private disposed = false;
    private events?: HouseVisualEvents;
    private readonly tick = (): void => this.update();
    private readonly end = (): void => this.dispose();

    constructor(
        private readonly host: HouseVisualHost,
        private readonly durationMs: number = BALANCE.houseVisual.doorTransitionMs,
    ) {}

    /**
     * Tick on the scene's `update` from now on, and let the staging go with
     * its `shutdown` or `destroy`. Once; a disposed controller never listens.
     */
    listen(events: HouseVisualEvents): void {
        if (this.disposed || this.events) return;
        this.events = events;
        events.on('update', this.tick);
        events.once('shutdown', this.end);
        events.once('destroy', this.end);
    }

    /** True once the scene has let this staging go; every call is then inert. */
    get isDisposed(): boolean {
        return this.disposed;
    }

    /** How many sprites it is driving right now. */
    get mounted(): number {
        return this.mounts.size;
    }

    /** The pose on screen now (mid-swing: the one being shown). */
    pose(): HouseDoorPose {
        return this.poseAt(this.host.now());
    }

    attach(sprite: HouseVisualSprite, visual: ResolvedHouseVisual): () => void {
        if (this.disposed) return () => {};
        const gone = (): void => release();
        const mount: Mount = {
            sprite, visual,
            release: () => sprite.off(Phaser.GameObjects.Events.DESTROY, gone),
        };
        const release = (): void => {
            if (!this.mounts.delete(mount)) return;
            mount.release();
        };
        sprite.once(Phaser.GameObjects.Events.DESTROY, gone);
        this.mounts.add(mount);
        this.draw(mount, this.host.now(), this.host.reducedMotion());
        return release;
    }

    /** Put the door at `pose` at once, with no swing — a pending swing is cancelled. */
    stage(pose: HouseDoorPose): void {
        if (this.disposed) return;
        this.settle('cancelled');
        this.door = { from: pose, to: pose, startedAt: this.host.now() };
        this.drawAll();
    }

    /**
     * Swing the door from the pose on screen to `to`, on the visible authored
     * mounts. Resolves when it is there (`played`), at once under reduced
     * motion (`snapped`) or with nothing to play on (`skipped`), and with
     * `cancelled` if anything replaces it first.
     */
    play(to: HouseDoorPose): Promise<HouseDoorPlayback> {
        if (this.disposed) return Promise.resolve('cancelled');
        this.settle('cancelled');
        const now = this.host.now();
        const from = this.poseAt(now);
        const visible = [...this.mounts].filter(mount => this.live(mount) && mount.sprite.visible);
        if (!visible.length || !visible.every(mount => this.hasPath(mount, from, to))) {
            this.door = { from: to, to, startedAt: now };
            this.drawAll();
            return Promise.resolve('skipped');
        }
        if (from === to || this.host.reducedMotion() || !(this.durationMs > 0)) {
            this.door = { from: to, to, startedAt: now };
            this.drawAll();
            return Promise.resolve(from === to ? 'played' : 'snapped');
        }
        this.door = { from, to, startedAt: now };
        this.drawAll();
        return new Promise(resolve => { this.pending = resolve; });
    }

    /** Let the staging go: settle a pending swing, release every mount, stop ticking. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.settle('cancelled');
        for (const mount of this.mounts) mount.release();
        this.mounts.clear();
        this.events?.off('update', this.tick);
        this.events?.off('shutdown', this.end);
        this.events?.off('destroy', this.end);
        this.events = undefined;
    }

    /** One scene tick: every mount's frame, then whether the swing is over. */
    private update(): void {
        if (this.disposed) return;
        const now = this.host.now();
        const reducedMotion = this.host.reducedMotion();
        for (const mount of this.mounts) this.draw(mount, now, reducedMotion);
        if (this.pending && (reducedMotion || now - this.door.startedAt >= this.durationMs)) this.settle('played');
    }

    private drawAll(): void {
        const now = this.host.now(), reducedMotion = this.host.reducedMotion();
        for (const mount of this.mounts) this.draw(mount, now, reducedMotion);
    }

    /** A frame the sprite's own texture does not carry is never set. */
    private draw(mount: Mount, now: number, reducedMotion: boolean): void {
        if (!this.live(mount)) return;
        const name = houseFrameAt(mount.visual, this.door, now, reducedMotion);
        if (mount.sprite.frame?.name !== name && mount.sprite.texture.has(name)) mount.sprite.setFrame(name);
    }

    private live(mount: Mount): boolean {
        return mount.sprite.active !== false;
    }

    /** Every cell of every row the swing passes through is on the sprite's sheet. */
    private hasPath(mount: Mount, from: HouseDoorPose, to: HouseDoorPose): boolean {
        const { visual, sprite } = mount;
        if (!visual.doorRows.includes(from) || !visual.doorRows.includes(to)) return false;
        const a = houseDoorRow(visual, from), b = houseDoorRow(visual, to);
        for (let row = Math.min(a, b); row <= Math.max(a, b); row++) {
            for (let col = 0; col < visual.flickerColumns; col++) {
                if (!sprite.texture.has(houseFrameName(visual, row, col))) return false;
            }
        }
        return true;
    }

    private poseAt(now: number): HouseDoorPose {
        const visual = [...this.mounts][0]?.visual;
        // With no mount a swing is never started (`skipped`), so the door is at its target.
        if (!visual) return this.door.to;
        return visual.doorRows[houseDoorRowAt(visual, this.door, now, this.host.reducedMotion(), this.durationMs)]
            ?? this.door.to;
    }

    private settle(result: HouseDoorPlayback): void {
        const pending = this.pending;
        this.pending = undefined;
        pending?.(result);
    }
}
