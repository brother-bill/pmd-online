import { DialogRef } from '@angular/cdk/dialog';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, signal } from '@angular/core';
import { beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import type { PmdCursorRailHost } from './pmd-cursor-list.directive';
import { PmdCursorRailComponent } from './pmd-cursor-rail.component';
import { UI_DESIGN_FONT_SCALE } from '../../config/ui-scale.config';
import { APP_ROOT } from '../../../../testing/ui-font-metrics';

/**
 * The page arrows' size (owner: "tiny icons, buttons take a lot of space").
 *
 * The chevron used to be a `▲`/`▼` text glyph at a FIXED 10px, from the
 * fallback face, inside a button whose box scaled with `--ui-font-scale`:
 * ~10px of triangle in a 24px pane button, and in a 72px one in design
 * space. It is now an SVG that fills the button's content box. jsdom has
 * no layout, so the sizes below are read from the stylesheet that ships
 * them and worked out by arithmetic, as `menu-panel.layout.spec.ts` does
 * for the rail's width.
 */

const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');
const SOURCE = read('src/app/shared/components/cursor-list/pmd-cursor-rail.component.ts');
const GLOBAL_STYLES = read('src/styles.scss');

/** The component's `template:` / `styles:` literal, CSS comments stripped. */
function literal(key: string): string {
    const open = SOURCE.indexOf('`', SOURCE.indexOf(key));
    const close = SOURCE.indexOf('`', open + 1);
    return SOURCE.slice(open + 1, close).replace(/\/\*[\s\S]*?\*\//g, ' ');
}
const TEMPLATE = literal('template:');
const STYLES = literal('styles:');

/** The declarations of the rule whose whole selector is `selector`. */
function rule(selector: string): Record<string, string> {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(STYLES);
    if (!match) throw new Error(`no ${selector} rule in the rail's styles`);
    const out: Record<string, string> = {};
    for (const decl of match[1].split(';')) {
        const at = decl.indexOf(':');
        if (at > 0) out[decl.slice(0, at).trim()] = decl.slice(at + 1).trim();
    }
    return out;
}

/**
 * N in `max(calc(Npx * var(--ui-font-scale, 1) * var(--ui-chrome, 1)),
 * var(--pmd-rail-target, 0px), var(--ui-target-min, 24px))` — or a loud miss. The chrome factor is 1 in
 * design space and shrinks only a zoomed pane's box (styles.scss "Chrome
 * sizing"); the floor keeps WCAG 2.5.8's 24 CSS px in every context.
 */
function scaledPx(value: string | undefined, what: string): number {
    const match =
        /^max\(calc\(\s*([\d.]+)px\s*\*\s*var\(--ui-font-scale, 1\)\s*\*\s*var\(--ui-chrome, 1\)\s*\),\s*var\(--pmd-rail-target, 0px\),\s*var\(--ui-target-min, 24px\)\)$/.exec(
            value ?? '',
        );
    if (!match) throw new Error(`${what} is not Npx x --ui-font-scale x --ui-chrome, floored: ${value}`);
    return Number(match[1]);
}

/** The clearance in design space, where --ui-chrome is 1. */
const RING_CLEARANCE = Number(
    /--lib-game-ring-clearance:\s*(?:calc\()?([\d.]+)px/.exec(GLOBAL_STYLES)![1],
);
const chev = rule('.chev');
const glyph = rule('.glyph');
const box = scaledPx(rule('.rail')['--pmd-rail-box'], 'the arrows’ side');

/** The icon's side at a font scale: the box less the ring's room each side. */
const icon = (fontScale: number) => Math.min(box * fontScale - 2 * RING_CLEARANCE, 20 * fontScale);

describe('the cursor rail’s page arrows', () => {
    it('are a square box of exactly 24px x the font scale (WCAG 2.5.8), no bigger', () => {
        expect(box, 'below the 24px minimum target').toBeGreaterThanOrEqual(24);
        expect(box, 'bigger than the target needs').toBeLessThanOrEqual(24);
        expect(chev['width']).toBe('var(--pmd-rail-box)');
        expect(chev['height']).toBe('var(--pmd-rail-box)');
        expect(chev['box-sizing']).toBe('border-box');
        // A floor would let the content push the box past the target again.
        expect(chev).not.toHaveProperty('min-width');
        expect(chev).not.toHaveProperty('min-height');
        expect(chev['flex']).toBe('0 0 auto');
    });

    it('are a finger’s 44 CSS px in every dialog, whatever points at them (owner, 2026-12-22)', () => {
        const pane = /\.pmd-dialog-pane,\napp-full-view \{([^}]*)\}/.exec(GLOBAL_STYLES)![1]!;
        expect(pane).toContain('--pmd-rail-target: calc(44 * var(--ui-real-px));');
    });

    it('stand on one line that cannot wrap, so they never stack', () => {
        expect(rule('.rail')['display']).toBe('flex');
        expect(rule('.rail')['justify-content']).toBe('center');
        expect(rule('.rail')).not.toHaveProperty('flex-wrap');
    });

    it('leave only the focus ring’s room between the edge and the icon', () => {
        expect(chev['padding']).toBe('var(--lib-game-ring-clearance)');
        // The outline is an inset shadow, so it takes no layout room.
        expect(chev['border']).toBe('0');
        expect(chev['box-shadow']).toMatch(/^inset /);
    });

    it('draw the icon at the box’s size, never at a fixed px of its own', () => {
        expect(glyph).not.toHaveProperty('font-size');
        expect(glyph['width']).toBe('100%');
        expect(glyph['height']).toBe('100%');
        // No text glyph left anywhere in the template.
        expect(TEMPLATE).toContain('<svg class="glyph"');
        expect(TEMPLATE).not.toMatch(/[▲▼]/);
    });

    it('fill most of the box in design space and grow with it', () => {
        // Design space (hub menu, home editor, dungeon menu): was 10px of a 72px box.
        expect(icon(UI_DESIGN_FONT_SCALE) / (box * UI_DESIGN_FONT_SCALE)).toBeGreaterThan(0.8);
        // A pane at font scale 1: half the box, still more than the old glyph.
        expect(icon(1) / box).toBeGreaterThanOrEqual(0.5);
        expect(icon(1)).toBeGreaterThan(10);
        // Same factor as the box: every px the box gains, the icon gains.
        expect(icon(UI_DESIGN_FONT_SCALE) - icon(1)).toBe(box * (UI_DESIGN_FONT_SCALE - 1));
    });

    describe('rendered', () => {
        @Component({
            standalone: true,
            imports: [PmdCursorRailComponent],
            template: `<app-pmd-cursor-rail [list]="list" />`,
        })
        class HostComponent {
            readonly list: PmdCursorRailHost = {
                total: signal(30),
                pageIndex: signal(1),
                pageCount: signal(3),
                atStart: signal(false),
                atEnd: signal(false),
                describedBy: signal(''),
                pageBy: () => undefined,
            };
        }

        it('is a named button holding an aria-hidden currentColor SVG and no text', async () => {
            TestBed.configureTestingModule({
                imports: [HostComponent],
                providers: [
                    { provide: TranslationService, useValue: { instant: (key: string) => key } },
                ],
            });
            const fixture = TestBed.createComponent(HostComponent);
            fixture.detectChanges();
            await fixture.whenStable();
            const buttons = Array.from(
                (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.chev'),
            );
            expect(buttons.map(b => b.getAttribute('aria-label'))).toEqual([
                'list_nav.prev_page',
                'list_nav.next_page',
            ]);
            for (const button of buttons) {
                expect(button.textContent!.trim()).toBe('');
                const svg = button.querySelector('svg.glyph')!;
                expect(svg).not.toBeNull();
                expect(svg.getAttribute('aria-hidden')).toBe('true');
                expect(svg.querySelector('path')!.getAttribute('fill')).toBe('currentColor');
            }
        });
    });
});

/**
 * Trade Post polish (2026-11-22): a rail that says "Page 1 / 1" over two
 * hidden chevrons is a control with nothing to turn, and a keyset list (the
 * Market) cannot say "of N" at all.
 */
describe('the cursor rail’s page count', () => {
    it('gives way before the pager is wider than its pane, unless a dialog names what the count needs', () => {
        const counter = rule('.counter');
        expect(counter['flex']).toBe('0 1 var(--pmd-rail-counter, 8em)');
        // A fixed floor here once made the rail 74px wider than the list over it.
        expect(counter['min-width']).toBe('var(--pmd-rail-counter-min, 0)');
    });

    const pageIndex = signal(0);
    const pageCount = signal(1);
    const total = signal(12);
    const openEnded = signal(false);
    const hideSingle = signal(true);

    @Component({
        standalone: true,
        imports: [PmdCursorRailComponent],
        template: `<app-pmd-cursor-rail [list]="list" [hideSingle]="hideSingle()" />`,
    })
    class CountHostComponent {
        readonly hideSingle = hideSingle;
        readonly list: PmdCursorRailHost = {
            total,
            pageIndex,
            pageCount,
            atStart: signal(true),
            atEnd: signal(false),
            openEnded,
            describedBy: signal(''),
            pageBy: () => undefined,
        };
    }

    const say = (key: string, params?: Record<string, unknown>) =>
        `${key}${params ? ' ' + JSON.stringify(params) : ''}`;

    async function render() {
        TestBed.configureTestingModule({
            imports: [CountHostComponent],
            providers: [{ provide: TranslationService, useValue: { instant: say } }],
        });
        const fixture = TestBed.createComponent(CountHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const host = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-pmd-cursor-rail')!;
        const settle = async () => {
            fixture.detectChanges();
            await fixture.whenStable();
        };
        return {
            host,
            settle,
            counter: () => host.querySelector('.counter')!.textContent!.trim(),
            description: () => host.querySelector('.sr-only')!.textContent!.trim(),
        };
    }

    beforeEach(() => {
        pageIndex.set(0);
        pageCount.set(1);
        openEnded.set(false);
        hideSingle.set(true);
    });

    it('with hideSingle, draws nothing for one page, and comes back for a second', async () => {
        const rail = await render();
        expect(rail.host.style.display).toBe('none');
        pageCount.set(2);
        await rail.settle();
        expect(rail.host.style.display).toBe('');
        pageCount.set(0);
        await rail.settle();
        expect(rail.host.style.display).toBe('none');
    });

    it('without it, keeps the row for one page, as every other list does', async () => {
        hideSingle.set(false);
        const rail = await render();
        expect(rail.host.style.display).toBe('');
        expect(rail.counter()).toBe(say('list_nav.page', { page: 1, pages: 1 }));
    });

    describe('in a dialog, where one page draws no rail unless asked otherwise', () => {
        const inDialog = () => TestBed.configureTestingModule({ providers: [{ provide: DialogRef, useValue: { close: () => undefined } }] });
        beforeEach(() => {
            hideSingle.set(false);
            total.set(12);
            inDialog();
        });

        it('is not there for one page, and the list still has its description', async () => {
            const rail = await render();
            expect(rail.host.style.display).toBe('none');
            expect(rail.description()).toContain('list_nav.description');
        });

        it('goes when the same list turns out to fit: measured, or the screen turned', async () => {
            pageCount.set(3);
            const rail = await render();
            expect(rail.host.style.display).toBe('');
            pageCount.set(1);
            await rail.settle();
            expect(rail.host.style.display).toBe('none');
            // One sold after that is no reason to come back.
            total.set(11);
            await rail.settle();
            expect(rail.host.style.display).toBe('none');
        });

        it('stays for a list that shrank to one page while it was open, so nothing under the finger moves', async () => {
            pageCount.set(2);
            const rail = await render();
            total.set(9);
            pageCount.set(1);
            await rail.settle();
            expect(rail.host.style.display).toBe('');
            expect(rail.counter()).toBe(say('list_nav.page', { page: 1, pages: 1 }));
            total.set(8);
            await rail.settle();
            expect(rail.host.style.display).toBe('');
            // Whole again and on one page: a screen turned meanwhile.
            total.set(12);
            await rail.settle();
            expect(rail.host.style.display).toBe('none');
        });

        it('goes even then where the list asks for it (hideSingle)', async () => {
            hideSingle.set(true);
            pageCount.set(2);
            const rail = await render();
            total.set(9);
            pageCount.set(1);
            await rail.settle();
            expect(rail.host.style.display).toBe('none');
        });
    });

    it('says the page and never a total while the list is open-ended', async () => {
        pageCount.set(2);
        openEnded.set(true);
        const rail = await render();
        expect(rail.counter()).toBe(say('list_nav.page_open', { page: 1, pages: 2 }));
        expect(rail.description().startsWith('list_nav.description_open')).toBe(true);
        openEnded.set(false);
        await rail.settle();
        expect(rail.counter()).toBe(say('list_nav.page', { page: 1, pages: 2 }));
        expect(rail.description().startsWith('list_nav.description')).toBe(true);
        expect(rail.description().startsWith('list_nav.description_open')).toBe(false);
    });
});

describe('a pager with names and a middle of its own', () => {
    const atEnd = signal(false);

    @Component({
        standalone: true,
        imports: [PmdCursorRailComponent],
        template: `<app-pmd-cursor-rail [list]="list" prevLabel="Older" nextLabel="Newer"><b class="mine">2 of 3</b></app-pmd-cursor-rail>`,
    })
    class NamedHostComponent {
        readonly list: PmdCursorRailHost = {
            total: signal(3),
            pageIndex: signal(1),
            pageCount: signal(3),
            atStart: signal(false),
            atEnd,
            describedBy: signal(''),
            pageBy: () => atEnd.set(true),
        };
    }

    it('calls its arrows that, shows that in place of the count, and hands focus on at the end', async () => {
        atEnd.set(false);
        TestBed.configureTestingModule({
            imports: [NamedHostComponent],
            providers: [{ provide: TranslationService, useValue: { instant: (key: string) => key } }],
        });
        const fixture = TestBed.createComponent(NamedHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const host = fixture.nativeElement as HTMLElement;
        const [older, newer] = host.querySelectorAll<HTMLButtonElement>('.chev');
        expect([older, newer].map(arrow => arrow!.getAttribute('aria-label'))).toEqual(['Older', 'Newer']);
        expect(host.querySelector('.rail .mine')).not.toBeNull();
        expect(host.querySelector('.counter')).toBeNull();
        newer!.focus();
        newer!.click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(newer!.disabled).toBe(true);
        expect(document.activeElement).toBe(older);
    });
});
