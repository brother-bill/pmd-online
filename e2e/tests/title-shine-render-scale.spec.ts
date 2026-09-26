import { expect, test } from '@playwright/test';

// COLD BOOT: a real DPR needs its own Chromium launch; CDP's context scale
// changes devicePixelRatio without changing the canvas device-pixel box.
test.describe.configure({ mode: 'serial' });

for (const dpr of [1, 2]) {
    test(`title shine is visible and glyph-masked at DPR ${dpr}`, async ({
        playwright,
        baseURL,
        launchOptions,
    }, testInfo) => {
        const browser = await playwright.chromium.launch({
            ...launchOptions,
            args: [...(launchOptions.args ?? []), `--force-device-scale-factor=${dpr}`],
        });
        try {
            const context = await browser.newContext({
                baseURL,
                viewport: { width: 1280, height: 720 },
                deviceScaleFactor: dpr,
            });
            const page = await context.newPage();
            await page.addInitScript(() => {
                Object.defineProperty(navigator, 'getGamepads', {
                    configurable: true,
                    value: () => [],
                });
            });
            await page.goto('/', { waitUntil: 'load' });
            await page.waitForFunction(() => !!(window as any).__pmdTestApi);
            const freezeWitness = await page.evaluate(async () => {
                const api = (window as any).__pmdTestApi;
                const deadline = Date.now() + 90_000;
                let lastSeam: any = null;
                while (Date.now() < deadline) {
                    lastSeam = await api.titleShineRenderSeam(false, true);
                    if (
                        lastSeam?.scene === 'TitleScene' &&
                        lastSeam.frozen === true &&
                        lastSeam.logoAlpha > 0.98 &&
                        Math.abs(lastSeam.shineX) < lastSeam.faceWidth * 0.08
                    ) {
                        return lastSeam;
                    }
                    await new Promise(resolve => setTimeout(resolve, 50));
                }
                throw new Error(`Title shine did not reach center: ${JSON.stringify(lastSeam)}`);
            });
            expect(freezeWitness.scene).toBe('TitleScene');
            expect(freezeWitness.frozen).toBe(true);

            try {
                const shown = await page.screenshot({ scale: 'device' });
                const hideState = await page.evaluate(() => {
                    const api = (window as any).__pmdTestApi;
                    return {
                        success: api.titleShineVisible(false),
                    };
                });
                expect(hideState.success, JSON.stringify({ ...hideState, freezeWitness })).toBe(true);
                const hidden = await page.screenshot({ scale: 'device' });

                const result = await page.evaluate(
                async ({ shownBase64, hiddenBase64 }) => {
                    const seam = await (window as any).__pmdTestApi.titleShineRenderSeam();
                    const decode = (data: string): Promise<HTMLImageElement> =>
                        new Promise((resolve, reject) => {
                            const image = new Image();
                            image.onload = () => resolve(image);
                            image.onerror = reject;
                            image.src = `data:image/png;base64,${data}`;
                        });
                    const [shownImage, hiddenImage] = await Promise.all([
                        decode(shownBase64),
                        decode(hiddenBase64),
                    ]);
                    const width = shownImage.naturalWidth;
                    const height = shownImage.naturalHeight;
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    const context = canvas.getContext('2d')!;
                    context.drawImage(shownImage, 0, 0);
                    const shownPixels = context.getImageData(0, 0, width, height).data;
                    context.clearRect(0, 0, width, height);
                    context.drawImage(hiddenImage, 0, 0);
                    const hiddenPixels = context.getImageData(0, 0, width, height).data;

                    let changed = 0;
                    let insideGlyph = 0;
                    let outsideGlyph = 0;
                    let centerCrossing = 0;
                    let totalDelta = 0;
                    const bounds = seam.maskAlpha.bounds;
                    const centerX = bounds ? (bounds.minX + bounds.maxX) / 2 : 0;
                    const centerY = bounds ? (bounds.minY + bounds.maxY) / 2 : 0;
                    const centerRadiusX = bounds ? (bounds.maxX - bounds.minX) * 0.12 : 0;
                    const centerRadiusY = bounds ? (bounds.maxY - bounds.minY) * 0.32 : 0;

                    for (let y = 0; y < height; y += 1) {
                        for (let x = 0; x < width; x += 1) {
                            const pixel = y * width + x;
                            const rgba = pixel * 4;
                            const delta =
                                Math.abs(shownPixels[rgba] - hiddenPixels[rgba]) +
                                Math.abs(shownPixels[rgba + 1] - hiddenPixels[rgba + 1]) +
                                Math.abs(shownPixels[rgba + 2] - hiddenPixels[rgba + 2]);
                            totalDelta += delta;
                            if (delta <= 40) continue;
                            changed += 1;
                            const inGlyph = (seam.maskAlpha.packed[pixel >>> 3] & (1 << (pixel & 7))) !== 0;
                            if (inGlyph) insideGlyph += 1;
                            else outsideGlyph += 1;
                            if (
                                inGlyph &&
                                Math.abs(x - centerX) <= centerRadiusX &&
                                Math.abs(y - centerY) <= centerRadiusY
                            ) {
                                centerCrossing += 1;
                            }
                        }
                    }

                    return {
                        scene: seam.scene,
                        dpr: seam.dpr,
                        renderer: seam.renderer,
                        maskTexture: seam.maskTexture,
                        maskFactor: seam.maskFactor,
                        filterCamera: seam.filterCamera,
                        maskAlpha: {
                            size: { width: seam.maskAlpha.width, height: seam.maskAlpha.height },
                            count: seam.maskAlpha.count,
                            bounds: seam.maskAlpha.bounds,
                            threshold: seam.maskAlpha.threshold,
                        },
                        changed,
                        insideGlyph,
                        outsideGlyph,
                        centerCrossing,
                        totalDelta,
                        pixelGrid: await (window as any).__pmdTestApi.worldTextPixelGrid(),
                    };
                },
                    {
                        shownBase64: shown.toString('base64'),
                        hiddenBase64: hidden.toString('base64'),
                    },
                );
                await testInfo.attach(`title-shine-dpr-${dpr}`, {
                    body: shown,
                    contentType: 'image/png',
                });

                expect(result.scene).toBe('TitleScene');
                expect(result.dpr).toBe(dpr);
                expect(result.renderer).toEqual({ width: 1280 * dpr, height: 720 * dpr });
                expect(result.maskTexture).toEqual(result.renderer);
                expect(result.maskAlpha.size).toEqual(result.renderer);
                expect(result.maskFactor).toBe(1);
                expect(result.filterCamera?.width).toBeGreaterThan(0);
                expect(result.filterCamera?.height).toBeGreaterThan(0);
                expect(result.filterCamera?.width).toBeLessThan(result.renderer.width / 10);
                expect(result.changed).toBeGreaterThan(20);
                expect(result.centerCrossing).toBeGreaterThan(5);
                expect(result.outsideGlyph).toBeLessThanOrEqual(Math.max(8, result.changed * 0.005));
                expect(result.pixelGrid.dpr).toBe(dpr);
                expect(result.pixelGrid.backing).toEqual(result.pixelGrid.device);
                expect(
                    result.pixelGrid.texts.some((label: { text: string }) => label.text === 'PMD Online'),
                ).toBe(true);
                console.log(`[title shine DPR ${dpr}] ${JSON.stringify(result)}`);
            } finally {
                await page.evaluate(() => (window as any).__pmdTestApi.titleShineResume());
            }
            await context.close();
        } finally {
            await browser.close();
        }
    });
}
