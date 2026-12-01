import { inject, type Provider } from '@angular/core';

import { DEVICE_REPORT_GPU, DEVICE_REPORT_VIEW } from '../../../core/services/device-report/device-report.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { CampRendererPreferenceService } from './camp-renderer-preference.service';
import { home3dDeviceGpu } from './home-3d-capability';
import { HomeRendererPreferenceService } from './home-renderer-preference.service';

/**
 * The device report's home half, provided once, in `app.config.ts`:
 *
 * - its view (`DEVICE_REPORT_VIEW`): `3d` when the home room or the camp
 *   opens in 3D on this device, `2d` when neither does;
 * - its GPU (`DEVICE_REPORT_GPU`): whether the device can draw the 3D views
 *   at all, and the renderer string (`home3dDeviceGpu`). A device that
 *   cannot reports `2d` whatever its choice.
 */
export function provideDeviceReportView(): Provider[] {
    return [
        {
            provide: DEVICE_REPORT_VIEW,
            useFactory: () => {
                const room = inject(HomeRendererPreferenceService);
                const camp = inject(CampRendererPreferenceService);
                return () => (BALANCE.home3dEnabled && (room.renderer() === '3d' || camp.renderer() === '3d') ? '3d' : '2d');
            },
        },
        { provide: DEVICE_REPORT_GPU, useValue: home3dDeviceGpu },
    ];
}
