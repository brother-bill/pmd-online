import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AssetService } from '../../../core/services/asset.service';
import { PmdItemTileComponent } from './item-tile.component';
import type { ItemTileDetailTone, ItemTileTone } from './item-tile.component';
import { PmdItemTileFitDirective } from './item-tile-fit.directive';
import { ITEM_TILE_HEIGHT } from './item-tile-fit';

@Component({
    standalone: true,
    imports: [PmdItemTileComponent, PmdItemTileFitDirective],
    template: `
        <ul class="grid" [appPmdItemTileFit]="count()">
            <li>
                <button
                    type="button"
                    appPmdItemTile
                    [name]="name()"
                    [iconId]="iconId()"
                    [glyph]="glyph()"
                    [qty]="qty()"
                    [detail]="detail()"
                    [detailTone]="detailTone()"
                    [mark]="mark()"
                    [tone]="tone()"
                    [active]="active()"
                    aria-label="Oran Berry, ×3"
                    (click)="clicks.set(clicks() + 1)">
                    <svg class="projected" aria-hidden="true"></svg>
                </button>
            </li>
        </ul>
    `,
})
class HostComponent {
    readonly count = signal(1);
    readonly name = signal('Oran Berry');
    readonly iconId = signal<string | null>('oran-berry');
    readonly glyph = signal<string | null>(null);
    readonly qty = signal<number | null>(3);
    readonly detail = signal('');
    readonly detailTone = signal<ItemTileDetailTone>('note');
    readonly mark = signal('');
    readonly tone = signal<ItemTileTone>('plain');
    readonly active = signal(false);
    readonly clicks = signal(0);
}

describe('PmdItemTileComponent', () => {
    async function render() {
        await TestBed.configureTestingModule({
            imports: [HostComponent],
            providers: [
                {
                    provide: AssetService,
                    useValue: { getAssetUrl: (path: string) => `https://cdn.test/${path}` },
                },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const root = fixture.nativeElement as HTMLElement;
        const tile = root.querySelector<HTMLButtonElement>('button')!;
        const update = async () => {
            fixture.detectChanges();
            await fixture.whenStable();
        };
        return { fixture, host: fixture.componentInstance, root, tile, update };
    }

    it('draws the icon, the name beside it and the count as the badge on the art', async () => {
        const { tile } = await render();
        expect(tile.classList.contains('pmd-item-tile')).toBe(true);
        const art = tile.querySelector('.art-box')!;
        expect(art.querySelector('app-item-icon')).not.toBeNull();
        expect(art.querySelector('.qty')!.textContent!.trim()).toBe('×3');
        expect(tile.querySelector('.text .name')!.textContent!.trim()).toBe('Oran Berry');
        // Nothing under the name for a plain pile.
        expect(tile.querySelector('.detail')).toBeNull();
        expect(tile.querySelector('.mark')).toBeNull();
    });

    it('stays the host button: its label, its type and its click are the consumer’s', async () => {
        const { host, tile } = await render();
        expect(tile.tagName).toBe('BUTTON');
        expect(tile.getAttribute('type')).toBe('button');
        expect(tile.getAttribute('aria-label')).toBe('Oran Berry, ×3');
        tile.click();
        expect(host.clicks()).toBe(1);
    });

    /**
     * The words drawn on a tile repeat the button's label: hidden from the
     * accessibility tree, so a screen reader hears the cell once.
     */
    it('hides its drawn words from assistive tech (the label already says them)', async () => {
        const { tile } = await render();
        expect(tile.querySelector('.text')!.getAttribute('aria-hidden')).toBe('true');
        expect(tile.querySelector('.qty')!.getAttribute('aria-hidden')).toBe('true');
    });

    it('draws a price in gold, or a plain note, under the name', async () => {
        const { host, tile, update } = await render();
        host.detail.set('12 Poké');
        host.detailTone.set('price');
        await update();
        const detail = tile.querySelector('.detail')!;
        expect(detail.textContent!.trim()).toBe('12 Poké');
        expect(detail.classList.contains('price')).toBe(true);

        host.detailTone.set('note');
        await update();
        expect(tile.querySelector('.detail')!.classList.contains('price')).toBe(false);
    });

    it('shows no badge for a one-of-a-kind ware', async () => {
        const { host, tile, update } = await render();
        host.qty.set(null);
        await update();
        expect(tile.querySelector('.qty')).toBeNull();
        host.qty.set(0);
        await update();
        expect(tile.querySelector('.qty')!.textContent!.trim()).toBe('×0');
    });

    it('falls back to a glyph, then to the host’s projected art', async () => {
        const { host, tile, update } = await render();
        expect(tile.querySelector('svg.projected')).toBeNull();

        host.iconId.set(null);
        host.glyph.set('?');
        await update();
        expect(tile.querySelector('app-item-icon')).toBeNull();
        expect(tile.querySelector('.art.glyph')!.textContent!.trim()).toBe('?');
        expect(tile.querySelector('svg.projected')).toBeNull();

        host.glyph.set(null);
        await update();
        expect(tile.querySelector('.art.glyph')).toBeNull();
        expect(tile.querySelector('.art-box svg.projected')).not.toBeNull();
    });

    it('draws the glyph in place of an icon whose every link failed', async () => {
        const { host, tile, update } = await render();
        // A bookshelf's chain is its furniture art, then its item sprite
        // (item-icon.component.spec.ts): fail every link until none is left.
        host.iconId.set('bookshelf');
        host.glyph.set('?');
        await update();
        expect(tile.querySelector('img')).not.toBeNull();
        expect(tile.querySelector('.glyph')).toBeNull();
        for (let i = 0; i < 10 && tile.querySelector('img'); i++) {
            tile.querySelector('img')!.dispatchEvent(new Event('error'));
            await update();
        }
        expect(tile.querySelector('img')).toBeNull();
        expect(tile.querySelector('.art-box .art.glyph')!.textContent).toBe('?');
        expect(tile.querySelector('svg.projected')).toBeNull();
    });

    it('carries the cursor, blocked and locked states as classes, and the marker', async () => {
        const { host, tile, update } = await render();
        host.active.set(true);
        host.tone.set('blocked');
        host.mark.set('✕');
        await update();
        expect(tile.classList.contains('pmd-cursor-active')).toBe(true);
        expect(tile.classList.contains('blocked')).toBe(true);
        expect(tile.classList.contains('locked')).toBe(false);
        expect(tile.querySelector('.mark')!.textContent!.trim()).toBe('✕');
        expect(tile.querySelector('.mark')!.getAttribute('aria-hidden')).toBe('true');

        host.tone.set('locked');
        host.active.set(false);
        await update();
        expect(tile.classList.contains('locked')).toBe(true);
        expect(tile.classList.contains('blocked')).toBe(false);
        expect(tile.classList.contains('pmd-cursor-active')).toBe(false);
    });

    /**
     * jsdom has no layout, so the fit directive measures nothing: no width
     * is published and a tile draws at its minimum. The HEIGHT is the fit's
     * own constant either way, so the CSS and the arithmetic share one number.
     */
    it('publishes the tile height on the grid, and no width before a measurement', async () => {
        const { root } = await render();
        const grid = root.querySelector<HTMLElement>('ul')!;
        expect(grid.classList.contains('pmd-item-tiles')).toBe(true);
        expect(grid.style.getPropertyValue('--pmd-tile-h')).toBe(`${ITEM_TILE_HEIGHT}px`);
        expect(grid.style.getPropertyValue('--pmd-tile-w')).toBe('');
        expect(grid.getAttribute('data-pmd-tile-cols')).toBeNull();
    });
});

/** The partner's side of a trade: the same tile as a read-only list row. */
@Component({
    standalone: true,
    imports: [PmdItemTileComponent],
    template: `
        <ul>
            <li appPmdItemTile name="Apple" [qty]="3" glyph="📦" aria-label="Apple ×3" tabindex="0" data-lib-cursor></li>
        </ul>
    `,
})
class RowHostComponent {}

describe('PmdItemTileComponent on a list row', () => {
    it('draws the same tile on an li, named by the host and with nothing to press', async () => {
        await TestBed.configureTestingModule({ imports: [RowHostComponent] }).compileComponents();
        const fixture = TestBed.createComponent(RowHostComponent);
        fixture.detectChanges();
        const row = (fixture.nativeElement as HTMLElement).querySelector('li')!;
        expect(row.classList.contains('pmd-item-tile')).toBe(true);
        expect(row.querySelector('.name')!.textContent!.trim()).toBe('Apple');
        expect(row.querySelector('.qty')!.textContent!.trim()).toBe('×3');
        expect(row.querySelector('.art.glyph')!.textContent!.trim()).toBe('📦');
        expect(row.querySelector('.text')!.getAttribute('aria-hidden')).toBe('true');
        expect(row.getAttribute('aria-label')).toBe('Apple ×3');
        expect(row.querySelector('button')).toBeNull();
    });
});

/**
 * The two dialogs the owner asked to be consistent (2026-11-20) draw their
 * cells with THIS tile, inside a fitted grid, and keep no tile styles of
 * their own, so the two cannot drift apart again.
 */
describe('the item lists that share the tile', () => {
    const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
    const APP_ROOT = nodeProcess?.cwd() ?? '';
    const files = [
        'src/app/features/town/ui/dialog/kecleon-shop-dialog/kecleon-shop-dialog.component.ts',
        'src/app/features/town/ui/dialog/storage-dialog/storage-dialog.component.ts',
        // The party trade table (doc 54 §6.3): the same shelf for my bag.
        'src/app/features/multiplayer/ui/dialog/trade-dialog/trade-dialog.component.ts',
    ];

    for (const file of files) {
        const text = readFileSync(join(APP_ROOT, file), 'utf8');
        it(`${file.split('/').pop()} draws its cells with appPmdItemTile in a fitted grid`, () => {
            expect(text).toMatch(/appPmdItemTile\b(?!Fit)/);
            expect(text).toMatch(/\[appPmdItemTileFit\]=/);
            // No second copy of the tile's look: no art size, no badge, no
            // filling icon cell that would grow the art past the tile's.
            expect(text).not.toMatch(/\.tile-(name|price|qty|text)\b/);
            expect(text).not.toMatch(/--pmd-icon-fill/);
            expect(text).not.toMatch(/\.icon:hover/);
        });

        // Operator, 2026-11-21: the same tile was not the same layout. Both
        // lists sit in the ONE shelf + detail pane, and keep no pane styles
        // of their own (a second copy is how the two drifted).
        it(`${file.split('/').pop()} lays its list out in the shared item shelf`, () => {
            expect(text).toContain('<app-pmd-item-shelf');
            expect(text).not.toMatch(/^\s*\.panel(-body|-head|-desc|-hint)?\s*\{/m);
            expect(text).not.toMatch(/^\s*\.thumb\.large\s*\{/m);
        });
    }
});
