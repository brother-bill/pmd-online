import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { PmdDialogFrameComponent } from './pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from './pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../scrollbar/pmd-scroll-shell.component';

/**
 * Where the dialog scrollbar sits (owner, 2026-10-04): against the frame's
 * inner border, with the frame's horizontal padding moved to the CONTENT
 * side of the bar rather than outside it — and the bar's column held for as
 * long as the body can scroll, so nothing reflows when overflow flips
 * (pmd-scroll-shell.component.spec.ts holds that half).
 *
 * jsdom cascades declared values (custom properties unresolved), so these
 * read which length each box is given; the lengths themselves are the
 * frame's own padding literals, pinned against the custom property here.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const APP_ROOT = nodeProcess?.cwd() ?? '';
const read = (path: string) => readFileSync(join(APP_ROOT, path), 'utf8');

@Component({
    standalone: true,
    imports: [PmdDialogFrameComponent, PmdDialogScrollDirective, PmdScrollShellComponent],
    template: `
        <app-pmd-dialog-frame label="Meowth's Casino" [scroll]="scroll()" [size]="size()">
            <p class="lede">lede</p>
            @if (scroll() === 'child') {
                <app-pmd-scroll-shell fill>
                    <div class="list" appPmdDialogScroll>rows</div>
                </app-pmd-scroll-shell>
            }
        </app-pmd-dialog-frame>
    `,
})
class HostComponent {
    readonly scroll = signal<'body' | 'child' | 'none'>('body');
    readonly size = signal<'auto' | 'full'>('auto');
}

async function render(scroll: 'body' | 'child' | 'none', size: 'auto' | 'full' = 'auto') {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.scroll.set(scroll);
    fixture.componentInstance.size.set(size);
    fixture.detectChanges();
    await fixture.whenStable();
    const frame = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
        'app-pmd-dialog-frame',
    )!;
    return {
        frame,
        shell: frame.querySelector<HTMLElement>(':scope > app-pmd-scroll-shell')!,
        body: frame.querySelector<HTMLElement>('.frame-body')!,
        childShell: frame.querySelector<HTMLElement>('.frame-body app-pmd-scroll-shell'),
    };
}

const style = (el: Element, prop: string) => getComputedStyle(el).getPropertyValue(prop).trim();
const gutter = (el: Element) => el.classList.contains('pmd-scroll-shell--gutter');

describe('dialog scrollbar — at the frame edge, gutter held', () => {
    /** `padding: <block> <inline>` and the restated `--pmd-dialog-pad-x` of one rule body. */
    function paddingPair(body: string): { inline: string | undefined; padX: string | undefined } {
        const padding = /(?:^|;)\s*padding\s*:\s*([^;]+);/.exec(body)?.[1].trim().split(/\s+/);
        return {
            inline: padding ? (padding[1] ?? padding[0]) : undefined,
            padX: /--pmd-dialog-pad-x\s*:\s*([^;]+);/.exec(body)?.[1].trim(),
        };
    }

    it("the bleed is the frame's own horizontal padding, at both sizes", async () => {
        // Source-level: jsdom drops the frame's base :host rule from the
        // cascade altogether (it reads the size-full one), so a computed
        // padding here would be asserting on jsdom's parser.
        const frameSource = read(
            'src/app/shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component.ts',
        ).replace(/\/\*[\s\S]*?\*\//g, ' ');
        const base = paddingPair(/:host\s*\{([^}]*)\}/.exec(frameSource)![1]);
        const full = paddingPair(/:host\(\.size-full\)\s*\{([^}]*)\}/.exec(frameSource)![1]);
        // The frame pads its inline sides WITH the token, so the bleed and
        // the padding are one value by construction (chrome px since the
        // owner's 2026-11-03 sizing pass); size="full" only re-states it.
        expect(base).toEqual({
            inline: 'var(--pmd-dialog-pad-x)',
            padX: 'calc(16px * var(--ui-chrome, 1))',
        });
        expect(full).toEqual({ inline: undefined, padX: 'calc(8px * var(--ui-chrome, 1))' });

        const { shell } = await render('body');
        expect(style(shell, '--pmd-scroll-shell-bleed')).toBe('var(--pmd-dialog-pad-x)');
    });

    it('scroll="body": the body shell holds the column and bleeds to the border', async () => {
        const { shell, body } = await render('body');
        expect(gutter(shell)).toBe(true);
        expect(style(shell, 'margin-inline-end')).toBe(
            'calc(-1 * var(--pmd-scroll-shell-bleed, 0px))',
        );
        expect(style(shell, 'column-gap')).toBe('var(--pmd-scroll-shell-bleed, 0px)');
        // The gap is the breathing room, so the body adds none of its own.
        expect(style(body, 'padding-inline-end')).toBe('');
    });

    it('scroll="child": the frame shell reaches the border, the body keeps the padding inside', async () => {
        const { shell, body, childShell } = await render('child');
        expect(gutter(shell)).toBe(false);
        expect(style(shell, 'margin-inline-end')).toBe('calc(-1 * var(--pmd-dialog-pad-x))');
        expect(style(body, 'padding-inline-end')).toBe('var(--pmd-dialog-pad-x)');
        // …so the body's 100% width includes that padding rather than
        // overflowing the shell by it.
        expect(style(body, 'box-sizing')).toBe('border-box');
        // The consumer's shell is the one at the edge now: it holds the
        // column and bleeds into the body's inline-end padding.
        expect(childShell).not.toBeNull();
        expect(gutter(childShell!)).toBe(true);
    });

    it('scroll="none": no shell reserves or moves anything', async () => {
        const { shell, body } = await render('none');
        expect(gutter(shell)).toBe(false);
        expect(style(shell, 'margin-inline-end')).toBe('');
        expect(style(body, 'padding-inline-end')).toBe('');
    });

    it('stops the bleed at every scroll region, so a nested shell is never pulled out', () => {
        // Global stylesheet, which the unit build does not load: source-level.
        const rule = /app-pmd-scroll-shell > \[data-pmd-scroll-region\]\s*\{([^}]*)\}/.exec(
            read('src/styles.scss'),
        );
        expect(rule).not.toBeNull();
        expect(rule![1]).toMatch(/--pmd-scroll-shell-bleed:\s*0px;/);
        // …and the native rail stays suppressed: the gutter is the custom bar's.
        expect(rule![1]).toMatch(/scrollbar-width:\s*none;/);
    });

    describe('a consumer that restyles the frame padding restates the bleed', () => {
        // The bleed is the custom property, the padding is a literal. A
        // consumer that pads the frame wider without restating it leaves the
        // bar short of the border; narrower, and the bar runs into it.
        function sources(dir: string): string[] {
            return readdirSync(dir).flatMap(name => {
                const path = join(dir, name);
                if (statSync(path).isDirectory()) return sources(path);
                return name.endsWith('.component.ts') ? [path] : [];
            });
        }

        function frameClasses(source: string): string[] {
            return (source.match(/<app-pmd-dialog-frame\b[^>]*>/gs) ?? []).flatMap(tag => [
                ...(/\bclass="([^"]*)"/.exec(tag)?.[1].split(/\s+/).filter(Boolean) ?? []),
                ...[...tag.matchAll(/\[class\.([\w-]+)\]/g)].map(m => m[1]),
            ]);
        }

        const restyled: { file: string; selector: string; body: string }[] = [];
        for (const file of sources(join(APP_ROOT, 'src/app'))) {
            const source = readFileSync(file, 'utf8');
            const classes = frameClasses(source);
            if (!classes.length) continue;
            const css = source.replace(/\/\*[\s\S]*?\*\//g, ' ');
            for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
                if (!/(^|;)\s*padding(-right|-inline(-end)?)?\s*:/.test(body)) continue;
                const subjects = selector.split(',').map(s => s.trim().split(/\s+/).at(-1) ?? '');
                const onFrame = subjects.some(
                    s =>
                        /^app-pmd-dialog-frame(?![\w-])/.test(s) ||
                        classes.some(c => new RegExp(`\\.${c}(?![\\w-])`).test(s)),
                );
                if (onFrame) restyled.push({ file: file.slice(APP_ROOT.length + 1), selector, body });
            }
        }

        it('finds the one that does today (not scanning an empty corpus)', () => {
            expect(restyled.map(r => r.file)).toContain(
                'src/app/features/story/ui/dialog/story-text-dialog/story-text-dialog.component.ts',
            );
        });

        for (const { file, selector, body } of restyled) {
            it(`${file} ${selector.trim()}`, () => {
                const { inline, padX } = paddingPair(body);
                expect(inline, 'state the frame padding as one shorthand').toBeDefined();
                expect(padX, 'restate --pmd-dialog-pad-x beside the padding').toBe(inline);
            });
        }
    });
});
