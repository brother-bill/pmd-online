import { TestBed } from '@angular/core/testing';

import { DEVICE_REPORT_VIEW } from '../../../core/services/device-report/device-report.service';
import { CampRendererPreferenceService } from './camp-renderer-preference.service';
import { provideDeviceReportView } from './device-report-view.provider';
import { HomeRendererPreferenceService } from './home-renderer-preference.service';

describe('provideDeviceReportView', () => {
    function view() {
        TestBed.configureTestingModule({ providers: [provideDeviceReportView()] });
        return {
            read: TestBed.inject(DEVICE_REPORT_VIEW),
            room: TestBed.inject(HomeRendererPreferenceService),
            camp: TestBed.inject(CampRendererPreferenceService),
        };
    }

    it('is 3d by default: both home views open in 3D', () => {
        expect(view().read()).toBe('3d');
    });

    it('is 3d while either the room or the camp is 3D, and 2d once both are 2D', () => {
        const { read, room, camp } = view();
        room.setRenderer('2d');
        expect(read()).toBe('3d');
        camp.setRenderer('2d');
        expect(read()).toBe('2d');
        room.setRenderer('3d');
        expect(read()).toBe('3d');
    });
});
