import type Phaser from 'phaser';
import { CUTSCENE_WALK_ANIMATIONS, LITTLE_DANCE_ANIMATIONS, SPRITE_STILL_ANIMATIONS } from '../../../../shared/config/sprite-animation-sets';
import { stageDirection, type CutsceneAnimationDecl, type CutsceneStage, type StageActor, type StagePoint } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { spriteVariantFor, type SpriteVariant } from '../../../../shared/lib/sprites/sprite-variant';
import type { StoryScript } from '../../../story/lib/story-script';
import type { Direction8 } from '../../../../shared/types/grid';
import { addCrispText } from '../../../../shared/lib/canvas-text/canvas-text';
import { bounded } from '../../../../core/scenes/base/camera-fade';
import { STORY_LIGHT_DEPTH, type BackdropPoint, type HeldBlack } from '../../../story/scenes/story-staging';
import { BACKDROP_LOAD_TIMEOUT_MS } from '../../../story/scenes/story-backdrops';
import { stageInPainting } from './act2-shore-cutscenes';

/**
 * A scene's speakers on its painting (owner R5, point 64: "it would be nice
 * to see the sprites in this cutscene of the pokemon. its odd just seeing
 * the dialogue boxes and a still image").
 *
 * The beats told over a painting (`overBackdrop`) stand their cast on it
 * through this: each role is spawned and pinned at its mark
 * (`stageInPainting`, the Clash's way), turns there (`face`, the idle of the
 * new way), walks between marks (`move`, the walk cycle while it crosses),
 * hops (`hop`), and pops an emotion glyph over its head (`emote`). The
 * square's `CutsceneDirector.emote` draws in the world under the painting,
 * so a glyph over a painted body is drawn here, on the painting's layer.
 *
 * Nothing is staged on plain black, a sprite that will not load in time is
 * left out, and every verb on a missing role is a no-op: the lines always
 * play. Under reduced motion nobody walks or hops: a move is a cut to the
 * mark, and a glyph shows at once.
 *
 * Each scene declares what its cast plays (`paintingAnimations`) and loads it
 * itself (`CutsceneStage.ensureLoaded`), so the square's dispatcher passes
 * nothing for it.
 */

/** One body on a painting: who, where (painting px, the body's middle), which way, and its coat and size. */
export interface PaintingRole {
    species: string;
    facing: Direction8;
    at: BackdropPoint;
    /** The player's own hero and Partner wear their coat (`spriteVariantFor`); an NPC has none. */
    variant?: SpriteVariant;
    /** Times the painting's scale (1: a sprite pixel to a painting pixel). */
    scale?: number;
}

/** What `PaintingCast` needs of a scene: the stage to spawn on, a spot to spawn at before the pin, and the scene for glyphs. */
export interface PaintingCastHost {
    scene: Phaser.Scene;
    /** Absent (a stage-less context in a spec): nobody is staged. */
    stage?: CutsceneStage;
    waypoint(name: 'gate' | 'spawn', dx?: number, dy?: number): StagePoint;
}

/** How fast a body crosses a painting between marks, painting px a second (A3-3b's pace). */
export const PAINTING_PACE_PX_PER_SEC = 60;

/** A glyph over a painted body: over every placed thing, under the flares (`overBlack`'s `STORY_LIGHT_DEPTH + 11`). */
export const PAINTING_GLYPH_DEPTH = STORY_LIGHT_DEPTH + 10.9;

/** A glyph's size against the painting: a little over half a painting px per font px, so an 18px glyph stands ~10 painting px tall. */
const PAINTING_GLYPH_SCALE = 0.6;

/** A hop's height (painting px) and one leg of it (ms): the little dance, a start of surprise. */
const HOP = { px: 4, ms: 140 } as const;

/**
 * How a body comes onto the painting (`PaintingCast.enter`): `fade` (every
 * entrance until doc 70 §14 item 4) fades it in at its mark; `fold` is a
 * legend arriving out of folded space (Palkia in A3-2a, "Then the air folds,
 * and Palkia is there too"): a pale flash over the painting, and the body
 * opening out of a vertical seam at its mark, from no width to its own.
 */
export type PaintingArrival = 'fade' | 'fold';

/** An entrance's options: its fade (ms, `fade` only) and how it arrives. */
export interface PaintingEntrance {
    inMs?: number;
    arrive?: PaintingArrival;
}

/**
 * The `fold` arrival. The flash is pale and quick, and peaks well under the
 * door of dusk's own flare (0.45 of a warm color, `playHourBefore`), once per
 * arrival, so nothing flashes three times a second or near full white (WCAG
 * 2.3.1). The body starts to open at the flash's peak, while it fades.
 */
export const PAINTING_FOLD = {
    flash: 0xf2f0ff,
    peak: 0.25,
    flashInMs: 120,
    flashOutMs: 450,
    unfoldMs: 520,
} as const;

/**
 * Idle per species for those who only stand and turn, Idle and Walk for
 * those who cross the painting, and `LITTLE_DANCE_ANIMATIONS` for those who
 * do the little dance (`CutsceneDirector.dance`), each species declared once
 * with what all its roles need.
 */
export function paintingAnimations(roles: readonly { species: string; walks?: boolean; dances?: boolean }[]): CutsceneAnimationDecl {
    const bySpecies = new Map<string, Set<string>>();
    for (const role of roles) {
        const set = bySpecies.get(role.species) ?? new Set<string>();
        for (const name of role.walks ? CUTSCENE_WALK_ANIMATIONS : SPRITE_STILL_ANIMATIONS) set.add(name);
        if (role.dances) for (const name of LITTLE_DANCE_ANIMATIONS) set.add(name);
        bySpecies.set(role.species, set);
    }
    return [...bySpecies].map(([species, animations]) => ({ species, animations: [...animations] }));
}

/** A role's place and facing on a painting, before its species is known (the pair's are the save's). */
export interface PaintingMark {
    at: BackdropPoint;
    facing: Direction8;
}

/** The hero and the Partner as painting roles: the save's species, in their coats, on `marks`. */
export function pairRoles(script: StoryScript, marks: { hero: PaintingMark; partner: PaintingMark }, scale?: number): { hero: PaintingRole; partner: PaintingRole } {
    const { hero, partner } = script.cast;
    return {
        hero: { species: hero.species, variant: spriteVariantFor(hero), ...marks.hero, ...(scale !== undefined ? { scale } : {}) },
        partner: { species: partner.species, variant: spriteVariantFor(partner), ...marks.partner, ...(scale !== undefined ? { scale } : {}) },
    };
}

/** A cast member as a painting role on `mark`. */
export function paintingRole(member: { species: string }, mark: PaintingMark, scale?: number): PaintingRole {
    return { species: member.species, ...mark, ...(scale !== undefined ? { scale } : {}) };
}

export { cueLines, type LineCues } from './line-cues';

export class PaintingCast<K extends string> {
    private readonly actors = new Map<K, StageActor>();
    private readonly marks = new Map<K, BackdropPoint>();
    private readonly sizes = new Map<K, number>();
    private readonly glyphs = new Set<Phaser.GameObjects.Text>();

    private constructor(
        private readonly host: PaintingCastHost,
        private readonly held: HeldBlack,
        private readonly still: boolean,
    ) {}

    /**
     * Load `animations`, then stand every role on the painting at once. On
     * plain black, or with no stage, the cast is empty and every verb a no-op.
     */
    static async stand<K extends string>(
        host: PaintingCastHost,
        held: HeldBlack,
        roles: Readonly<Partial<Record<K, PaintingRole>>>,
        opts: { still: boolean; animations: CutsceneAnimationDecl; inMs?: number },
    ): Promise<PaintingCast<K>> {
        const cast = new PaintingCast<K>(host, held, opts.still);
        if (!(held.canStage ?? held.hasBackdrop) || !host.stage) return cast;
        await bounded(host.stage.ensureLoaded(opts.animations), BACKDROP_LOAD_TIMEOUT_MS);
        const entries = (Object.entries(roles) as [K, PaintingRole | undefined][]).filter((entry): entry is [K, PaintingRole] => entry[1] !== undefined);
        await Promise.all(entries.map(([id, role]) => cast.enter(id, role, opts.inMs)));
        return cast;
    }

    /**
     * Bring one more body on (Magnemite in the doorway, Chime late): its
     * species must be in the scene's declaration. `entrance` is the fade's
     * ms, or how it arrives (`PaintingEntrance`); a `fold` resolves once the
     * body is open. Under reduced motion every arrival is a cut to the mark:
     * no fade, no flash, no fold.
     */
    async enter(id: K, role: PaintingRole, entrance?: number | PaintingEntrance): Promise<StageActor | null> {
        const stage = this.host.stage;
        if (!stage || !(this.held.canStage ?? this.held.hasBackdrop)) return null;
        const { inMs, arrive = 'fade' } = typeof entrance === 'object' ? entrance : { inMs: entrance };
        const fold = arrive === 'fold' && !this.still;
        // A fold pins the body at once and opens it itself.
        const actor = await stageInPainting({ stage, waypoint: this.host.waypoint }, this.held, role, fold || this.still ? 0 : (inMs ?? 500));
        if (!actor) return null;
        this.actors.set(id, actor);
        this.marks.set(id, role.at);
        this.sizes.set(id, role.scale ?? 1);
        if (fold) await this.unfold(actor);
        return actor;
    }

    /**
     * The `fold` arrival on a body just pinned at full size: shut to a seam
     * (no width) before the next frame draws it, the pale flash, and from the
     * flash's peak the body opens to its own width while the flash fades.
     */
    private async unfold(actor: StageActor): Promise<void> {
        const sprite = actor.sprite;
        const scene = this.host.scene;
        const width = sprite.scaleX;
        sprite.scaleX = 0;
        const F = PAINTING_FOLD;
        const flash = this.held.flare(F.flash, { peak: F.peak, inMs: F.flashInMs, outMs: F.flashOutMs });
        await bounded(new Promise<void>(resolve => (scene.time ? scene.time.delayedCall(F.flashInMs, () => resolve()) : resolve())), F.flashInMs + 1000);
        await bounded(
            new Promise<void>(resolve => {
                if (!sprite.active) return resolve();
                if (!scene.tweens) {
                    sprite.scaleX = width;
                    return resolve();
                }
                scene.tweens.add({ targets: sprite, scaleX: width, duration: F.unfoldMs, ease: 'Cubic.easeOut', onComplete: () => resolve() });
            }),
            F.unfoldMs + 1000,
        );
        await bounded(flash, F.flashInMs + F.flashOutMs + 1000);
    }

    /** The role's actor while its sprite lives, else null. */
    actor(id: K): StageActor | null {
        const actor = this.actors.get(id);
        return actor?.sprite.active ? actor : null;
    }

    /** Is anyone on the painting? */
    get staged(): boolean {
        return [...this.actors.keys()].some(id => this.actor(id) !== null);
    }

    /** Turn where it stands (its idle, the new way). */
    face(id: K, direction: Direction8): void {
        this.actor(id)?.face(direction);
    }

    /**
     * To another mark: the walk cycle the way it goes while it crosses, then
     * facing `facing`. `ms` overrides the pace (a slow approach); `alpha` fades
     * it on the way (an exit). Reduced motion: a cut to the mark.
     */
    async move(id: K, to: BackdropPoint, facing: Direction8, opts: { ms?: number; alpha?: number } = {}): Promise<void> {
        const actor = this.actor(id);
        const from = this.marks.get(id);
        if (!actor || !from) return;
        this.marks.set(id, to);
        const distance = Math.hypot(to.x - from.x, to.y - from.y);
        if (!this.still && distance > 0) actor.driver.playWalk(stageDirection(to.x - from.x, to.y - from.y));
        const ms = this.still ? 0 : (opts.ms ?? Math.max(400, (distance / PAINTING_PACE_PX_PER_SEC) * 1000));
        await this.held.moveTo(actor.sprite, to, ms, opts.alpha !== undefined ? { alpha: opts.alpha } : {});
        if (actor.sprite.active) actor.face(facing);
    }

    /** A hop where it stands, `count` times (none under reduced motion). */
    async hop(id: K, count = 1): Promise<void> {
        const actor = this.actor(id);
        const at = this.marks.get(id);
        if (!actor || !at || this.still) return;
        for (let i = 0; i < count; i++) {
            await this.held.moveTo(actor.sprite, { x: at.x, y: at.y - HOP.px }, HOP.ms);
            await this.held.moveTo(actor.sprite, at, HOP.ms);
        }
    }

    /**
     * Pop an emotion glyph ('!', '?', '…', '♪', '💢') over the body's head on
     * the painting, hold it, and fade it; resolves once it is gone. Under
     * reduced motion it shows and goes without the pop.
     */
    async emote(id: K, glyph: string, holdMs = 700): Promise<void> {
        const actor = this.actor(id);
        const scene = this.host.scene;
        if (!actor || !scene.add || !scene.tweens) return;
        const sprite = actor.sprite;
        const size = (Math.abs(sprite.scaleX) / (this.sizes.get(id) ?? 1)) * PAINTING_GLYPH_SCALE;
        // PMD frames carry transparent padding: 0.45 of the drawn height sits it on the head (as `CutsceneDirector.emote`).
        const mark = addCrispText(scene, sprite.x, sprite.y - sprite.displayHeight * 0.45, glyph, {
            fontSize: '18px',
            color: '#fff23c',
            stroke: '#20242c',
            strokeThickness: 4,
        })
            .setOrigin(0.5, 1)
            .setScrollFactor(0)
            .setDepth(PAINTING_GLYPH_DEPTH)
            .setScale(this.still ? size : 0);
        this.glyphs.add(mark);
        const tween = (props: object, duration: number) =>
            new Promise<void>(resolve => {
                if (duration <= 0 || !mark.active) {
                    if (mark.active) Object.assign(mark, props);
                    resolve();
                    return;
                }
                scene.tweens.add({ targets: mark, ...props, duration, onComplete: () => resolve() });
            });
        try {
            await bounded(tween({ scale: size }, this.still ? 0 : 140));
            await bounded(new Promise<void>(resolve => (scene.time ? scene.time.delayedCall(holdMs, () => resolve()) : resolve())), holdMs + 1000);
            await bounded(tween({ alpha: 0 }, this.still ? 0 : 120));
        } finally {
            this.glyphs.delete(mark);
            scene.tweens.killTweensOf(mark);
            mark.destroy();
        }
    }

    /** Take everyone off (the painting has gone, or is going) and drop any glyph still up. */
    dismiss(): void {
        for (const mark of this.glyphs) {
            this.host.scene.tweens?.killTweensOf(mark);
            mark.destroy();
        }
        this.glyphs.clear();
        for (const actor of this.actors.values()) this.host.stage?.remove(actor);
        this.actors.clear();
        this.marks.clear();
    }
}
