import {
    PHASER_CONTEXT_ATTRIBUTES,
    createGameOrFailure,
    RENDER_FAILURE_WHERE,
    describeError,
    framebufferStatusMessage,
    gpuFacts,
    guardTextureUploads,
    isSecurityError,
    probeWebGl,
    renderFailureReason,
    renderFailureReport,
    type GpuFacts,
} from './webgl-support';
import { expectedNetworkKind } from '../../core/services/crash-report/expected-network';

/**
 * The WebGL check before the game is built, and the two failures Sentry
 * caught on launch day (2026-12-02): PMD-ONLINE-1M ("WebGL unsupported",
 * Chrome on Android 10) and PMD-ONLINE-1D (a SecurityError from
 * `texImage2D`, Firefox on Windows). The browser is a fake document whose
 * canvases hand out scripted contexts.
 */

const securityError = () => new DOMException('The operation is insecure.', 'SecurityError');

interface FakeGl {
    isContextLost: () => boolean;
    loseContext: ReturnType<typeof vi.fn>;
    texImage2D: ReturnType<typeof vi.fn>;
    deleteFramebuffer: ReturnType<typeof vi.fn>;
    deleteTexture: ReturnType<typeof vi.fn>;
    framebufferTexture2D: ReturnType<typeof vi.fn>;
}

/** WebGL's FRAMEBUFFER_COMPLETE and FRAMEBUFFER_UNSUPPORTED. */
const COMPLETE = 0x8cd5;
const UNSUPPORTED = 0x8cdd;

function fakeGl(
    options: {
        lost?: boolean;
        upload?: () => void;
        renderer?: string;
        vendor?: string;
        /** What `checkFramebufferStatus` answers; complete by default. */
        framebufferStatus?: () => number;
    } = {},
) {
    const loseContext = vi.fn();
    const gl = {
        FRAMEBUFFER: 4,
        COLOR_ATTACHMENT0: 5,
        FRAMEBUFFER_COMPLETE: COMPLETE,
        TEXTURE_2D: 1,
        RGBA: 2,
        UNSIGNED_BYTE: 3,
        RENDERER: 10,
        VENDOR: 11,
        isContextLost: () => options.lost ?? false,
        createTexture: () => ({}),
        bindTexture: vi.fn(),
        deleteTexture: vi.fn(),
        texImage2D: vi.fn((...args: unknown[]) => {
            // The render target's empty texture is not a picture upload.
            if (args.length === 6) options.upload?.();
        }),
        texParameteri: vi.fn(),
        createFramebuffer: () => ({}),
        bindFramebuffer: vi.fn(),
        deleteFramebuffer: vi.fn(),
        framebufferTexture2D: vi.fn(),
        checkFramebufferStatus: () => (options.framebufferStatus ?? (() => COMPLETE))(),
        getExtension: (name: string) => {
            if (name === 'WEBGL_lose_context') return { loseContext };
            if (name === 'WEBGL_debug_renderer_info') return { UNMASKED_RENDERER_WEBGL: 20, UNMASKED_VENDOR_WEBGL: 21 };
            return null;
        },
        getParameter: (p: number) => (p === 20 ? (options.renderer ?? 'ANGLE (Test GPU)') : p === 21 ? (options.vendor ?? 'Test Vendor') : null),
        loseContext,
    };
    return gl as unknown as FakeGl & WebGLRenderingContext;
}

/** A document whose canvases answer `getContext(kind, attributes)` with `answer`. */
function fakeDocument(answer: (kind: string, attributes?: WebGLContextAttributes) => unknown) {
    const asked: { kind: string; attributes?: WebGLContextAttributes }[] = [];
    const doc = {
        createElement: () => ({
            width: 0,
            height: 0,
            getContext: (kind: string, attributes?: WebGLContextAttributes) => {
                asked.push({ kind, attributes });
                if (kind === '2d') return { fillRect: vi.fn() };
                return answer(kind, attributes);
            },
        }),
    } as unknown as Document;
    return { doc, asked };
}

describe('probeWebGl', () => {
    it('passes a browser with WebGL that takes a canvas upload, and gives the context back', () => {
        const gl = fakeGl();
        const { doc, asked } = fakeDocument(kind => (kind === 'webgl' ? gl : null));
        expect(probeWebGl(doc)).toBeNull();
        // The canvas upload (six arguments), then the render target's empty texture (nine).
        expect(gl.texImage2D.mock.calls.map(call => call.length)).toEqual([6, 9]);
        expect(gl.loseContext).toHaveBeenCalledOnce();
        // The renderer's own attributes, so a context Phaser would be refused is refused here.
        expect(asked.find(a => a.kind === 'webgl')?.attributes).toEqual(PHASER_CONTEXT_ATTRIBUTES);
        expect(PHASER_CONTEXT_ATTRIBUTES.failIfMajorPerformanceCaveat).toBe(false);
    });

    it('falls back to experimental-webgl, as Phaser does', () => {
        const gl = fakeGl();
        const { doc } = fakeDocument(kind => (kind === 'experimental-webgl' ? gl : null));
        expect(probeWebGl(doc)).toBeNull();
    });

    it('says no-webgl when the browser gives no context (PMD-ONLINE-1M)', () => {
        const { doc } = fakeDocument(() => null);
        expect(probeWebGl(doc)).toEqual({ reason: 'no-webgl', stage: 'probe' });
    });

    it('says no-webgl for a context that is already lost, and still releases it', () => {
        const gl = fakeGl({ lost: true });
        const { doc } = fakeDocument(kind => (kind === 'webgl' ? gl : null));
        expect(probeWebGl(doc)).toEqual({ reason: 'no-webgl', stage: 'probe' });
        expect(gl.loseContext).toHaveBeenCalledOnce();
    });

    it('says no-webgl, with the error, when getContext itself throws', () => {
        const { doc } = fakeDocument(() => {
            throw new Error('GPU process gone');
        });
        expect(probeWebGl(doc)).toEqual({ reason: 'no-webgl', stage: 'probe', error: 'Error: GPU process gone' });
    });

    it('says blocked when the upload is refused with a SecurityError (PMD-ONLINE-1D)', () => {
        const gl = fakeGl({ upload: () => { throw securityError(); } });
        const { doc } = fakeDocument(kind => (kind === 'webgl' ? gl : null));
        expect(probeWebGl(doc)).toEqual({
            reason: 'blocked',
            stage: 'probe',
            error: 'SecurityError: The operation is insecure.',
        });
        expect(gl.loseContext).toHaveBeenCalledOnce();
    });

    it('checks that the GPU can draw into a texture, as Phaser does, and frees what it made', () => {
        const gl = fakeGl();
        const { doc } = fakeDocument(kind => (kind === 'webgl' ? gl : null));
        expect(probeWebGl(doc)).toBeNull();
        expect(gl.framebufferTexture2D).toHaveBeenCalledOnce();
        expect(gl.deleteFramebuffer).toHaveBeenCalledOnce();
        // The upload's texture and the render target's.
        expect(gl.deleteTexture).toHaveBeenCalledTimes(2);
    });

    it("says no-webgl, in Phaser's own words, for a GPU that will not draw into a texture (PMD-ONLINE-2W)", () => {
        const gl = fakeGl({ framebufferStatus: () => UNSUPPORTED });
        const { doc } = fakeDocument(kind => (kind === 'webgl' ? gl : null));
        expect(probeWebGl(doc)).toEqual({
            reason: 'no-webgl',
            stage: 'probe',
            error: 'Framebuffer status: Framebuffer Unsupported',
        });
        expect(gl.deleteFramebuffer).toHaveBeenCalledOnce();
        expect(gl.loseContext).toHaveBeenCalledOnce();
        expect(framebufferStatusMessage(0x1234)).toBe('Framebuffer status: 4660');
    });

    it('leaves it to the game when the context was lost during the check (a lost context always answers unsupported)', () => {
        let lost = false;
        const gl = fakeGl({
            framebufferStatus: () => {
                lost = true;
                return UNSUPPORTED;
            },
        });
        gl.isContextLost = () => lost;
        const { doc } = fakeDocument(kind => (kind === 'webgl' ? gl : null));
        expect(probeWebGl(doc)).toBeNull();
    });

    it('leaves any other upload throw to the game', () => {
        const gl = fakeGl({ upload: () => { throw new TypeError('odd driver'); } });
        const { doc } = fakeDocument(kind => (kind === 'webgl' ? gl : null));
        expect(probeWebGl(doc)).toBeNull();
    });
});

describe('renderFailureReason', () => {
    it("reads Phaser 4.2.1's two WebGL messages as no-webgl", () => {
        expect(renderFailureReason(new Error('WebGL unsupported'))).toBe('no-webgl');
        expect(renderFailureReason(new Error('Cannot create WebGL context, aborting.'))).toBe('no-webgl');
    });

    it('reads a SecurityError as blocked', () => {
        expect(renderFailureReason(securityError())).toBe('blocked');
        expect(isSecurityError({ name: 'SecurityError' })).toBe(true);
    });

    it('leaves every other throw alone, so it is rethrown as a bug', () => {
        expect(renderFailureReason(new TypeError('x is undefined'))).toBeNull();
        expect(renderFailureReason(new Error('Cannot create Canvas context, aborting.'))).toBeNull();
        expect(renderFailureReason('WebGL unsupported')).toBeNull();
    });

    it('describes an error as name and message', () => {
        expect(describeError(new Error('WebGL unsupported'))).toBe('Error: WebGL unsupported');
        expect(describeError(securityError())).toBe('SecurityError: The operation is insecure.');
        expect(describeError('plain')).toBe('plain');
    });
});

describe('createGameOrFailure', () => {
    it('hands back the game when the constructor returns', () => {
        const game = { booted: true };
        expect(createGameOrFailure(() => game)).toEqual({ game });
    });

    it("turns the renderer's throw at creation into the page's failure, not a crash (PMD-ONLINE-1M)", () => {
        expect(
            createGameOrFailure(() => {
                throw new Error('WebGL unsupported');
            }),
        ).toEqual({ failure: { reason: 'no-webgl', stage: 'create', error: 'Error: WebGL unsupported' } });
    });

    it('turns a SecurityError at creation into a blocked failure (PMD-ONLINE-1D)', () => {
        expect(
            createGameOrFailure(() => {
                throw securityError();
            }),
        ).toEqual({ failure: { reason: 'blocked', stage: 'create', error: 'SecurityError: The operation is insecure.' } });
    });

    it('rethrows a bug', () => {
        expect(() =>
            createGameOrFailure(() => {
                throw new TypeError('scene is undefined');
            }),
        ).toThrow(TypeError);
    });
});

describe('gpuFacts', () => {
    it('names the chip and says which contexts the browser gives', () => {
        const gl = fakeGl({ renderer: 'Mali-G52', vendor: 'ARM' });
        const { doc } = fakeDocument((kind, attributes) => {
            if (kind === 'webgl2') return null;
            // A blocklisted GPU: WebGL only with the performance caveat waived.
            return attributes?.failIfMajorPerformanceCaveat ? null : gl;
        });
        expect(gpuFacts(doc)).toEqual<GpuFacts>({
            webgl: 'yes',
            webgl2: 'no',
            majorPerformanceCaveat: 'yes',
            renderer: 'Mali-G52',
            vendor: 'ARM',
        });
    });

    it('reports nothing it cannot read when there is no WebGL at all', () => {
        const { doc } = fakeDocument(() => null);
        expect(gpuFacts(doc)).toEqual<GpuFacts>({
            webgl: 'no',
            webgl2: 'no',
            majorPerformanceCaveat: 'unknown',
            renderer: null,
            vendor: null,
        });
    });
});

describe('renderFailureReport', () => {
    const facts: GpuFacts = { webgl: 'lost', webgl2: 'no', majorPerformanceCaveat: 'unknown', renderer: null, vendor: null };

    it('is one issue, with the reason, the stage and the GPU facts as tags', () => {
        const report = renderFailureReport({ reason: 'no-webgl', stage: 'create', error: 'Error: WebGL unsupported' }, facts);
        expect(report.where).toBe(RENDER_FAILURE_WHERE);
        expect(report.message).toBe('Game could not start: WebGL is unavailable');
        expect(report.tags).toEqual({
            reason: 'no-webgl',
            stage: 'create',
            webgl: 'lost',
            webgl2: 'no',
            major_performance_caveat: 'unknown',
            gpu_renderer: 'unknown',
            gpu_vendor: 'unknown',
            error: 'Error: WebGL unsupported',
        });
    });

    it('names a blocked upload, and keeps every tag within 200 characters', () => {
        const report = renderFailureReport(
            { reason: 'blocked', stage: 'texture' },
            { ...facts, renderer: 'x'.repeat(400) },
        );
        expect(report.message).toBe('Game could not start: the browser blocked WebGL texture uploads');
        expect(report.tags['gpu_renderer']).toHaveLength(200);
        expect(report.tags['error']).toBeUndefined();
    });

    it('says a running game lost its context, apart from one that never started and off its budget', () => {
        const report = renderFailureReport({ reason: 'no-webgl', stage: 'lost' }, facts);
        expect(report.message).toBe('Game stopped drawing: its WebGL context was lost and did not come back');
        expect(expectedNetworkKind(report.where, report.message)).toBeNull();
    });

    it('no WebGL is an expected kind on the crash budget; a blocked upload is not (2026-12-12)', () => {
        // `expected-network.ts` repeats the message, since `core/` may not import the shell.
        const missing = renderFailureReport({ reason: 'no-webgl', stage: 'probe' }, facts);
        expect(expectedNetworkKind(missing.where, missing.message)).toBe('render-failure:no-webgl');
        const blocked = renderFailureReport({ reason: 'blocked', stage: 'texture' }, facts);
        expect(expectedNetworkKind(blocked.where, blocked.message)).toBeNull();
    });
});

describe('guardTextureUploads', () => {
    function renderer(upload: (pixels: unknown) => unknown) {
        const calls: unknown[][] = [];
        const target = {
            createTexture2D(this: unknown, ...args: unknown[]) {
                calls.push([this, ...args]);
                return upload(args[6]);
            },
        };
        return { target, calls, original: target.createTexture2D };
    }

    it('passes an upload that works straight through', () => {
        const { target, calls } = renderer(() => 'texture');
        const onBlocked = vi.fn();
        guardTextureUploads(target, onBlocked);
        expect(target.createTexture2D(0, 1, 1, 2, 2, 3, 'image', 8, 8)).toBe('texture');
        expect(calls[0][0]).toBe(target);
        expect(onBlocked).not.toHaveBeenCalled();
    });

    it('hears a refused upload and hands back an empty texture of the same size (PMD-ONLINE-1D)', () => {
        const image = { width: 32, height: 16 };
        const { target, calls } = renderer(pixels => {
            if (pixels) throw securityError();
            return 'empty';
        });
        const onBlocked = vi.fn();
        guardTextureUploads(target, onBlocked);
        // createTextureFromSource passes no size for an image: it is read off the image.
        expect(target.createTexture2D(0, 1, 1, 2, 2, 3, image, undefined, undefined, true, false, false)).toBe('empty');
        expect(onBlocked).toHaveBeenCalledOnce();
        expect(isSecurityError(onBlocked.mock.calls[0][0])).toBe(true);
        const retry = calls[1];
        expect(retry[0]).toBe(target);
        expect(retry.slice(1)).toEqual([0, 1, 1, 2, 2, 3, null, 32, 16, true, true, false]);
    });

    it('rethrows anything that is not a SecurityError', () => {
        const { target } = renderer(() => {
            throw new TypeError('bad');
        });
        const onBlocked = vi.fn();
        guardTextureUploads(target, onBlocked);
        expect(() => target.createTexture2D(0, 1, 1, 2, 2, 3, 'image')).toThrow(TypeError);
        expect(onBlocked).not.toHaveBeenCalled();
    });

    it('undoes itself, and leaves a renderer without the method (Canvas) alone', () => {
        const { target, original } = renderer(() => 'texture');
        const undo = guardTextureUploads(target, vi.fn());
        expect(target.createTexture2D).not.toBe(original);
        undo();
        expect(target.createTexture2D).toBe(original);
        const canvasRenderer = { type: 1 };
        guardTextureUploads(canvasRenderer, vi.fn())();
        expect(canvasRenderer).toEqual({ type: 1 });
        expect(() => guardTextureUploads(null, vi.fn())()).not.toThrow();
    });
});
