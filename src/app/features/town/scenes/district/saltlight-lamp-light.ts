import Phaser from 'phaser';
import type { BackdropPoint, HeldBlack } from '../../../story/scenes/story-staging';
import { SALTLIGHT_LAMP } from './act2-landing-cutscenes';

/**
 * Saltlight's lamp, lit ON the `saltlight-dusk` painting (A2-5e, owner R17
 * point 60: "it should be animated/show the glow"): a halo round the
 * lantern room and a beam that turns over the sea, both pinned on the
 * painting through `HeldBlack.place`, so they sit at the lamp at any zoom
 * and fade with the painting when it lifts.
 *
 * No new art: both textures are drawn here, once per texture manager, in
 * painting pixels and NEAREST-sampled like the painting, with the flat
 * bands the art uses rather than an airbrushed falloff (the same reason as
 * `lampGlowTexture`).
 */

/** The lantern room's lit glass on the painting (painting px): the 2×2 bright pixels at (99..100, 13..14). */
export const SALTLIGHT_LAMP_AT: BackdropPoint = { x: 100, y: 14 };

export const SALTLIGHT_LIGHT = {
    /** The halo's radius (painting px) and its bands, inside out: each band's outer edge (0..1 of the radius) and alpha. */
    haloRadius: 16,
    haloBands: [
        { to: 0.3, alpha: 0.85 },
        { to: 0.6, alpha: 0.42 },
        { to: 1, alpha: 0.18 },
    ],
    /** The beam (painting px): its length out over the sea, and its half-height at the lamp and at the far end. */
    beamLength: 132,
    beamHalfNear: 1,
    beamHalfFar: 7,
    /** The beam's alpha at the lamp, falling off along its length in this many steps. */
    beamAlpha: 0.5,
    beamSteps: 4,
    /** Coming up: the halo blooms from this share of its size over `lightMs`; the beam follows. */
    bloomFrom: 0.3,
    lightMs: 900,
    beamInMs: 700,
    /** One half-turn of the lens (the beam from one side to the other), and the halo's breath. */
    sweepMs: 2600,
    pulseScale: 1.12,
    pulseMs: 1300,
    /** The second bell: the light dips, as it always guttered there, and comes back. */
    dipAlpha: 0.45,
    dipMs: 260,
    recoverMs: 700,
    /** Above Ampharos on the painting (`place`'s depth within the painting's band). */
    depth: 0.3,
} as const;

const HALO_KEY = `saltlight-lamp-halo:${SALTLIGHT_LIGHT.haloRadius}:${SALTLIGHT_LAMP.toString(16)}`;
const BEAM_KEY = `saltlight-lamp-beam:${SALTLIGHT_LIGHT.beamLength}:${SALTLIGHT_LAMP.toString(16)}`;

/** The halo's alpha at a distance `d` (0..1 of the radius) from the lamp: one band's flat value, none past the edge. */
export function haloAlpha(d: number): number {
    return SALTLIGHT_LIGHT.haloBands.find(band => d < band.to)?.alpha ?? 0;
}

/** The beam's alpha at `x` painting px out from the lamp, `dy` px off its axis: banded along the length, none outside the wedge. */
export function beamAlpha(x: number, dy: number): number {
    const L = SALTLIGHT_LIGHT;
    if (x < 0 || x >= L.beamLength) return 0;
    const t = x / L.beamLength;
    if (Math.abs(dy) >= L.beamHalfNear + (L.beamHalfFar - L.beamHalfNear) * t) return 0;
    const step = Math.floor(t * L.beamSteps);
    return L.beamAlpha * (1 - step / L.beamSteps);
}

function paint(
    textures: Phaser.Textures.TextureManager,
    key: string,
    width: number,
    height: number,
    alphaAt: (x: number, y: number) => number,
): string | null {
    if (textures.exists(key)) return key;
    const canvas = textures.createCanvas(key, width, height);
    if (!canvas) return null;
    const ctx = canvas.getContext();
    const image = ctx.createImageData(width, height);
    const [r, g, b] = [(SALTLIGHT_LAMP >> 16) & 255, (SALTLIGHT_LAMP >> 8) & 255, SALTLIGHT_LAMP & 255];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            image.data.set([r, g, b, Math.round(alphaAt(x, y) * 255)], (y * width + x) * 4);
        }
    }
    ctx.putImageData(image, 0, 0);
    canvas.refresh();
    canvas.setFilter(Phaser.Textures.FilterMode.NEAREST);
    return key;
}

/** The halo and beam textures, drawn on first use; null where the manager cannot make a canvas. */
export function saltlightLampTextures(textures: Phaser.Textures.TextureManager): { halo: string; beam: string } | null {
    const L = SALTLIGHT_LIGHT;
    const size = L.haloRadius * 2;
    const halo = paint(textures, HALO_KEY, size, size, (x, y) =>
        haloAlpha(Math.hypot(x + 0.5 - L.haloRadius, y + 0.5 - L.haloRadius) / L.haloRadius),
    );
    const beamHeight = L.beamHalfFar * 2;
    const beam = paint(textures, BEAM_KEY, L.beamLength, beamHeight, (x, y) => beamAlpha(x + 0.5, y + 0.5 - L.beamHalfFar));
    return halo && beam ? { halo, beam } : null;
}

/** The lamp, lit on the painting. */
export interface SaltlightLamp {
    readonly halo: Phaser.GameObjects.Image;
    readonly beam: Phaser.GameObjects.Image;
    /** The second bell: a dip where it always went out, and back up (nothing under reduced motion). Resolves once it holds. */
    holdThroughBell(): Promise<void>;
    /** Stop the turning and the breathing (the held black destroys the images). */
    stop(): void;
}

/**
 * Light the lamp on `held`'s painting: the halo blooms at `SALTLIGHT_LAMP_AT`,
 * the beam comes up and turns, the halo breathes. Under `still` (reduced
 * motion) both are simply there, lit and steady, and the beam points out
 * over the sea. Null on plain black (nothing to pin the light to: the caller
 * flares the screen instead) or where no texture can be drawn.
 */
export async function lightSaltlightLamp(scene: Phaser.Scene, held: HeldBlack, still: boolean): Promise<SaltlightLamp | null> {
    if (!held.hasBackdrop || !scene.textures) return null;
    const keys = saltlightLampTextures(scene.textures);
    if (!keys) return null;
    const L = SALTLIGHT_LIGHT;
    const at = SALTLIGHT_LAMP_AT;
    const glow = (key: string) => scene.add.image(0, 0, key).setBlendMode(Phaser.BlendModes.ADD);
    const halo = glow(keys.halo);
    const beam = glow(keys.beam).setOrigin(0, 0.5);
    let stopped = false;

    // `place` sets the image's scale before its first await, so the bloom
    // can start from a share of it in the same tick.
    const haloIn = held.place(halo, at, { inMs: still ? 0 : L.lightMs, depth: L.depth });
    const haloScale = halo.scaleX;
    if (!still) {
        halo.setScale(haloScale * L.bloomFrom);
        scene.tweens.add({ targets: halo, scaleX: haloScale, scaleY: haloScale, duration: L.lightMs, ease: 'Quad.easeOut' });
    }
    if (!(await haloIn)) {
        // The painting went first: `place` struck the halo, and the beam was never placed.
        beam.destroy();
        return null;
    }
    if (!(await held.place(beam, at, { inMs: still ? 0 : L.beamInMs, depth: L.depth - 0.05 }))) return null;
    const beamScale = beam.scaleX;

    if (!still) {
        // A turning lens seen from the side: the beam's reach is cos(angle),
        // which is exactly a sine-eased swing between its two sides.
        scene.tweens.add({ targets: beam, scaleX: -beamScale, duration: L.sweepMs, ease: 'Sine.easeInOut', yoyo: true, repeat: -1 });
        scene.tweens.add({
            targets: halo,
            scaleX: haloScale * L.pulseScale,
            scaleY: haloScale * L.pulseScale,
            duration: L.pulseMs,
            ease: 'Sine.easeInOut',
            yoyo: true,
            repeat: -1,
        });
    }

    const tween = (props: object, duration: number) =>
        new Promise<void>(resolve => {
            scene.tweens.add({ targets: [halo, beam], ...props, duration, ease: 'Sine.easeInOut', onComplete: () => resolve() });
        });

    return {
        halo,
        beam,
        holdThroughBell: async () => {
            if (still || stopped || !halo.active) return;
            await tween({ alpha: L.dipAlpha }, L.dipMs);
            if (stopped || !halo.active) return;
            await tween({ alpha: 1 }, L.recoverMs);
        },
        stop: () => {
            stopped = true;
            scene.tweens.killTweensOf(halo);
            scene.tweens.killTweensOf(beam);
        },
    };
}
