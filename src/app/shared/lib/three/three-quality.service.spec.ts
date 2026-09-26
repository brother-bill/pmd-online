import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import {
    autoThreeQuality,
    ThreeQualitySettingService,
} from './three-quality.service';

describe('ThreeQualitySettingService', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('shares an explicit preference through localStorage', () => {
        const service = TestBed.inject(ThreeQualitySettingService);
        expect(service.mode()).toBe('auto');
        service.setMode('light');
        TestBed.resetTestingModule();
        expect(TestBed.inject(ThreeQualitySettingService).mode()).toBe('light');
    });

    it('does not persist an automatic verdict', () => {
        const service = TestBed.inject(ThreeQualitySettingService);
        service.recordAuto('light');
        expect(service.autoPicked()).toBe('light');
        expect(localStorage.getItem('pmd:3d-quality')).toBeNull();
    });

    it('measures again when an explicit choice is changed back to Auto', () => {
        const service = TestBed.inject(ThreeQualitySettingService);
        service.recordAuto('light');
        service.setMode('full');
        service.setMode('auto');
        expect(service.autoPicked()).toBeNull();
    });
});

describe('autoThreeQuality', () => {
    it('steps down below the measured phone floor', () => {
        expect(autoThreeQuality({ fps: 29.9, frames: 59 })).toBe('light');
        expect(autoThreeQuality({ fps: 30, frames: 60 })).toBe('full');
    });

    it('does not make a quality change without rendered frames', () => {
        expect(autoThreeQuality(null)).toBe('full');
        expect(autoThreeQuality({ fps: 0, frames: 0 })).toBe('full');
    });
});
