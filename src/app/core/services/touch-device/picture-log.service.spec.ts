import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { UiSettingsService } from '../ui-settings/ui-settings.service';
import { PictureLogService } from './picture-log.service';
import { UprightLayoutService } from './upright-layout.service';

describe('PictureLogService', () => {
    const plan = signal<{ place: string } | null>(null);

    beforeEach(() => {
        plan.set({ place: 'floor' });
        TestBed.configureTestingModule({ providers: [{ provide: UprightLayoutService, useValue: { plan } }] });
    });

    it('has a button on every floor of an upright phone, and only Settings takes it away', () => {
        const log = TestBed.inject(PictureLogService);
        expect(log.offered(), 'before the log can open, too').toBe(true);
        TestBed.inject(UiSettingsService).setChatUi('hide');
        expect([log.placed(), log.offered()]).toEqual([true, false]);
        TestBed.inject(UiSettingsService).setChatUi('show');
        plan.set({ place: 'town' });
        expect([log.placed(), log.offered()]).toEqual([false, false]);
        plan.set(null);
        expect([log.placed(), log.offered()]).toEqual([false, false]);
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
