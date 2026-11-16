import { HOME_3D } from '../../../features/home/config/home-3d.config';
import type { SpriteVariant } from '../../../features/dungeon/lib/dungeon-player/sprite-variant';
import type { PmdBillboard } from './pmd-billboard';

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
 */
export class PmdActorBillboards<A extends PmdBillboardActor = PmdBillboardActor> {
    private readonly entries = new Map<string, ActorEntry<A>>();
    /** When each failed id may be asked for again (`sync`'s clock). */
    private readonly retryAt = new Map<string, number>();
    private generation = 0;
    private disposed = false;

    constructor(
        private readonly attach: (billboard: PmdBillboard) => void = () => undefined,
        private readonly retryMs: number = HOME_3D.actorRetryMs,
    ) {}

    sync(actors: readonly A[], load: (actor: A) => Promise<PmdBillboard>, nowMs = 0): void {
        if (this.disposed) return;
        const generation = ++this.generation;
        for (const actor of actors) {
            const previous = this.entries.get(actor.id);
            if (previous && previous.actor.species === actor.species &&
                previous.actor.variant.shiny === actor.variant.shiny &&
                previous.actor.variant.mega === actor.variant.mega &&
                previous.actor.variant.variantId === actor.variant.variantId) {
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
        for (const entry of this.entries.values()) entry.billboard?.dispose();
        this.entries.clear();
        this.retryAt.clear();
    }
}
