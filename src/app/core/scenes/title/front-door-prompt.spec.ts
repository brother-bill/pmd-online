import { afterEach, describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { BOOT_BACKGROUND } from '../../../shared/config/title-registry';
import { contrastRatio, mixHex } from '../../../shared/config/type-colours.config';
import { setReducedMotionOverride } from '../../../shared/lib/motion/reduced-motion';
import { FRONT_DOOR_PROMPT_STYLE, frontDoorPromptText, gateLayout, pulseFrontDoorPrompt } from './front-door-prompt';

/**
 * The front door's prompt (hub UI audit 2026-11-06: the boot gate's "Tap to
 * begin" read dim grey on a phone). Whatever the pulse is doing, the line
 * reads at 4.5:1 or better.
 */
describe('front-door prompt', () => {
    afterEach(() => setReducedMotionOverride(undefined));

    /** The line at `alpha` over `background`: its white fill against its own outline. */
    function lineContrast(alpha: number, background: string): number {
        return contrastRatio(
            mixHex(FRONT_DOOR_PROMPT_STYLE.color, background, alpha),
            mixHex(FRONT_DOOR_PROMPT_STYLE.stroke, background, alpha),
        );
    }

    /** A 6-step sweep of the RGB cube: the title's painting can be anything. */
    function backgrounds(): string[] {
        const steps = [0, 51, 102, 153, 204, 255];
        const hex = (v: number) => v.toString(16).padStart(2, '0');
        return steps.flatMap(r => steps.flatMap(g => steps.map(b => `#${hex(r)}${hex(g)}${hex(b)}`)));
    }

    it('reads at 4.5:1 or better at the dimmest point of its pulse, over any background', () => {
        const worst = Math.min(...backgrounds().map(bg => lineContrast(BALANCE.titleSequence.pulseMinAlpha, bg)));
        expect(worst).toBeGreaterThanOrEqual(4.5);
    });

    it("reads at 4.5:1 or better against the boot's night blue itself, outline aside", () => {
        const fill = mixHex(FRONT_DOOR_PROMPT_STYLE.color, BOOT_BACKGROUND, BALANCE.titleSequence.pulseMinAlpha);
        expect(contrastRatio(fill, BOOT_BACKGROUND)).toBeGreaterThanOrEqual(4.5);
    });

    it('the old blink to a quarter alpha is what failed', () => {
        const fill = mixHex('#ffffff', BOOT_BACKGROUND, 0.25);
        expect(contrastRatio(fill, BOOT_BACKGROUND)).toBeLessThan(4.5);
    });

    it('is raised above the floor every other label has', () => {
        expect(BALANCE.titleSequence.promptMinCssPx).toBeGreaterThan(BALANCE.canvasTextMinCssPx);
    });

    function sceneDouble() {
        const add = vi.fn((config: unknown) => config);
        const label = { alpha: 0, setAlpha(value: number) { this.alpha = value; return this; } };
        const scene = { tweens: { add } } as unknown as Phaser.Scene;
        return { scene, add, label: label as unknown as Phaser.GameObjects.Text & { alpha: number } };
    }

    it('pulses gently between full alpha and the floor, forever', () => {
        setReducedMotionOverride(false);
        const { scene, add, label } = sceneDouble();
        pulseFrontDoorPrompt(scene, label);
        expect(label.alpha).toBe(1);
        expect(add).toHaveBeenCalledWith(expect.objectContaining({
            targets: label,
            alpha: { from: 1, to: BALANCE.titleSequence.pulseMinAlpha },
            duration: BALANCE.titleSequence.pulseMs / 2,
            yoyo: true,
            repeat: -1,
        }));
    });

    it('holds still at full alpha under reduced motion', () => {
        setReducedMotionOverride(true);
        const { scene, add, label } = sceneDouble();
        expect(pulseFrontDoorPrompt(scene, label)).toBeNull();
        expect(label.alpha).toBe(1);
        expect(add).not.toHaveBeenCalled();
    });

    const words = { keyboard: 'Press any key', gamepad: 'Press START', touch: 'Tap to begin' };
    const device = (current: 'keyboard' | 'gamepad' | 'touch') => ({
        device: () => current,
        choose: (keyboard: string, gamepad: string, touch = '') =>
            current === 'touch' ? touch : current === 'gamepad' ? gamepad : keyboard,
    });

    it('says Tap on a phone before its first tap, and follows the device after', () => {
        expect(frontDoorPromptText(device('keyboard'), words, true)).toBe('Tap to begin');
        expect(frontDoorPromptText(device('keyboard'), words, false)).toBe('Press any key');
        expect(frontDoorPromptText(device('gamepad'), words, true)).toBe('Press START');
        expect(frontDoorPromptText(device('touch'), words, false)).toBe('Tap to begin');
    });

    describe('gateLayout', () => {
        const base = { gateY: 900, statusY: 812, screenHeight: 1080, gap: 12 };

        it('keeps the authored centre on a desktop, where neither line was raised', () => {
            expect(gateLayout({ ...base, statusHeight: 32, promptHeight: 48 })).toEqual({ promptY: 900, statusShown: true });
        });

        it('sits a gap under a raised status line on a small phone', () => {
            const at = gateLayout({ ...base, statusHeight: 96, promptHeight: 128 });
            expect(at.statusShown).toBe(true);
            expect(at.promptY - 64).toBe(812 + 48 + 12);
        });

        it('never runs off the bottom; "Ready" gives way when both cannot fit', () => {
            const at = gateLayout({ ...base, statusHeight: 96, promptHeight: 220 });
            expect(at.statusShown).toBe(false);
            expect(at.promptY + 110).toBeLessThanOrEqual(1080 - 12);
        });
    });
});

