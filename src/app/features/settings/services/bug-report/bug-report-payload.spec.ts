import { BUG_REPORT_LIMITS, BugReportDiagnosticsSchema, BugReportRequestSchema } from '@singularity/pmd-contracts';
import {
    BUG_REPORT_NO_SCENE,
    browserFamily,
    buildBugReportDiagnostics,
    buildBugReportRequest,
    formFactor,
    formatBugReportText,
    osFamily,
    type BugReportInput,
} from './bug-report-payload';

/**
 * The bug report's body (#6342): closed words, numbers and bounded strings
 * only, every free text through the contract's `scrubReportText`, and a body
 * the contract's own schema accepts.
 */

const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.135 Mobile Safari/537.36';
const FIREFOX_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

function input(overrides: Partial<BugReportInput> = {}): BugReportInput {
    return {
        version: '2026.12.12+abc1234',
        revision: '7fcec1f009c8f37b7ddb653403e64a0bb688bbd6',
        sceneKey: 'HubWorldScene',
        holds: null,
        location: 'hub',
        chat: { unlocked: true, ui: 'show' },
        run: null,
        signedIn: false,
        lastSyncedAt: null,
        pendingLocalChanges: false,
        errors: [],
        device: {
            userAgent: FIREFOX_WINDOWS,
            viewport: { w: 1920, h: 1080 },
            dpr: 1,
            touch: false,
            coarse: false,
            language: 'en',
        },
        connection: null,
        ...overrides,
    };
}

describe('bug report payload (#6342)', () => {
    it('scrubs each recent error: a ?token= URL loses its query, an email is [email]', () => {
        const diagnostics = buildBugReportDiagnostics(input({
            errors: [{
                at: '2026-12-12T10:00:00.000Z',
                where: 'save-sync',
                message: 'HttpErrorResponse: GET https://api.example.test/pmd/save?token=SECRET-SENTINEL failed for trainer@example.com',
            }],
        }));
        const [error] = diagnostics.errors;
        expect(error.message).toBe('HttpErrorResponse: GET https://api.example.test/pmd/save failed for [email]');
        expect(JSON.stringify(diagnostics)).not.toContain('SECRET-SENTINEL');
        expect(JSON.stringify(diagnostics)).not.toContain('trainer@example.com');
        expect(error).toEqual({ at: '2026-12-12T10:00:00.000Z', where: 'save-sync', message: error.message });
    });

    it('keeps the newest recentErrorsMax errors, oldest first, and drops one with no readable time', () => {
        const errors = Array.from({ length: 7 }, (_, i) => ({ at: `2026-12-12T10:00:0${i}.000Z`, where: `w${i}`, message: `m${i}` }));
        errors[6] = { ...errors[6], at: 'not a time' };
        const diagnostics = buildBugReportDiagnostics(input({ errors }));
        expect(diagnostics.errors.map(e => e.where)).toEqual(['w1', 'w2', 'w3', 'w4', 'w5']);
        expect(diagnostics.errors.length).toBeLessThanOrEqual(BUG_REPORT_LIMITS.recentErrorsMax);
    });

    it('always carries the facts, in the place of the oldest errors', () => {
        const at = '2026-12-12T10:01:00.000Z';
        const errors = Array.from({ length: 5 }, (_, i) => ({ at: `2026-12-12T10:00:0${i}.000Z`, where: `w${i}`, message: `m${i}` }));
        const facts = [{ at, where: 'state/picture', message: 'context ok' }, { at, where: 'state/player', message: 'leader 0004 base' }];
        const diagnostics = buildBugReportDiagnostics(input({ errors, facts }));
        expect(diagnostics.errors.map(e => e.where)).toEqual(['w2', 'w3', 'w4', 'state/picture', 'state/player']);
        expect(BugReportDiagnosticsSchema.safeParse(diagnostics).success).toBe(true);
    });

    it('has no user id anywhere, and no raw user-agent string', () => {
        const request = buildBugReportRequest('bug', 'it broke', buildBugReportDiagnostics(input({ signedIn: true })));
        const json = JSON.stringify(request);
        expect(json).not.toMatch(/userId|user_id|"user"/i);
        expect(json).not.toContain('Mozilla/5.0');
        expect(json).not.toContain('Gecko');
        expect(request.diagnostics.sync.signedIn).toBe(true);
    });

    it('run is null off a floor, and carries counts only on one', () => {
        expect(buildBugReportDiagnostics(input()).run).toBeNull();
        const onFloor = buildBugReportDiagnostics(input({
            location: 'dungeon',
            run: { dungeonId: 'tiny-woods', floor: 3, runId: 'run-1', itemsCarried: 4, inParty: true },
        }));
        expect(onFloor.run).toEqual({ dungeonId: 'tiny-woods', floor: 3, runId: 'run-1', itemsCarried: 4, inParty: true });
    });

    it('parses with BugReportRequestSchema: a plain report, and one at every bound', () => {
        const plain = buildBugReportRequest('idea', '  more berries  ', buildBugReportDiagnostics(input()));
        expect(BugReportRequestSchema.parse(plain)).toEqual(plain);
        expect(plain.text).toBe('more berries');

        const long = 'x'.repeat(500);
        const extreme = buildBugReportRequest('question', `a${'😀'.repeat(BUG_REPORT_LIMITS.textMaxChars)}`, buildBugReportDiagnostics(input({
            version: long,
            revision: long,
            sceneKey: long,
            location: long,
            lastSyncedAt: '2026-12-12T10:00:00+02:00',
            run: { dungeonId: long, floor: 5000, runId: long, itemsCarried: -2, inParty: false },
            errors: [{ at: '2026-12-12T10:00:00Z', where: long, message: `Error: ${long} ${long}` }],
            device: { userAgent: long, viewport: { w: 1e9, h: Number.NaN }, dpr: 40, touch: true, coarse: true, language: long },
        })));
        const parsed = BugReportRequestSchema.safeParse(extreme);
        expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
        expect(extreme.diagnostics.run?.floor).toBe(999);
        expect(extreme.diagnostics.run?.itemsCarried).toBe(0);
        expect(extreme.diagnostics.device.dpr).toBe(16);
        expect(extreme.diagnostics.sync.lastUploadAt).toBe('2026-12-12T08:00:00.000Z');
        // A cut never splits the emoji's surrogate pair.
        expect(extreme.text?.length).toBe(BUG_REPORT_LIMITS.textMaxChars - 1);
    });

    it('says beside the scene whether chat is unlocked and shown, whole even after a long key (report 8108)', () => {
        const chat = { unlocked: false, ui: 'hide' } as const;
        expect(buildBugReportDiagnostics(input({ chat })).screen).toEqual({
            scene: 'HubWorldScene (chat locked, log hide)',
            location: 'hub',
        });
        const long = buildBugReportDiagnostics(input({ sceneKey: 'x'.repeat(500) }));
        expect(long.screen.scene).toMatch(/^x+ \(chat unlocked, log show\)$/);
        expect(BugReportDiagnosticsSchema.safeParse(long).success).toBe(true);
    });

    it('a blank text is no text at all', () => {
        const request = buildBugReportRequest('bug', '   \n ', buildBugReportDiagnostics(input()));
        expect('text' in request).toBe(false);
        expect(BugReportRequestSchema.safeParse(request).success).toBe(true);
    });

    it('scrubs the player text too', () => {
        const request = buildBugReportRequest('bug', 'mail me at a.b@example.org, Bearer abc.def', buildBugReportDiagnostics(input()));
        expect(request.text).toBe('mail me at [email], Bearer [token]');
    });

    it('on a map says whether the walker may walk, and what holds it, with the whole key (report 2027-01-01)', () => {
        const sceneWith = (holds: BugReportInput['holds']) =>
            buildBugReportDiagnostics(input({ sceneKey: 'DistrictNorthScene', holds })).screen.scene;
        expect(sceneWith([])).toBe('DistrictNorthScene (chat unlocked, log show, input free)');
        expect(sceneWith(['chat'])).toBe('DistrictNorthScene (chat unlocked, log show, input chat)');
        expect(sceneWith(['story', 'leave', 'turn'])).toBe('DistrictNorthScene (chat unlocked, log show, input story+leave)');
        expect(sceneWith(null)).toBe('DistrictNorthScene (chat unlocked, log show)');
    });

    it('with no scene up the screen says so, and a time that is not one is null', () => {
        const diagnostics = buildBugReportDiagnostics(input({ sceneKey: null, lastSyncedAt: 'yesterday' }));
        expect(diagnostics.screen.scene).toBe(`${BUG_REPORT_NO_SCENE} (chat unlocked, log show)`);
        expect(diagnostics.sync.lastUploadAt).toBeNull();
        expect(BugReportDiagnosticsSchema.safeParse(diagnostics).success).toBe(true);
    });

    it('names the browser and OS families with a major version, and the form factor', () => {
        expect(browserFamily(FIREFOX_WINDOWS)).toBe('Firefox 133');
        expect(osFamily(FIREFOX_WINDOWS)).toBe('Windows');
        expect(browserFamily(CHROME_ANDROID)).toBe('Chrome 131');
        expect(osFamily(CHROME_ANDROID)).toBe('Android 15');
        expect(browserFamily(SAFARI_IPHONE)).toBe('Safari 18');
        expect(osFamily(SAFARI_IPHONE)).toBe('iOS 18');
        expect(osFamily('curl/8')).toBe('unknown');
        const yandex = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 YaBrowser/25.12.0.0 Mobile Safari/537.36';
        expect(browserFamily(yandex)).toBe('Yandex 25 (Chromium 142)');
        // Chromium writes this whatever Android the phone runs.
        expect(osFamily(yandex)).toBe('Android 10 or later');
        expect(formFactor({ coarse: false, viewport: { w: 400, h: 800 } })).toBe('desktop');
        expect(formFactor({ coarse: true, viewport: { w: 412, h: 915 } })).toBe('phone');
        expect(formFactor({ coarse: true, viewport: { w: 1180, h: 820 } })).toBe('tablet');
    });

    it('the copy text carries the kind, the scrubbed text and the diagnostics', () => {
        const request = buildBugReportRequest('bug', 'see https://x.dev/a?token=1', buildBugReportDiagnostics(input()));
        const text = formatBugReportText(request);
        expect(text).toContain('kind: bug');
        expect(text).toContain('text: see https://x.dev/a');
        expect(text).not.toContain('token=1');
        expect(text).toContain('"version": "2026.12.12+abc1234"');
    });
});
