import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { WaresTrackedService } from '../../../services/wares-tracked.service';
import { readCatalog } from '../../../view-3d/rooms/pack-room-decor';
import { WareAislesComponent } from './ware-aisles.component';

afterEach(() => vi.unstubAllGlobals());

it('finds a piece by its right name, not by the artist\'s, and with an apostrophe typed any way or left out', () => {
    vi.stubGlobal('ResizeObserver', class { observe() { /* nothing is laid out */ } disconnect() { /* nothing */ } });
    TestBed.configureTestingModule({
        imports: [WareAislesComponent],
        providers: [
            { provide: DialogService, useValue: { claimInput: () => () => undefined } },
            { provide: WaresTrackedService, useValue: { wants: () => false } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(WareAislesComponent);
    const names = ['R151_Book_1', 'R151_Boosk_1', 'R18_Backet', 'R209_Childrens_Drawing_2'];
    fixture.componentRef.setInput('catalog', readCatalog({ pieces: names.map(id => ({ id, room: Number(/\d+/.exec(id)![0]) })) }));
    const found = (query: string): string[] => {
        fixture.componentRef.setInput('query', query);
        TestBed.tick();
        return (fixture.componentInstance as unknown as { found(): { label: string }[] }).found().map(({ label }) => label).sort();
    };
    expect(found('book')).toEqual(['Book 1', 'Book 6']);
    expect(found('bucket')).toEqual(['Bucket']);
    expect(found('boosk')).toEqual([]);
    for (const typed of ["children's", 'children’s', 'childrens']) expect(found(typed), typed).toEqual(["Children's Drawing 2"]);
});
