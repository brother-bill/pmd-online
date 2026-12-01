import { inject, makeEnvironmentProviders, provideAppInitializer, type EnvironmentProviders } from '@angular/core';

import { DeviceReportService } from './device-report.service';

/**
 * The device report's boot half: `DeviceReportService.start()` (the gamepad
 * listener, the platform-version read, the account-session follow). The
 * header itself is `deviceReportInterceptor`, in `app.config.ts`'s
 * HttpClient chain.
 */
export function provideDeviceReport(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(DeviceReportService).start())]);
}
