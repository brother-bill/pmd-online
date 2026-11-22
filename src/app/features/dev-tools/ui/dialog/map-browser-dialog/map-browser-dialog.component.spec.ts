import { describe, expect, it, vi } from 'vitest';
import { ApplicationRef, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { mapPreviewEntry, previewableInGroup } from '../../../../../shared/config/maps/map-preview-registry';
import { MapPreviewService } from '../../../services/map-preview.service';
import { MapBrowserDialogComponent } from './map-browser-dialog.component';

/**
 * The map browser (owner playtest 2026-11-21): it opens on the map being
 * previewed (or the one last previewed), scrolled to it with focus on it,
 * and Return to where you were sits in the footer, where the frame's
 * header cap cannot cut it in half. The kinds are one strip.
 */

async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await TestBed.inject(ApplicationRef).whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
    }
}

async function mount(opts: { on?: string | null; last?: string | null; canStart?: boolean } = {}) {
    const on = signal<string | null>(opts.on ?? null);
    const preview = {
        active: computed(() => on() !== null),
        entry: computed(() => {
            const id = on();
            return id === null ? null : (mapPreviewEntry(id) ?? null);
        }),
        lastEntryId: signal(opts.last ?? opts.on ?? null),
        canStartHere: () => opts.canStart ?? true,
        preview: vi.fn(async () => null),
        returnFromPreview: vi.fn(async () => true),
    };
    const close = vi.fn();
    const scrolled: string[] = [];
    const scrollIntoView = vi.fn(function (this: HTMLElement) {
        scrolled.push(this.dataset['mapId'] ?? '');
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, writable: true, value: scrollIntoView });
    TestBed.configureTestingModule({
        imports: [MapBrowserDialogComponent],
        providers: [
            { provide: MapPreviewService, useValue: preview },
            { provide: DialogRef, useValue: { close } },
            { provide: DialogService, useValue: { walkFocus: vi.fn() } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(MapBrowserDialogComponent);
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    await settle();
    return {
        root,
        fixture,
        preview,
        close,
        scrolled,
        byTestId: (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`),
        row: (id: string) => root.querySelector<HTMLButtonElement>(`[data-map-id="${id}"]`),
        cleanup: () => {
            root.remove();
            delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
        },
    };
}

describe('the map browser dialog', () => {
    // Well down the list: a Friend Area, since the base camps are only seven.
    const camp = previewableInGroup('friend')[9];

    it('opens on the map being previewed: scrolled to, focused, marked as on screen', async () => {
        const m = await mount({ on: camp.id });
        const row = m.row(camp.id)!;
        expect(document.activeElement).toBe(row);
        expect(m.scrolled).toEqual([camp.id]);
        expect(row.getAttribute('aria-current')).toBe('location');
        expect(row.hasAttribute('cdkfocusinitial')).toBe(true);
        expect(row.closest('li')!.classList.contains('current')).toBe(true);
        expect(m.root.querySelectorAll('[cdkfocusinitial]')).toHaveLength(1);
        m.cleanup();
    });

    it('opens on the map last previewed after a Return, without claiming it is on screen', async () => {
        const m = await mount({ on: null, last: 'town:landing' });
        expect(document.activeElement).toBe(m.row('town:landing'));
        expect(m.row('town:landing')!.hasAttribute('aria-current')).toBe(false);
        m.cleanup();
    });

    it('opens at the top when nothing was previewed yet, or the last map cannot be pressed', async () => {
        const fresh = await mount();
        expect(fresh.scrolled).toEqual([]);
        expect(fresh.root.querySelector('[cdkfocusinitial]')).toBeNull();
        fresh.cleanup();
        TestBed.resetTestingModule();
        const closed = await mount({ last: 'other:peak' });
        expect(closed.scrolled).toEqual([]);
        closed.cleanup();
    });

    it('puts Return to where you were in the footer, never the capped header', async () => {
        const m = await mount({ on: camp.id });
        const back = m.byTestId('map-browser-return')!;
        expect(back.textContent?.trim()).toBe('Return to where you were');
        expect(back.closest('[pmdDialogFooter]')).not.toBeNull();
        expect(back.closest('[pmdDialogHeader]')).toBeNull();
        back.click();
        await settle();
        expect(m.close).toHaveBeenCalled();
        expect(m.preview.returnFromPreview).toHaveBeenCalled();
        m.cleanup();
    });

    it('has no Return outside a preview', async () => {
        const m = await mount();
        expect(m.byTestId('map-browser-return')).toBeNull();
        m.cleanup();
    });

    it('lays the kinds on one scrolling strip: Base camps (7) and Friend areas (57) among them', async () => {
        // Owner playtest 2026-11-21: "i thought we only did 7 maps for base
        // camps (places where the player can live), and the rest belong to
        // friend areas". The kinds say exactly that, and so do their sections.
        const m = await mount();
        const strip = m.root.querySelector('[pmdDialogHeader] lib-game-scroll-strip');
        expect(strip).not.toBeNull();
        expect(strip!.querySelector('[data-testid="map-browser-group-camps"]')?.textContent?.trim()).toBe('Base camps (7)');
        expect(strip!.querySelector('[data-testid="map-browser-group-friend"]')?.textContent?.trim()).toBe('Friend areas (57)');
        const titles = [...m.root.querySelectorAll('.section-title')].map(title => title.textContent?.trim());
        expect(titles).toContain('Base camps (7)');
        expect(titles).toContain('Friend areas (57)');
        expect(m.root.textContent).not.toMatch(/native home/i);
        m.cleanup();
    });

    it('says why it will not start here, in the footer', async () => {
        const m = await mount({ canStart: false });
        m.row('town:landing')!.click();
        await settle();
        m.fixture.detectChanges();
        const status = m.root.querySelector('[pmdDialogFooter] .status');
        expect(status?.textContent).toContain('Start a preview from the square');
        expect(m.preview.preview).not.toHaveBeenCalled();
        m.cleanup();
    });
});
