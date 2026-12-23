import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import { PanelSplitComponent } from './panel-split.component';

/** The space the two share on screen, and the panel's usual third of it. */
const ROOM = 1000;

async function mount() {
    const fixture = TestBed.createComponent(PanelSplitComponent);
    fixture.componentRef.setInput('place', 'test');
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    await fixture.whenStable();
    const share = (): number => Number(root.querySelector<HTMLElement>('.split')!.style.getPropertyValue('--panel-share'));
    const press = async (id: string): Promise<void> => {
        root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click();
        await fixture.whenStable();
    };
    const key = async (name: string): Promise<void> => {
        root.querySelector('[data-testid="split-grip"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
        await fixture.whenStable();
    };
    return { fixture, root, share, press, key };
}

describe('the split between a picture and its panel', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [{ provide: TranslationService, useValue: enTranslation() }] });
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            return new DOMRect(0, 0, this.classList.contains('panel') ? ROOM * 0.36 : ROOM, 600);
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        document.body.innerHTML = '';
        localStorage.clear();
    });

    it('gives the list more room and then all of it, and the picture likewise, by presses alone', async () => {
        const { root, share, press } = await mount();
        await press('split-more');
        expect(share()).toBe(0.55);
        await press('split-more');
        expect(share()).toBe(1);
        expect(root.querySelector('[data-testid="split-more"]')!.getAttribute('aria-disabled')).toBe('true');
        // What is out of sight is out of reach.
        expect(root.querySelector('.stage')!.hasAttribute('inert')).toBe(true);
        for (let i = 0; i < 3; i++) await press('split-less');
        expect(share()).toBe(0);
        expect(root.querySelector('.stage')!.hasAttribute('inert')).toBe(false);
    });

    it('moves by the arrow keys on its grip, and stops where a side would be too small', async () => {
        const { share, key } = await mount();
        await key('ArrowLeft');
        expect(share()).toBeCloseTo(0.384, 3);
        for (let i = 0; i < 40; i++) await key('ArrowRight');
        expect(share()).toBe(0.24);
    });

    it('is as it was left the next time', async () => {
        const first = await mount();
        await first.press('split-more');
        first.fixture.destroy();
        expect((await mount()).share()).toBe(0.55);
    });

    it('opens a panel that was put away, and leaves one that is there', async () => {
        const { fixture, share, press } = await mount();
        await press('split-less');
        expect(share()).toBe(0);
        fixture.componentInstance.open();
        await fixture.whenStable();
        expect(share()).toBe(0.36);
    });
});
