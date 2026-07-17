import type Phaser from 'phaser';

/**
 * World-space labels rendered on the Phaser canvas were noticeably blurrier
 * than the DOM dialogs: they fell back to Phaser's default Courier font, were
 * rasterised at 1× and then magnified by the camera zoom (2.5× in the hub),
 * and `pixelArt: true` forces NEAREST filtering on every texture — correct
 * for sprites, wrong for freshly rasterised vector text.
 *
 * This factory matches canvas text to the dialogs: same Pokemon-MD font,
 * rasterised densely enough for camera zoom × devicePixelRatio, and LINEAR
 * filtered so scaling stays smooth without giving up pixelArt for sprites.
 *
 * Vertical centering: Phaser measures ascent/descent from a generic test
 * string ('|MÉqgy'), so a label without descenders ("Bulletin Board")
 * reserves descender space it never inks and the text sits high inside its
 * padded background box. Measuring the label's OWN string keeps the box
 * hugging the ink, so the padding reads symmetric. setText re-measures for
 * the new string, and if the font is still loading the metrics refresh once
 * it lands (they'd otherwise be stuck on the fallback font's geometry).
 */

/** Camera zoom ceiling the raster density has to survive (hub runs at 2.5×, dev clamp is 5×). */
const MAX_CAMERA_ZOOM = 5;

export function addCrispText(
    scene: Phaser.Scene,
    x: number,
    y: number,
    text: string,
    style: Phaser.Types.GameObjects.Text.TextStyle,
): Phaser.GameObjects.Text {
    const label = scene.add.text(x, y, text, {
        fontFamily: '"Pokemon-MD", sans-serif',
        resolution: Math.ceil(MAX_CAMERA_ZOOM * Math.max(1, window.devicePixelRatio || 1)),
        // Measure the actual string, not Phaser's '|MÉqgy' probe (empty
        // text keeps the probe — zero-height metrics would clip later text)
        ...(text ? { testString: text } : {}),
        ...style,
    });
    // Crispness here comes entirely from `resolution` — the glyph is
    // rasterised dense enough that, magnified by camera zoom, it lands ~1:1
    // on-screen with no upscaling to smear. We deliberately do NOT force
    // LINEAR: the game runs `antialias: false`/`pixelArt: true`, so Phaser's
    // canvasToTexture hard-codes NEAREST for every Text raster regardless of
    // the source scaleMode (setFilter would be a silent no-op) — and NEAREST
    // on a resolution-matched raster is precisely the pixel-crisp look we want.

    // Keep metrics honest across text changes (e.g. the hub interact prompt)
    const baseSetText = label.setText.bind(label);
    label.setText = (value: string | string[]): Phaser.GameObjects.Text => {
        const str = Array.isArray(value) ? value.join('\n') : String(value ?? '');
        if (str === label.text) return label;
        baseSetText(value);
        if (str) {
            label.style.testString = str;
            label.style.update(true);
        }
        return label;
    };

    // A pending font load means we measured the fallback font — re-measure
    // (and re-rasterise) once the real face is available
    if (typeof document !== 'undefined' && document.fonts?.status === 'loading') {
        void document.fonts.ready.then(() => {
            if (label.active) label.style.update(true);
        });
    }

    return label;
}
