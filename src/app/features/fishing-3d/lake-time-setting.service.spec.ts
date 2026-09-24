import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { LakeTimeSettingService } from './lake-time-setting.service';

describe('LakeTimeSettingService (doc 44 D3 override)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('follows the clock until the player picks, and remembers the pick', () => {
        expect(TestBed.inject(LakeTimeSettingService).mode()).toBe('clock');
        TestBed.inject(LakeTimeSettingService).setMode('night');
        TestBed.resetTestingModule();
        expect(TestBed.inject(LakeTimeSettingService).mode()).toBe('night');
    });

    it('ignores a stored value it does not know', () => {
        localStorage.setItem('pmd:lake-time', 'sunset');
        expect(TestBed.inject(LakeTimeSettingService).mode()).toBe('clock');
    });
});
