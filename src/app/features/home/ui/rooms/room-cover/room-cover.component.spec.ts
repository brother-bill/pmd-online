import { Component, provideZonelessChangeDetection, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { RoomCurtain } from '../../../services/room-curtain.service';
import { RoomCoverComponent } from './room-cover.component';

@Component({ imports: [RoomCoverComponent], template: `<app-room-cover [open]="open()" text="Loading the shop" />` })
class HostComponent {
    readonly open = signal(false);
    readonly cover = viewChild.required(RoomCoverComponent);
}

describe('walking through a door (owner 2026-12-26)', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [provideZonelessChangeDetection(), { provide: UiSettingsService, useValue: { reduceMotion: () => true } }],
        });
    });

    it('is black, and says what it waits for, until the room is open', async () => {
        const fixture = TestBed.createComponent(HostComponent);
        await fixture.whenStable();
        const cover = (fixture.nativeElement as HTMLElement).querySelector('app-room-cover')!;
        expect(cover.classList.contains('up')).toBe(false);
        expect(cover.querySelector('[role=status]')!.textContent).toBe('Loading the shop');
        fixture.componentInstance.open.set(true);
        await fixture.whenStable();
        expect(cover.classList.contains('up')).toBe(true);
        expect(cover.querySelector('[role=status]')!.textContent).toBe('');
    });

    it('goes black for good on the way out', async () => {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.open.set(true);
        await fixture.whenStable();
        await fixture.componentInstance.cover().drop();
        await fixture.whenStable();
        expect((fixture.nativeElement as HTMLElement).querySelector('app-room-cover')!.classList.contains('up')).toBe(false);
    });

    it("the camp's curtain is one cloth, and none once lifted", async () => {
        const curtain = TestBed.inject(RoomCurtain);
        await curtain.drop();
        await curtain.drop();
        expect(document.querySelectorAll('.pmd-room-curtain')).toHaveLength(1);
        await curtain.lift();
        expect(document.querySelector('.pmd-room-curtain')).toBeNull();
    });
});
