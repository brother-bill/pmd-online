import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PlainRoomNoticeService } from './plain-room-notice.service';
import { HOME_DEVICE_CANNOT_DRAW_3D, View2dOnlyService } from './view-2d-only.service';

function notice(cannot: boolean) {
    TestBed.configureTestingModule({ providers: [{ provide: HOME_DEVICE_CANNOT_DRAW_3D, useValue: () => cannot }] });
    return TestBed.inject(PlainRoomNoticeService);
}

describe('PlainRoomNoticeService', () => {
    it('is up once per visit to the house on a device that cannot draw 3D, a door between rooms included', () => {
        const service = notice(true);
        service.enter();
        expect(service.shown()).toBe(true);
        service.leave();
        expect(service.shown()).toBe(false);
        service.enter();
        expect(service.shown(), 'the other room of the same visit').toBe(false);
        service.leave(true);
        service.enter();
        expect(service.shown(), 'the next visit').toBe(true);
        service.dismiss();
        expect(service.shown()).toBe(false);
    });

    it('says nothing where 3D can be drawn, nor where only the camp\'s failed, which the camp has said', () => {
        const service = notice(false);
        service.enter();
        expect(service.shown()).toBe(false);
        service.leave(true);
        TestBed.inject(View2dOnlyService).campHeld.set(true);
        service.enter();
        expect(service.shown()).toBe(false);
    });
});
