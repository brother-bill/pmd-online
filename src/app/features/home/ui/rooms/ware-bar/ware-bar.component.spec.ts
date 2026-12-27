import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it, vi } from 'vitest';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import { WaresTrackedService } from '../../../services/wares-tracked.service';
import type { CatalogPiece } from '../../../view-3d/rooms/pack-room-decor';
import { WareBarComponent, type ChosenWare } from './ware-bar.component';

const SOFA: CatalogPiece = { name: 'R3_Sofa', file: 3, label: 'Sofa', kind: 'sofa', size: [2, 1, 1], picture: 'R3_Sofa', repeat: false };
const CHOSEN: ChosenWare = { name: 'Sofa 1', price: '2,400 Poké', details: 'Living room 1', onSale: true, state: 'For sale today' };

async function mount(inputs: Record<string, unknown>) {
    const tracked = { has: () => false, toggle: vi.fn() };
    TestBed.configureTestingModule({ providers: [{ provide: TranslationService, useValue: enTranslation() }, { provide: WaresTrackedService, useValue: tracked }] });
    const fixture = TestBed.createComponent(WareBarComponent);
    for (const [name, value] of Object.entries({ ware: null, canBuy: false, hint: 'Choose a piece', ...inputs })) fixture.componentRef.setInput(name, value);
    const bought = vi.fn();
    const alike = vi.fn();
    fixture.componentInstance.bought.subscribe(bought);
    fixture.componentInstance.alike.subscribe(alike);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const press = (id: string): void => root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!.click();
    return { fixture, root, press, bought, alike, tracked };
}

describe('the bar of the chosen ware', () => {
    it('has its three buttons with nothing chosen, and they do nothing', async () => {
        const { root, press, bought, alike, tracked } = await mount({});
        expect(root.textContent).toContain('Choose a piece');
        for (const id of ['wares-buy', 'piece-track', 'wares-alike']) {
            expect(root.querySelector(`[data-testid="${id}"]`)!.getAttribute('aria-disabled')).toBe('true');
            press(id);
        }
        expect([bought, alike, tracked.toggle].some(({ mock }) => mock.calls.length)).toBe(false);
    });

    it('buys, tracks and finds more like it', async () => {
        const { root, press, bought, alike, tracked } = await mount({ piece: SOFA, ware: CHOSEN, canBuy: true });
        for (const words of ['Sofa 1', '2,400 Poké', 'Living room 1', 'For sale today']) expect(root.textContent).toContain(words);
        press('wares-buy');
        press('piece-track');
        press('wares-alike');
        expect(bought).toHaveBeenCalledOnce();
        expect(alike).toHaveBeenCalledOnce();
        expect(tracked.toggle).toHaveBeenCalledWith(SOFA);
    });

    it('is put away by the X in its corner while it is a card, and as a bar has none', async () => {
        const { root, fixture, press } = await mount({ piece: SOFA, ware: CHOSEN, canBuy: true });
        expect(root.querySelector('[data-testid="wares-close"]')).toBeNull();
        fixture.componentRef.setInput('card', true);
        const left = vi.fn();
        fixture.componentInstance.left.subscribe(left);
        await fixture.whenStable();
        expect(root.querySelector('[data-testid="wares-close"]')!.getAttribute('aria-label')).toBe('Close');
        press('wares-close');
        expect(left).toHaveBeenCalledOnce();
    });

    it('says how the purchase went where it said whether it was for sale', async () => {
        const { root, fixture } = await mount({ piece: SOFA, ware: CHOSEN, canBuy: true });
        fixture.componentRef.setInput('notice', 'Sofa 1 is yours.');
        await fixture.whenStable();
        expect(root.querySelector('[data-testid="wares-state"]')!.textContent).toBe('Sofa 1 is yours.');
    });
});
