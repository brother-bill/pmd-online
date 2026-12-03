import type Phaser from 'phaser';
import { WalkUpPrompt, makeWalkUpPromptClickable, pressedOnGameCanvas, walkUpFrame, withinPx } from './walk-up-prompt';
import type { WalkUpLabel, WalkUpReach, WalkUpSpot } from './walk-up-prompt';

/** A world label that records what was done to it. */
class FakeLabel {
    text: string;
    visible = true;
    x = 0;
    y = 0;
    interactive = false;
    destroyed = false;
    readonly handlers = new Map<string, (...args: unknown[]) => void>();

    constructor(text: string) {
        this.text = text;
    }

    setText(text: string) { this.text = text; return this; }
    setVisible(visible: boolean) { this.visible = visible; return this; }
    setPosition(x: number, y: number) { this.x = x; this.y = y; return this; }
    setOrigin() { return this; }
    setDepth() { return this; }
    setInteractive() { this.interactive = true; return this; }
    on(event: string, fn: (...args: unknown[]) => void) { this.handlers.set(event, fn); return this; }
    destroy() { this.destroyed = true; }

    /** A pointer press as Phaser hands it to a game object's listener. */
    press(pointer: object = {}): { stopped: boolean } {
        const event = { stopped: false, stopPropagation() { this.stopped = true; } };
        this.handlers.get('pointerdown')?.(pointer, 0, 0, event);
        return event;
    }
}

const REACH: WalkUpReach = { prompt: withinPx(48), marker: withinPx(200) };
const pelipper: WalkUpSpot = { key: 'client:a', x: 100, y: 100, label: 'Talk to Pelipper', headPx: 20 };
const kecleon: WalkUpSpot = { key: 'bazaar:shop', x: 300, y: 100, label: 'Talk to Kecleon' };

function harness(onUse = vi.fn(), announce = vi.fn()) {
    const labels: FakeLabel[] = [];
    const prompt = new WalkUpPrompt({} as Phaser.Scene, {
        promptText: label => `[E] ${label}`,
        onUse,
        announce,
        reducedMotion: true,
        makeLabel: text => {
            const label = new FakeLabel(text);
            labels.push(label);
            return label as unknown as WalkUpLabel;
        },
    });
    const promptLabel = () => labels.find(label => label.interactive);
    const markerLabels = () => labels.filter(label => !label.interactive);
    return { prompt, labels, promptLabel, markerLabels, onUse, announce };
}

describe('walkUpFrame', () => {
    it('prompts the nearest spot in reach and marks the others in marker reach', () => {
        const frame = walkUpFrame({ x: 90, y: 100 }, [pelipper, kecleon], REACH, false);
        expect(frame.prompt).toBe(pelipper);
        expect(frame.markers).toEqual([]);
        const far = walkUpFrame({ x: 200, y: 100 }, [pelipper, kecleon], REACH, false);
        expect(far.prompt).toBeNull();
        expect(far.markers).toEqual([pelipper, kecleon]);
    });

    it('shows nothing out of every reach', () => {
        expect(walkUpFrame({ x: 1000, y: 1000 }, [pelipper], REACH, false)).toEqual({ prompt: null, markers: [] });
    });

    it('shows nothing while hidden (a cutscene, a dialog) or with no leader', () => {
        expect(walkUpFrame({ x: 100, y: 100 }, [pelipper], REACH, true)).toEqual({ prompt: null, markers: [] });
        expect(walkUpFrame(null, [pelipper], REACH, false)).toEqual({ prompt: null, markers: [] });
    });

    it('never marks the spot it prompts', () => {
        const frame = walkUpFrame({ x: 110, y: 100 }, [pelipper], REACH, false);
        expect(frame.prompt).toBe(pelipper);
        expect(frame.markers).toEqual([]);
    });
});

describe('WalkUpPrompt', () => {
    it('appears within range with the device key, over the spot, and goes out of range', () => {
        const { prompt, promptLabel } = harness();
        prompt.update({ x: 400, y: 400 }, [pelipper], REACH, false);
        expect(prompt.promptShown).toBeNull();
        prompt.update({ x: 120, y: 100 }, [pelipper], REACH, false);
        expect(prompt.promptShown).toBe('[E] Talk to Pelipper');
        expect(prompt.prompted).toBe(pelipper);
        expect(promptLabel()?.x).toBe(100);
        expect(promptLabel()!.y).toBeLessThan(100 - 20);
        prompt.update({ x: 400, y: 400 }, [pelipper], REACH, false);
        expect(prompt.promptShown).toBeNull();
        expect(prompt.prompted).toBeNull();
    });

    it('a click or tap on the prompt uses the spot, and does not reach the scene underneath', () => {
        const { prompt, promptLabel, onUse } = harness();
        prompt.update({ x: 120, y: 100 }, [pelipper], REACH, false);
        const event = promptLabel()!.press();
        expect(onUse).toHaveBeenCalledWith(pelipper);
        expect(event.stopped).toBe(true);
    });

    it('a press that landed on something over the canvas (a 3D view, the HUD) is not a press on the prompt', () => {
        // Phaser hears window presses too and hit-tests them by position, so
        // the hidden 2D room's door prompt sat under a click on the 3D floor.
        const canvas = { id: 'game-canvas' };
        const overlay = { id: '3d-canvas' };
        const manager = { game: { canvas } };
        const { prompt, promptLabel, onUse } = harness();
        prompt.update({ x: 120, y: 100 }, [pelipper], REACH, false);
        const missed = promptLabel()!.press({ downElement: overlay, manager });
        expect(onUse).not.toHaveBeenCalled();
        expect(missed.stopped).toBe(false);
        const hit = promptLabel()!.press({ downElement: canvas, manager });
        expect(onUse).toHaveBeenCalledWith(pelipper);
        expect(hit.stopped).toBe(true);
    });

    it("a map's own prompt made clickable takes only presses on the canvas", () => {
        const canvas = {};
        const manager = { game: { canvas } };
        const label = new FakeLabel('[E] Leave');
        const onUse = vi.fn();
        makeWalkUpPromptClickable(label as unknown as WalkUpLabel, onUse);
        label.press({ downElement: {}, manager });
        expect(onUse).not.toHaveBeenCalled();
        label.press({ downElement: canvas, manager });
        expect(onUse).toHaveBeenCalledTimes(1);
    });

    it('pressedOnGameCanvas: the canvas, or a pointer that names no element or canvas', () => {
        const canvas = {};
        expect(pressedOnGameCanvas({ downElement: canvas, manager: { game: { canvas } } })).toBe(true);
        expect(pressedOnGameCanvas({ downElement: {}, manager: { game: { canvas } } })).toBe(false);
        expect(pressedOnGameCanvas({ downElement: null, manager: { game: { canvas } } })).toBe(true);
        expect(pressedOnGameCanvas({ downElement: {} })).toBe(true);
        expect(pressedOnGameCanvas(undefined)).toBe(true);
    });

    it('the key uses the prompted spot, and does nothing with none prompted', () => {
        const { prompt, onUse } = harness();
        expect(prompt.use()).toBe(false);
        prompt.update({ x: 120, y: 100 }, [pelipper], REACH, false);
        expect(prompt.use()).toBe(true);
        expect(onUse).toHaveBeenCalledWith(pelipper);
    });

    it('hides the prompt and every marker during a cutscene, and brings them back after', () => {
        const { prompt, markerLabels, onUse } = harness();
        prompt.update({ x: 120, y: 100 }, [pelipper, kecleon], REACH, false);
        expect(prompt.promptShown).not.toBeNull();
        expect(prompt.markersShown).toBe(1);
        prompt.update({ x: 120, y: 100 }, [pelipper, kecleon], REACH, true);
        expect(prompt.promptShown).toBeNull();
        expect(prompt.markersShown).toBe(0);
        expect(markerLabels().every(marker => !marker.visible)).toBe(true);
        expect(prompt.use()).toBe(false);
        expect(onUse).not.toHaveBeenCalled();
        prompt.update({ x: 120, y: 100 }, [pelipper, kecleon], REACH, false);
        expect(prompt.promptShown).toBe('[E] Talk to Pelipper');
    });

    it('draws a marker over a spot from farther away than the prompt', () => {
        const { prompt, markerLabels } = harness();
        prompt.update({ x: 220, y: 100 }, [pelipper, kecleon], REACH, false);
        expect(prompt.promptShown).toBeNull();
        expect(prompt.markersShown).toBe(2);
        expect(markerLabels().map(marker => marker.text)).toEqual(['!', '!']);
        expect(markerLabels()[0].x).toBe(100);
    });

    it('announces each spot once as it comes into reach', () => {
        const { prompt, announce } = harness();
        prompt.update({ x: 120, y: 100 }, [pelipper], REACH, false);
        prompt.update({ x: 121, y: 100 }, [pelipper], REACH, false);
        expect(announce).toHaveBeenCalledTimes(1);
        expect(announce).toHaveBeenCalledWith(pelipper);
        prompt.update({ x: 400, y: 400 }, [pelipper], REACH, false);
        prompt.update({ x: 120, y: 100 }, [pelipper], REACH, false);
        expect(announce).toHaveBeenCalledTimes(2);
    });

    it('follows the device: the words are re-asked each frame', () => {
        let device = 'E';
        const labels: FakeLabel[] = [];
        const prompt = new WalkUpPrompt({} as Phaser.Scene, {
            promptText: label => `[${device}] ${label}`,
            onUse: () => undefined,
            makeLabel: text => {
                const label = new FakeLabel(text);
                labels.push(label);
                return label as unknown as WalkUpLabel;
            },
        });
        prompt.update({ x: 120, y: 100 }, [pelipper], REACH, false);
        device = 'Ⓐ';
        prompt.update({ x: 120, y: 100 }, [pelipper], REACH, false);
        expect(prompt.promptShown).toBe('[Ⓐ] Talk to Pelipper');
    });

    it('destroy takes every label down and stops answering', () => {
        const { prompt, labels, onUse } = harness();
        prompt.update({ x: 220, y: 100 }, [pelipper, kecleon], REACH, false);
        prompt.update({ x: 120, y: 100 }, [pelipper, kecleon], REACH, false);
        prompt.destroy();
        expect(labels.every(label => label.destroyed)).toBe(true);
        expect(prompt.use()).toBe(false);
        expect(onUse).not.toHaveBeenCalled();
    });
});
