import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { keyEchoTranslation } from '../../../../../../testing/fakes/translation';
import { DebugToolsService } from '../../../services/debug-tools.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SpriteViewerEntryComponent } from './sprite-viewer-entry.component';

/**
 * The sprite viewer's one entry (the Dev tools hub's Pokémon section): it
 * shows only behind `canUseDevTools()`, and tells its host once the
 * viewer has opened.
 */
function mount(allowed: boolean, hint = true) {
    const open = vi.fn();
    TestBed.configureTestingModule({
        imports: [SpriteViewerEntryComponent],
        providers: [
            { provide: DebugToolsService, useValue: { canUseDevTools: () => allowed } },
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
        // The click loads the dialog as a lazy chunk (`openSpriteViewer`), and
        // a cold one took 754ms to transform and evaluate on a box at load 6:
        // past a poll's 1s bound under more load. So the test waits on the
        // emission itself, which comes only after that import resolved.
        const opened = vi.fn();
        const emitted = new Promise<void>(resolve =>
            fixture.componentInstance.opened.subscribe(() => {
                opened();
                resolve();
            }),
        );
        const button = el.querySelector<HTMLButtonElement>('[data-testid="open-sprite-viewer"]')!;
        expect(el.querySelector(`#${button.getAttribute('aria-describedby')}`)?.textContent).toBe('spriteViewer.settingsHint');
        button.click();
        await emitted;
        expect(opened).toHaveBeenCalledOnce();
        expect(open).toHaveBeenCalledOnce();
    });

    it('without the hint (the narrow F3 panel), the button stands alone', () => {
        const { el } = mount(true, false);
        expect(el.querySelector('button')?.hasAttribute('aria-describedby')).toBe(false);
        expect(el.querySelector('.hint')).toBeNull();
    });
});
