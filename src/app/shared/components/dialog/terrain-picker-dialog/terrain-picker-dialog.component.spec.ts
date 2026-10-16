import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject } from 'rxjs';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HomeTerrainService } from '../../../../core/services/home/home-terrain.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { CAMPS, HOME_ZONES, HOME_ZONE_IDS, TERRAINS } from '../../../config/terrain-registry';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import EN from '../../../../../../public/i18n/en.json';
import ES from '../../../../../../public/i18n/es.json';
import JA from '../../../../../../public/i18n/ja.json';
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

function setup(price = 0, canPay = true, locale?: object) {
    const choose = vi.fn().mockImplementation(async (id: string) => id);
    const spendMoney = vi.fn().mockResolvedValue(canPay);
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: DIALOG_DATA, useValue: { price } },
            { provide: DialogRef, useValue: { close } },
            {
                provide: TranslationService,
                useValue: { instant: (key: string) => (locale ? translated(locale, key) : key) },
            },
            { provide: HomeTerrainService, useValue: { terrain: () => 'forest', options: () => TERRAINS, choose } },
            { provide: SaveService, useValue: { spendMoney } },
            // Only the rendered case reaches these: the frame and the list.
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
    const component = TestBed.runInInjectionContext(() => new TerrainPickerDialogComponent());
    return { component, choose, spendMoney, close };
}

describe('the terrain picker home zones', () => {
    it('lists the seven camps followed by every home zone, Safari first', () => {
        const { component } = setup();
        const rows = component.rows();
        const camps = CAMPS.length;
        expect(rows.slice(0, camps).map(row => row.id)).toEqual(CAMPS.map(camp => camp.id));
        expect(rows.slice(camps).map(row => row.id)).toEqual([...HOME_ZONE_IDS]);
        expect(rows.slice(camps).map(row => row.id)).toEqual(HOME_ZONES.map(zone => zone.id));
        expect(rows).toHaveLength(TERRAINS.length);
        expect(rows.slice(0, camps).every(row => row.group === 'story.home.terrain.groups.camps')).toBe(true);
        expect(rows.slice(camps).every(row => row.group === 'story.home.terrain.groups.zones')).toBe(true);
        expect(rows[camps]).toMatchObject({
            id: 'safari', name: 'story.home.terrain.safari.name',
            water: 'story.home.terrain.pond-elsewhere', current: false,
        });
    });

    it('allows the first home-zone pick for free', async () => {
        const { component, choose, spendMoney, close } = setup();
        await component.pick(component.rows()[CAMPS.length]);
        expect(spendMoney).not.toHaveBeenCalled();
        expect(choose).toHaveBeenCalledExactlyOnceWith('safari');
        expect(close).toHaveBeenCalledExactlyOnceWith('safari');
    });

    it('requires payment at Wares before moving onto a home zone', async () => {
        const { component, choose, spendMoney, close } = setup(500, false);
        await component.pick(component.rows()[CAMPS.length]);
        expect(spendMoney).toHaveBeenCalledExactlyOnceWith(500);
        expect(choose).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
        expect(component.notice()).toBe('story.home.terrain.too-poor');
    });

    it('keeps every row one cursor list, positioned absolutely', async () => {
        // The picker grew from eight rows to one per terrain: still ONE list
        // with a measured window, so the rows a screen reader hears are
        // numbered out of the whole set and the active row is the one tab stop.
        setup();
        const fixture = TestBed.createComponent(TerrainPickerDialogComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const host: HTMLElement = fixture.nativeElement;
        const list = host.querySelector('ul')!;
        expect(list.getAttribute('role')).toBe('list');
        expect(list.getAttribute('aria-label')).toBe('story.home.terrain.title');
        const cursor = fixture.debugElement.query(By.directive(PmdCursorListDirective))
            .injector.get(PmdCursorListDirective);
        cursor.pointTo(TERRAINS.length - 1);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const rows = Array.from(host.querySelectorAll<HTMLElement>('li.row'));
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.length).toBeLessThan(TERRAINS.length);
        for (const row of rows) expect(row.getAttribute('aria-setsize')).toBe(String(TERRAINS.length));
        const last = rows.find(row => row.getAttribute('aria-posinset') === String(TERRAINS.length));
        expect(last?.querySelector('.card-name')?.textContent?.trim())
            .toBe(TERRAINS[TERRAINS.length - 1].nameKey);
        const stops = rows.map(row => row.querySelector('button')!).filter(button => button.tabIndex === 0);
        expect(stops).toEqual([last!.querySelector('button')]);
    });
});

describe.each([['en', EN], ['es', ES], ['ja', JA]] as const)('the %s picker rows', (_language, locale) => {
    it.each(HOME_ZONES.map(terrain => [terrain.id, terrain] as const))(
        '%s has a translated name and blurb, a truthful pond note and is selectable',
        async (id, terrain) => {
            const { component, choose, close } = setup(0, true, locale);
            const row = component.rows().find(candidate => candidate.id === id)!;
            expect(row.name).toBe(translated(locale, terrain.nameKey));
            expect(row.name).not.toBe(terrain.nameKey);
            expect(row.blurb).toBe(translated(locale, terrain.blurbKey));
            expect(row.blurb).not.toBe(terrain.blurbKey);
            // A wet home keeps its pond, so the note is the blank placeholder.
            expect(row.water).toBe(
                terrain.water ? ' ' : translated(locale, 'story.home.terrain.pond-elsewhere'),
            );
            expect(row.current).toBe(false);
            await component.pick(row);
            expect(choose).toHaveBeenCalledExactlyOnceWith(id);
            expect(close).toHaveBeenCalledExactlyOnceWith(id);
        },
    );
});
