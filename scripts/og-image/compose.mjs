/**
 * The link preview's composition: one shot of the game, the title screen's
 * own wordmark over a dark wash in the upper third, and one line under it.
 * Drawn on a canvas in the capture's own browser, so the type is the game's
 * own font with nothing installed (README.md in this folder).
 */

/** What every link preview gets: 1200x630, the Open Graph size. */
export const CARD = { width: 1200, height: 630 };

/** Platforms crop the edges: nothing that has to be read goes nearer than this. */
export const SAFE_MARGIN = 60;

/** The line under the wordmark. */
export const TAGLINE = 'A free co-op Pokemon Mystery Dungeon fan game in your browser';

/**
 * Where things go, in card px. The wordmark is the title screen's
 * (`feature/ui/wordmark@2x.png`, 1120x884, cut from the title film's logo
 * render by `scripts/export-boot-wordmark.sh`), centered, its top on the
 * safe margin. The tagline is the title screen's byline treatment (cream on
 * a heavy plum outline, `TitleScene`), centered under it.
 */
export const LAYOUT = {
    wordmarkTop: SAFE_MARGIN,
    wordmarkHeight: 190,
    taglineGap: 34,
    taglinePx: 48,
    taglineColor: '#fff4dc',
    taglineStroke: '#2a1a33',
    taglineStrokePx: 9,
    /** The wash behind the type: dark at the top, gone by `washEnd` of the height. */
    washTop: 'rgba(10, 8, 26, 0.80)',
    washMid: 'rgba(10, 8, 26, 0.60)',
    washMidAt: 0.48,
    washEnd: 0.68,
    /**
     * A soft ellipse of the same dark behind the wordmark and the tagline,
     * centered on them, so the line keeps its ground over the lit houses.
     */
    shade: 'rgba(10, 8, 26, 0.50)',
    shadeRadiusX: 600,
    shadeRadiusY: 190,
};

/**
 * Runs IN THE PAGE (passed to `page.evaluate`): draws the card and returns
 * it as a PNG data URL. Every image and font arrives as a data URL, so the page needs no server and no CORS. The shot is drawn 1:1 with
 * smoothing off, so the game's pixels are the card's pixels; only the
 * wordmark (a smooth render, not pixel art) is resampled.
 */
export async function composeInPage({ shot, wordmark, fonts, card, layout, tagline, margin }) {
    const load = src =>
        new Promise((ok, fail) => {
            const image = new Image();
            image.onload = () => ok(image);
            image.onerror = () => fail(new Error(`could not load ${src.slice(0, 40)}`));
            image.src = src;
        });
    // The game's two faces as styles.scss declares them: Pokemon-MD, and
    // Pixel Operator at 8/9 size for the glyphs it lacks.
    for (const [family, url, descriptors] of [
        ['PmdOg', fonts.game, {}],
        ['PmdOgFallback', fonts.fallback, { sizeAdjust: '88.8888888889%' }],
    ]) {
        const face = new FontFace(family, `url(${url})`, descriptors);
        await face.load();
        document.fonts.add(face);
    }
    const [base, mark] = await Promise.all([load(shot), load(wordmark)]);
    if (base.naturalWidth !== card.width || base.naturalHeight !== card.height) {
        throw new Error(`the shot is ${base.naturalWidth}x${base.naturalHeight}, not ${card.width}x${card.height}`);
    }

    const canvas = document.createElement('canvas');
    canvas.width = card.width;
    canvas.height = card.height;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, 0, 0);

    const wash = ctx.createLinearGradient(0, 0, 0, card.height * layout.washEnd);
    wash.addColorStop(0, layout.washTop);
    wash.addColorStop(layout.washMidAt / layout.washEnd, layout.washMid);
    wash.addColorStop(1, 'rgba(10, 8, 26, 0)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, card.width, card.height * layout.washEnd);

    const markH = layout.wordmarkHeight;
    const taglineY = Math.round(layout.wordmarkTop + markH + layout.taglineGap);
    const shadeY = (layout.wordmarkTop + taglineY) / 2 + layout.taglinePx / 2;
    ctx.save();
    ctx.translate(card.width / 2, shadeY);
    ctx.scale(1, layout.shadeRadiusY / layout.shadeRadiusX);
    const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, layout.shadeRadiusX);
    shade.addColorStop(0, layout.shade);
    shade.addColorStop(0.55, layout.shade);
    shade.addColorStop(1, 'rgba(10, 8, 26, 0)');
    ctx.fillStyle = shade;
    ctx.fillRect(-layout.shadeRadiusX, -layout.shadeRadiusX, 2 * layout.shadeRadiusX, 2 * layout.shadeRadiusX);
    ctx.restore();

    const markW = Math.round((mark.naturalWidth / mark.naturalHeight) * markH);
    const markX = Math.round((card.width - markW) / 2);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(mark, markX, layout.wordmarkTop, markW, markH);

    ctx.font = `${layout.taglinePx}px PmdOg, PmdOgFallback`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const width = ctx.measureText(tagline).width;
    if (width > card.width - 2 * margin) throw new Error(`the tagline is ${Math.round(width)} px, wider than the safe area`);
    ctx.strokeStyle = layout.taglineStroke;
    ctx.lineWidth = layout.taglineStrokePx;
    ctx.strokeText(tagline, card.width / 2, taglineY);
    ctx.fillStyle = layout.taglineColor;
    ctx.fillText(tagline, card.width / 2, taglineY);

    return {
        png: canvas.toDataURL('image/png'),
        boxes: {
            wordmark: { x: markX, y: layout.wordmarkTop, width: markW, height: markH },
            tagline: { x: Math.round(card.width / 2 - width / 2), y: taglineY - layout.taglinePx / 2, width: Math.round(width), height: layout.taglinePx },
        },
    };
}
