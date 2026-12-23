import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { TouchDeviceService } from '../../../../../core/services/touch-device/touch-device.service';
import { ROOM_CONTROLS, RoomControlsComponent } from './room-controls.component';

describe('RoomControlsComponent', () => {
    const touch = signal(false);
    const lastDevice = signal(LibGamepadInputDevice.KEYBOARD);

    function shown(): { device: string | null; rows: number } {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
                { provide: TouchDeviceService, useValue: { isTouchDevice: touch } },
                { provide: LibGamepadService, useValue: { lastDevice } },
            ],
        });
        const fixture = TestBed.createComponent(RoomControlsComponent);
        fixture.detectChanges();
        const list = (fixture.nativeElement as HTMLElement).querySelector('dl')!;
        return { device: list.getAttribute('data-device'), rows: list.querySelectorAll('dt').length };
    }

    it('lists the keys, the fingers or the sticks, whichever is in hand', () => {
        touch.set(false);
        lastDevice.set(LibGamepadInputDevice.KEYBOARD);
        expect(shown()).toEqual({ device: 'keys', rows: ROOM_CONTROLS.keys.length });
        TestBed.resetTestingModule();
        touch.set(true);
        expect(shown()).toEqual({ device: 'touch', rows: ROOM_CONTROLS.touch.length });
        TestBed.resetTestingModule();
        lastDevice.set(LibGamepadInputDevice.GAMEPAD);
        expect(shown()).toEqual({ device: 'pad', rows: ROOM_CONTROLS.pad.length });
    });
});
