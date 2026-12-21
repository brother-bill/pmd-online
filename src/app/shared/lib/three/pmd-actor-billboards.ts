import type * as THREE from 'three';

import { HOME_3D } from '../../config/home-3d.config';
import type { SpriteVariant } from '../sprites/sprite-variant';
import { ContactShadows } from './contact-shadows';
import type { PmdBillboard } from './pmd-billboard';
import type { PmdAnimationSheet } from './pmd-sprite-sheets';
import { isLoopingAnimation } from '../pokemon-sprite/looping-animation';

/** What a billboard is keyed on: a stable id, and the species and coat its sheet is loaded for. */
export interface PmdBillboardActor {
    readonly id: string;
    readonly species: string;
    readonly variant: SpriteVariant;
}

/** One actor's slot: the latest frame of it, its billboard once loaded, and the sync that last saw it. */
interface ActorEntry<A extends PmdBillboardActor> {
    actor: A;
    billboard?: PmdBillboard;
    seen: number;
    /** Roles asked for beyond the mounted set (`playRole`), each once for this billboard. */
    asked?: Set<string>;
}

/**
 * Loads one role for an actor beyond the set it was mounted with: the
 * species and coat's sheet with just that role (`PmdSpriteSheets.load(id,
 * [role], variant)`), or undefined when the species cannot play it.
 */
export type PmdRoleLoader<A extends PmdBillboardActor> = (actor: A, role: string) => Promise<PmdAnimationSheet | undefined>;

/**
 * Is `role` played once and held, as 2D holds a one-shot (an emote's
 * Dance, a flourish's Attack)? Walk and the resting roles loop
 * (`isLoopingAnimation`).
 */
export function pmdRolePlaysOnce(role: string): boolean {
    return role !== 'Walk' && !isLoopingAnimation(role);
}

/**
 * The soft contact shadow under every actor (opt-in): where the ground is
 * under an actor's feet, world units, as the view knows it (the camp's
 * heightfield, the room's floor), and how far over it the blob lies.
 */
export interface PmdActorShadowOptions<A extends PmdBillboardActor> {
    /** Where the actor's feet stand on the ground plane, world x/z (its `anchor`). */
    readonly feet: (actor: A) => { readonly x: number; readonly z: number };
    /** The ground's height under the actor's feet. */
    readonly ground: (actor: A) => number;
    /** Over the ground, so the blob never fights it for depth. */
    readonly lift: number;
    /** The mesh's name, for a spec and the probe. */
    readonly name: string;
}

export interface PmdActorBillboardsOptions<A extends PmdBillboardActor> {
    /** A failed sheet is asked for again after this long. */
    readonly retryMs?: number;
    /** A soft contact shadow under each actor, all of them one instanced draw (`drawShadows`). */
    readonly contactShadows?: PmdActorShadowOptions<A>;
}

/**
 * The live actors a 3D view draws as billboards, keyed by id. Async loads
 * belong to an id's current entry; departed actors can never reappear. A
 * billboard is handed to `attach` once, when its load lands (the scene adds
 * its mesh then, not every frame); `dispose` takes it out again. A new
 * species or coat on the same id loads a new billboard and frees the old.
 * A failed load drops its entry, so a later sync asks again — after
 * `retryMs`, so a sheet that cannot load is not fetched every frame.
 * `A` is the actor a view keys on: the home room's, or the camp's, which
 * adds the height of the ground under its feet.
 *
 * With `contactShadows`, every actor shown stands on a soft blob
 * (`ContactShadows`, one instanced draw for the whole party), the species'
 * own shadow wide at the size its sprite is drawn, on the ground the view
 * supplies. The view adds `shadowGroup` once and calls `drawShadows` after
 * its billboards' `update`s each draw.
 */
export class PmdActorBillboards<A extends PmdBillboardActor = PmdBillboardActor> {
    private readonly entries = new Map<string, ActorEntry<A>>();
    /** When each failed id may be asked for again (`sync`'s clock). */
    private readonly retryAt = new Map<string, number>();
    private generation = 0;
    private disposed = false;
    private readonly retryMs: number;
    private readonly shadows: ContactShadows | null;
    private readonly shadowOptions: PmdActorShadowOptions<A> | null;

    constructor(
        private readonly attach: (billboard: PmdBillboard) => void = () => undefined,
        options: number | PmdActorBillboardsOptions<A> = {},
    ) {
        const opts = typeof options === 'number' ? { retryMs: options } : options;
        this.retryMs = opts.retryMs ?? HOME_3D.actorRetryMs;
        this.shadowOptions = opts.contactShadows ?? null;
        this.shadows = this.shadowOptions ? new ContactShadows(this.shadowOptions.name, HOME_3D.contactShadow.actor.alpha) : null;
    }

    /** The actors' contact shadows, for the view to add once; null without `contactShadows`. */
    get shadowGroup(): THREE.Object3D | null {
        return this.shadows?.group ?? null;
    }

    /** The blobs' one mesh (for a pass that must not see it, and a spec); null without `contactShadows`. */
    get shadowMesh(): THREE.InstancedMesh | null {
        return this.shadows?.mesh ?? null;
    }

    /**
     * Lay a blob under every actor shown (its billboard loaded and its mesh
     * visible): the species' shadow wide at the drawn size, `depthShare` of
     * that deep, on `ground` plus `lift`. Call after this draw's `update`s.
     */
    drawShadows(camera: THREE.PerspectiveCamera): void {
        const shadows = this.shadows;
        const options = this.shadowOptions;
        if (!shadows || !options || this.disposed) return;
        const { fallbackShare, minWidth, depthShare } = HOME_3D.contactShadow.actor;
        shadows.begin();
        for (const entry of this.entries.values()) {
            const billboard = entry.billboard;
            if (!billboard?.mesh.visible) continue;
            const w = Math.max(minWidth, billboard.shadowWidth(camera, fallbackShare));
            const feet = options.feet(entry.actor);
            shadows.push(feet.x, options.ground(entry.actor) + options.lift, feet.z, w, w * depthShare);
        }
        shadows.end();
    }

    sync(actors: readonly A[], load: (actor: A) => Promise<PmdBillboard>, nowMs = 0): void {
        if (this.disposed) return;
        const generation = ++this.generation;
        for (const actor of actors) {
            const previous = this.entries.get(actor.id);
            if (previous && previous.actor.species === actor.species &&
                previous.actor.variant.shiny === actor.variant.shiny &&
                previous.actor.variant.mega === actor.variant.mega &&
                previous.actor.variant.variantId === actor.variant.variantId &&
                previous.actor.variant.spots === actor.variant.spots) {
                previous.actor = actor;
                previous.seen = generation;
                continue;
            }
            if (!previous && nowMs < (this.retryAt.get(actor.id) ?? -Infinity)) continue;
            previous?.billboard?.dispose();
            this.retryAt.delete(actor.id);
            const entry: ActorEntry<A> = { actor, seen: generation };
            this.entries.set(actor.id, entry);
            void load(actor).then(billboard => {
                if (this.disposed || this.entries.get(actor.id) !== entry) {
                    billboard.dispose();
                    return;
                }
                entry.billboard = billboard;
                this.attach(billboard);
            }).catch(() => {
                // A missing sheet leaves this actor absent, as in the 2D
                // view, until a later sync asks for it again.
                if (this.disposed || this.entries.get(actor.id) !== entry) return;
                this.entries.delete(actor.id);
                this.retryAt.set(actor.id, nowMs + this.retryMs);
            });
        }
        for (const [id, entry] of this.entries) {
            if (entry.seen === generation) continue;
            entry.billboard?.dispose();
            this.entries.delete(id);
        }
    }

    /**
     * Show `role` on `id`'s billboard, as its 2D body shows it (a resting
     * mood's Sleep, an emote's Dance, or Walk and Idle): started from
     * `nowMs` when it changes, once and held for a one-shot
     * (`pmdRolePlaysOnce`). A role the billboard was not mounted with is
     * asked of `load` ONCE for this billboard, and plays from the first
     * draw after it lands; until then, and for a species without it, the
     * billboard keeps what it shows, as the 2D driver keeps a loaded
     * stand-in.
     */
    playRole(id: string, billboard: PmdBillboard, role: string, nowMs: number, load: PmdRoleLoader<A>): void {
        if (billboard.role === role) return;
        if (billboard.play(role, nowMs, { once: pmdRolePlaysOnce(role) })) return;
        const entry = this.entries.get(id);
        if (this.disposed || !entry || entry.billboard !== billboard) return;
        const asked = (entry.asked ??= new Set());
        if (asked.has(role)) return;
        asked.add(role);
        void load(entry.actor, role).then(anim => {
            if (anim && !this.disposed && this.entries.get(id) === entry && entry.billboard === billboard) billboard.adopt(role, anim);
        }).catch(() => undefined);
    }

    ids(): string[] { return [...this.entries.keys()]; }

    billboards(): { id: string; actor: A; billboard: PmdBillboard }[] {
        return [...this.entries].flatMap(([id, entry]) => entry.billboard ? [{ id, actor: entry.actor, billboard: entry.billboard }] : []);
    }

    /** Every loaded actor, without building a list: the draw loop's walk. */
    each(visit: (actor: A, billboard: PmdBillboard) => void): void {
        for (const entry of this.entries.values()) if (entry.billboard) visit(entry.actor, entry.billboard);
    }

    dispose(): void {
        this.disposed = true;
        this.shadows?.dispose();
        for (const entry of this.entries.values()) entry.billboard?.dispose();
        this.entries.clear();
        this.retryAt.clear();
    }
}
