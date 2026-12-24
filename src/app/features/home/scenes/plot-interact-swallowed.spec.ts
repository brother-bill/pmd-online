import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';

/**
 * `homeInteract().swallowed`, what an e2e waits on before it presses E in a
 * house. It must hold for as long as the key would do nothing: the editor
 * closing on the yard names the main room first and restages it a beat
 * later, and an E in between found no door (`base-terrain.spec.ts`, nightly
 * 2026-12-21, which then waited out its 90s in the room).
 */
const MAIN = { id: 'main', w: 12, h: 8, placed: [] };

function setup(over: Record<string, unknown> = {}) {
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        dialogBusy: false,
        departing: false,
        visitBusy: false,
        isUiCaptured: () => false,
        interiorOpen: true,
        interiorEnteredAt: 0,
        stagedRoom: { id: 'main', w: 12, h: 8 },
        viewRoom: () => MAIN,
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

    it('is, while the room on view is not the one staged', () => {
        expect(setup({ stagedRoom: { id: 'exterior', w: 7, h: 7 } })).toBe(true);
        expect(setup({ stagedRoom: undefined })).toBe(true);
    });

    it('is, for every guard interact() asks: a captured UI, a dialog, a visit, a walk out, the door just opened', () => {
        expect(setup({ isUiCaptured: () => true })).toBe(true);
        expect(setup({ dialogBusy: true })).toBe(true);
        expect(setup({ visitBusy: true })).toBe(true);
        expect(setup({ departing: true })).toBe(true);
        expect(setup({ interiorEnteredAt: 1_000_000 - 100 })).toBe(true);
    });

    it('is not, outside, whatever room was last staged', () => {
        expect(setup({ interiorOpen: false, stagedRoom: undefined })).toBe(false);
    });
});
