import { describe, expect, it } from 'vitest';
import walkOffsets from '../../../../testing/fixtures/sprite-0025-walk-offsets.json';
import hurtOffsets from '../../../../testing/fixtures/sprite-0025-hurt-offsets.json';
import { BALANCE } from '../../../shared/config/balance.config';
import type { OffsetData } from '../../../shared/lib/sprites/accessory-pose';
import type { JointBody, JointSprite } from '../../../shared/lib/sprites/body-joints';
import {
    KeeperChains,
    chainExtraPx,
    chainSagPx,
    layoutChainLinks,
    newChainLinks,
    offViewAnchor,
    type ChainLinks,
    type KeeperChainsScene,
} from './keeper-chains';

/**
 * Pecharunt's chains (`keeper-chains.ts`): the curve and its links as plain
 * numbers, the anchor out of sight, and the rig on a stand-in scene, bound
 * to Pikachu's real hand dots through a Walk and a Hurt in every direction.
 */
const TUNE = BALANCE.keeperChains;

/** The polyline length through a strand's links, plus the half link at each end. */
function strandLength(links: ChainLinks): number {
    let length = 0;
    for (let i = 1; i < links.count; i++) length += Math.hypot(links.x[i] - links.x[i - 1], links.y[i] - links.y[i - 1]);
    return length + length / Math.max(1, links.count - 1);
}

describe('chain geometry', () => {
    it('makes slack longer than the line, taut the line, and loosened one link more than slack', () => {
        expect(chainExtraPx('taut', 100)).toBe(0);
        expect(chainExtraPx('slack', 100)).toBeCloseTo(100 * TUNE.slackShare);
        expect(chainExtraPx('loosened', 100)).toBeCloseTo(100 * TUNE.slackShare + TUNE.linkPx);
    });

    it('sags so the curve is as long as the chain', () => {
        const links = newChainLinks();
        for (const distance of [40, 90, 160]) {
            const extra = chainExtraPx('slack', distance);
            layoutChainLinks(0, 0, distance, 0, chainSagPx(distance, extra), 1, links);
            expect(strandLength(links)).toBeGreaterThan(distance + extra * 0.6);
            expect(strandLength(links)).toBeLessThan(distance + extra * 1.6 + TUNE.linkPx);
        }
        expect(chainSagPx(100, 0)).toBe(0);
        expect(chainSagPx(0, 10)).toBe(0);
    });

    it('lays a taut strand on the straight line, from the anchor to the body', () => {
        const links = newChainLinks();
        const n = layoutChainLinks(10, 20, 90, 80, 0, 1, links);
        expect(n).toBe(Math.round(100 / TUNE.linkPx));
        for (let i = 0; i < n; i++) {
            // On the line y = 20 + (x - 10) * 0.75, and ordered anchor to body.
            expect(links.y[i]).toBeCloseTo(20 + (links.x[i] - 10) * 0.75, 3);
            if (i > 0) expect(links.x[i]).toBeGreaterThan(links.x[i - 1]);
            expect(Math.hypot(links.ux[i], links.uy[i])).toBeCloseTo(1, 5);
        }
        expect(links.x[0]).toBeLessThan(10 + TUNE.linkPx);
        expect(links.x[n - 1]).toBeGreaterThan(90 - TUNE.linkPx);
    });

    it('sags toward the bottom of the screen, whichever way the chain runs', () => {
        const links = newChainLinks();
        for (const [ax, bx] of [[0, 100], [100, 0]]) {
            const n = layoutChainLinks(ax, 50, bx, 50, 10, 1, links);
            expect(links.y[Math.floor(n / 2)]).toBeGreaterThan(50 + 9);
        }
        // Plumb, it still bows a little (`minSagShare`), sideways.
        const n = layoutChainLinks(0, 0, 0, 100, 10, 1, links);
        expect(Math.abs(links.x[Math.floor(n / 2)])).toBeCloseTo(10 * TUNE.minSagShare, 0);
    });

    it('reaches out from the anchor link by link', () => {
        const links = newChainLinks();
        const whole = layoutChainLinks(0, 0, 100, 0, 0, 1, links);
        const half = layoutChainLinks(0, 0, 100, 0, 0, 0.5, links);
        expect(half).toBe(Math.ceil(whole / 2));
        expect(links.x[half - 1]).toBeLessThan(55);
        expect(layoutChainLinks(0, 0, 100, 0, 0, 0, links)).toBe(0);
        expect(layoutChainLinks(5, 5, 5, 5, 0, 1, links)).toBe(0);
    });

    it('caps a long strand at its buffer, spacing the links out', () => {
        const links = newChainLinks(8);
        expect(layoutChainLinks(0, 0, 400, 0, 0, 1, links)).toBe(8);
    });

    it('puts an anchor "in a direction" just past the edge of the view', () => {
        const view = { x: 0, y: 0, width: 320, height: 180 };
        const out = { x: 0, y: 0 };
        offViewAnchor(view, { x: 160, y: 90 }, 'up', 24, out);
        expect(out).toEqual({ x: 160, y: -24 });
        offViewAnchor(view, { x: 160, y: 90 }, 'right', 24, out);
        expect(out).toEqual({ x: 344, y: 90 });
        offViewAnchor(view, { x: 160, y: 90 }, 'down-left', 0, out);
        expect(out.x).toBeCloseTo(70);
        expect(out.y).toBeCloseTo(180);
        // Already out of the view: just the margin from it.
        offViewAnchor(view, { x: 160, y: -50 }, 'up', 10, out);
        expect(out).toEqual({ x: 160, y: -60 });
    });
});

/** A stand-in Graphics: every call counted, nothing drawn. */
function fakeGraphics() {
    const g = {
        active: true,
        visible: true,
        depth: 0,
        calls: 0,
        clears: 0,
        destroyed: false,
    } as Record<string, unknown> & { active: boolean; visible: boolean; depth: number; calls: number; clears: number; destroyed: boolean };
    const chain = (name: string) => (...args: unknown[]) => {
        g.calls++;
        if (name === 'clear') g.clears++;
        if (name === 'setVisible') g.visible = args[0] as boolean;
        if (name === 'setDepth') g.depth = args[0] as number;
        return g;
    };
    for (const name of ['clear', 'lineStyle', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'strokePath', 'lineBetween', 'fillStyle', 'fillRect', 'setVisible', 'setDepth']) g[name] = chain(name);
    g['destroy'] = () => {
        g.destroyed = true;
        g.active = false;
    };
    return g;
}

/** A stand-in scene: a clock you move, a postupdate you fire, a camera view, and every Graphics made. */
function fakeScene() {
    const listeners = new Map<string, Set<() => void>>();
    const made: ReturnType<typeof fakeGraphics>[] = [];
    const scene = {
        time: { now: 0 },
        add: {
            graphics: () => {
                const g = fakeGraphics();
                made.push(g);
                return g;
            },
        },
        events: {
            on: (event: string, fn: () => void) => {
                if (!listeners.has(event)) listeners.set(event, new Set());
                listeners.get(event)!.add(fn);
            },
            once: (event: string, fn: () => void) => {
                if (!listeners.has(event)) listeners.set(event, new Set());
                listeners.get(event)!.add(fn);
            },
            off: (event: string, fn: () => void) => listeners.get(event)?.delete(fn),
        },
        cameras: { main: { worldView: { x: 0, y: 0, width: 480, height: 270 } } },
    };
    const frame = (ms = 16) => {
        scene.time.now += ms;
        for (const fn of listeners.get('postupdate') ?? []) fn();
    };
    return { scene: scene as unknown as KeeperChainsScene, made, frame, listeners, raw: scene };
}

/** A body whose sprite a test moves, turns and takes away. */
interface TestBody extends JointBody {
    readonly sprite: { -readonly [K in keyof JointSprite]: JointSprite[K] };
}

function body(over: Partial<JointSprite> = {}, offsets?: OffsetData): TestBody {
    const sprite = {
        active: true,
        visible: true,
        x: 200,
        y: 150,
        width: 40,
        height: 56,
        displayOriginX: 20,
        displayOriginY: 28,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        flipX: false,
        flipY: false,
        depth: 7,
        alpha: 1,
        frame: { name: 'Walk-Anim_000_000.png' },
        texture: { key: 'Walk_Anim_0025_0000' },
        ...over,
    };
    return { sprite, offsets: animation => (animation === 'Hurt' ? (hurtOffsets as OffsetData) : (offsets ?? (walkOffsets as OffsetData))) };
}

/** The last link of each strand: where the chain meets the body. */
function ends(chains: KeeperChains, id: string): { x: number; y: number }[] {
    return chains.strandsOf(id).map(strand => ({ x: strand.x[strand.count - 1], y: strand.y[strand.count - 1] }));
}

describe('KeeperChains', () => {
    it("binds a strand to each of the Partner's hands, from Pecharunt's nearer hand, and reaches out", () => {
        const { scene, frame } = fakeScene();
        const chains = new KeeperChains(scene, { reducedMotion: () => false });
        const partner = body();
        const pecharunt = body({ x: 200, y: 80 });
        expect(chains.bind('partner', partner, { body: pecharunt })).toBe(TUNE.reachMs);
        const reaching = chains.strandsOf('partner').map(strand => strand.count);
        frame(TUNE.reachMs + 16);
        const whole = chains.strandsOf('partner');
        expect(whole).toHaveLength(2);
        whole.forEach((strand, i) => expect(strand.count).toBeGreaterThan(reaching[i] ?? 0));
        // Each strand ends a link from its hand: left (red) and right (blue) of Pikachu's first Walk frame.
        const [left, right] = ends(chains, 'partner');
        const frame0 = (walkOffsets as OffsetData)[0].frames[0];
        expect(Math.hypot(left.x - (200 + frame0.red![0].x - 20), left.y - (150 + frame0.red![0].y - 28))).toBeLessThan(TUNE.linkPx);
        expect(Math.hypot(right.x - (200 + frame0.blue![0].x - 20), right.y - (150 + frame0.blue![0].y - 28))).toBeLessThan(TUNE.linkPx);
    });

    it('follows the body through its Walk and its Hurt in all eight directions', () => {
        const { scene, frame } = fakeScene();
        const chains = new KeeperChains(scene, { reducedMotion: () => true });
        const partner = body();
        chains.bind('partner', partner, { offView: 'up' });
        for (const [animation, sheet] of [['Walk', walkOffsets], ['Hurt', hurtOffsets]] as const) {
            for (const row of sheet as OffsetData) {
                row.frames.forEach((dots, index) => {
                    partner.sprite.frame = { name: `${animation}-Anim_00${row.direction}_00${index}.png` };
                    partner.sprite.x += 1;
                    frame();
                    const [left] = ends(chains, 'partner');
                    const hand = dots.red![0];
                    expect(Math.hypot(left.x - (partner.sprite.x + hand.x - 20), left.y - (150 + hand.y - 28))).toBeLessThan(TUNE.linkPx);
                });
            }
        }
    });

    it('bites taut, goes slack by one link, and slack again: the middle rises and falls', () => {
        const { scene, frame } = fakeScene();
        const chains = new KeeperChains(scene, { reducedMotion: () => true });
        chains.bind('partner', body({ x: 300, y: 150 }), { body: body({ x: 120, y: 150 }) });
        frame();
        const sagOf = () => {
            const strand = chains.strandsOf('partner')[0];
            const mid = Math.floor(strand.count / 2);
            const y0 = strand.y[0];
            const y1 = strand.y[strand.count - 1];
            return strand.y[mid] - (y0 + y1) / 2;
        };
        const slack = sagOf();
        expect(slack).toBeGreaterThan(3);
        expect(chains.set('partner', 'taut')).toBe(0);
        frame();
        expect(chains.stateOf('partner')).toBe('taut');
        expect(Math.abs(sagOf())).toBeLessThan(0.5);
        chains.set('partner', 'loosened');
        frame();
        expect(chains.stateOf('partner')).toBe('loosened');
        expect(sagOf()).toBeGreaterThan(slack);
        chains.set('all', 'slack');
        frame();
        expect(sagOf()).toBeCloseTo(slack, 3);
    });

    it('eases a bite and a loosening over their time, and holds still under Reduce motion', () => {
        const { scene } = fakeScene();
        let reduced = false;
        const chains = new KeeperChains(scene, { reducedMotion: () => reduced });
        chains.bind('partner', body(), { offView: 'up' });
        expect(chains.set('partner', 'taut')).toBe(TUNE.biteMs);
        expect(chains.set('partner', 'loosened')).toBe(TUNE.loosenMs);
        reduced = true;
        expect(chains.set('partner', 'taut')).toBe(0);
        expect(chains.bind('keeper', body(), { offView: 'up' })).toBe(0);
        reduced = false;
        expect(chains.bind('keeper', body(), { offView: 'up' }, { reach: false })).toBe(0);
    });

    it('sways a slack chain from frame to frame, and not under Reduce motion', () => {
        for (const reduced of [false, true]) {
            const { scene, frame } = fakeScene();
            const chains = new KeeperChains(scene, { reducedMotion: () => reduced });
            chains.bind('partner', body({ x: 320 }), { body: body({ x: 100 }) }, { reach: false });
            const mids = Array.from({ length: 12 }, () => {
                frame(TUNE.sway.periodMs / 12);
                const strand = chains.strandsOf('partner')[0];
                return strand.y[Math.floor(strand.count / 2)].toFixed(2);
            });
            expect(new Set(mids).size > 1).toBe(!reduced);
        }
    });

    it('lets go: the links fall, fade, and the chain is gone; its Graphics goes back to the pool', () => {
        const { scene, frame, made } = fakeScene();
        const chains = new KeeperChains(scene, { reducedMotion: () => false });
        chains.bind('partner', body(), { offView: 'up' }, { reach: false });
        frame();
        expect(chains.set('partner', 'release')).toBe(TUNE.release.ms);
        expect(chains.bound('partner')).toBe(false);
        frame(TUNE.release.ms + 1);
        expect(made[0].visible).toBe(false);
        // Bound again: the pooled Graphics, not a new one.
        chains.bind('partner', body(), { offView: 'up' });
        expect(made).toHaveLength(1);
        expect(made[0].visible).toBe(true);
    });

    it('drops a chain whose body (or anchor body) has gone, and every chain when the stage comes down', () => {
        const { scene, frame, made, listeners } = fakeScene();
        const chains = new KeeperChains(scene, { reducedMotion: () => false });
        const friend = body();
        const keeper = body({ y: 60 });
        chains.bind('okidogi', friend, { body: keeper }, { joint: 'neck' });
        chains.bind('partner', body(), { body: keeper });
        friend.sprite.active = false;
        frame();
        expect(chains.ids).toEqual(['partner']);
        keeper.sprite.active = false;
        frame();
        expect(chains.ids).toEqual([]);
        chains.destroy();
        expect(made.every(g => g.destroyed)).toBe(true);
        expect(listeners.get('postupdate')?.size ?? 0).toBe(0);
    });

    it('redraws into the same buffers every frame (nothing allocated per frame)', () => {
        const { scene, frame } = fakeScene();
        const chains = new KeeperChains(scene, { reducedMotion: () => false });
        chains.bind('partner', body(), { body: body({ y: 60 }) });
        frame();
        const before = chains.strandsOf('partner').map(strand => strand.x);
        for (let i = 0; i < 30; i++) frame();
        expect(chains.strandsOf('partner').map(strand => strand.x)).toEqual(before);
        chains.strandsOf('partner').forEach((strand, i) => expect(strand.x).toBe(before[i]));
    });

    it('sorts just in front of the body it binds, and fades with it', () => {
        const { scene, frame, made } = fakeScene();
        const chains = new KeeperChains(scene, { reducedMotion: () => false });
        const partner = body({ depth: 12 });
        chains.bind('partner', partner, { offView: 'up' }, { reach: false });
        frame();
        expect(made[0].depth).toBeGreaterThan(12);
        expect(made[0].depth).toBeLessThan(12.0001);
    });

    it('keeps its states on a scene that cannot draw', () => {
        const chains = new KeeperChains({} as KeeperChainsScene, { reducedMotion: () => false });
        chains.bind('partner', body(), { offView: 'up' });
        expect(chains.set('partner', 'taut')).toBe(TUNE.biteMs);
        expect(chains.stateOf('partner')).toBe('taut');
        chains.set('partner', 'release');
        expect(chains.bound('partner')).toBe(false);
        chains.destroy();
    });
});
