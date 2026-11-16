import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { autoLakeQuality, LakeQualitySettingService } from './lake-quality-setting.service';

describe('LakeQualitySettingService (doc 44 D9)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('measures until the player picks, and remembers the pick', () => {
        expect(TestBed.inject(LakeQualitySettingService).mode()).toBe('auto');
        TestBed.inject(LakeQualitySettingService).setMode('light');
        TestBed.resetTestingModule();
        expect(TestBed.inject(LakeQualitySettingService).mode()).toBe('light');
    });

    it('ignores a stored value it does not know', () => {
        localStorage.setItem('pmd:lake-quality', 'ultra');
        expect(TestBed.inject(LakeQualitySettingService).mode()).toBe('auto');
    });

    it("keeps Auto's verdict for the session only", () => {
        TestBed.inject(LakeQualitySettingService).recordAuto('light');
        expect(TestBed.inject(LakeQualitySettingService).autoPicked()).toBe('light');
        expect(localStorage.getItem('pmd:lake-quality')).toBeNull();
    });
});

describe('autoLakeQuality', () => {
    it('steps down under 30 fps (the phone floor measured 26-27 under SwiftShader)', () => {
        expect(autoLakeQuality({ fps: 26.5, frames: 53 })).toBe('light');
        expect(autoLakeQuality({ fps: 30, frames: 60 })).toBe('full');
    });

    it('decides nothing without a measurement', () => {
        expect(autoLakeQuality(null)).toBe('full');
        expect(autoLakeQuality({ fps: 0, frames: 0 })).toBe('full');
    });
});
