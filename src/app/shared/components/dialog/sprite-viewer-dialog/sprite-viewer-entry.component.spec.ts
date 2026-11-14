import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { keyEchoTranslation } from '../../../../../testing/fakes/translation';
import { DebugToolsService } from '../../../../core/services/debug-tools/debug-tools.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SpriteViewerEntryComponent } from './sprite-viewer-entry.component';

/**
 * The sprite viewer's one entry (F3, Settings, a future Dev tools hub): it
 * shows only behind `canUseSpriteViewer()`, and tells its host once the
 * viewer has opened.
 */
function mount(allowed: boolean, hint = true) {
    const open = vi.fn();
    TestBed.configureTestingModule({
        imports: [SpriteViewerEntryComponent],
        providers: [
            { provide: DebugToolsService, useValue: { canUseSpriteViewer: () => allowed } },
            { provide: DialogService, useValue: { open } },
            { provide: TranslationService, useValue: keyEchoTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(SpriteViewerEntryComponent);
    fixture.componentRef.setInput('hint', hint);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, open };
}

afterEach(() => TestBed.resetTestingModule());

describe('SpriteViewerEntryComponent', () => {
    it('renders nothing for a player', () => {
        const { el } = mount(false);
        expect(el.querySelector('button')).toBeNull();
    });

    it('behind the gate: a described button that opens the viewer and says so', async () => {
        const { el, open, fixture } = mount(true);
        const opened = vi.fn();
        fixture.componentInstance.opened.subscribe(opened);
        const button = el.querySelector<HTMLButtonElement>('[data-testid="open-sprite-viewer"]')!;
        expect(el.querySelector(`#${button.getAttribute('aria-describedby')}`)?.textContent).toBe('spriteViewer.settingsHint');
        button.click();
        await vi.waitFor(() => expect(opened).toHaveBeenCalledOnce());
        expect(open).toHaveBeenCalledOnce();
    });

    it('without the hint (the narrow F3 panel), the button stands alone', () => {
        const { el } = mount(true, false);
        expect(el.querySelector('button')?.hasAttribute('aria-describedby')).toBe(false);
        expect(el.querySelector('.hint')).toBeNull();
    });
});
