import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { CHESS } from '../../../../../shared/lib/minigames/chess/chess';
import type { MinigameView } from '../../../../../shared/lib/minigames/minigame-def';
import { BoardGridComponent, artKey } from './board-grid.component';

/** Echoes the key back, so assertions read the KEY and never English prose. */
const fakeTranslate = {
    instant: (key: string) => key,
};

@Component({
    standalone: true,
    imports: [BoardGridComponent],
    template: `
        <app-board-grid
            [view]="view()"
            [interactive]="interactive()"
            [artUrls]="artUrls()"
            (cellActivated)="activated.set($event)" />
    `,
})
class HostComponent {
    readonly view = signal<MinigameView>(
        CHESS.view({ position: CHESS.init(0, 2).position, moves: [], claimed: null }, { seat: 0 }),
    );
    readonly interactive = signal(true);
    readonly artUrls = signal<Record<string, string>>({});
    readonly activated = signal<number | null>(null);
}

/**
 * `BoardGridComponent` is the Play Yard's accessibility surface — every game
 * in the yard is played through it, so these are the tests that decide
 * whether the feature is usable keyboard-only and pad-only (the acceptance
 * criteria) rather than merely mouse-usable.
 */
describe('BoardGridComponent (doc 26 §5)', () => {
    function render() {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        return {
            fixture,
            host: fixture.componentInstance,
            grid: root.querySelector<HTMLElement>('[role="grid"]')!,
            cells: () => Array.from(root.querySelectorAll<HTMLElement>('.cell')),
        };
    }

    function press(target: Element, key: string): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [{ provide: TranslationService, useValue: fakeTranslate }],
        }).compileComponents();
    });

    it('renders a real ARIA grid: rows of gridcells with an accessible name', () => {
        const { grid, cells } = render();
        expect(grid.getAttribute('aria-label')).toBe('story.yard.chess.board');
        expect(grid.querySelectorAll('[role="row"]')).toHaveLength(8);
        expect(cells()).toHaveLength(64);
        expect(cells()[0].getAttribute('role')).toBe('gridcell');
    });

    it('every cell announces its contents by key, not by colour', () => {
        const { cells } = render();
        // a8 is a black rook in the starting position.
        expect(cells()[0].getAttribute('aria-label')).toContain('story.yard.chess.cell.rascal-rook');
        // e4 is empty.
        expect(cells()[36].getAttribute('aria-label')).toContain('story.yard.chess.cell.empty');
    });

    it('says "legal move" in words as well as drawing the hint dot', () => {
        const { fixture, host, cells } = render();
        const start = { position: CHESS.init(0, 2).position, moves: [], claimed: null };
        host.view.set(CHESS.view(start, { seat: 0, selected: 52 })); // e2 selected
        fixture.detectChanges();
        const e4 = cells()[36];
        expect(e4.getAttribute('aria-label')).toContain('story.yard.board.legal');
        expect(e4.querySelector('.hint-dot')).not.toBeNull();
    });

    it('uses a roving tabindex: exactly one cell is in the tab order', () => {
        const { cells } = render();
        const tabbable = cells().filter(cell => cell.getAttribute('tabindex') === '0');
        expect(tabbable).toHaveLength(1);
        expect(cells()[0].getAttribute('tabindex')).toBe('0');
    });

    it('arrow keys move focus in TWO dimensions and clamp at the edges', () => {
        const { fixture, cells } = render();
        cells()[0].focus();

        press(cells()[0], 'ArrowRight');
        fixture.detectChanges();
        expect(cells()[1].getAttribute('tabindex')).toBe('0');

        press(cells()[1], 'ArrowDown');
        fixture.detectChanges();
        expect(cells()[9].getAttribute('tabindex')).toBe('0');

        // Clamped, not wrapped: up from the top rank stays on the top rank.
        press(cells()[9], 'ArrowUp');
        fixture.detectChanges();
        press(cells()[1], 'ArrowUp');
        fixture.detectChanges();
        expect(cells()[1].getAttribute('tabindex')).toBe('0');

        press(cells()[1], 'ArrowLeft');
        fixture.detectChanges();
        press(cells()[0], 'ArrowLeft');
        fixture.detectChanges();
        expect(cells()[0].getAttribute('tabindex')).toBe('0');
    });

    it('Home/End and PageUp/PageDown jump to the edges of the row and file', () => {
        const { fixture, cells } = render();
        cells()[0].focus();
        press(cells()[0], 'End');
        fixture.detectChanges();
        expect(cells()[7].getAttribute('tabindex')).toBe('0');
        press(cells()[7], 'PageDown');
        fixture.detectChanges();
        expect(cells()[63].getAttribute('tabindex')).toBe('0');
        press(cells()[63], 'Home');
        fixture.detectChanges();
        expect(cells()[56].getAttribute('tabindex')).toBe('0');
        press(cells()[56], 'PageUp');
        fixture.detectChanges();
        expect(cells()[0].getAttribute('tabindex')).toBe('0');
    });

    it('consumes the arrows it handles and ignores the ones it does not', () => {
        const { cells } = render();
        expect(press(cells()[0], 'ArrowRight').defaultPrevented).toBe(true);
        // Enter/Space belong to the focused button, not to the grid.
        expect(press(cells()[0], 'Enter').defaultPrevented).toBe(false);
        expect(press(cells()[0], ' ').defaultPrevented).toBe(false);
        expect(press(cells()[0], 'a').defaultPrevented).toBe(false);
    });

    it('activating a playable cell emits its index', () => {
        const { fixture, host, cells } = render();
        // e2 has legal moves for seat 0.
        cells()[52].click();
        fixture.detectChanges();
        expect(host.activated()).toBe(52);
    });

    it('unplayable cells stay focusable but do not emit', () => {
        const { fixture, host, cells } = render();
        const empty = cells()[36]; // e4, nothing to do from here with no selection
        expect(empty.hasAttribute('disabled')).toBe(false);
        expect(empty.getAttribute('aria-disabled')).toBe('true');
        empty.click();
        fixture.detectChanges();
        expect(host.activated()).toBeNull();
    });

    it('a non-interactive board (spectating, not your turn) is readable and inert', () => {
        const { fixture, host, cells } = render();
        host.interactive.set(false);
        fixture.detectChanges();
        const grid: HTMLElement = fixture.nativeElement.querySelector('[role="grid"]');
        expect(grid.getAttribute('aria-disabled')).toBe('true');
        cells()[52].click();
        fixture.detectChanges();
        expect(host.activated()).toBeNull();
        // …but every square still announces itself.
        expect(cells()[0].getAttribute('aria-label')).toBeTruthy();
    });

    it('draws art only once its URL resolves, and never for a face-down card', () => {
        const { fixture, host, cells } = render();
        expect(cells()[0].querySelector('img')).toBeNull();
        host.artUrls.set({ [artKey({ kind: 'species', dexNo: 294 })]: 'loudred.png' });
        fixture.detectChanges();
        // a8 is the Rascal rook (Koffing, 109) — not the key we resolved.
        expect(cells()[0].querySelector('img')).toBeNull();
        host.artUrls.set({ [artKey({ kind: 'species', dexNo: 109 })]: 'koffing.png' });
        fixture.detectChanges();
        expect(cells()[0].querySelector('img')?.getAttribute('src')).toBe('koffing.png');
        // Decorative: it must not add a second announcement of the piece.
        expect(cells()[0].querySelector('img')?.getAttribute('alt')).toBe('');
    });

    describe('sizing to the space it is given', () => {
        // jsdom has no layout engine and no container queries, so — as the
        // frame's own style audits do — these assert the mechanism at the
        // source plus the two custom properties the mechanism reads.
        const source = readFileSync(
            join(
                (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '',
                'src/app/features/town/ui/dialog/table-dialog/board-grid.component.ts',
            ),
            'utf8',
        );

        it('publishes BOTH board dimensions on the host, where the floor can read them', () => {
            const { fixture } = render();
            const host: HTMLElement = fixture.nativeElement.querySelector('app-board-grid');
            expect(host.style.getPropertyValue('--cols')).toBe('8');
            expect(host.style.getPropertyValue('--rows')).toBe('8');
        });

        it('derives the cell from the container, not from the content', () => {
            // The bug this replaced: `width: max-content` over
            // `minmax(44px, 1fr)` tracks, which can only ever resolve to
            // the minimum, so the board was 366px in a dialog of any size.
            expect(source).toMatch(/container-type:\s*size/);
            expect(source).toMatch(/--cell:\s*max\(\s*var\(--cell-min\)/);
            expect(source).toContain('100cqw');
            expect(source).toContain('100cqh');
            // Square cells, driven by the one computed size.
            expect(source).toMatch(/\.cell\s*\{[^}]*width:\s*var\(--cell\);/);
            expect(source).toMatch(/\.cell\s*\{[^}]*height:\s*var\(--cell\);/);
        });

        it('floors the cell at 44 RENDERED px — the zoom correction is the point', () => {
            // A dialog pane is `zoom: var(--ui-magnification)`, so a plain
            // 44px here is 44px on screen at magnification 1 and nowhere
            // else. --ui-dialog-zoom-inv is the same correction every
            // viewport-relative length in the frame carries; without it an
            // 8x8 board (366 authored px) cannot fit the frame's own 92dvh
            // cap (331 authored px at magnification 3) on any 16:9 display.
            expect(source).toMatch(
                /--cell-min:\s*calc\(44px\s*\*\s*var\(--ui-dialog-zoom-inv,\s*1\)\)/,
            );
            // Nothing may sink under it: the cell's own min-* and the
            // host's floor are the SAME number, not a second opinion.
            expect(source).toMatch(/min-width:\s*var\(--cell-min\)/);
            expect(source).toMatch(/min-height:\s*var\(--cell-min\)/);
            expect(source).toMatch(/min-width:\s*calc\(\s*var\(--cols, 8\) \* var\(--cell-min\)/);
            expect(source).toMatch(/min-height:\s*calc\(\s*var\(--rows, 8\) \* var\(--cell-min\)/);
        });
    });

    it('artKey separates the three art kinds', () => {
        expect(artKey({ kind: 'species', dexNo: 7 })).toBe('species:7');
        expect(artKey({ kind: 'portrait', dexNo: 7 })).toBe('portrait:7');
        expect(artKey({ kind: 'item', texture: 'Gummi_Red.None' })).toBe('item:Gummi_Red.None');
    });
});
