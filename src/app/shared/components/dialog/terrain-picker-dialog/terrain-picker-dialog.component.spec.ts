import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { HomeTerrainService } from '../../../../core/services/home/home-terrain.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { CAMPS, HOME_ZONES, TERRAINS } from '../../../config/terrain-registry';
import { TerrainPickerDialogComponent } from './terrain-picker-dialog.component';

function setup(price = 0, canPay = true) {
    const choose = vi.fn().mockResolvedValue('safari');
    const spendMoney = vi.fn().mockResolvedValue(canPay);
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            { provide: DIALOG_DATA, useValue: { price } },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: HomeTerrainService, useValue: { terrain: () => 'forest', options: () => TERRAINS, choose } },
            { provide: SaveService, useValue: { spendMoney } },
        ],
    });
    const component = TestBed.runInInjectionContext(() => new TerrainPickerDialogComponent());
    return { component, choose, spendMoney, close };
}

describe('the terrain picker home zones', () => {
    it('lists the seven camps followed by authored home zones, with translated groups', () => {
        const { component } = setup();
        const rows = component.rows();
        expect(rows.slice(0, 7).map(row => row.id)).toEqual(CAMPS.map(camp => camp.id));
        expect(rows.slice(7).map(row => row.id)).toEqual(HOME_ZONES.map(zone => zone.id));
        expect(rows.slice(0, 7).every(row => row.group === 'story.home.terrain.groups.camps')).toBe(true);
        expect(rows[7]).toMatchObject({
            group: 'story.home.terrain.groups.zones', name: 'story.home.terrain.safari.name',
            water: 'story.home.terrain.pond-elsewhere', current: false,
        });
    });

    it('allows the first home-zone pick for free', async () => {
        const { component, choose, spendMoney, close } = setup();
        await component.pick(component.rows()[7]);
        expect(spendMoney).not.toHaveBeenCalled();
        expect(choose).toHaveBeenCalledExactlyOnceWith('safari');
        expect(close).toHaveBeenCalledExactlyOnceWith('safari');
    });

    it('requires payment at Wares before moving onto a home zone', async () => {
        const { component, choose, spendMoney, close } = setup(500, false);
        await component.pick(component.rows()[7]);
        expect(spendMoney).toHaveBeenCalledExactlyOnceWith(500);
        expect(choose).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
        expect(component.notice()).toBe('story.home.terrain.too-poor');
    });
});
