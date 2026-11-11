import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { logText } from '../../../../../testing/log-text';
import { DungeonHudToolbarComponent, type HudToolbarButton } from './dungeon-hud-toolbar.component';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { PhoneLayoutService } from '../../../../core/services/phone-layout/phone-layout.service';

/**
 * The HUD view toolbar (doc 69 §3 [E]): since the owner's 2026-11-03
 * playtest, Face in place alone, with the input that does the same thing
 * drawn beside it; states in ARIA, a pointer press that never takes focus.
 */
function render() {
    TestBed.resetTestingModule();
    try {
        localStorage.clear();
    } catch {
        /* no storage */
    }
    TestBed.configureTestingModule({
        imports: [DungeonHudToolbarComponent],
        providers: [
            { provide: PhoneLayoutService, useValue: { phone: signal(false), portrait: signal(false) } },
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
    };
}

describe('DungeonHudToolbarComponent (doc 69 §3 [E], 2026-11-03 pass)', () => {
    it('is a labelled toolbar holding the Face toggle alone', () => {
        const { host } = render();
        const bar = host.querySelector('[role="toolbar"]')!;
        expect(bar.getAttribute('aria-label')).toBe(logText('dungeon.hud.toolbar.aria'));
        expect([...host.querySelectorAll('[data-hud-tool]')].map(b => b.getAttribute('data-hud-tool'))).toEqual(['face']);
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
});
