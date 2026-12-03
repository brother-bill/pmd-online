import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
    framebufferFailureReport,
    guardFramebuffers,
    isFramebufferStatusError,
    type FramebufferFailure,
} from './webgl-framebuffer-guard';

/**
 * PMD-ONLINE-2W (2026-12-03): `Error: Framebuffer status: Framebuffer
 * Unsupported` from Phaser 4.2.1's `WebGLFramebufferWrapper.createResource`.
 * The wrapper here is a stand-in with the same shape: its constructor calls
 * `createResource`, which throws Phaser's message while the scripted status
 * is not complete, and the renderer's `gl` answers `isContextLost`.
 */

const UNSUPPORTED = 'Framebuffer status: Framebuffer Unsupported';

function fakeRenderer(options: { lost?: boolean } = {}) {
    const state = { lost: options.lost ?? false, complete: false };
    const renderer = {
        gl: { isContextLost: () => state.lost },
        glFramebufferWrappers: [] as unknown[],
    };
    return { renderer, state };
}

/** A fresh stand-in class per test, so no test sees another's patch. */
function wrapperClass() {
    let built = 0;
    class Wrapper {
        renderer: ReturnType<typeof fakeRenderer>['renderer'];
        width = 960;
        height = 540;
        resources = 0;
        constructor(renderer: Wrapper['renderer'], private readonly state: { complete: boolean }) {
            this.renderer = renderer;
            this.createResource();
            renderer.glFramebufferWrappers.push(this);
        }
        createResource(): void {
            built++;
            if (!this.state.complete) throw new Error(UNSUPPORTED);
            this.resources++;
        }
    }
    return { Wrapper, builds: () => built };
}

describe('isFramebufferStatusError', () => {
    it("reads Phaser 4.2.1's message, and nothing else", () => {
        expect(isFramebufferStatusError(new Error(UNSUPPORTED))).toBe(true);
        expect(isFramebufferStatusError(new Error('Framebuffer status: Incomplete Attachment'))).toBe(true);
        expect(isFramebufferStatusError(new Error('Color attachments must have the same dimensions'))).toBe(false);
        expect(isFramebufferStatusError(UNSUPPORTED)).toBe(false);
    });
});

describe('guardFramebuffers', () => {
    it('lets a framebuffer made on a lost context be constructed, and Phaser rebuilds it on restore (PMD-ONLINE-2W)', () => {
        const { Wrapper, builds } = wrapperClass();
        const { renderer, state } = fakeRenderer({ lost: true });
        const failures: FramebufferFailure[] = [];
        guardFramebuffers(Wrapper.prototype, renderer, f => failures.push(f));

        // A scene makes a render texture in the gap before `webglcontextlost` arrives.
        const wrapper = new Wrapper(renderer, state);
        expect(failures).toEqual([{ contextLost: true, error: `Error: ${UNSUPPORTED}`, width: 960, height: 540 }]);
        // Constructed and listed, which is what Phaser's restore walks.
        expect(renderer.glFramebufferWrappers).toEqual([wrapper]);

        // The context comes back: `dispatchContextRestored` rebuilds every listed framebuffer.
        state.lost = false;
        state.complete = true;
        for (const listed of renderer.glFramebufferWrappers) (listed as InstanceType<typeof Wrapper>).createResource();
        expect(wrapper.resources).toBe(1);
        expect(builds()).toBe(2);
        expect(failures).toHaveLength(1);
    });

    it('says the context was live when the GPU itself refused', () => {
        const { Wrapper } = wrapperClass();
        const { renderer, state } = fakeRenderer();
        const onFailed = vi.fn();
        guardFramebuffers(Wrapper.prototype, renderer, onFailed);
        expect(() => new Wrapper(renderer, state)).not.toThrow();
        expect(onFailed).toHaveBeenCalledWith(expect.objectContaining({ contextLost: false }));
    });

    it('counts a context that cannot answer as lost', () => {
        const { Wrapper } = wrapperClass();
        const { renderer, state } = fakeRenderer();
        renderer.gl.isContextLost = () => {
            throw new Error('gone');
        };
        const onFailed = vi.fn();
        guardFramebuffers(Wrapper.prototype, renderer, onFailed);
        new Wrapper(renderer, state);
        expect(onFailed).toHaveBeenCalledWith(expect.objectContaining({ contextLost: true }));
    });

    it('passes any other throw through', () => {
        const { Wrapper } = wrapperClass();
        const { renderer, state } = fakeRenderer();
        Wrapper.prototype.createResource = () => {
            throw new TypeError('bug');
        };
        const onFailed = vi.fn();
        guardFramebuffers(Wrapper.prototype, renderer, onFailed);
        expect(() => new Wrapper(renderer, state)).toThrow(TypeError);
        expect(onFailed).not.toHaveBeenCalled();
    });

    it("leaves a renderer it was not asked about alone, and gives the prototype back when the last one goes", () => {
        const { Wrapper } = wrapperClass();
        const original = Object.getOwnPropertyDescriptor(Wrapper.prototype, 'createResource')?.value as unknown;
        const first = fakeRenderer();
        const second = fakeRenderer();
        const stranger = fakeRenderer();
        const releaseFirst = guardFramebuffers(Wrapper.prototype, first.renderer, vi.fn());
        const releaseSecond = guardFramebuffers(Wrapper.prototype, second.renderer, vi.fn());

        expect(() => new Wrapper(stranger.renderer, stranger.state)).toThrow(UNSUPPORTED);

        releaseFirst();
        expect(() => new Wrapper(first.renderer, first.state)).toThrow(UNSUPPORTED);
        expect(() => new Wrapper(second.renderer, second.state)).not.toThrow();
        expect(Wrapper.prototype.createResource).not.toBe(original);

        releaseSecond();
        expect(Wrapper.prototype.createResource).toBe(original);
        releaseSecond();
        expect(Wrapper.prototype.createResource).toBe(original);
    });

    it('leaves a missing prototype, renderer or method alone (Canvas, a Phaser stub)', () => {
        const { renderer } = fakeRenderer();
        expect(() => guardFramebuffers(undefined, renderer, vi.fn())()).not.toThrow();
        expect(() => guardFramebuffers({}, null, vi.fn())()).not.toThrow();
        const bare: { createResource?: unknown } = {};
        guardFramebuffers(bare, renderer, vi.fn())();
        expect(bare.createResource).toBeUndefined();
    });
});

describe('framebufferFailureReport', () => {
    const failure = (contextLost: boolean): FramebufferFailure => ({
        contextLost,
        error: `Error: ${UNSUPPORTED}`,
        width: 960,
        height: 540,
    });

    it('reports a live failure once, with the size and the GPU', () => {
        const reported = new Set<string>();
        expect(framebufferFailureReport(failure(false), 'ANGLE (Test GPU)', reported)).toEqual({
            where: 'framebuffer-failed',
            message: 'A framebuffer would not build; drawing without it',
            tags: {
                context_lost: 'false',
                size: '960x540',
                gpu_renderer: 'ANGLE (Test GPU)',
                error: `Error: ${UNSUPPORTED}`,
            },
        });
        expect(framebufferFailureReport(failure(false), 'ANGLE (Test GPU)', reported)).toBeNull();
    });

    it('reports a lost context once, apart from a live failure, with no GPU name to read', () => {
        const reported = new Set<string>(['live']);
        const report = framebufferFailureReport(failure(true), null, reported);
        expect(report?.message).toBe('A framebuffer failed while the WebGL context was lost');
        expect(report?.tags['gpu_renderer']).toBe('unknown');
        expect(framebufferFailureReport(failure(true), null, reported)).toBeNull();
    });

    it('keeps every tag within 200 characters', () => {
        const report = framebufferFailureReport(failure(false), 'x'.repeat(400), new Set());
        expect(report?.tags['gpu_renderer']).toHaveLength(200);
    });
});

// Phaser's own wrapper, from the vendor source: the guard patches ITS
// prototype, so a stand-in that only looked like it would prove nothing about
// the method name or the message this leans on.
const require = createRequire(join(process.cwd(), 'package.json'));
const VendorFramebufferWrapper = require(
    join(process.cwd(), 'node_modules/phaser/src/renderer/webgl/wrappers/WebGLFramebufferWrapper.js'),
) as new (renderer: unknown, colorAttachments: unknown[] | null, stencil?: boolean, depth?: boolean) => {
    webGLFramebuffer: unknown;
    createResource(): void;
};

/** A renderer as far as Phaser 4.2.1's framebuffer wrapper goes, on a context that is lost. */
function vendorRenderer() {
    const gl = {
        FRAMEBUFFER: 1,
        TEXTURE_2D: 2,
        COLOR_ATTACHMENT0: 3,
        STENCIL_ATTACHMENT: 4,
        STENCIL_INDEX8: 5,
        RENDERBUFFER: 6,
        FRAMEBUFFER_COMPLETE: 0x8cd5,
        lost: true,
        isContextLost(): boolean {
            return this.lost;
        },
        createFramebuffer: () => ({}),
        deleteFramebuffer: vi.fn(),
        framebufferTexture2D: vi.fn(),
        // The WebGL spec's answer on a lost context.
        checkFramebufferStatus(): number {
            return this.lost ? 0x8cdd : 0x8cd5;
        },
        createRenderbuffer: () => ({}),
        deleteRenderbuffer: vi.fn(),
        renderbufferStorage: vi.fn(),
        framebufferRenderbuffer: vi.fn(),
    };
    const renderer = {
        gl,
        glWrapper: { updateBindingsFramebuffer: vi.fn(), updateBindingsRenderbuffer: vi.fn() },
    };
    return { gl, renderer };
}

describe("guardFramebuffers on Phaser 4.2.1's WebGLFramebufferWrapper", () => {
    const texture = () => ({ width: 960, height: 540, webGLTexture: {}, isRenderTexture: false });

    it('throws the message PMD-ONLINE-2W caught, unguarded, on a lost context', () => {
        const { renderer } = vendorRenderer();
        expect(() => new VendorFramebufferWrapper(renderer, [texture()], true, false)).toThrow(UNSUPPORTED);
    });

    it('builds the wrapper when guarded, and its restore attaches the stencil once the context is back', () => {
        const { gl, renderer } = vendorRenderer();
        const failures: FramebufferFailure[] = [];
        const release = guardFramebuffers(VendorFramebufferWrapper.prototype, renderer, f => failures.push(f));
        try {
            const wrapper = new VendorFramebufferWrapper(renderer, [texture()], true, false);
            expect(failures).toEqual([{ contextLost: true, error: `Error: ${UNSUPPORTED}`, width: 960, height: 540 }]);
            expect(gl.framebufferRenderbuffer).not.toHaveBeenCalled();

            gl.lost = false;
            wrapper.createResource();
            expect(gl.framebufferRenderbuffer).toHaveBeenCalledOnce();
            expect(failures).toHaveLength(1);
        } finally {
            release();
        }
        expect(() => new VendorFramebufferWrapper(renderer, [texture()], true, false)).not.toThrow();
        gl.lost = true;
        expect(() => new VendorFramebufferWrapper(renderer, [texture()], true, false)).toThrow(UNSUPPORTED);
    });
});
