import { inject, type Provider } from '@angular/core';

import { DEVICE_REPORT_VIEW } from '../../../core/services/device-report/device-report.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { CampRendererPreferenceService } from './camp-renderer-preference.service';
import { HomeRendererPreferenceService } from './home-renderer-preference.service';

/**
 * The device report's view (`DEVICE_REPORT_VIEW`): `3d` when the home room
 * or the camp opens in 3D on this device, `2d` when neither does. Whether
 * the device can draw 3D at all is the report's own probe. Provided once,
 * in `app.config.ts`.
 */
export function provideDeviceReportView(): Provider {
    return {
        provide: DEVICE_REPORT_VIEW,
        useFactory: () => {
            const room = inject(HomeRendererPreferenceService);
            const camp = inject(CampRendererPreferenceService);
            return () => (BALANCE.home3dEnabled && (room.renderer() === '3d' || camp.renderer() === '3d') ? '3d' : '2d');
        },
    };
}
