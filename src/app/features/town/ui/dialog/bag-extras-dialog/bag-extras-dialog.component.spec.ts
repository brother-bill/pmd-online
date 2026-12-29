import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { enInstant } from '../../../../../../testing/en-pack';
import { BagExtrasDialogComponent, type BagExtrasData } from './bag-extras-dialog.component';

function render(moved: BagExtrasData['moved'], why: BagExtrasData['why'] = 'slots') {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [BagExtrasDialogComponent],
        providers: [
            { provide: DialogRef, useValue: { close } },
            { provide: DIALOG_DATA, useValue: { moved, why } satisfies BagExtrasData },
            { provide: TranslationService, useValue: { instant: enInstant } },
        ],
    });
    const fixture = TestBed.createComponent(BagExtrasDialogComponent);
    fixture.detectChanges();
    return { root: fixture.nativeElement as HTMLElement, close };
}

const words = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim();

describe('BagExtrasDialogComponent', () => {
    it('lists each item with its count under the heading, and says what is locked in words', () => {
        const { root } = render([{ itemId: 'reviver_seed', qty: 89, locked: 0 }, { itemId: 'oran_berry', qty: 4, locked: 3 }]);
        const heading = root.querySelector('h2')!;
        expect(words(heading)).toBe('Extra items moved to storage');
        const list = root.querySelector('ul')!;
        expect(list.getAttribute('aria-labelledby')).toBe(heading.id);
        expect([...list.querySelectorAll('li')].map(words)).toEqual(['Reviver Seed ×89', 'Oran Berry ×4 3 locked: storage is full.']);
        expect(root.querySelector('.art')?.getAttribute('aria-hidden')).toBe('true');
    });

    it.each([
        { why: 'slots', says: 'Your bag is out of slots. These are in storage now:' },
        { why: 'set-out', says: 'Only one stack of each item goes into a dungeon. These are in storage now:' },
    ] as const)('says why ($why)', ({ why, says }) => {
        const { root } = render([{ itemId: 'reviver_seed', qty: 20, locked: 0 }], why);
        expect(words(root.querySelector('.intro'))).toBe(says);
    });

    it('says what permanent boosts above the limit came back as, under its own heading', () => {
        const { root } = render([{ itemId: 'protein', qty: 7, locked: 0 }, { itemId: 'life_seed', qty: 2, locked: 2 }], 'boost-limit');
        expect(words(root.querySelector('h2'))).toBe('Extra vitamins and Life Seeds came back');
        expect(words(root.querySelector('.intro'))).toBe('Each stat now has a limit. What went over it is back in storage:');
        expect([...root.querySelectorAll('li')].map(words)).toEqual(['Protein ×7', 'Life Seed ×2 2 locked: storage is full.']);
    });

    it('opens with focus parked on the heading, and Continue closes it', () => {
        const { root, close } = render([{ itemId: 'reviver_seed', qty: 1, locked: 0 }]);
        const heading = root.querySelector('h2')!;
        expect(heading.hasAttribute('cdkFocusInitial')).toBe(true);
        expect(heading.getAttribute('tabindex')).toBe('-1');
        const button = root.querySelector<HTMLButtonElement>('button[libGameBtn]:not([data-pmd-frame-close])')!;
        expect(words(button)).toBe('Continue');
        button.click();
        expect(close).toHaveBeenCalledOnce();
    });
});
