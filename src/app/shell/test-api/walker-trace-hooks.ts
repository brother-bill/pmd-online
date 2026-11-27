/**
 * A per-step record of the live walker's sprite and Arcade body, for an e2e
 * walk whose walls did not stop it (`e2e/helpers/stall-alcove.ts`).
 *
 * `playerPos()` reads the SPRITE, and the walls meet the BODY. A walk that
 * went through a wall shows only its start and end in the sprite; this shows
 * every physics step in between, with the body beside the sprite it belongs
 * to, the frame that sprite showed (its size decides the body offset,
 * `walker-body.ts`) and what Arcade said it touched. Recorded on the world's
 * `worldstep` (after the colliders) and on the scene's `postupdate` (after
 * Arcade has written the body back to the sprite).
 */

/** The bits of a Phaser Arcade body the trace reads. */
interface TracedBody {
    readonly position: { readonly x: number; readonly y: number };
    readonly prev: { readonly x: number; readonly y: number };
    readonly offset: { readonly x: number; readonly y: number };
    readonly velocity: { readonly x: number; readonly y: number };
    readonly width: number;
    readonly height: number;
    readonly blocked: { readonly none: boolean; readonly up: boolean; readonly down: boolean; readonly left: boolean; readonly right: boolean };
    readonly touching: { readonly none: boolean };
}

/** The bits of the walker's sprite the trace reads. */
interface TracedSprite {
    readonly x: number;
    readonly y: number;
    readonly displayOriginX: number;
    readonly displayOriginY: number;
    readonly frame?: { readonly name?: string | number; readonly realWidth?: number; readonly realHeight?: number };
    readonly anims?: { readonly currentAnim?: { readonly key?: string } | null };
    readonly body?: TracedBody | null;
}

/** An event source (`scene.events`, `physics.world`). */
interface Emitter {
    on(event: string, fn: (...args: unknown[]) => void): unknown;
    off(event: string, fn: (...args: unknown[]) => void): unknown;
}

/** The scene parts the trace needs. */
export interface TracedScene {
    readonly player?: { readonly sprite?: TracedSprite };
    readonly events?: Emitter;
    readonly physics?: { readonly world?: Emitter };
    readonly game?: { readonly loop?: { readonly frame: number } };
}

/**
 * One row. `k`: 's' a physics step, 'p' a postupdate. Positions are rounded
 * to a tenth of a px; `bx`/`by` is the body's top-left, so on any frame a
 * body under its sprite has `bx = sx - 8` and `by = sy`.
 */
export interface WalkerTraceRow {
    readonly k: 's' | 'p';
    readonly f: number;
    readonly sx: number;
    readonly sy: number;
    readonly bx: number;
    readonly by: number;
    readonly px: number;
    readonly py: number;
    readonly vx: number;
    readonly vy: number;
    readonly ox: number;
    readonly oy: number;
    readonly dox: number;
    readonly doy: number;
    readonly fw: number;
    readonly fh: number;
    readonly anim: string;
    /** Blocked sides ('u', 'd', 'l', 'r'), '' when none. */
    readonly blk: string;
    readonly touch: boolean;
}

/** Rows kept, oldest dropped first: a lean is a few hundred steps. */
const TRACE_LIMIT = 6000;

const tenth = (n: number) => Math.round(n * 10) / 10;

function row(kind: 's' | 'p', frame: number, sprite: TracedSprite, body: TracedBody): WalkerTraceRow {
    const b = body.blocked;
    return {
        k: kind,
        f: frame,
        sx: tenth(sprite.x),
        sy: tenth(sprite.y),
        bx: tenth(body.position.x),
        by: tenth(body.position.y),
        px: tenth(body.prev.x),
        py: tenth(body.prev.y),
        vx: tenth(body.velocity.x),
        vy: tenth(body.velocity.y),
        ox: tenth(body.offset.x),
        oy: tenth(body.offset.y),
        dox: tenth(sprite.displayOriginX),
        doy: tenth(sprite.displayOriginY),
        fw: sprite.frame?.realWidth ?? 0,
        fh: sprite.frame?.realHeight ?? 0,
        anim: sprite.anims?.currentAnim?.key ?? '',
        blk: b.none ? '' : `${b.up ? 'u' : ''}${b.down ? 'd' : ''}${b.left ? 'l' : ''}${b.right ? 'r' : ''}`,
        touch: !body.touching.none,
    };
}

/**
 * Start recording the scene's walker; the returned function stops and hands
 * back the rows. Reads the walker afresh each step, so a sprite rebuilt
 * mid-trace (a leader swap) is followed rather than lost.
 */
export function traceWalker(scene: TracedScene): () => WalkerTraceRow[] {
    const rows: WalkerTraceRow[] = [];
    const record = (kind: 's' | 'p') => () => {
        const sprite = scene.player?.sprite;
        const body = sprite?.body;
        if (!sprite || !body) return;
        rows.push(row(kind, scene.game?.loop?.frame ?? -1, sprite, body));
        if (rows.length > TRACE_LIMIT) rows.shift();
    };
    const onStep = record('s');
    const onPost = record('p');
    const world = scene.physics?.world;
    const events = scene.events;
    world?.on('worldstep', onStep);
    events?.on('postupdate', onPost);
    return () => {
        world?.off('worldstep', onStep);
        events?.off('postupdate', onPost);
        return rows;
    };
}
