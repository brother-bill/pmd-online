/**
 * One frame's render graph (doc 47 P4-7) — the one debugging gain Phaser 4
 * actually brings us (doc 47 §3).
 *
 * `RenderNodeManager#setDebug(true)` resets the graph, records every render
 * node the NEXT frame runs as a tree, and switches itself off again on the
 * renderer's `postrender`; `debugToString()` prints that tree indented. This
 * file is the one caller of both, shared by the F3 menu's button and
 * `__pmdTestApi.renderGraph()`, so the two can never disagree about what a
 * capture is.
 *
 * It waits for a real frame rather than forcing one, so it refuses up front
 * when no frame is coming — a parked loop (the 3D lake and café sleep it
 * while they are up; the e2e reset parks it), a paused game or a hidden tab
 * would otherwise leave the promise pending forever and the button with no
 * answer.
 */

/** The slice of `Phaser.Renderer.WebGL.RenderNodes.RenderNodeManager` used here. */
interface RenderNodesLike {
    setDebug(value: boolean): void;
    debugToString(): string;
}

/** The slice of `Phaser.Game` used here — a Canvas renderer has no `renderNodes`. */
export interface RenderGraphGame {
    renderer?: {
        renderNodes?: RenderNodesLike;
        once(event: string, callback: () => void): unknown;
    } | null;
    loop?: { running: boolean };
    isPaused?: boolean;
}

/** `Phaser.Renderer.Events.POST_RENDER` — the event `setDebug` itself stops on. */
const RENDERER_POST_RENDER = 'postrender';

/**
 * Why a capture cannot happen, or null when it can. Worded for the F3
 * status line and the rejected promise a probe sees.
 */
export function renderGraphRefusal(game: RenderGraphGame, hidden = document.hidden): string | null {
    if (!game.renderer?.renderNodes) return 'no render graph: the game is on the Canvas renderer';
    if (game.isPaused) return 'no frame coming: the game is paused';
    if (game.loop && !game.loop.running) return 'no frame coming: the Phaser loop is parked';
    if (hidden) return 'no frame coming: the tab is hidden';
    return null;
}

/**
 * Record the next frame's render graph and resolve with it as
 * `debugToString()` prints it: one node per line, two spaces per level,
 * under a synthetic `[Render Tree Root]`. Rejects with the refusal when no
 * frame is coming.
 *
 * A root with nothing under it is a frame that drew nothing, not a broken
 * capture: Phaser skips a camera at alpha 0, which is where the hub's sits
 * while it fades in (measured on the e2e build, 2026-09-27).
 */
export function captureRenderGraph(game: RenderGraphGame): Promise<string> {
    const refusal = renderGraphRefusal(game);
    if (refusal) return Promise.reject(new Error(refusal));
    const renderer = game.renderer!;
    const nodes = renderer.renderNodes!;
    nodes.setDebug(true);
    // Registered AFTER setDebug's own `once`, so it runs after the manager
    // has switched recording off — the graph read is the finished frame.
    return new Promise(resolve =>
        renderer.once(RENDERER_POST_RENDER, () => resolve(nodes.debugToString())),
    );
}

/** Nodes in a dump, the synthetic root included — for a one-line summary. */
export function renderGraphNodeCount(graph: string): number {
    return graph.split('\n').filter(line => line.trim()).length;
}

interface GraphNode {
    line: string;
    children: GraphNode[];
}

/**
 * The same dump with each run of identical consecutive sibling subtrees
 * printed once, its first line suffixed ` ×N`. A hub frame is ~1,800
 * lines and ~1,300 of them are one tile submitter/transformer pair
 * (measured 2026-09-27), which buries the structure a person is reading
 * for. Lossless: every node is either printed or counted.
 */
export function compactRenderGraph(graph: string): string {
    const root: GraphNode = { line: '', children: [] };
    const stack: { depth: number; node: GraphNode }[] = [{ depth: -1, node: root }];
    for (const line of graph.split('\n')) {
        if (!line.trim()) continue;
        const depth = (line.length - line.trimStart().length) / 2;
        while (stack[stack.length - 1].depth >= depth) stack.pop();
        const node: GraphNode = { line, children: [] };
        stack[stack.length - 1].node.children.push(node);
        stack.push({ depth, node });
    }
    // Each subtree is printed once, bottom-up; a run is equal printed text.
    const print = (nodes: GraphNode[]): string => {
        const texts = nodes.map(node => node.line + '\n' + print(node.children));
        let out = '';
        for (let i = 0; i < texts.length; ) {
            let run = 1;
            while (texts[i + run] === texts[i]) run++;
            out += run > 1 ? texts[i].replace('\n', ` ×${run}\n`) : texts[i];
            i += run;
        }
        return out;
    };
    return print(root.children);
}
