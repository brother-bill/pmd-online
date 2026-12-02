import { DEVICE_REPORT_HEADER, DEVICE_REPORT_MAX_BYTES, deviceReportHeader, type DeviceFacts } from './device-report';

/**
 * The header's value, key by key, against the format api-time parses
 * (`apps/api-time/src/app-modules/pmd/devices/device-report.ts`): its
 * patterns are restated here so a value it would drop is caught as one the
 * game sends.
 */
const SERVER = {
    vw: /^\d{1,5}$/,
    vh: /^\d{1,5}$/,
    dpr: /^\d{1,2}(?:\.\d{1,4})?$/,
    touch: /^[01]$/,
    pad: /^[01]$/,
    gl: /^[\x20-\x7E\u00A0-\u00FF]{1,200}$/,
    preset: /^[a-z0-9][a-z0-9-]{0,23}$/,
    app: /^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/,
    pv: /^\d{1,5}(?:\.\d{1,5}){0,3}$/,
    // Not read by api-time yet (its parser skips it): the pattern its flags use.
    persist: /^[01]$/,
} as const;

const DESKTOP: DeviceFacts = {
    viewportWidth: 1280,
    viewportHeight: 720,
    pixelRatio: 2,
    touch: false,
    gamepad: true,
    webglRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    preset: '3d-high',
    appVersion: '2026.11.29+abc1234',
    platformVersion: '15.0.0',
    persisted: true,
};

/** The report's keys, as the server reads them. */
type Report = Partial<Record<'v' | keyof typeof SERVER, string>>;

/** The value as the server reads it: `URLSearchParams`. */
function read(value: string): Report {
    return Object.fromEntries(new URLSearchParams(value)) as Report;
}

describe('deviceReportHeader', () => {
    it('is the X-PMD-Device header', () => {
        expect(DEVICE_REPORT_HEADER.toLowerCase()).toBe('x-pmd-device');
    });

    it('writes every key, form-encoded, version first', () => {
        const value = deviceReportHeader(DESKTOP);
        expect(value.startsWith('v=1&')).toBe(true);
        expect(read(value)).toEqual({
            v: '1',
            vw: '1280',
            vh: '720',
            dpr: '2',
            touch: '0',
            pad: '1',
            gl: DESKTOP.webglRenderer,
            preset: '3d-high',
            app: '2026.11.29+abc1234',
            pv: '15.0.0',
            persist: '1',
        });
        // ASCII on the wire: the renderer's spaces and brackets and the build's `+` are encoded.
        expect(value).toMatch(/^[\x21-\x7E]+$/);
        expect(value).toContain('app=2026.11.29%2Babc1234');
    });

    it('sends only values the server keeps', () => {
        for (const [key, entry] of Object.entries(read(deviceReportHeader(DESKTOP)))) {
            if (key === 'v') continue;
            expect(entry, key).toMatch(SERVER[key as keyof typeof SERVER]);
        }
    });

    it('is just the version when nothing reads', () => {
        expect(deviceReportHeader({})).toBe('v=1');
        expect(deviceReportHeader({ viewportWidth: null, touch: null, webglRenderer: null, platformVersion: null })).toBe('v=1');
    });

    describe('viewport', () => {
        it('rounds a fractional CSS size', () => {
            expect(read(deviceReportHeader({ viewportWidth: 412.5, viewportHeight: 914.2 }))).toMatchObject({ vw: '413', vh: '914' });
        });

        it('leaves out a size that is no size', () => {
            for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 100_000]) {
                expect(read(deviceReportHeader({ viewportWidth: bad, viewportHeight: bad })), String(bad)).toEqual({ v: '1' });
            }
        });
    });

    describe('dpr', () => {
        it('keeps four decimals at most', () => {
            expect(read(deviceReportHeader({ pixelRatio: 2.625 })).dpr).toBe('2.625');
            expect(read(deviceReportHeader({ pixelRatio: 1.3333333 })).dpr).toBe('1.3333');
            expect(read(deviceReportHeader({ pixelRatio: 10 })).dpr).toBe('10');
            expect(read(deviceReportHeader({ pixelRatio: 0.25 })).dpr).toBe('0.25');
        });

        it('leaves out a ratio outside the server range', () => {
            for (const bad of [0, 0.2, 10.5, Number.NaN]) {
                expect(read(deviceReportHeader({ pixelRatio: bad })).dpr, String(bad)).toBeUndefined();
            }
        });
    });

    describe('touch and gamepad', () => {
        it('are 1 or 0', () => {
            expect(read(deviceReportHeader({ touch: true, gamepad: false }))).toMatchObject({ touch: '1', pad: '0' });
            expect(read(deviceReportHeader({ touch: false, gamepad: true }))).toMatchObject({ touch: '0', pad: '1' });
        });

        it('are left out when unknown', () => {
            const value = read(deviceReportHeader({ touch: null, gamepad: undefined }));
            expect(value.touch).toBeUndefined();
            expect(value.pad).toBeUndefined();
        });
    });

    describe('gl', () => {
        it('is trimmed and cut to 200 characters', () => {
            const long = `  ${'Mesa Intel(R) UHD Graphics 620 (KBL GT2) '.repeat(8)}  `;
            const gl = read(deviceReportHeader({ webglRenderer: long })).gl ?? '';
            expect(gl.length).toBeLessThanOrEqual(200);
            expect(gl).toBe(long.trim().slice(0, 200).trim());
            expect(gl).toMatch(SERVER.gl);
        });

        it('keeps Latin-1, and leaves out a string with anything past it', () => {
            expect(read(deviceReportHeader({ webglRenderer: 'Radeon™ Pro' })).gl).toBeUndefined();
            expect(read(deviceReportHeader({ webglRenderer: 'GPU\u0007' })).gl).toBeUndefined();
            expect(read(deviceReportHeader({ webglRenderer: 'Gráficos Intel' })).gl).toBe('Gráficos Intel');
        });

        it('leaves out an empty or blank string', () => {
            expect(read(deviceReportHeader({ webglRenderer: '' })).gl).toBeUndefined();
            expect(read(deviceReportHeader({ webglRenderer: '   ' })).gl).toBeUndefined();
        });
    });

    describe('preset and app', () => {
        it('keep the server tokens', () => {
            expect(read(deviceReportHeader({ preset: '2d', appVersion: 'dev' }))).toMatchObject({ preset: '2d', app: 'dev' });
            expect(read(deviceReportHeader({ preset: '3d-software' })).preset).toBe('3d-software');
        });

        it('leave out what the server would drop', () => {
            const value = read(deviceReportHeader({ preset: '3D-High', appVersion: `v ${'1'.repeat(50)}` }));
            expect(value.preset).toBeUndefined();
            expect(value.app).toBeUndefined();
            expect(read(deviceReportHeader({ preset: 'a'.repeat(25) })).preset).toBeUndefined();
            expect(read(deviceReportHeader({ appVersion: '1'.repeat(41) })).app).toBeUndefined();
        });
    });

    describe('pv', () => {
        it('is the platform version where the browser has one', () => {
            expect(read(deviceReportHeader({ platformVersion: '10.0.0' })).pv).toBe('10.0.0');
            expect(read(deviceReportHeader({ platformVersion: '14' })).pv).toBe('14');
        });

        it('is left out without userAgentData, or with one that says nothing', () => {
            expect(read(deviceReportHeader({ ...DESKTOP, platformVersion: null })).pv).toBeUndefined();
            expect(read(deviceReportHeader({ platformVersion: '' })).pv).toBeUndefined();
            expect(read(deviceReportHeader({ platformVersion: 'Windows 11' })).pv).toBeUndefined();
        });
    });

    describe('persist', () => {
        it('says whether the browser keeps the storage from eviction', () => {
            expect(read(deviceReportHeader({ persisted: true })).persist).toBe('1');
            expect(read(deviceReportHeader({ persisted: false })).persist).toBe('0');
        });

        it('is left out where the browser has no navigator.storage.persisted', () => {
            expect(read(deviceReportHeader({ ...DESKTOP, persisted: null })).persist).toBeUndefined();
            expect(read(deviceReportHeader({ viewportWidth: 1280 })).persist).toBeUndefined();
        });
    });

    describe('the 1024-byte cap', () => {
        const bytes = (value: string) => new TextEncoder().encode(value).length;

        it('holds a real report well under it', () => {
            expect(bytes(deviceReportHeader(DESKTOP))).toBeLessThan(DEVICE_REPORT_MAX_BYTES / 2);
        });

        it('drops the renderer first when it would cross it', () => {
            // 200 Latin-1 letters: each is two UTF-8 bytes, six once percent-encoded.
            const gl = 'é'.repeat(200);
            expect(gl).toMatch(SERVER.gl);
            const value = deviceReportHeader({ ...DESKTOP, webglRenderer: gl });
            expect(bytes(value)).toBeLessThanOrEqual(DEVICE_REPORT_MAX_BYTES);
            const report = read(value);
            expect(report.gl).toBeUndefined();
            expect(report).toMatchObject({ v: '1', vw: '1280', preset: '3d-high', app: '2026.11.29+abc1234', pv: '15.0.0' });
        });

        it('keeps a renderer that fits', () => {
            const gl = 'é'.repeat(150);
            const value = deviceReportHeader({ ...DESKTOP, webglRenderer: gl });
            expect(bytes(value)).toBeLessThanOrEqual(DEVICE_REPORT_MAX_BYTES);
            expect(read(value).gl).toBe(gl);
        });
    });
});
