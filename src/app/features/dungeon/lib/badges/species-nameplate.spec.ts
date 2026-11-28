import { describe, expect, it } from 'vitest';
import type Phaser from 'phaser';

import { BALANCE } from '../../../../shared/config/balance.config';
import { requestedWorldTextSizeOf } from '../../../../shared/lib/canvas-text/canvas-text';
import { isReadableWorldText } from '../../../../shared/lib/canvas-text/screen-text-size';
import { getPMDSpriteInfo } from '../../../../shared/lib/pokemon-data';
import { chatBubbleAnchor } from '../../../multiplayer/lib/chat/bubble-anchor';
import { overheadStackFor } from '../../../multiplayer/lib/chat/overhead-stack';
import { nameplateIfPlaceholder, placeholderNameOf, type NameplateAnchor } from './species-nameplate';

/**
 * The name over a body drawn as the placeholder (owner R7, point 167): a
 * boss with no sprite on the CDN stands as the Substitute doll, and its
 * species name is written over it so the player knows who they face.
 */

interface FakeLabel {
    text: string;
    style: Record<string, unknown> & { resolution: number };
    x: number;
    y: number;
    alpha: number;
    visible: boolean;
    depth: number;
    originY: number;
    scaleX: number;
    scaleY: number;
    active: boolean;
    displayHeight: number;
    scene: object | null;
    vertexRoundMode?: unknown;
    setText(text: string): FakeLabel;
    setResolution(r: number): FakeLabel;
    setScale(x: number, y: number): FakeLabel;
    setOrigin(x: number, y: number): FakeLabel;
    setPosition(x: number, y: number): FakeLabel;
    setAlpha(a: number): FakeLabel;
    setVisible(v: boolean): FakeLabel;
    setDepth(d: number): FakeLabel;
    once(event: string, fn: () => void): void;
    destroy(): void;
}

/** A scene double with the frame events and the `add.text` the readable label is made through. */
function fakeScene() {
    const listeners = new Map<string, Set<() => void>>();
    const labels: FakeLabel[] = [];
    const scene = {
        cameras: { main: { zoom: 3 } },
        events: {
            on: (event: string, fn: () => void) => { (listeners.get(event) ?? listeners.set(event, new Set()).get(event)!).add(fn); },
            off: (event: string, fn: () => void) => { listeners.get(event)?.delete(fn); },
        },
        add: {
            text: (x: number, y: number, text: string, style: FakeLabel['style']) => {
                const onDestroy: (() => void)[] = [];
                const label: FakeLabel = {
                    text, style: { ...style }, x, y, alpha: 1, visible: true, depth: 0, originY: 0,
                    scaleX: 1, scaleY: 1, active: true, displayHeight: 12, scene,
                    setText: t => { label.text = t; return label; },
                    setResolution: r => { label.style.resolution = r; return label; },
                    setScale: (sx, sy) => { label.scaleX = sx; label.scaleY = sy; return label; },
                    setOrigin: (_ox, oy) => { label.originY = oy; return label; },
                    setPosition: (nx, ny) => { label.x = nx; label.y = ny; return label; },
                    setAlpha: a => { label.alpha = a; return label; },
                    setVisible: v => { label.visible = v; return label; },
                    setDepth: d => { label.depth = d; return label; },
                    once: (event, fn) => { if (event === 'destroy') onDestroy.push(fn); },
                    destroy: () => { label.scene = null; label.active = false; onDestroy.splice(0).forEach(fn => fn()); },
                };
                labels.push(label);
                return label;
            },
        },
    };
    const frame = () => { for (const fn of [...(listeners.get('postupdate') ?? [])]) fn(); };
    const listening = () => listeners.get('postupdate')?.size ?? 0;
    return { scene: scene as unknown as Phaser.Scene, frame, listening, labels };
}

function fakeAnchor(scene: Phaser.Scene) {
    const destroyListeners = new Set<() => void>();
    const anchor = {
        x: 120.4,
        y: 240.6,
        alpha: 1,
        visible: true,
        depth: 7,
        height: 32,
        displayOriginY: 16,
        scaleY: 1,
        texture: { key: '__DEFAULT', frames: {}, getSourceImage: () => null },
        scene: scene as object | undefined,
        once: (event: string, fn: () => void) => { if (event === 'destroy') destroyListeners.add(fn); },
        off: (event: string, fn: () => void) => { if (event === 'destroy') destroyListeners.delete(fn); },
        destroy: () => {
            anchor.scene = undefined;
            for (const fn of [...destroyListeners]) fn();
        },
    };
    return anchor;
}

describe('placeholderNameOf', () => {
    it('names a species with no sprite, by the name the combat log uses', () => {
        for (const species of ['Okidogi', 'Glastrier', 'Zarude', 'Wo-Chien', 'Chien-Pao']) {
            expect(getPMDSpriteInfo(species).hasSprite, species).toBe(false);
            expect(placeholderNameOf(species)).toBe(species);
        }
    });

    it('names nothing that has its own sprite', () => {
        for (const species of ['Ho-Oh', 'Pecharunt', 'Munkidori', 'Fezandipiti', 'Pikachu']) {
            expect(getPMDSpriteInfo(species).hasSprite, species).toBe(true);
            expect(placeholderNameOf(species)).toBeNull();
        }
        expect(placeholderNameOf('')).toBeNull();
    });
});

describe('SpeciesNameplate', () => {
    it('writes the name as readable world text, bottom-anchored, at the balance size', () => {
        const { scene, labels } = fakeScene();
        const plate = nameplateIfPlaceholder(scene, fakeAnchor(scene) as unknown as NameplateAnchor, 'Okidogi');
        expect(plate?.name).toBe('Okidogi');
        expect(labels).toHaveLength(1);
        expect(labels[0].text).toBe('Okidogi');
        expect(isReadableWorldText(labels[0])).toBe(true);
        expect(requestedWorldTextSizeOf(labels[0])).toBe(BALANCE.speciesNameplateWorldPx);
        expect(labels[0].originY).toBe(1);
    });

    it('makes no label over a species with a sprite, nor over a body already gone', () => {
        const { scene, labels } = fakeScene();
        expect(nameplateIfPlaceholder(scene, fakeAnchor(scene) as unknown as NameplateAnchor, 'Ho-Oh')).toBeNull();
        const gone = fakeAnchor(scene);
        gone.scene = undefined;
        expect(nameplateIfPlaceholder(scene, gone as unknown as NameplateAnchor, 'Okidogi')).toBeNull();
        expect(nameplateIfPlaceholder(scene, null, 'Okidogi')).toBeNull();
        expect(labels).toHaveLength(0);
    });

    it("sits at the head of the body's overhead stack, above it in depth, and follows it every frame", () => {
        const { scene, frame, labels } = fakeScene();
        const anchor = fakeAnchor(scene);
        const plate = nameplateIfPlaceholder(scene, anchor as unknown as NameplateAnchor, 'Okidogi')!;
        const label = labels[0];
        const head = chatBubbleAnchor(anchor as unknown as NameplateAnchor);
        expect({ x: label.x, y: label.y }).toEqual({ x: Math.round(head.x), y: Math.round(head.y) });
        expect(label.depth).toBe(anchor.depth + 1);

        anchor.x = 200;
        anchor.y = 300;
        anchor.depth = 11;
        frame();
        const moved = chatBubbleAnchor(anchor as unknown as NameplateAnchor);
        expect({ x: label.x, y: label.y }).toEqual({ x: Math.round(moved.x), y: Math.round(moved.y) });
        expect(label.depth).toBe(12);

        // A later item (a badge row, a bubble) stacks ABOVE the name.
        const stack = overheadStackFor(anchor as unknown as NameplateAnchor);
        const badgeRow = {};
        stack.show(badgeRow, 16);
        expect(stack.position(badgeRow).y).toBeLessThan(label.y - label.displayHeight + 1);
        stack.remove(badgeRow);
        plate.destroy();
    });

    it("mirrors the body's alpha and visibility", () => {
        const { scene, frame, labels } = fakeScene();
        const anchor = fakeAnchor(scene);
        nameplateIfPlaceholder(scene, anchor as unknown as NameplateAnchor, 'Okidogi');
        const label = labels[0];
        anchor.alpha = 0.4;
        frame();
        expect(label).toMatchObject({ alpha: 0.4, visible: true });
        anchor.visible = false;
        frame();
        expect(label.visible).toBe(false);
        anchor.visible = true;
        anchor.alpha = 0;
        frame();
        expect(label.visible).toBe(false);
    });

    it('goes with its body: the label is destroyed and the frame listener removed', () => {
        const { scene, listening, labels } = fakeScene();
        const anchor = fakeAnchor(scene);
        const plate = nameplateIfPlaceholder(scene, anchor as unknown as NameplateAnchor, 'Glastrier')!;
        expect(listening()).toBe(1);
        anchor.destroy();
        expect(plate.isDestroyed).toBe(true);
        expect(labels[0].scene).toBeNull();
        expect(listening()).toBe(0);
        plate.destroy(); // twice is nothing
    });
});
