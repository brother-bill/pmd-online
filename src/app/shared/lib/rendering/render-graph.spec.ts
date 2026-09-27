import { describe, expect, it } from 'vitest';
import {
    captureRenderGraph,
    compactRenderGraph,
    renderGraphNodeCount,
    renderGraphRefusal,
    type RenderGraphGame,
} from './render-graph';

/**
 * A renderer + RenderNodeManager pair with Phaser 4.2.1's debug semantics
 * (`RenderNodeManager.js` `setDebug` / `pushDebug` / `popDebug` /
 * `debugToString`): `setDebug(true)` resets the graph under a synthetic
 * root and books its OWN `once('postrender')` that turns recording off;
 * `setDebug(false)` keeps the graph. `frame()` is one render: it runs the
 * nodes it is given (only while recording, as the real nodes only push when
 * their `debug` flag is set) and then emits `postrender`.
 */
function fakeGame() {
    const listeners: (() => void)[] = [];
    interface Node { name: string; children: Node[]; parent: Node | null }
    let graph: Node | null = null;
    let current: Node | null = null;
    const nodes = {
        debug: false,
        setDebug(value: boolean) {
            nodes.debug = value;
            if (!value) return;
            graph = null;
            current = null;
            nodes.push('[Render Tree Root]');
            renderer.once('postrender', () => nodes.setDebug(false));
        },
        push(name: string) {
            if (!nodes.debug) return;
            const node: Node = { name, children: [], parent: current };
            if (graph) current!.children.push(node);
            else graph = node;
            current = node;
        },
        pop() {
            if (!nodes.debug) return;
            current = current!.parent;
        },
        debugToString() {
            const format = (node: Node, indent: number): string =>
                '  '.repeat(indent) + node.name + '\n' + node.children.map(c => format(c, indent + 1)).join('');
            return format(graph!, 0);
        },
    };
    const renderer = {
        renderNodes: nodes,
        once(event: string, callback: () => void) {
            expect(event).toBe('postrender');
            listeners.push(callback);
        },
    };
    const game = { renderer, loop: { running: true }, isPaused: false };
    const frame = (tree: [string, string[]][]) => {
        for (const [parent, children] of tree) {
            nodes.push(parent);
            for (const child of children) {
                nodes.push(child);
                nodes.pop();
            }
            nodes.pop();
        }
        listeners.splice(0).forEach(listener => listener());
    };
    return { game, nodes, frame };
}

describe('captureRenderGraph', () => {
    it('resolves with the NEXT frame only, as debugToString prints it', async () => {
        const { game, nodes, frame } = fakeGame();
        let graph: string | undefined;
        void captureRenderGraph(game).then(g => (graph = g));
        expect(nodes.debug).toBe(true);

        frame([['Camera', ['BatchHandlerQuad', 'FillRect']]]);
        await Promise.resolve();

        expect(graph).toBe('[Render Tree Root]\n  Camera\n    BatchHandlerQuad\n    FillRect\n');
        // Phaser switched recording off at postrender; the frame after
        // records nothing and changes nothing already handed back.
        expect(nodes.debug).toBe(false);
        frame([['Camera', ['DrawLine']]]);
        expect(nodes.debugToString()).toBe(graph);
    });

    it('refuses instead of waiting forever when no frame is coming', async () => {
        const parked = fakeGame().game;
        parked.loop.running = false;
        await expect(captureRenderGraph(parked)).rejects.toThrow('the Phaser loop is parked');

        const paused = fakeGame().game;
        paused.isPaused = true;
        await expect(captureRenderGraph(paused)).rejects.toThrow('the game is paused');
    });

    it('names each refusal, and has none for a running WebGL game', () => {
        const canvas: RenderGraphGame = { renderer: { once: () => undefined }, loop: { running: true } };
        expect(renderGraphRefusal(canvas, false)).toMatch(/Canvas renderer/);
        expect(renderGraphRefusal({ renderer: null }, false)).toMatch(/Canvas renderer/);
        expect(renderGraphRefusal(fakeGame().game, true)).toMatch(/tab is hidden/);
        expect(renderGraphRefusal(fakeGame().game, false)).toBeNull();
    });

    it('counts one node per non-empty line, the root included', () => {
        expect(renderGraphNodeCount('[Render Tree Root]\n  Camera\n    FillRect\n')).toBe(3);
    });
});

describe('compactRenderGraph', () => {
    it('prints a run of identical sibling subtrees once, counted', () => {
        const raw = [
            '[Render Tree Root]',
            '  Camera',
            '    ListCompositor',
            '      SubmitterTile',
            '        TransformerTile',
            '        BatchHandlerTileSprite',
            '      SubmitterTile',
            '        TransformerTile',
            '      SubmitterTile',
            '        TransformerTile',
            '      SubmitterTile',
            '        TransformerTile',
            '      FillRect',
            '      FillRect',
            '      SubmitterTile',
            '        TransformerTile',
            '',
        ].join('\n');
        expect(compactRenderGraph(raw)).toBe(
            [
                '[Render Tree Root]',
                '  Camera',
                '    ListCompositor',
                // The first differs (it flushed a batch), so it stays apart.
                '      SubmitterTile',
                '        TransformerTile',
                '        BatchHandlerTileSprite',
                '      SubmitterTile ×3',
                '        TransformerTile',
                '      FillRect ×2',
                // Not consecutive with the run above: order is the frame's.
                '      SubmitterTile',
                '        TransformerTile',
                '',
            ].join('\n'),
        );
    });

    it('leaves a graph with no repeats as it was', () => {
        const raw = '[Render Tree Root]\n  Camera\n    FillCamera\n';
        expect(compactRenderGraph(raw)).toBe(raw);
        expect(compactRenderGraph('[Render Tree Root]\n')).toBe('[Render Tree Root]\n');
    });
});
