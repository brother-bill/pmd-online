import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { ColosseumPlacementStore } from '../../../../core/services/colosseum/colosseum-placement.store';
import { openFormation } from '../../../lib/colosseum/colosseum-formation';
import { frontColumn } from '../../../lib/colosseum/colosseum-sim';
import { ColosseumPlacementComponent } from './colosseum-placement.component';

/**
 * The placement overlay's input (doc 64 §1.6): the menu is a column of the
 * lib's `libGameBtn` buttons in its strong focus scope, and Move fighters
 * hands the arrows to the arena's grid
 * until Escape gives them back. The formation logic is
 * `colosseum-formation.spec.ts`; the outcome, the store's spec.
 */

const pit = { w: 18, h: 12 };
const mounted: HTMLElement[] = [];

async function setup() {
    await TestBed.configureTestingModule({
        imports: [ColosseumPlacementComponent],
        providers: [{ provide: TranslationService, useValue: { instant: (key: string) => key } }],
    }).compileComponents();
    const store = TestBed.inject(ColosseumPlacementStore);
    const fixture = TestBed.createComponent(ColosseumPlacementComponent);
    document.body.appendChild(fixture.nativeElement);
    mounted.push(fixture.nativeElement);
    const outcome = store.open(openFormation('red', 3, pit), ['Rattata Lv10', 'Pidgey Lv10', 'Zubat Lv10'], {
        line: 1.9,
        price: () => Promise.resolve({ multiple: 2.35 }),
    });
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const items = () => [...el.querySelectorAll<HTMLButtonElement>('.placement-menu button')];
    /** A key pressed where the focus is, as a browser sends it. */
    const key = (k: string) => {
        const target = document.activeElement ?? document.body;
        target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
        target.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true }));
    };
    return { store, fixture, el, items, key, outcome };
}

describe('ColosseumPlacementComponent', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        for (const el of mounted.splice(0)) el.remove();
    });

    it('offers Start, Move, Reset and Back as lib game buttons in the strong focus scope, Start first and focused', async () => {
        const { items, el } = await setup();
        await new Promise(r => setTimeout(r));
        expect(el.querySelector('[data-testid="colosseum-placement"]')?.classList).toContain('lib-game-focus-strong');
        expect(items().every(b => b.classList.contains('lib-game-btn'))).toBe(true);
        expect(document.activeElement).toBe(items()[0]);
        expect(items().map(b => b.textContent?.trim())).toEqual([
            'story.colosseum.place.start',
            'story.colosseum.place.move',
            'story.colosseum.place.reset',
            'story.colosseum.place.back',
        ]);
        expect(el.querySelector('[role="status"]')?.textContent).toContain('story.colosseum.place.tile');
    });

    it('Start resolves the default layout', async () => {
        const { items, outcome } = await setup();
        items()[0]!.click();
        await expect(outcome).resolves.toEqual({ tiles: undefined });
    });

    it('Move hands the arrows to the grid, Enter moves a fighter, Escape returns to the menu', async () => {
        const { items, key, store, fixture, outcome } = await setup();
        items()[1]!.click();
        fixture.detectChanges();
        expect(store.mode()).toBe('grid');
        const start = store.edit()!.cursor;
        key('Enter');
        key('ArrowLeft');
        key('ArrowLeft');
        key('Enter');
        expect(store.edit()!.tiles[0]).toEqual({ x: frontColumn(pit, 'red') - 2, y: start.y });
        key('Escape');
        fixture.detectChanges();
        expect(store.mode()).toBe('menu');
        store.confirm();
        await fixture.whenStable();
        store.accept();
        expect((await outcome)?.tiles?.[0]).toEqual({ x: frontColumn(pit, 'red') - 2, y: start.y });
    });

    it('Start on a moved formation shows the book\'s price, and the menu becomes Bet, Keep placing, Back', async () => {
        const { items, store, fixture, el, outcome } = await setup();
        store.click(store.edit()!.tiles[0]!);
        store.click({ x: frontColumn(pit, 'red') - 1, y: 0 });
        items()[0]!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(store.quote()).toEqual({ state: 'priced', multiple: 2.35, line: 1.9 });
        const quote = el.querySelector('[data-testid="colosseum-placement-quote"]');
        expect(quote?.textContent).toContain('story.colosseum.place.priced');
        // The quote is announced from its own live region; the tile readout steps aside.
        expect(quote?.getAttribute('role')).toBe('status');
        expect(el.querySelector('[data-testid="colosseum-placement-status"]')?.textContent?.trim()).toBe('');
        expect(items().map(b => b.textContent?.trim())).toEqual([
            'story.colosseum.place.accept',
            'story.colosseum.place.keep',
            'story.colosseum.place.back',
        ]);
        items()[0]!.click();
        expect((await outcome)?.tiles?.[0]).toEqual({ x: frontColumn(pit, 'red') - 1, y: 0 });
    });

    it('Escape on the menu is Back', async () => {
        const { items, outcome } = await setup();
        items()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await expect(outcome).resolves.toBeNull();
    });

    it('the arrows leave the grid alone while the menu has them', async () => {
        const { key, store } = await setup();
        const before = store.edit();
        key('ArrowLeft');
        key('Enter');
        expect(store.edit()).toBe(before);
    });
});
