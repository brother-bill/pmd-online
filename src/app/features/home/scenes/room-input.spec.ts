import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    DOOR_PRESS_GUARDS, DoorStepTimeout, boundDoorStep, doorPressRefusal, doorRefusalBreadcrumb,
} from './room-input';
import { domOwnsKey } from '../../../shared/lib/input/scope-phaser-keyboard';

describe('boundDoorStep: a step of a door walk that may not wait for good (#6016)', () => {
    afterEach(() => vi.useRealTimers());

    it('passes a step that settles in time through, value or rejection alike', async () => {
        await expect(boundDoorStep('step', Promise.resolve(7), 100)).resolves.toBe(7);
        const failure = new Error('view failed');
        await expect(boundDoorStep('step', Promise.reject(failure), 100)).rejects.toBe(failure);
    });

    it('fails a step that never settles once its time is up, naming it', async () => {
        vi.useFakeTimers();
        const waiting = boundDoorStep('Camp3dWalkService.leavePlot', new Promise<void>(() => undefined), 500);
        const verdict = expect(waiting).rejects.toMatchObject({ name: 'DoorStepTimeout', step: 'Camp3dWalkService.leavePlot', ms: 500 });
        await vi.advanceTimersByTimeAsync(499);
        let settled = false;
        void waiting.catch(() => { settled = true; });
        await Promise.resolve();
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        await verdict;
        await expect(waiting).rejects.toBeInstanceOf(DoorStepTimeout);
    });
});

describe('doorPressRefusal: which guard refused a press on the front door', () => {
    it('names the guards, in the order they are asked', () => {
        expect(DOOR_PRESS_GUARDS).toEqual(['departing', 'dialogBusy', 'visitBusy', 'editorOpen', 'uiCaptured', 'sitting']);
    });

    it('is the first guard that holds, and reads none after it', () => {
        const later = vi.fn(() => true);
        expect(doorPressRefusal({ departing: () => false, dialogBusy: () => true, uiCaptured: later })).toBe('dialogBusy');
        expect(later).not.toHaveBeenCalled();
        // The editor is UI capture too: it is named as itself.
        expect(doorPressRefusal({ editorOpen: () => true, uiCaptured: () => true })).toBe('editorOpen');
        for (const guard of DOOR_PRESS_GUARDS) expect(doorPressRefusal({ [guard]: () => true })).toBe(guard);
    });

    it('is null when every guard lets the press through, or none is asked', () => {
        expect(doorPressRefusal({ departing: () => false, sitting: () => false })).toBeNull();
        expect(doorPressRefusal({})).toBeNull();
    });

    it('records the guard and nothing else', () => {
        expect(doorRefusalBreadcrumb('departing', 1_765_000_000_000)).toEqual({
            category: 'home.door',
            message: 'front door press refused',
            timestamp: 1_765_000_000,
            data: { guard: 'departing' },
        });
    });
});

describe('a key pressed with a control focused', () => {
    const press = (html: string, key: string): KeyboardEvent => {
        document.body.innerHTML = html;
        const event = new KeyboardEvent('keydown', { key, bubbles: true });
        document.body.firstElementChild!.dispatchEvent(event);
        return event;
    };

    afterEach(() => { document.body.innerHTML = ''; });

    it('leaves a clicked button only the keys that press it, so the door still opens', () => {
        expect(domOwnsKey(press('<button type="button">Zoom in</button>', 'e'))).toBe(false);
        expect(domOwnsKey(press('<button type="button">Zoom in</button>', 'Enter'))).toBe(true);
        expect(domOwnsKey(press('<button type="button">Zoom in</button>', ' '))).toBe(true);
    });

    it('leaves a text field every key, and the game its own canvas', () => {
        expect(domOwnsKey(press('<input>', 'e'))).toBe(true);
        expect(domOwnsKey(press('<canvas></canvas>', 'e'))).toBe(false);
    });
});
