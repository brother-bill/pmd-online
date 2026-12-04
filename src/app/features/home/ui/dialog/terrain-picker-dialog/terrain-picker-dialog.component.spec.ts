import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { HomeTerrainService } from '../../../services/home-terrain.service';
import { TownPaymentService, type TownPaymentResult } from '../../../../../core/services/town-payment/town-payment.service';
import { CAMPS, CAMP_IDS } from '../../../../../shared/config/terrain-registry';
import { FRIEND_AREA_SLUGS } from '../../../../../shared/lib/camp-housing/camps.config';
import type { BaseTerrainId } from '../../../../../shared/config/terrain-registry';
import EN from '../../../../../../../public/i18n/en.json';
import ES from '../../../../../../../public/i18n/es.json';
import JA from '../../../../../../../public/i18n/ja.json';
import { TerrainPickerDialogComponent } from './terrain-picker-dialog.component';

/** A key resolved against a real pack, or the key itself when it is missing. */
function translated(locale: object, key: string): string {
    let node: unknown = locale;
    for (const part of key.split('.')) {
        if (node === null || typeof node !== 'object') return key;
        node = Reflect.get(node, part);
    }
    return typeof node === 'string' ? node : key;
}

interface Options {
    price?: number;
    moved?: boolean;
    /** What the till answers: paid, short of bag and bank, or a declined bank line. */
    canPay?: boolean | 'declined';
    locale?: object;
    current?: BaseTerrainId;
    choose?: (id: string) => Promise<unknown>;
}

function configure({ price = 0, moved, canPay = true, locale, current = 'forest', choose: chooseImpl }: Options = {}) {
    const choose = vi.fn().mockImplementation(chooseImpl ?? (async (id: string) => id));
    const answer: TownPaymentResult =
        canPay === true
            ? { ok: true, payment: { carried: price, bank: 0 } }
            : { ok: false, reason: canPay === 'declined' ? 'declined' : 'short' };
    const payAtCounter = vi.fn().mockResolvedValue(answer);
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: DIALOG_DATA, useValue: { price, moved } },
            { provide: DialogRef, useValue: { close } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, string>) =>
                        locale ? translated(locale, key) : params ? `${key} ${JSON.stringify(params)}` : key,
                },
            },
            // The service's real list: `options()` reads no state.
            {
                provide: HomeTerrainService,
                useValue: { terrain: () => current, options: () => HomeTerrainService.prototype.options(), choose },
            },
            { provide: TownPaymentService, useValue: { payAtCounter } },
            // Only the rendered cases reach these: the frame and the lists.
            { provide: DialogService, useValue: { walkFocus: vi.fn(), inputPane: () => null } },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: vi.fn(),
                    unregisterAction: vi.fn(),
                    buttonEvents: () => new Subject(),
                },
            },
        ],
    });
    return { choose, payAtCounter, close };
}

/** The component without a view: rows and `pick` only. */
function setup(options: Options = {}) {
    const spies = configure(options);
    const component = TestBed.runInInjectionContext(() => new TerrainPickerDialogComponent());
    return { component, ...spies };
}

/** The component rendered, its first-render focus settled. */
async function render(options: Options = {}) {
    const spies = configure(options);
    const fixture = TestBed.createComponent(TerrainPickerDialogComponent);
    document.body.appendChild(fixture.nativeElement);
    await settle(fixture);
    await settle(fixture);
    return { fixture, host: fixture.nativeElement as HTMLElement, ...spies };
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

async function press(fixture: ComponentFixture<unknown>, key: string): Promise<void> {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await settle(fixture);
}

function groundList(host: HTMLElement): HTMLElement {
    return host.querySelector<HTMLElement>('ul.rows')!;
}

function focusedCardName(): string | undefined {
    return document.activeElement?.querySelector('.card-name')?.firstChild?.textContent?.trim();
}

afterEach(() => {
    document.body.replaceChildren();
});

describe('the terrain picker offers the seven camps (owner 2026-11-05)', () => {
    it('lists exactly the seven camps, in registry order, and no home zone', () => {
        const { component } = setup();
        expect(component.rows().map(row => row.id)).toEqual([...CAMP_IDS]);
        expect(component.rows()).toHaveLength(7);
        for (const row of component.rows()) expect(FRIEND_AREA_SLUGS as readonly string[]).not.toContain(row.id);
    });

    it('renders one card per camp in a single list', async () => {
        const { host } = await render();
        expect(host.querySelectorAll('ul')).toHaveLength(1);
        expect(groundList(host).getAttribute('aria-label')).toBe('story.home.terrain.list');
        // The list is windowed, so jsdom may draw fewer cards than it holds:
        // every card drawn is the next camp, and each says it is one of seven.
        const rows = Array.from(groundList(host).querySelectorAll('li.row'));
        expect(rows.length).toBeGreaterThan(0);
        const names = rows.map(row => row.querySelector('.card-name')?.firstChild?.textContent?.trim());
        expect(names).toEqual(CAMPS.slice(0, rows.length).map(camp => camp.nameKey));
        for (const row of rows) expect(row.getAttribute('aria-setsize')).toBe('7');
    });

    it('says why it is asking, and asks nothing for it, on the free re-pick an old ground is owed', async () => {
        const { component, choose, payAtCounter, close } = setup({ moved: true, price: 500, current: 'spring' });
        expect(component.price).toBe(0);
        expect(component.notice()).toBe(
            `story.home.terrain.intro.moved ${JSON.stringify({ camp: 'story.home.terrain.spring.name' })}`,
        );
        const garden = component.rows().find(row => row.id === 'garden')!;
        await component.pick(garden);
        expect(payAtCounter).not.toHaveBeenCalled();
        expect(choose).toHaveBeenCalledExactlyOnceWith('garden');
        expect(close).toHaveBeenCalledExactlyOnceWith('garden');
    });
});

describe('the terrain picker keyboard', () => {
    it('opens with the current ground focused, marked current and disabled', async () => {
        const { host } = await render({ current: 'snow' });
        const focused = document.activeElement as HTMLButtonElement;
        expect(groundList(host).contains(focused)).toBe(true);
        expect(focusedCardName()).toBe('story.home.terrain.snow.name');
        expect(focused.getAttribute('aria-current')).toBe('true');
        expect(focused.getAttribute('aria-disabled')).toBe('true');
        expect(host.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
    });

    it('walks the camps with the arrows and takes Home/End', async () => {
        const { fixture } = await render({ current: 'forest' });
        expect(focusedCardName()).toBe(CAMPS[0].nameKey);
        await press(fixture, 'ArrowDown');
        expect(focusedCardName()).toBe(CAMPS[1].nameKey);
        await press(fixture, 'End');
        expect(focusedCardName()).toBe(CAMPS[CAMPS.length - 1].nameKey);
        await press(fixture, 'Home');
        expect(focusedCardName()).toBe(CAMPS[0].nameKey);
    });

    it('Enter on a camp picks it', async () => {
        const { fixture, choose, close } = await render({ current: 'forest' });
        await press(fixture, 'End');
        const last = CAMPS[CAMPS.length - 1].id;
        // A button's Enter IS its click; jsdom does not synthesise it.
        (document.activeElement as HTMLButtonElement).click();
        await settle(fixture);
        expect(choose).toHaveBeenCalledExactlyOnceWith(last);
        expect(close).toHaveBeenCalledExactlyOnceWith(last);
    });

    it('a tap on the current ground does nothing', async () => {
        const { fixture, choose, close, payAtCounter } = await render({ current: 'canyon', price: 500 });
        (document.activeElement as HTMLButtonElement).click();
        await settle(fixture);
        expect(payAtCounter).not.toHaveBeenCalled();
        expect(choose).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
    });
});

describe('the terrain picker pick', () => {
    function spring(component: TerrainPickerDialogComponent) {
        return component.rows().find(row => row.id === 'spring')!;
    }

    it('allows the deed\'s first pick for free', async () => {
        const { component, choose, payAtCounter, close } = setup();
        await component.pick(spring(component));
        expect(payAtCounter).not.toHaveBeenCalled();
        expect(choose).toHaveBeenCalledExactlyOnceWith('spring');
        expect(close).toHaveBeenCalledExactlyOnceWith('spring');
    });

    it('takes the price at Wares, then moves the base', async () => {
        const { component, choose, payAtCounter, close } = setup({ price: 500 });
        expect(component.notice()).toBe(`story.home.terrain.intro.paid ${JSON.stringify({ price: '500' })}`);
        await component.pick(spring(component));
        // The till pays (bag, then bank after its line), naming the ground in its prompt.
        expect(payAtCounter).toHaveBeenCalledExactlyOnceWith(500, spring(component).name);
        expect(choose).toHaveBeenCalledExactlyOnceWith('spring');
        expect(payAtCounter.mock.invocationCallOrder[0]).toBeLessThan(choose.mock.invocationCallOrder[0]);
        expect(close).toHaveBeenCalledExactlyOnceWith('spring');
    });

    it('says too poor and moves nothing when the money is short', async () => {
        const { component, choose, close } = setup({ price: 500, canPay: false });
        await component.pick(spring(component));
        expect(choose).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
        expect(component.notice()).toBe('story.home.terrain.too-poor');
    });

    it('moves nothing and says nothing when the bank line is declined', async () => {
        const { component, choose, close } = setup({ price: 500, canPay: 'declined' });
        const before = component.notice();
        await component.pick(spring(component));
        expect(choose).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
        expect(component.notice()).toBe(before);
        expect(component.busy()).toBe(false);
    });

    it('says failed and stays open when the save refuses the move', async () => {
        const { component, close } = setup({ choose: () => Promise.reject(new Error('no write')) });
        await component.pick(spring(component));
        expect(close).not.toHaveBeenCalled();
        expect(component.notice()).toBe('story.home.terrain.failed');
        expect(component.busy()).toBe(false);
    });

    it('disables every ground while a move is in flight', async () => {
        let release!: () => void;
        const { fixture, host, choose } = await render({
            current: 'forest',
            choose: () => new Promise<void>(resolve => (release = resolve)),
        });
        const component = fixture.componentInstance;
        const move = component.pick(component.rows().find(row => !row.current)!);
        await settle(fixture);
        const cards = Array.from(groundList(host).querySelectorAll<HTMLButtonElement>('button.card'));
        expect(cards.length).toBeGreaterThan(0);
        expect(cards.every(card => card.disabled)).toBe(true);
        await component.pick(component.rows()[1]);
        expect(choose).toHaveBeenCalledTimes(1);
        release();
        await move;
    });
});

describe.each([['en', EN], ['es', ES], ['ja', JA]] as const)('the %s picker', (_language, locale) => {
    it('names the list and the free re-pick', () => {
        for (const key of ['story.home.terrain.list', 'story.home.terrain.intro.moved']) {
            expect(translated(locale, key), key).not.toBe(key);
        }
        expect(translated(locale, 'story.home.terrain.intro.moved')).toContain('{{camp}}');
    });

    it.each(CAMPS.map(terrain => [terrain.id, terrain] as const))(
        '%s has a translated name and blurb, a truthful pond note and is selectable',
        async (id, terrain) => {
            const { component, choose, close } = setup({ locale, current: id === 'forest' ? 'snow' : 'forest' });
            const row = component.rows().find(candidate => candidate.id === id)!;
            expect(row.name).toBe(translated(locale, terrain.nameKey));
            expect(row.name).not.toBe(terrain.nameKey);
            expect(row.blurb).toBe(translated(locale, terrain.blurbKey));
            expect(row.blurb).not.toBe(terrain.blurbKey);
            // A wet camp keeps its pond, so the note is the blank placeholder.
            expect(row.water).toBe(
                terrain.water ? '\u00a0' : translated(locale, 'story.home.terrain.pond-elsewhere'),
            );
            expect(row.current).toBe(false);
            await component.pick(row);
            expect(choose).toHaveBeenCalledExactlyOnceWith(id);
            expect(close).toHaveBeenCalledExactlyOnceWith(id);
        },
    );
});
