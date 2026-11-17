import type Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { addWorldText } from '../../../shared/lib/canvas-text/canvas-text';
import { makeWorldTextReadable } from '../../../shared/lib/canvas-text/screen-text-size';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';
import type { InputDeviceService } from '../../../core/services/input/input-device.service';

/**
 * The front door's one call to action: the boot gate's "Tap to begin" /
 * "Press any key" (PreloaderScene) and the title screen's "Tap to start" /
 * "Press Enter" (TitleScene). One look for both, because they are the same
 * line a moment apart.
 *
 * Hub UI audit 2026-11-06: on a phone the gate's line read dim grey and
 * small. It blinked down to a quarter alpha, which over the night blue is
 * 2.2:1, and it drew at the readable floor every label shares. So:
 *
 * - **White on a heavy dark outline**, the title prompt's look, so the
 *   contrast is carried by the outline wherever it lands (the gate's night
 *   blue, the title's painting).
 * - **A gentle pulse, not a blink**: alpha never goes below
 *   `BALANCE.titleSequence.pulseMinAlpha`, where the line still reads at
 *   4.5:1 or better against its outline on any background
 *   (`front-door-prompt.spec.ts` sweeps it). Held still at full alpha under
 *   reduced motion.
 * - **A bigger floor than other labels** (`promptMinCssPx`), since it is the
 *   one thing on the screen the player has to read to get in. A desktop
 *   already draws it above that, so it is unchanged there.
 */
export const FRONT_DOOR_PROMPT_STYLE = {
    color: '#ffffff',
    align: 'center',
    stroke: '#1d1f3e',
    strokeThickness: 6,
} as const satisfies Phaser.Types.GameObjects.Text.TextStyle;

/** The prompt, centred on (x, y), held to the prompt's own readable floor. */
export function addFrontDoorPrompt(
    scene: Phaser.Scene,
    x: number,
    y: number,
    text: string,
    sizeWorldPx: number,
): Phaser.GameObjects.Text {
    const label = addWorldText(scene, 1, x, y, text, sizeWorldPx, { ...FRONT_DOOR_PROMPT_STYLE });
    return makeWorldTextReadable(label, BALANCE.titleSequence.promptMinCssPx).setOrigin(0.5);
}

/**
 * The pulse, from full alpha down to `pulseMinAlpha` and back. Returns the
 * tween, or null under reduced motion, where the line stays at full alpha.
 */
export function pulseFrontDoorPrompt(
    scene: Phaser.Scene,
    label: Phaser.GameObjects.Text,
): Phaser.Tweens.Tween | null {
    label.setAlpha(1);
    if (prefersReducedMotion()) return null;
    return scene.tweens.add({
        targets: label,
        alpha: { from: 1, to: BALANCE.titleSequence.pulseMinAlpha },
        duration: BALANCE.titleSequence.pulseMs / 2,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
    });
}

/** The three wordings of a prompt, one per input device. */
export interface FrontDoorWordings {
    keyboard: string;
    gamepad: string;
    touch: string;
}

/**
 * The wording for the device the player is on. Before the first tap the input
 * service still defaults to keyboard, so a coarse pointer (a phone) already
 * says "Tap" rather than ask for a key it does not have.
 */
export function frontDoorPromptText(
    inputDevice: { device(): string; choose: InputDeviceService['choose'] },
    words: FrontDoorWordings,
    coarsePointer = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches,
): string {
    if (inputDevice.device() === 'keyboard' && coarsePointer) return words.touch;
    return inputDevice.choose(words.keyboard, words.gamepad, words.touch);
}

export interface GateLayoutInput {
    /** The prompt's authored centre. */
    gateY: number;
    /** The status line's centre and drawn height ("Ready" by now). */
    statusY: number;
    statusHeight: number;
    /** The prompt's drawn height. */
    promptHeight: number;
    /** The game's height; the prompt never runs past it. */
    screenHeight: number;
    /** The least space between the two lines, and between the prompt and the edge. */
    gap: number;
}

/**
 * Where the boot gate's prompt goes once a phone has raised it and the status
 * line above it. It keeps its authored centre while that fits, then sits a
 * gap under the status line, and it never runs off the bottom edge. When the
 * two cannot both fit (the fallback face's Japanese is half again as big as
 * Pokemon-MD's Latin), the status line gives way: it says "Ready", which the
 * prompt itself already says.
 */
export function gateLayout(input: GateLayoutInput): { promptY: number; statusShown: boolean } {
    const half = input.promptHeight / 2;
    const lowest = input.screenHeight - input.gap - half;
    const underStatus = input.statusY + input.statusHeight / 2 + input.gap + half;
    const promptY = Math.max(input.gateY, underStatus);
    if (promptY <= lowest + 1e-9) return { promptY, statusShown: true };
    return { promptY: Math.max(Math.min(input.gateY, lowest), input.statusY), statusShown: false };
}
