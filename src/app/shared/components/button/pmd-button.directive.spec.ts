import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PmdButtonDirective } from './pmd-button.directive';
import { PmdRangeDirective } from './pmd-range.directive';

/**
 * The lib's controls get their focus, hover and selected states from ONE
 * place, `src/styles.scss`, so a fix there reaches every screen. jsdom paints
 * nothing, so each primitive is held to the chain that makes its states
 * visible: the element the directive renders is matched by the global focus
 * ring when focused (and not when it is not), and by the shared selected rule
 * when pressed, and those rules declare a look that differs from the resting
 * one.
 */
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const STYLES = readFileSync(join(nodeProcess?.cwd() ?? '', 'src/styles.scss'), 'utf8');

/** The selector list of the global focus ring, comments stripped. */
function ringSelector(): string {
    const css = STYLES.replace(/\/\/[^\n]*/g, '');
    const start = css.indexOf('.pmd-dialog-pane :focus');
    return css.slice(start, css.indexOf('{', start)).replace(/\s+/g, ' ').trim();
}

/** The declarations of the first rule whose selector is exactly `selector`. */
function ruleBody(selector: string): string {
    const at = STYLES.indexOf(`\n${selector} {`);
    expect(at, `styles.scss has no "${selector}" rule`).toBeGreaterThan(-1);
    return STYLES.slice(STYLES.indexOf('{', at) + 1, STYLES.indexOf('}', at));
}

function decl(body: string, prop: string): string | undefined {
    return new RegExp(`(?:^|;|\\s)${prop}:\\s*([^;]+);`).exec(body)?.[1].trim();
}

@Component({
    standalone: true,
    imports: [PmdButtonDirective, PmdRangeDirective],
    template: `
        <button appPmdButton class="plain">Go</button>
        <button appPmdButton="primary" class="primary">Buy</button>
        <button appPmdButton="card" class="card" [attr.aria-pressed]="picked()">Red</button>
        <button appPmdButton type="submit" class="submit">Send</button>
        <input type="range" appPmdRange class="stake" />
    `,
})
class HostComponent {
    readonly picked = signal(false);
}

describe('lib primitives: focused and selected are visibly distinct', () => {
    let host: HTMLElement;
    let component: HostComponent;
    const el = (cls: string) => host.querySelector<HTMLElement>(`.${cls}`)!;
    const ringBody = () => {
        const at = STYLES.indexOf('.pmd-dialog-pane :focus');
        return STYLES.slice(STYLES.indexOf('{', at) + 1, STYLES.indexOf('}', at));
    };

    beforeEach(() => {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        host = fixture.nativeElement as HTMLElement;
        document.body.appendChild(host);
        component = fixture.componentInstance;
        TestBed.tick();
    });

    afterEach(() => host.remove());

    it('the global ring draws a solid, inset, gold outline that components cannot override', () => {
        const body = ringBody();
        expect(body).toMatch(/outline:\s*var\(--pmd-ring-width\)\s+solid\s+var\(--pmd-gold\)\s*!important/);
        expect(body).toMatch(/outline-offset:\s*var\(--pmd-ring-offset\)\s*!important/);
        const root = /\n:root \{([^}]*--pmd-ring-width[^}]*)\}/.exec(STYLES.replace(/\/\/[^\n]*/g, ''))?.[1] ?? '';
        expect(decl(root, '--pmd-ring-width')).toBe('2px');
        expect(decl(root, '--pmd-ring-offset')).toBe('-3px');
    });

    it('.pmd-focus-strong: a thicker ring, still inset deeper than it is thick, framed dark so it reads apart from selected', () => {
        const strong = ruleBody('.pmd-focus-strong');
        // Thicker than the app's 2px, and never thinner on screen than 2.5px
        // however far a phone scales the design space down.
        expect(decl(strong, '--pmd-ring-width')).toBe('max(3px, calc(2.5px / var(--ui-scale, 1)))');
        // Inset by the ring plus its dark frame, so it stays inside the box…
        expect(decl(strong, '--pmd-ring-offset')).toBe('calc(-1 * (var(--pmd-ring-width) + var(--pmd-ring-frame)))');
        // …and the text clears the ring and both frames.
        expect(decl(strong, '--pmd-ring-clearance')).toBe('calc(var(--pmd-ring-width) + 2 * var(--pmd-ring-frame) + 1px)');
        const framed = ruleBody('.pmd-focus-strong .pmd-button:focus:not(:disabled)');
        expect(decl(framed, 'box-shadow')).toMatch(/^inset /);
        // Selected is a stripe down the left, not a gold edge all round, so
        // it never reads as the cursor (the hop-in's order step, 2026-10-26).
        const selected = ruleBody(".pmd-focus-strong .pmd-button[aria-pressed='true']");
        expect(decl(selected, 'border-color')).not.toBe('var(--pmd-gold)');
        expect(decl(selected, 'box-shadow')).toBe('inset var(--pmd-selected-stripe) 0 0 var(--pmd-gold)');
    });

    it('appPmdButton: the button, every variant, carries the lib look and a safe type', () => {
        expect(el('plain').classList).toContain('pmd-button');
        expect(el('plain').getAttribute('type')).toBe('button');
        expect(el('primary').classList).toContain('pmd-button--primary');
        expect(el('card').classList).toContain('pmd-button--card');
        expect(el('submit').getAttribute('type')).toBe('submit');
    });

    it('appPmdButton: focus — the global ring matches it focused and not resting', () => {
        const selector = ringSelector();
        for (const cls of ['plain', 'primary', 'card']) {
            const button = el(cls);
            expect(button.matches(selector), `${cls} resting`).toBe(false);
            button.focus();
            expect(button.matches(selector), `${cls} focused`).toBe(true);
        }
    });

    it('appPmdButton: selected — aria-pressed draws a border and fill unlike the resting button', () => {
        const card = el('card');
        expect(card.matches(".pmd-button[aria-pressed='true']")).toBe(false);
        component.picked.set(true);
        TestBed.tick();
        expect(card.matches(".pmd-button[aria-pressed='true']")).toBe(true);

        const resting = ruleBody('.pmd-button');
        const selected = ruleBody(".pmd-button[aria-pressed='true']");
        expect(decl(selected, 'border-color')).toBe('var(--pmd-gold)');
        expect(decl(selected, 'background')).toBeDefined();
        expect(decl(selected, 'background')).not.toBe(decl(resting, 'background'));
    });

    it('appPmdRange: the slider wears the lib look and the global ring when focused', () => {
        const range = el('stake');
        expect(range.classList).toContain('pmd-range');
        expect(range.matches(ringSelector())).toBe(false);
        range.focus();
        expect(range.matches(ringSelector())).toBe(true);
    });
});
