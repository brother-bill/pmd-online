/**
 * One patch on a Phaser WebGL wrapper class's `createResource`, shared by
 * the guards that keep a resource made on a lost context from throwing
 * (`webgl-framebuffer-guard.ts`, `webgl-resource-guard.ts`).
 *
 * Phaser 4.2.1's wrappers build their GL object in `createResource`: called
 * by the constructor, and again for every listed wrapper when the context
 * comes back (`WebGLRenderer.dispatchContextRestored`). So a call that
 * returns instead of throwing leaves the wrapper constructed and listed,
 * and the next restore builds it properly.
 *
 * No Phaser and no Angular here: the class's prototype is passed in.
 */
type WebGlContext = WebGLRenderingContext | WebGL2RenderingContext;

/** What one renderer's guard does with its wrappers. */
export interface WrapperRule<W> {
    /** `createResource` threw. True takes it (the call returns as if it had worked), false lets it through. */
    failed(wrapper: W, error: unknown): boolean;
    /** `createResource` returned on its own. */
    built?(wrapper: W): void;
}

type CreateResource = (this: { renderer?: unknown }) => void;

/** The guard on one prototype, and the renderers it speaks for. */
interface PrototypeGuard {
    readonly original: CreateResource;
    readonly guarded: CreateResource;
    readonly rules: Map<object, WrapperRule<object>>;
}

/**
 * One guard per wrapper prototype, kept beside the prototype it patches
 * rather than in a flag: a second game (or a spec's own stand-in class)
 * gets its own entry, and a renderer the guard was not asked about passes
 * straight through.
 */
const guards = new WeakMap<object, PrototypeGuard>();

/** Whether this renderer's context is lost. One that cannot answer is as good as lost. */
export function contextLostOf(renderer: object): boolean {
    try {
        const gl = (renderer as { gl?: WebGlContext | null }).gl;
        return gl ? gl.isContextLost() : true;
    } catch {
        return true;
    }
}

function guardFor(prototype: { createResource?: unknown }): PrototypeGuard | null {
    const existing = guards.get(prototype);
    if (existing) return existing;
    if (typeof prototype.createResource !== 'function') return null;
    const original = prototype.createResource as CreateResource;
    const rules = new Map<object, WrapperRule<object>>();
    const guarded: CreateResource = function (this: { renderer?: unknown }) {
        const renderer = this.renderer;
        const rule = typeof renderer === 'object' && renderer !== null ? rules.get(renderer) : undefined;
        try {
            original.call(this);
        } catch (error) {
            if (!rule?.failed(this, error)) throw error;
            return;
        }
        rule?.built?.(this);
    };
    const guard: PrototypeGuard = { original, guarded, rules };
    prototype.createResource = guarded;
    guards.set(prototype, guard);
    return guard;
}

/**
 * Apply `rule` to every `createResource` of `renderer`'s wrappers of this
 * class. Any other renderer's pass through. Returns the undo; the prototype
 * gets its own method back once no renderer is guarded. A missing prototype
 * or method (Canvas, a spec's Phaser stub) is left alone.
 */
export function guardWrapperResources<W extends object>(
    wrapperPrototype: object | null | undefined,
    renderer: object | null | undefined,
    rule: WrapperRule<W>,
): () => void {
    if (!wrapperPrototype || !renderer) return () => undefined;
    const prototype = wrapperPrototype as { createResource?: unknown };
    const guard = guardFor(prototype);
    if (!guard) return () => undefined;
    const own = rule as unknown as WrapperRule<object>;
    guard.rules.set(renderer, own);
    return () => {
        if (guard.rules.get(renderer) !== own) return;
        guard.rules.delete(renderer);
        if (guard.rules.size > 0) return;
        if (prototype.createResource === guard.guarded) prototype.createResource = guard.original;
        guards.delete(prototype);
    };
}
