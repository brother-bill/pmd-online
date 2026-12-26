import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { PanelSplitComponent } from './panel-split.component';

/** The space the two share on screen, and the panel's usual third of it. */
const ROOM = 1000;
/** No share of its own: the style's. */
const USUAL = 0;

async function mount() {
    const fixture = TestBed.createComponent(PanelSplitComponent);
    fixture.componentRef.setInput('place', 'test');
    const root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    await fixture.whenStable();
    const share = (): number => Number(root.querySelector<HTMLElement>('.split')!.style.getPropertyValue('--panel-share'));
    const line = root.querySelector<HTMLButtonElement>('[data-testid="split-line"]')!;
    const press = async (detail = 1): Promise<void> => {
        line.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
        await fixture.whenStable();
    };
    const key = async (name: string): Promise<void> => {
        line.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
        await fixture.whenStable();
    };
    const point = async (type: string, clientX: number): Promise<void> => {
        line.dispatchEvent(new PointerEvent(type, { button: 0, isPrimary: true, clientX, bubbles: true }));
        await fixture.whenStable();
    };
    return { fixture, root, line, share, press, key, point };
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

    it('starts at the share it is given', async () => {
        const { fixture, root } = await mount();
        fixture.componentRef.setInput('beside', 0.46);
        await fixture.whenStable();
        expect(root.querySelector<HTMLElement>('.split')!.style.getPropertyValue('--panel-beside')).toBe('0.46');
    });

    it('goes by presses alone through wider, all of the list, all of the picture, and back', async () => {
        const { root, line, share, press } = await mount();
        await press();
        expect(share()).toBe(0.55);
        expect(line.getAttribute('aria-valuenow')).toBe('55');
        await press();
        expect(share()).toBe(1);
        // What is out of sight is out of reach.
        expect(root.querySelector('.stage')!.hasAttribute('inert')).toBe(true);
        await press();
        expect(share()).toBe(0);
        expect(root.querySelector('.stage')!.hasAttribute('inert')).toBe(false);
        await press();
        expect(share()).toBe(USUAL);
    });

    it('is dragged, no further than a side stays of use, and the click that ends a drag is no press', async () => {
        const { share, press, point } = await mount();
        await point('pointerdown', 640);
        await point('pointermove', 642);
        expect(share()).toBe(USUAL);
        await point('pointermove', 540);
        expect(share()).toBeCloseTo(0.46, 3);
        await point('pointermove', 0);
        expect(share()).toBe(0.76);
        await point('pointerup', 0);
        await press();
        expect(share()).toBe(0.76);
    });

    it('goes back to where it was when a drag is given up', async () => {
        const { share, key, point } = await mount();
        await point('pointerdown', 640);
        await point('pointermove', 540);
        await key('Escape');
        expect(share()).toBe(USUAL);
    });

    it('is put back by a double click', async () => {
        const { share, press, key } = await mount();
        await key('ArrowLeft');
        await press(1);
        await press(2);
        expect(share()).toBe(USUAL);
    });

    it('moves by the arrow keys, and stops where a side would be too small', async () => {
        const { share, key } = await mount();
        await key('ArrowLeft');
        expect(share()).toBeCloseTo(0.385, 3);
        for (let i = 0; i < 40; i++) await key('ArrowRight');
        expect(share()).toBe(0.24);
    });

    it('hands the other two arrows on, so a d-pad is never held at the line', async () => {
        const { fixture, share, key } = await mount();
        const walk = vi.spyOn(fixture.debugElement.injector.get(DialogService), 'walkFocus').mockImplementation(() => undefined);
        await key('ArrowDown');
        await key('ArrowUp');
        expect(walk.mock.calls).toEqual([[1], [-1]]);
        expect(share()).toBe(USUAL);
    });

    it('is as it was left the next time', async () => {
        const first = await mount();
        await first.press();
        first.fixture.destroy();
        expect((await mount()).share()).toBe(0.55);
    });

    it('opens a panel that was put away, and leaves one that is there', async () => {
        const { fixture, share, press } = await mount();
        for (let i = 0; i < 3; i++) await press();
        expect(share()).toBe(0);
        fixture.componentInstance.open();
        await fixture.whenStable();
        expect(share()).toBe(USUAL);
    });
});
