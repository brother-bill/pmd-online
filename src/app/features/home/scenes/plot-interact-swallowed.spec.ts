import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';

/**
 * `homeInteract().swallowed`, what an e2e waits on before it presses E in a
 * house. It must hold for as long as the key would do nothing.
 */

function setup(over: Record<string, unknown> = {}) {
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        dialogBusy: false,
        departing: false,
        visitBusy: false,
        isUiCaptured: () => false,
        interiorOpen: true,
        interiorEnteredAt: 0,
        ...over,
    });
    return (scene as unknown as { interactSwallowed: boolean }).interactSwallowed;
}

describe('PlotScene: is the interact key swallowed', () => {
    beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
    afterEach(() => void vi.useRealTimers());

    it('is not, standing in a staged room', () => {
        expect(setup()).toBe(false);
    });

    it('is, for every guard interact() asks: a captured UI, a dialog, a visit, a walk out, the door just opened', () => {
        expect(setup({ isUiCaptured: () => true })).toBe(true);
        expect(setup({ dialogBusy: true })).toBe(true);
        expect(setup({ visitBusy: true })).toBe(true);
        expect(setup({ departing: true })).toBe(true);
        expect(setup({ interiorEnteredAt: 1_000_000 - 100 })).toBe(true);
    });

    it('is not, outside, whenever a door last opened', () => {
        expect(setup({ interiorOpen: false, interiorEnteredAt: 1_000_000 })).toBe(false);
    });
});
