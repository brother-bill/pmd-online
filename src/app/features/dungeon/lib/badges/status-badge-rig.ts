import type Phaser from 'phaser';
import { BALANCE } from '../../../../shared/config/balance.config';
import { overheadStackFor } from '../../../multiplayer/lib/chat/overhead-stack';
import { prefersReducedMotion } from '../../../../shared/lib/motion/reduced-motion';
import { stillFrameName } from '../sheets/animated-prop';
import type { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import type { EntityStatus } from '../turn-system/entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { STATUS_META } from '../turn-system/status-engine';
import { standingAt, turnTo } from '../../../../shared/lib/pokemon-sprite/view-turn';
import { badgeSheets } from './badge-sheets';
import {
    AGGRO_MARKER_ICONS,
    BADGE_CATEGORY,
    persistentStatArrows,
    statArrowIcon,
    type AggroMarker,
    type PersistentStatArrow,
    type StatStageReading,
} from './status-badge-icons';

/**
 * Everything that floats above one entity's head (design doc 30 §3.1, A2).
 *
 * Replaces the two identical blocks that drew `STATUS_META.glyph` as a
 * Phaser `Text` — one in `player-entity-adapter.ts`, one in
 * `enemy-entity.ts`, both with their own copy of the 18px offset and their
 * own `update` listener. The row shares the overhead stack with dungeon
 * speech bubbles, and draws the real `icon/` art:
 *
 *  - a **row of status badges**, animated, ordered, centred on the head and
 *    glued to it every `postupdate` so they ride the movement tweens;
 *  - the **application flash** — the badge's own sheet, once, at full size
 *    at the head before it settles into the row. Doc 07 §4 asks for sleep's
 *    "Z bubbles" to be *seen* arriving, and `Sleep.None` is that art;
 *  - **stat-stage arrows** that rise and fade — the announcement that a stage
 *    just moved;
 *  - the **persistent stat-stage arrows** that live in the row for as long as
 *    a stat is away from neutral (see `setStatStages`);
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
    'x' | 'y' | 'alpha' | 'depth' | 'scene' | 'visible' |
    'height' | 'displayOriginY' | 'scaleY' | 'texture'
> & {
    /** Not 0 while the body stands upright under a turned view (`view-turn.ts`). */
    readonly rotation?: number;
};

export interface StatusBadgeRigOptions {
    /** Presence-fed ghosts announce applications from ordered events. */
    arrivalFlash?: boolean;
    /** Defaults to the scene's published loader (`provideBadgeSheets`). */
    sheets?: SheetLoaderService | null;
    /** Defaults to the app's reduced-motion opt-out. */
    reducedMotion?: boolean;
    /** One-shot height above the sprite centre; rows use the overhead stack. */
    offsetY?: number;
    /**
     * The entity's live `stats`, sampled every `postupdate` to keep the
     * persistent stat-stage arrows honest. Omitted (specs, the gallery) means
     * no sampling and `setStatStages` is the only way in.
     */
    stats?: () => StatStageReading | null;
}

/**
 * One slot in the row: a status, or one of the two stat-stage arrows.
 *
 * `stage-down` / `stage-up` cannot collide with a `StatusType` — the status
 * table's keys are bare condition names — and keeping both kinds in ONE list
 * is what makes them share the centring, the `postupdate` glue, the fade and
 * the teardown instead of growing a second almost-identical row.
 */
type BadgeId = StatusType | 'stage-down' | 'stage-up';

/** What the row should be showing: resolved before anything is mounted. */
interface Slot {
    id: BadgeId;
    /** The `icon/` sheet. For an arrow this changes when the colour does. */
    key: string;
    /** Whether arriving plays the full-size one-shot first. */
    flash: boolean;
}

interface Badge extends Omit<Slot, 'flash'> {
    sprite: Phaser.GameObjects.Sprite;
    /** Scale that puts this sheet's native frame on the tile grid. */
    scale: number;
    /** True while the application flash plays — full size, at the head. */
    flashing: boolean;
}

/** Statuses render in this order, whatever order they arrived in. */
const ROW_ORDER = Object.keys(STATUS_META) as StatusType[];

/** The arrows sit to the right of the statuses, down before up. */
const STAGE_ORDER: BadgeId[] = ['stage-down', 'stage-up'];

function rowRank(id: BadgeId): number {
    const status = ROW_ORDER.indexOf(id as StatusType);
    return status >= 0 ? status : ROW_ORDER.length + STAGE_ORDER.indexOf(id);
}

function isStatusId(id: BadgeId): id is StatusType {
    return ROW_ORDER.includes(id as StatusType);
}

export class StatusBadgeRig {
    private readonly arrivalFlash: boolean;
    private readonly sheets: SheetLoaderService | null;
    private readonly reducedMotion: boolean;
    private readonly offsetY: number;

    /** The row, already in `rowRank` order. */
    private readonly badges: Badge[] = [];
    /** Slots whose sheet is in flight (`id|key`) — never mount one twice. */
    private readonly loading = new Set<string>();
    /** What the row should be; a load that lands late checks it. */
    private wanted: Slot[] = [];
    /** Every status present, uncapped — the row is sliced out of this. */
    private statuses: StatusType[] = [];
    /** The persistent arrows the last stage reading resolved to. */
    private arrows: PersistentStatArrow[] = [];
    /** One-shots that track the head (the marker) vs ones that don't (arrows). */
    private readonly glued = new Set<Phaser.GameObjects.Sprite>();
    private readonly loose = new Set<Phaser.GameObjects.Sprite>();
    private marker: { kind: AggroMarker; sprite: Phaser.GameObjects.Sprite } | null = null;
    private destroyed = false;
    /** See `setVisible` — the row rides its anchor's visibility, not only its alpha. */
    private visible = true;

    /** The entity's live stats, or null when nobody handed us one. */
    private readonly readStats: (() => StatStageReading | null) | null;

    private readonly onPostUpdate = () => {
        if (this.readStats) this.setStatStages(this.readStats());
        this.layout();
    };

    constructor(
        private readonly scene: Phaser.Scene,
        readonly anchor: BadgeAnchor,
        options: StatusBadgeRigOptions = {},
    ) {
        this.arrivalFlash = options.arrivalFlash ?? true;
        this.sheets = options.sheets ?? badgeSheets(scene);
        this.reducedMotion = options.reducedMotion ?? prefersReducedMotion();
        this.offsetY = options.offsetY ?? BALANCE.statusBadgeOffsetY;
        this.readStats = options.stats ?? null;
        // postupdate, not update: movement is tweened, and a tween is stepped
        // during update — reading the anchor before that lands the row one
        // frame behind the sprite it belongs to.
        this.scene.events.on(POST_UPDATE, this.onPostUpdate);
    }

    /** The statuses currently drawn, in row order (for specs and the gallery). */
    get row(): StatusType[] {
        return this.badges.map(badge => badge.id).filter(isStatusId);
    }

    /** The persistent stat-stage arrows currently drawn, by sheet key. */
    get statStageRow(): string[] {
        return this.badges.filter(badge => !isStatusId(badge.id)).map(badge => badge.key);
    }

    /**
     * Hide or show the whole row without tearing it down.
     *
     * The row mirrors the anchor's alpha and visibility. A party ghost is
     * also hidden explicitly while a boss intro stages a
     * stand-in for the same teammate, and a row still floating over the spot
     * they are standing in would be the one thing on screen insisting they
     * are there. Statuses are kept (they are still true), so coming back is
     * one flag rather than a rebuild with a second arrival flash.
     */
    setVisible(visible: boolean): void {
        if (this.destroyed || this.visible === visible) return;
        this.visible = visible;
        this.layout();
    }

    /**
     * Reconcile the row against the entity's statuses. Called on every apply,
     * expiry, cure and floor change — `updateStatusIndicator`'s whole job.
     *
     * The full list is kept, not the capped one: how many slots the statuses
     * get depends on how many arrows are riding along, and that answer changes
     * without anyone calling this.
     */
    setStatuses(statuses: readonly EntityStatus[]): void {
        if (this.destroyed) return;
        this.statuses = ROW_ORDER.filter(type => statuses.some(s => s.type === type));
        this.reconcile();
    }

    /**
     * Reconcile the PERSISTENT stat-stage arrows against the entity's live
     * stages — a badge that stays for as long as the stat is away from
     * neutral, and leaves the moment it comes home.
     *
     * **This is polled, not pushed, and deliberately so.** A stage is written
     * in a dozen places — the resolver's own stat moves, a replicated peer
     * delta, the Wonder Tile's reset, the stairs, an IQ transient being handed
     * back, a mega's stat rebuild — and none of them is a choke point. Telling
     * each of those to announce itself would make "the badge is stuck on"
     * a bug waiting for the thirteenth writer; reading the numbers instead
     * cannot go stale, whoever moved them. The cost is a handful of
     * comparisons on a frame the rig was already handling (the row's glue runs
     * on the same event), and nothing is touched unless the answer changed.
     *
     * It is public because the reading is an argument: a spec — or anything
     * without a live entity — drives it directly.
     */
    setStatStages(reading: StatStageReading | null): void {
        if (this.destroyed) return;
        const next = persistentStatArrows(reading);
        const same =
            next.length === this.arrows.length &&
            next.every((arrow, at) => arrow.icon === this.arrows[at].icon);
        if (same) return;
        this.arrows = next;
        this.reconcile();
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

    /** Event-driven application puff, independent of the presence-fed row. */
    showStatusApplied(type: string): void {
        if (!ROW_ORDER.includes(type as StatusType)) return;
        void this.popArrow(STATUS_META[type as StatusType].icon, 0, 1);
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
        overheadStackFor(this.anchor).remove(this);
        this.scene.events.off(POST_UPDATE, this.onPostUpdate);
        for (const badge of this.badges.splice(0)) this.dispose(badge.sprite);
        for (const sprite of [...this.glued, ...this.loose]) this.dispose(sprite);
        this.glued.clear();
        this.loose.clear();
        this.marker = null;
    }

    // ─── the row ───

    /**
     * Work out what the row should hold and move it there.
     *
     * The arrows take their slots FIRST. There are at most two of them, the
     * cap is four, and a debuff nobody can see is the whole reason they
     * exist — so a sixth status is what gets left out, not the "you are still
     * at -2 Defence". Nothing is hidden by that: the HUD chips list every
     * status the leader has and the log named each one as it landed.
     */
    private reconcile(): void {
        const room = Math.max(0, BALANCE.statusBadgeMaxInRow - this.arrows.length);
        const next: Slot[] = [
            ...this.statuses
                .slice(0, room)
                .map(type => ({ id: type, key: STATUS_META[type].icon, flash: this.arrivalFlash })),
            // No arrival beat: `showStatStageChange` already popped the rising
            // arrow that says "this just changed", and playing a second
            // announcement over it would only say it twice.
            ...this.arrows.map(arrow => ({
                id: `stage-${arrow.direction}` as BadgeId,
                key: arrow.icon,
                flash: false,
            })),
        ];
        this.wanted = next;

        for (const badge of [...this.badges]) {
            // Key as well as id: an arrow whose colour moved to another stat
            // is a different sheet in the same slot.
            if (!next.some(slot => slot.id === badge.id && slot.key === badge.key)) {
                this.fadeOut(badge);
            }
        }
        for (const slot of next) {
            if (this.badges.some(badge => badge.id === slot.id)) continue;
            const token = `${slot.id}|${slot.key}`;
            if (this.loading.has(token)) continue;
            this.loading.add(token);
            void this.mount(slot);
        }
        this.layout();
    }

    // ─── mounting ───

    private async mount(slot: Slot): Promise<void> {
        const { id, key } = slot;
        const sheets = await this.ensure(key);
        this.loading.delete(`${id}|${key}`);
        // Cured, healed back to neutral, recoloured, or the whole rig torn
        // down, while the atlas was in flight.
        if (!sheets || this.destroyed) return;
        if (!this.wanted.some(want => want.id === id && want.key === key)) return;
        if (this.badges.some(badge => badge.id === id)) return;

        const sprite = this.spawn(sheets, key);
        const badge: Badge = { id, key, sprite, scale: this.scaleFor(key), flashing: false };
        this.badges.push(badge);
        this.badges.sort((a, b) => rowRank(a.id) - rowRank(b.id));

        const idle = this.anim(key, BALANCE.statusBadgeFps, -1);
        const flash = slot.flash ? this.anim(key, BALANCE.statusBadgeFlashFps, 0) : null;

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
        const turn = this.turn;
        const from = standingAt(head, turn, this.slotOffset(index, count), 0);
        sprite.setPosition(from.x, from.y);
        turnTo(sprite, turn);
        const to = standingAt(from, turn, 0, this.reducedMotion ? 0 : -BALANCE.statStageArrowRisePx);

        const anim = this.anim(key, BALANCE.statusBadgeFlashFps, 0);
        if (anim && !this.reducedMotion) sprite.play(anim);

        this.scene.tweens.add({
            targets: sprite,
            ...(turn ? { x: to.x } : {}),
            y: to.y,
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
        const visible = this.visible && this.anchor.visible;
        const rowVisible = visible && this.anchor.alpha > 0 && count > 0;
        const stack = overheadStackFor(this.anchor);
        const height = Math.max(0, ...this.badges.map(badge => badge.sprite.displayHeight));
        stack.show(this, height, rowVisible);
        const row = rowVisible ? stack.position(this) : head;
        this.badges.forEach((badge, index) => {
            const at = standingAt(row, this.turn, badge.flashing ? 0 : this.slotOffset(index, count), 0);
            badge.sprite.setPosition(Math.round(at.x), Math.round(at.y));
            turnTo(badge.sprite, this.turn);
            badge.sprite.setAlpha(this.anchor.alpha);
            badge.sprite.setVisible(visible);
        });
        for (const sprite of this.glued) {
            sprite.setPosition(head.x, head.y);
            turnTo(sprite, this.turn);
            sprite.setVisible(this.visible);
        }
    }

    private head(): { x: number; y: number } {
        const { x, y } = standingAt(this.anchor, this.turn, 0, -this.offsetY);
        return { x: Math.round(x), y: Math.round(y) };
    }

    /** The turn that stands the row upright: the body's own (`view-turn.ts`), 0 on a straight view. */
    private get turn(): number {
        return this.anchor.rotation ?? 0;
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
