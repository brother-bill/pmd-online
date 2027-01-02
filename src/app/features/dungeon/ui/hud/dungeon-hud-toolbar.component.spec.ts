import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { DungeonHudToolbarComponent, type HudToolbarButton } from './dungeon-hud-toolbar.component';
import { DungeonTurnStore } from '../../lib/turn-system/dungeon-turn.store';
import { PhoneLayoutService } from '../../services/phone-layout/phone-layout.service';
import { TutorialSkipState } from '../../../story/services/tutorial-skip-controls.service';
import { tooltipText } from '../../../../../testing/tooltip-text';

/**
 * The HUD view toolbar (doc 69 §3 [E]): since the owner's 2026-11-03
 * playtest, Face in place alone, with the input that does the same thing
 * drawn beside it; states in ARIA, a pointer press that never takes focus.
 */
function render(sideways = false) {
    TestBed.resetTestingModule();
    try {
        localStorage.clear();
    } catch {
        /* no storage */
    }
    TestBed.configureTestingModule({
        imports: [DungeonHudToolbarComponent],
        providers: [
            { provide: PhoneLayoutService, useValue: { phone: signal(sideways), portrait: signal(false), sideways: signal(sideways), faceInMenu: signal(sideways) } },
            {
                provide: TranslationService,
                useValue: { instant: (key: string, params?: Record<string, string | number>) => logText(key, params) },
            },
        ],
    });
    const fixture = TestBed.createComponent(DungeonHudToolbarComponent);
    const fired: HudToolbarButton[] = [];
    fixture.componentInstance.activated.subscribe(b => fired.push(b));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const tool = (name: HudToolbarButton) => host.querySelector<HTMLButtonElement>(`[data-hud-tool="${name}"]`)!;
    return {
        fixture,
        host,
        tool,
        fired,
        store: TestBed.inject(DungeonTurnStore),
        skip: TestBed.inject(TutorialSkipState),
    };
}

describe('DungeonHudToolbarComponent (doc 69 §3 [E], 2026-11-03 pass)', () => {
    it('keeps a hidden Face out of sight but while it is on (doc 116 §10)', () => {
        const { fixture, tool, store } = render();
        const unseen = (hide: string) => {
            fixture.componentRef.setInput('hideFace', hide);
            fixture.detectChanges();
            return tool('face').classList.contains('unseen');
        };
        expect([unseen('no'), unseen('while-off'), unseen('always')]).toEqual([false, true, true]);
        store.setFaceInPlaceToggled(true);
        expect([unseen('while-off'), unseen('always')]).toEqual([false, true]);
    });

    it('is a labelled toolbar holding the Face toggle alone', () => {
        const { host } = render();
        const bar = host.querySelector('[role="toolbar"]')!;
        expect(bar.getAttribute('aria-label')).toBe(logText('dungeon.hud.toolbar.aria'));
        expect([...host.querySelectorAll('[data-hud-tool]')].map(b => b.getAttribute('data-hud-tool'))).toEqual(['face']);
    });

    it('a touch phone on its side shows Face only while it is on, and a tap turns it off (owner 2026-12-23)', () => {
        const { fixture, tool, store } = render(true);
        expect(tool('face')).toBeNull();
        store.setFaceInPlaceToggled(true);
        fixture.detectChanges();
        expect(tool('face').getAttribute('aria-pressed')).toBe('true');
        tool('face').click();
        fixture.detectChanges();
        expect(store.faceInPlaceToggled()).toBe(false);
        expect(tool('face')).toBeNull();
    });

    it('names every key that faces in place, and draws its input', () => {
        const { tool } = render();
        expect(tool('face').getAttribute('aria-keyshortcuts')).toBe('Z C R');
        const glyph = tool('face').querySelector<HTMLElement>('lib-game-glyph')!;
        expect(glyph).not.toBeNull();
        // Decoration: the button's aria-keyshortcuts is where the keys are named.
        expect(glyph.getAttribute('aria-hidden')).toBe('true');
        expect(glyph.textContent?.trim()).toBe('Z');
        expect(tool('face').textContent).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    });

    it('toggles face in place, with aria-pressed', () => {
        const { tool, fixture, store, fired } = render();
        expect(tool('face').getAttribute('aria-pressed')).toBe('false');
        tool('face').click();
        fixture.detectChanges();
        expect(store.faceInPlaceToggled()).toBe(true);
        expect(tool('face').getAttribute('aria-pressed')).toBe('true');
        tool('face').click();
        expect(store.faceInPlaceToggled()).toBe(false);
        expect(fired).toEqual(['face', 'face']);
    });

    it('a pointer press does not take focus (Space stays the attack)', () => {
        const { tool } = render();
        const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        tool('face').dispatchEvent(down);
        expect(down.defaultPrevented).toBe(true);
    });

    describe('Skip tutorial (R70, owner 2026-11-28)', () => {
        function offered() {
            const view = render();
            const request = vi.fn(async () => undefined);
            view.skip.write.performer(request);
            view.skip.write.available(true);
            view.fixture.detectChanges();
            return { ...view, request };
        }

        it('is not drawn while no tutorial offers it', () => {
            const { tool } = render();
            expect(tool('skip')).toBeNull();
        });

        it('sits first in the toolbar, before Face, in the same panel look', () => {
            const { host, tool } = offered();
            expect([...host.querySelectorAll('[data-hud-tool]')].map(b => b.getAttribute('data-hud-tool'))).toEqual(['skip', 'face']);
            expect(tool('skip').classList).toContain('tool');
            expect(tool('skip').getAttribute('variant')).toBe('secondary');
            // Its visible words are its accessible name; the glyph is decoration.
            expect(tool('skip').querySelector('.label')?.textContent?.trim()).toBe(logText('story.tutorial.skip.label'));
            expect(tool('skip').querySelector('.label')?.getAttribute('aria-hidden')).toBeNull();
            expect(tool('skip').querySelector('lib-game-glyph')?.getAttribute('aria-hidden')).toBe('true');
        });

        it('names HUD focus mode\'s key, the one that lands on it, and draws it', () => {
            const { tool } = offered();
            expect(tool('skip').getAttribute('aria-keyshortcuts')).toBe('F6');
            expect(tooltipText(tool('skip'))).toBe(logText('dungeon.hud.log.fold_hint', { label: logText('story.tutorial.skip.label'), key: 'F6' }));
            expect(tool('skip').querySelector('lib-game-glyph')?.textContent?.trim()).toBe('F6');
        });

        it('asks for the skip (the warning is the controls\' own), and tells the overlay', () => {
            const { tool, request, fired } = offered();
            tool('skip').click();
            expect(fired).toEqual(['skip']);
            expect(request).toHaveBeenCalledOnce();
        });

        it('a pointer press does not take focus', () => {
            const { tool } = offered();
            const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
            tool('skip').dispatchEvent(down);
            expect(down.defaultPrevented).toBe(true);
        });

        it('is disabled and busy while a skip is finishing, and says a failed one in the bar row', () => {
            const { tool, skip, fixture, host } = offered();
            skip.write.working(true);
            fixture.detectChanges();
            expect(tool('skip').disabled).toBe(true);
            expect(tool('skip').getAttribute('aria-busy')).toBe('true');
            expect(tooltipText(tool('skip'))).toContain(logText('story.tutorial.skip.busy'));
            expect(host.querySelector('[role="status"]')).toBeNull();
            skip.write.working(false);
            skip.write.failure(true);
            fixture.detectChanges();
            expect(host.querySelector('.skip-failure[role="status"]')?.textContent).toContain(logText('story.tutorial.skip.recoveryFailed'));
            expect(tool('skip').disabled).toBe(false);
        });
    });
});
