import type Phaser from 'phaser';
import { BALANCE } from '../../../config/balance.config';
import { prefersReducedMotion } from '../../motion/reduced-motion';
import { stillFrameName } from '../sheets/animated-prop';
import type { SheetLoaderService } from '../sheets/sheet-loader.service';
import type { EntityStatus, StatusType } from '../turn-system/entity-types';
import { STATUS_META } from '../turn-system/status-engine';
import { badgeSheets } from './badge-sheets';
import { AGGRO_MARKER_ICONS, BADGE_CATEGORY, statArrowIcon, type AggroMarker } from './status-badge-icons';

/**
 * Everything that floats above one entity's head (design doc 30 §3.1, A2).
 *
 * Replaces the two identical blocks that drew `STATUS_META.glyph` as a
 * Phaser `Text` — one in `player-entity-adapter.ts`, one in
 * `enemy-entity.ts`, both with their own copy of the 18px offset and their
 * own `update` listener. They are gone; this is the only thing that draws
 * above a sprite now, and it draws the real `icon/` art:
 *
 *  - a **row of status badges**, animated, ordered, centred on the head and
 *    glued to it every `postupdate` so they ride the movement tweens;
 *  - the **application flash** — the badge's own sheet, once, at full size
 *    at the head before it settles into the row. Doc 07 §4 asks for sleep's
 *    "Z bubbles" to be *seen* arriving, and `Sleep.None` is that art;
 *  - **stat-stage arrows** that rise and fade;
 *  - the **aggro markers** an enemy shows when it notices you, loses you, or
 *    is about to stagger somewhere confused.
 *
 * ## Rules it keeps
 *
 * **Nothing throws and nothing rejects.** Every entry point is called from
 * the turn loop (a status landing, a stage dropping, an enemy deciding), and
 * a CDN miss on a cosmetic layer must degrade to "no badge", never to an
 * error on the path that owns the game's turn. A sheet that 404s is skipped
 * exactly like a missing beam or a missing prop.
 *
 * **Row order is not arrival order.** Badges sort by `STATUS_META`'s own
 * declaration order, so two clients watching the same afflicted Pokémon draw
 * the same row — arrival order is per-client (an item cure here, a peer's
 * replayed move there) and would not have matched.
 *
 * **Pixel-art hygiene comes from the game config, not from here.** The game
 * runs `pixelArt: true` (`phaser-game.component.ts`), which forces NEAREST
 * on every texture Phaser loads, so a badge inherits it; the one surface
 * that departs from that is canvas text, which says so in its own file.
 * What this file owes the grid is INTEGER positions, which `layout()` does.
 *
 * **Reduced motion keeps the badge and drops the animation** (doc 30 A6 set
 * the precedent for props): the row still shows every status, the sheets
 * simply hold frame 0, and there is no application flash to settle. Fades
 * stay — an opacity ramp is not vestibular motion, and losing it would make
 * an expiry pop.
 */

/**
 * Phaser's own event names, written out.
 *
 * `Phaser.Scenes.Events.POST_UPDATE` would be the pretty way to say this,
 * but naming the namespace is a VALUE import of the package — and this file
 * is reached from every entity class, so the first spec that builds a
 * `PlayerEntityAdapter` without `vi.mock('phaser')` would boot the real
 * bundle under jsdom and die on its canvas probe (the failure `phaser.mock.ts`
 * exists to document). `menu-action-buffer.spec.ts` is that spec; it went red
 * the moment this file said `import Phaser from 'phaser'`. Both names are
 * public API, both are asserted in this rig's spec, and a rename in Phaser
 * fails those assertions rather than silently unhooking the glue.
 */
const POST_UPDATE = 'postupdate';
const ANIMATION_COMPLETE = 'animationcomplete';

/** The slice of a Phaser sprite a rig needs from whatever it is glued to. */
export type BadgeAnchor = Pick<
    Phaser.GameObjects.Sprite,
    'x' | 'y' | 'alpha' | 'depth' | 'scene'
>;

export interface StatusBadgeRigOptions {
    /** Defaults to the scene's published loader (`provideBadgeSheets`). */
    sheets?: SheetLoaderService | null;
    /** Defaults to the app's reduced-motion opt-out. */
    reducedMotion?: boolean;
    /** Height above the sprite centre; defaults to the BALANCE knob. */
    offsetY?: number;
}

interface Badge {
    type: StatusType;
    sprite: Phaser.GameObjects.Sprite;
    /** Scale that puts this sheet's native frame on the tile grid. */
    scale: number;
    /** True while the application flash plays — full size, at the head. */
    flashing: boolean;
}

/** Statuses render in this order, whatever order they arrived in. */
const ROW_ORDER = Object.keys(STATUS_META) as StatusType[];

export class StatusBadgeRig {
    private readonly sheets: SheetLoaderService | null;
    private readonly reducedMotion: boolean;
    private readonly offsetY: number;

    /** The row, already in `ROW_ORDER`. */
    private readonly badges: Badge[] = [];
    /** Statuses whose sheet is in flight — never mount one twice. */
    private readonly loading = new Set<StatusType>();
    /** What `setStatuses` last asked for; a load that lands late checks it. */
    private wanted: StatusType[] = [];
    /** One-shots that track the head (the marker) vs ones that don't (arrows). */
    private readonly glued = new Set<Phaser.GameObjects.Sprite>();
    private readonly loose = new Set<Phaser.GameObjects.Sprite>();
    private marker: { kind: AggroMarker; sprite: Phaser.GameObjects.Sprite } | null = null;
    private destroyed = false;

    private readonly onPostUpdate = () => this.layout();

    constructor(
        private readonly scene: Phaser.Scene,
        readonly anchor: BadgeAnchor,
        options: StatusBadgeRigOptions = {},
    ) {
        this.sheets = options.sheets ?? badgeSheets(scene);
        this.reducedMotion = options.reducedMotion ?? prefersReducedMotion();
        this.offsetY = options.offsetY ?? BALANCE.statusBadgeOffsetY;
        // postupdate, not update: movement is tweened, and a tween is stepped
        // during update — reading the anchor before that lands the row one
        // frame behind the sprite it belongs to.
        this.scene.events.on(POST_UPDATE, this.onPostUpdate);
    }

    /** The statuses currently drawn, in row order (for specs and the gallery). */
    get row(): StatusType[] {
        return this.badges.map(badge => badge.type);
    }

    /**
     * Reconcile the row against the entity's statuses. Called on every apply,
     * expiry, cure and floor change — `updateStatusIndicator`'s whole job.
     */
    setStatuses(statuses: readonly EntityStatus[]): void {
        if (this.destroyed) return;
        const next = ROW_ORDER.filter(type => statuses.some(s => s.type === type)).slice(
            0,
            BALANCE.statusBadgeMaxInRow,
        );
        this.wanted = next;

        for (const badge of [...this.badges]) {
            if (!next.includes(badge.type)) this.fadeOut(badge);
        }
        for (const type of next) {
            if (this.badges.some(badge => badge.type === type)) continue;
            if (this.loading.has(type)) continue;
            this.loading.add(type);
            void this.mount(type);
        }
        this.layout();
    }

    /**
     * One rising arrow per changed stat stage, stacked when a move moves
     * several at once. `changes` is the resolver's own applied-deltas record,
     * so a stage that clamped at 0 or 20 (and therefore did not move) never
     * gets an arrow.
     */
    showStatStageChange(changes: Record<string, number>): void {
        if (this.destroyed) return;
        const arrows = Object.entries(changes)
            .map(([stat, delta]) => statArrowIcon(stat, delta))
            .filter((key): key is string => key !== null);
        arrows.forEach((key, index) => void this.popArrow(key, index, arrows.length));
    }

    /**
     * Show an aggro marker. Repeating the marker it is already showing is
     * ignored — an enemy that keeps seeing you must not re-pop "!" every turn.
     */
    showMarker(kind: AggroMarker): void {
        if (this.destroyed || this.marker?.kind === kind) return;
        void this.mountMarker(kind);
    }

    destroy(): void {
        this.destroyed = true;
        this.scene.events.off(POST_UPDATE, this.onPostUpdate);
        for (const badge of this.badges.splice(0)) this.dispose(badge.sprite);
        for (const sprite of [...this.glued, ...this.loose]) this.dispose(sprite);
        this.glued.clear();
        this.loose.clear();
        this.marker = null;
    }

    // ─── mounting ───

    private async mount(type: StatusType): Promise<void> {
        const key = STATUS_META[type].icon;
        const sheets = await this.ensure(key);
        this.loading.delete(type);
        // Cured (or the whole rig torn down) while the atlas was in flight.
        if (!sheets || this.destroyed || !this.wanted.includes(type)) return;
        if (this.badges.some(badge => badge.type === type)) return;

        const sprite = this.spawn(sheets, key);
        const badge: Badge = { type, sprite, scale: this.scaleFor(key), flashing: false };
        this.badges.push(badge);
        this.badges.sort((a, b) => ROW_ORDER.indexOf(a.type) - ROW_ORDER.indexOf(b.type));

        const idle = this.anim(key, BALANCE.statusBadgeFps, -1);
        const flash = this.anim(key, BALANCE.statusBadgeFlashFps, 0);

        if (this.reducedMotion || !flash) {
            sprite.setScale(badge.scale);
            if (!this.reducedMotion && idle) sprite.play(idle);
        } else {
            // The arrival beat: the sheet at its own size, once, over the
            // head — then it shrinks into the row and loops quietly.
            badge.flashing = true;
            sprite.setScale(1);
            sprite.play(flash);
            sprite.once(ANIMATION_COMPLETE, () => {
                // A one-turn status (cringe) can be gone before its own
                // arrival finishes playing — settling a badge that is already
                // fading out would cancel the fade and restart the loop.
                if (this.destroyed || !this.badges.includes(badge)) return;
                badge.flashing = false;
                sprite.setScale(badge.scale);
                if (idle) sprite.play(idle);
                else sprite.setFrame(stillFrameName(key));
                this.layout();
            });
        }
        this.layout();
    }

    private async popArrow(key: string, index: number, count: number): Promise<void> {
        const sheets = await this.ensure(key);
        if (!sheets || this.destroyed) return;

        const sprite = this.spawn(sheets, key).setScale(this.scaleFor(key));
        // Arrows do NOT follow the head: they mark where the change landed,
        // and a target that steps away should leave its arrow behind.
        this.loose.add(sprite);
        const head = this.head();
        sprite.setPosition(head.x + this.slotOffset(index, count), head.y);

        const anim = this.anim(key, BALANCE.statusBadgeFlashFps, 0);
        if (anim && !this.reducedMotion) sprite.play(anim);

        this.scene.tweens.add({
            targets: sprite,
            y: head.y - (this.reducedMotion ? 0 : BALANCE.statStageArrowRisePx),
            alpha: 0,
            duration: BALANCE.statStageArrowMs,
            onComplete: () => {
                this.loose.delete(sprite);
                this.dispose(sprite);
            },
        });
    }

    private async mountMarker(kind: AggroMarker): Promise<void> {
        const key = AGGRO_MARKER_ICONS[kind];
        const sheets = await this.ensure(key);
        if (!sheets || this.destroyed) return;
        if (this.marker) {
            this.glued.delete(this.marker.sprite);
            this.dispose(this.marker.sprite);
        }

        const sprite = this.spawn(sheets, key).setScale(this.scaleFor(key));
        this.glued.add(sprite);
        this.marker = { kind, sprite };

        const anim = this.anim(key, BALANCE.statusBadgeFlashFps, 0);
        const clear = () => {
            if (this.marker?.sprite !== sprite) return;
            this.marker = null;
            this.glued.delete(sprite);
            this.dispose(sprite);
        };
        if (anim && !this.reducedMotion) {
            sprite.play(anim);
            sprite.once(ANIMATION_COMPLETE, clear);
        } else {
            // Still motion: the mark is there for one fade, then gone.
            this.scene.tweens.add({
                targets: sprite,
                alpha: 0,
                duration: BALANCE.statStageArrowMs,
                onComplete: clear,
            });
        }
        this.layout();
    }

    // ─── layout ───

    /**
     * Glue every live sprite to the head. Positions are rounded: these are
     * pixel-art frames on a 24px grid, and a half-pixel badge shimmers
     * against a sprite the camera is already rounding (`roundPixels`).
     */
    private layout(): void {
        if (this.destroyed) return;
        const head = this.head();
        const count = this.badges.length;
        this.badges.forEach((badge, index) => {
            const x = badge.flashing ? head.x : head.x + this.slotOffset(index, count);
            badge.sprite.setPosition(x, head.y);
            badge.sprite.setAlpha(this.anchor.alpha);
        });
        for (const sprite of this.glued) sprite.setPosition(head.x, head.y);
    }

    private head(): { x: number; y: number } {
        return { x: Math.round(this.anchor.x), y: Math.round(this.anchor.y - this.offsetY) };
    }

    /** Horizontal offset of slot `index` in a centred row of `count`. */
    private slotOffset(index: number, count: number): number {
        const step = BALANCE.statusBadgePx + BALANCE.statusBadgeGapPx;
        return Math.round((index - (count - 1) / 2) * step);
    }

    // ─── sheet plumbing ───

    /**
     * Load one icon sheet and register BOTH of its animations: the looping
     * idle and the one-shot. They are two registrations by `animKey`'s own
     * rules (rate and repeat are part of the key), and only the first call
     * touches the network. Resolves the loader on success and null on a miss,
     * so callers cannot reach the sprite path without one.
     */
    private async ensure(key: string): Promise<SheetLoaderService | null> {
        const sheets = this.sheets;
        if (!sheets) return null;
        const ok = await sheets.ensureLoaded(
            this.scene,
            BADGE_CATEGORY,
            key,
            BALANCE.statusBadgeFlashFps,
            0,
        );
        if (!ok) return null;
        await sheets.ensureLoaded(this.scene, BADGE_CATEGORY, key, BALANCE.statusBadgeFps, -1);
        return sheets;
    }

    private anim(key: string, fps: number, repeat: number): string | null {
        return (
            this.sheets?.resolveAnim(this.scene, BADGE_CATEGORY, key, 'down', fps, repeat) ?? null
        );
    }

    /** 16² draws native; 32² and 48² come down onto the tile grid. */
    private scaleFor(key: string): number {
        const native = Math.max(1, this.sheets?.get(BADGE_CATEGORY, key)?.frame_height ?? 0);
        return BALANCE.statusBadgePx / native;
    }

    private spawn(sheets: SheetLoaderService, key: string): Phaser.GameObjects.Sprite {
        const head = this.head();
        return this.scene.add
            .sprite(head.x, head.y, sheets.textureKey(BADGE_CATEGORY, key), stillFrameName(key))
            .setOrigin(0.5, 1)
            .setDepth(this.anchor.depth + 1);
    }

    private fadeOut(badge: Badge): void {
        const at = this.badges.indexOf(badge);
        if (at >= 0) this.badges.splice(at, 1);
        // Out of the row, so the survivors re-centre immediately while this
        // one fades where it stood. Its alpha belongs to the tween now, which
        // is why `layout()` only ever touches badges still in the row.
        badge.sprite.anims?.stop();
        this.loose.add(badge.sprite);
        this.scene.tweens.add({
            targets: badge.sprite,
            alpha: 0,
            duration: BALANCE.statusBadgeFadeMs,
            onComplete: () => {
                this.loose.delete(badge.sprite);
                this.dispose(badge.sprite);
            },
        });
    }

    private dispose(sprite: Phaser.GameObjects.Sprite): void {
        sprite.anims?.stop();
        sprite.destroy();
    }
}
