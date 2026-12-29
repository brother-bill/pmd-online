import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { MediaMatcher } from '@angular/cdk/layout';
import { FakeMediaMatcher } from '../../../../testing/fake-media-matcher';
import { UI_PHONE_LAYOUT_QUERY } from '../../../shared/config/ui-scale.config';
import { Scenes } from '../../../shared/enums/scenes';
import { SceneService } from '../scene/scene.service';
import { TouchDeviceService } from './touch-device.service';
import { UiSettingsService } from '../ui-settings/ui-settings.service';
import { PictureLogService } from './picture-log.service';
import { UprightLayoutService } from './upright-layout.service';

describe('PictureLogService', () => {
    const plan = signal<{ place: string } | null>(null);

    beforeEach(() => {
        plan.set({ place: 'floor' });
        TestBed.configureTestingModule({ providers: [{ provide: UprightLayoutService, useValue: { plan } }] });
    });

    it('has a button on every floor of an upright phone, with the log hidden in Settings too', () => {
        const log = TestBed.inject(PictureLogService);
        expect(log.offered(), 'before the log can open, too').toBe(true);
        TestBed.inject(UiSettingsService).setChatUi('hide');
        expect([log.placed(), log.offered(), log.onCall()]).toEqual([true, true, true]);
        TestBed.inject(UiSettingsService).setChatUi('show');
        expect(log.onCall()).toBe(false);
        plan.set({ place: 'town' });
        expect([log.placed(), log.offered()]).toEqual([false, false]);
        plan.set(null);
        expect([log.placed(), log.offered()]).toEqual([false, false]);
    });

    it('is placed on a floor of a touch phone on its side too, and on no tablet, computer or town', () => {
        const at = (phone: boolean, touch: boolean, scene: string) => {
            TestBed.resetTestingModule();
            plan.set(null);
            TestBed.configureTestingModule({
                providers: [
                    { provide: UprightLayoutService, useValue: { plan } },
                    { provide: MediaMatcher, useValue: new FakeMediaMatcher({ [UI_PHONE_LAYOUT_QUERY]: phone }) },
                    { provide: TouchDeviceService, useValue: { isTouchDevice: signal(touch), isPortraitTouch: signal(false) } },
                    { provide: SceneService, useValue: { currentScene: signal({ scene: { key: scene } }) } },
                ],
            });
            return TestBed.inject(PictureLogService).placed();
        };
        expect([at(true, true, Scenes.Dungeon), at(true, true, Scenes.HubWorld), at(false, true, Scenes.Dungeon), at(true, false, Scenes.Dungeon)]).toEqual([true, false, false, false]);
    });

    it('opens and closes by the same press, and does not open under a scene', () => {
        const log = TestBed.inject(PictureLogService);
        log.toggle();
        expect(log.open(), 'a scene has the screen').toBe(false);
        log.live.set(true);
        log.toggle();
        expect(log.open()).toBe(true);
        log.live.set(false);
        log.toggle();
        expect(log.open()).toBe(false);
    });
});
