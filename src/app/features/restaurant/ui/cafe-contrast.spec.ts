import { appSourceFiles, appSourceText } from '../../../../testing/app-sources';
import { join } from 'node:path';

/**
 * Text on a color of its own, in every café screen: 4.5:1 or more (WCAG
 * 1.4.3). The day's ribbon, "Last orders!" and the phone bar's day were cream
 * on the palette's light red, 3.38:1 (owner, 2026-12-24). A rule that names
 * both its background and its text color is measured; text that inherits one
 * is the picture probe's (`scripts/capture-cafe-screens.cjs`).
 */
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const UI = join(nodeProcess?.cwd() ?? '', 'src/app/features/restaurant/ui');

function luminance(hex: string): number {
    const [r, g, b] = [1, 3, 5].map(at => {
        const c = parseInt(hex.slice(at, at + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

describe('the café’s text on its own colors', () => {
    const pairs = appSourceFiles(UI, { extensions: ['.component.ts'] }).flatMap(file => {
        const source = appSourceText(file);
        const vars = new Map([...source.matchAll(/(--cafe-[\w-]+):\s*(#[0-9a-f]{6})/gi)].map(m => [m[1], m[2]]));
        const hex = (value: string | undefined) => {
            const name = /^var\((--[\w-]+)\)$/.exec(value ?? '')?.[1];
            const color = name ? vars.get(name) : value;
            return color && /^#[0-9a-f]{6}$/i.test(color) ? color : null;
        };
        return [...source.matchAll(/([^{};]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) => {
            const back = hex(/(?:^|[\s;])background(?:-color)?:\s*([^;]+);/.exec(body)?.[1].trim());
            const ink = hex(/(?:^|[\s;])color:\s*([^;]+);/.exec(body)?.[1].trim());
            return back && ink ? [{ rule: `${file.split('/').pop()} ${selector.trim().split('\n').pop()!.trim()}`, back, ink }] : [];
        });
    });

    it('finds the ribbon and the banners', () => {
        const rules = pairs.map(pair => pair.rule).join('\n');
        for (const part of ['restaurant-hud.component.ts .ribbon', 'restaurant-hud.component.ts .banner', 'restaurant-compact-hud.component.ts .day']) {
            expect(rules).toContain(part);
        }
    });

    it.each(pairs)('$rule: $ink on $back', ({ ink, back }) => {
        expect(contrast(ink, back)).toBeGreaterThanOrEqual(4.5);
    });
});
