import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { RhythmCalibrationService } from './rhythm-calibration.service';

/** The Stadium's audio-delay setting (doc 72 section 4): per device, in localStorage. */
describe('RhythmCalibrationService', () => {
    const fresh = () => {
        TestBed.resetTestingModule();
        return TestBed.inject(RhythmCalibrationService);
    };

    it('starts at 0 on a device that never set it', () => {
        expect(fresh().offsetMs()).toBe(0);
    });

    it('stores whole steps inside the range, and reads them back on the next boot', () => {
        const service = fresh();
        service.set(42);
        expect(service.offsetMs()).toBe(40);
        expect(localStorage.getItem('pmd:rhythm-calibration')).toBe('40');
        expect(fresh().offsetMs()).toBe(40);
        service.set(10_000);
        expect(service.offsetMs()).toBe(250);
    });

    it('forgets the key at 0, and ignores a stored value that is not a number', () => {
        const service = fresh();
        service.set(20);
        service.set(0);
        expect(localStorage.getItem('pmd:rhythm-calibration')).toBeNull();
        localStorage.setItem('pmd:rhythm-calibration', 'loud');
        expect(fresh().offsetMs()).toBe(0);
    });
});
