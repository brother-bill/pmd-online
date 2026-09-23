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

/**
 * The only font size Pokemon-MD shapes cleanly at. Smaller sizes break its
 * advances ("Kec leon"), so every world label is rasterised at 16px and
 * SCALED to the size the map wants.
 */
export const RASTER_GRID_PX = 16;

/** What `worldTextRaster()` resolved a requested world-px size to. */
export interface WorldTextRaster {
    /** Phaser `Text.resolution` — texels per authored 16px-grid pixel. */
    resolution: number;
    /** `setScale()` for the 16px raster. */
    scale: number;
    /** The world-px size actually used (snapped — see below). */
    sizeWorldPx: number;
}

/**
 * Resolve the one number that decides whether world text is crisp or smeared:
 * how densely to rasterise a 16px-grid label so its texels land 1:1 on the
 * pixels of the game's backing store.
 *
 * **There is no `devicePixelRatio` term here, and that is the fix.** The game
 * canvas is a FIXED backing store — `scale: { width: 1920, height: 1080,
 * mode: FIT }` in `phaser-game.component.ts`, and Phaser's ScaleManager never
 * reads `devicePixelRatio` (grep it: the string does not appear in
 * `scale/ScaleManager.js`). CSS stretches that 1920×1080 canvas to whatever
 * the monitor is. So the camera zoom is the *entire* world-px → canvas-px
 * conversion, and multiplying by dpr the way this file's callers used to
 * (`Math.round(zoom * scale * dpr)`) asks for a raster DENSER than the canvas
 * can hold. `pixelArt: true` pins every Text raster to NEAREST filtering, so
 * that surplus is not downsampled, it is *dropped* — whole texel rows thrown
 * away on the blit, which is the "a little blurry" the owner reported on
 * 2026-09-15. The remaining canvas→screen stretch is the browser's, and
 * nothing inside Phaser can sharpen it.
 *
 * So: `resolution = zoom × (size / 16)`, and it must come out an INTEGER —
 * `Text.updateText()` does `canvas.width = w * resolution` and the DOM
 * truncates that to a whole number while `frame.setSize()` keeps the
 * fractional one, so a fractional resolution leaves the quad sampling past
 * the texture's last column forever. Rather than make that the caller's
 * problem (doc 32 §2's "pick sizes where zoom × size/16 is an integer" rule,
 * which the districts' own size-8-at-zoom-3 labels quietly broke), the
 * requested size is SNAPPED to the nearest size that satisfies it:
 *
 * | zoom | requested | resolution | used  |
 * |------|-----------|-----------|-------|
 * | 4    | 8         | 2         | 8     |
 * | 3    | 8         | 2         | 10.67 |
 * | 5    | 8         | 3         | 9.6   |
 *
 * The used size is allowed to be fractional; only the raster has to be whole.
 */
export function worldTextRaster(zoom: number, requestedSizeWorldPx: number): WorldTextRaster {
    const resolution = Math.max(1, Math.round((zoom * requestedSizeWorldPx) / RASTER_GRID_PX));
    const scale = resolution / zoom;
    return { resolution, scale, sizeWorldPx: RASTER_GRID_PX * scale };
}

/**
 * Canvas pixels per text texel for a raster drawn under `zoom`:
 * `scale × zoom / resolution`. `worldTextRaster` exists to make this exactly 1
 * — one texel on one pixel of the backing store — and the speech bubble's
 * metrics report it so a probe can assert it rather than re-derive it.
 */
export function textureScreenScale(raster: WorldTextRaster, zoom: number): number {
    return (raster.scale * zoom) / raster.resolution;
}

/**
 * Crisp world-space text at a fixed camera zoom — the one world-label factory
 * (the hub's `addHubText` and the plot's `addPlotText` were literal twins, and
 * `district-plumbing.ts` re-exports this under the name they were merged to).
 *
 * It lives here rather than beside the district plumbing because the chat
 * speech bubble needs the same rule and `shared/` may not import `core/`.
 */
export function addWorldText(
    scene: Phaser.Scene,
    zoom: number,
    x: number,
    y: number,
    text: string,
    sizeWorldPx: number,
    overrides: Phaser.Types.GameObjects.Text.TextStyle = {},
): Phaser.GameObjects.Text {
    const raster = worldTextRaster(zoom, sizeWorldPx);
    return addCrispText(scene, x, y, text, {
        fontSize: `${RASTER_GRID_PX}px`,
        resolution: raster.resolution,
        stroke: '#1d1f3e',
        strokeThickness: 3,
        ...overrides,
    }).setScale(raster.scale);
}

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
