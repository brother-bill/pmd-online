import { InjectionToken } from '@angular/core';
import type { DeviceGpu } from '../../../core/services/device-report/device-report.service';
import { readGpuRenderer } from '../../../shared/lib/graphics/graphics-settings';
import { webgl2Capable } from '../../../shared/lib/three/three-view-capability';

/**
 * Why this device does not get the home room's or the camp's 3D view, or
 * null when it does (ticket #1583).
 *
 * Only the device's ability to draw counts here. 3D is the primary view of
 * the home room and the camp, and 2D is the last resort for a device that
 * cannot run 3D at all (owner, 2026-11-19), so save-data does NOT block it.
 * That 2D is 2D-only mode (owner 2026-12-21, `View2dOnlyService`): one
 * default camp and room, nothing customizable, and a notice asking for a
 * bug report, so the editor never opens on such a device.
 * The lake reads the same `webgl2Capable()` (`lakeside-capability.ts`);
 * `threeViewAvailable()` is for the optional views (the Colosseum). A
 * browser that asks for less data gets 3D at the Low preset instead, when
 * its video setting is Auto (`GraphicsSettingsService`).
 *
 * Main chunk: the editor reads it to decide whether the lazy chunk is ever
 * offered. It may import `three-view-capability` and nothing else from
 * `shared/lib/three` (`lakeside-chunk.spec.ts` holds both lines).
 */
export type Home3dDeviceBlock = 'no-webgl';

export function home3dDeviceBlock(): Home3dDeviceBlock | null {
    return webgl2Capable() ? null : 'no-webgl';
}

/**
 * The gate as the editor reads it. A factory, so a spec can say "this device
 * can" without a WebGL2 stub in jsdom. It makes a trial WebGL context, so it
 * is asked once per editor visit, not per change detection.
 */
export const HOME_3D_DEVICE = new InjectionToken<() => Home3dDeviceBlock | null>('HOME_3D_DEVICE', {
    providedIn: 'root',
    factory: () => home3dDeviceBlock,
});

/**
 * The device report's GPU (`DEVICE_REPORT_GPU`, `provideDeviceReportView`):
 * the same trial context this gate makes, with the renderer read off it
 * before it is released (`readGpuRenderer`, the string the 3D views pick
 * their preset from: '' where the browser hides it). Here because this file
 * is the home's main-chunk gate, the one place outside the lazy 3D chunks
 * allowed to read `three-view-capability` (`lakeside-chunk.spec.ts`).
 */
export function home3dDeviceGpu(): DeviceGpu {
    let renderer = '';
    const webgl2 = webgl2Capable(gl => {
        renderer = readGpuRenderer(gl);
    });
    return { webgl2, renderer };
}
