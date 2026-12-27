import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { ShaderFailure } from './webgl-support';
import { graphicsLost } from './webgl-context-watch';
import {
    guardPrograms,
    guardTextures,
    hasUnbuiltResources,
    textureFailureReport,
    type TextureFailure,
} from './webgl-resource-guard';

/**
 * PMD-ONLINE-H1 and -3M: a texture and a shader program made while the
 * context goes away. Both wrappers are Phaser 4.2.1's own, from the vendor
 * source: the guards lean on its method names, messages and order, so a
 * stand-in would prove nothing.
 */
const require = createRequire(join(process.cwd(), 'package.json'));
const vendor = (path: string): unknown => require(join(process.cwd(), 'node_modules/phaser/src/renderer/webgl', path));

interface TextureWrapper {
    webGLTexture: unknown;
    spectorMetadata: unknown;
    createResource(): void;
}
interface ProgramWrapper {
    webGLProgram: unknown;
    compiling: boolean;
    createResource(): void;
    checkParallelCompile(): void;
}
const VendorTexture = vendor('wrappers/WebGLTextureWrapper.js') as new (renderer: unknown, ...rest: unknown[]) => TextureWrapper;
const VendorProgram = vendor('wrappers/WebGLProgramWrapper.js') as new (
    renderer: unknown,
    vertex: string,
    fragment: string,
) => ProgramWrapper;

const VERTEX = '#define SHADER_NAME BatchHandlerQuad__VERTEX\nvoid main() {}';

/**
 * As much of a renderer as the two wrappers touch. `lost` is
 * the context; `admits` is whether `isContextLost()` says so yet, which lags
 * the loss in the gap both issues are about.
 */
function vendorRenderer() {
    const state = { lost: false, admits: true };
    const status = (value: unknown) => (state.lost ? null : value);
    const COMPLETION = 0x91b1;
    const gl = {
        LINK_STATUS: 1,
        COMPILE_STATUS: 2,
        ACTIVE_ATTRIBUTES: 3,
        ACTIVE_UNIFORMS: 4,
        isContextLost: () => state.lost && state.admits,
        createTexture: vi.fn(() => status({})),
        texParameteri: vi.fn(),
        texImage2D: vi.fn(),
        createProgram: () => status({}),
        createShader: () => status({}),
        shaderSource: vi.fn(),
        compileShader: vi.fn(),
        attachShader: vi.fn(),
        linkProgram: vi.fn(),
        // A lost context answers COMPLETION_STATUS_KHR true, everything else null.
        getProgramParameter: (_: unknown, name: number) => {
            if (name === COMPLETION) return true;
            return status(name === 1 ? true : 0);
        },
        getShaderParameter: () => status(true),
        getShaderInfoLog: () => '',
        getProgramInfoLog: () => '',
    };
    const renderer = {
        gl,
        contextLost: false,
        game: { config: { skipUnreadyShaders: false }, scale: { baseSize: { width: 1920, height: 1080 } } },
        parallelShaderCompileExtension: { COMPLETION_STATUS_KHR: COMPLETION },
        glWrapper: {
            state: { bindings: { program: null } },
            updateTexturing: vi.fn(),
            updateBindingsProgram: vi.fn(),
        },
        glTextureUnits: { bind: vi.fn() },
        glTextureWrappers: [] as TextureWrapper[],
        glProgramWrappers: [] as ProgramWrapper[],
    };
    return { state, gl, renderer };
}

type Renderer = ReturnType<typeof vendorRenderer>['renderer'];

/** `WebGLRenderer.createTexture2D` and `createProgram`: construct, then list. */
function makeTexture(renderer: Renderer): TextureWrapper {
    const wrapper = new VendorTexture(renderer, 0, 1, 1, 2, 2, 3, null, 64, 32);
    renderer.glTextureWrappers.push(wrapper);
    return wrapper;
}
function makeProgram(renderer: Renderer): ProgramWrapper {
    const wrapper = new VendorProgram(renderer, VERTEX, 'void main() {}');
    renderer.glProgramWrappers.push(wrapper);
    return wrapper;
}

/** The restore's walk over the wrappers, in Phaser's order (textures before programs). */
function restore(renderer: Renderer): void {
    for (const wrapper of renderer.glTextureWrappers) wrapper.createResource();
    for (const wrapper of renderer.glProgramWrappers) wrapper.createResource();
}

describe("guardTextures on Phaser 4.2.1's WebGLTextureWrapper", () => {
    const releases: (() => void)[] = [];
    afterEach(() => {
        for (const release of releases.splice(0)) release();
    });
    function guard(renderer: Renderer) {
        const failures: TextureFailure[] = [];
        releases.push(guardTextures(VendorTexture.prototype, renderer, f => failures.push(f)));
        return failures;
    }

    it('throws on the null texture, unguarded: PMD-ONLINE-H1', () => {
        const { state, renderer } = vendorRenderer();
        state.lost = true;
        state.admits = false;
        expect(() => makeTexture(renderer)).toThrow(/__SPECTOR_Metadata/);
    });

    it('lets the texture be constructed and named, and the next restore builds it with that name', () => {
        const { state, renderer } = vendorRenderer();
        const failures = guard(renderer);
        state.lost = true;
        state.admits = false;
        const texture = makeTexture(renderer);
        expect(failures).toEqual([
            { contextLost: false, error: expect.stringContaining('__SPECTOR_Metadata') as string, width: 64, height: 32 },
        ]);
        expect(texture.webGLTexture).toBeNull();
        // `TextureSource.init` names it on the very next line.
        expect(() => {
            texture.spectorMetadata = { textureKey: 'hub' };
        }).not.toThrow();
        expect(texture.spectorMetadata).toEqual({ textureKey: 'hub' });
        expect(hasUnbuiltResources(renderer)).toBe(true);

        state.lost = false;
        restore(renderer);
        expect(texture.webGLTexture).toEqual({ __SPECTOR_Metadata: { textureKey: 'hub' } });
        expect(hasUnbuiltResources(renderer)).toBe(false);
        // Phaser's own setter is back, writing onto the real texture.
        texture.spectorMetadata = { textureKey: 'town' };
        expect(texture.webGLTexture).toEqual({ __SPECTOR_Metadata: { textureKey: 'town' } });
        expect(failures).toHaveLength(1);
    });

    it("can be named after Phaser's own lost-context return, which leaves it null too", () => {
        const { state, renderer } = vendorRenderer();
        const failures = guard(renderer);
        state.lost = true;
        const texture = makeTexture(renderer);
        expect(() => {
            texture.spectorMetadata = { textureKey: 'hub' };
        }).not.toThrow();
        expect(failures).toEqual([]);
    });

    it('drops the old context\'s texture when a restore cannot replace it', () => {
        const { state, renderer } = vendorRenderer();
        guard(renderer);
        const texture = makeTexture(renderer);
        expect(texture.webGLTexture).not.toBeNull();
        state.lost = true;
        state.admits = false;
        restore(renderer);
        expect(texture.webGLTexture).toBeNull();
    });

    it("passes a live context's other throws through, the browser's SecurityError among them", () => {
        const { gl, renderer } = vendorRenderer();
        const failures = guard(renderer);
        gl.texImage2D.mockImplementation(() => {
            throw new DOMException('The operation is insecure.', 'SecurityError');
        });
        expect(() => makeTexture(renderer)).toThrow('The operation is insecure.');
        expect(failures).toEqual([]);
    });
});

describe("guardPrograms on Phaser 4.2.1's WebGLProgramWrapper", () => {
    const releases: (() => void)[] = [];
    beforeEach(() => {
        // Phaser logs the source of a shader that failed.
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
    });
    afterEach(() => {
        for (const release of releases.splice(0)) release();
        vi.restoreAllMocks();
    });
    function guard(renderer: Renderer) {
        const failures: ShaderFailure[] = [];
        releases.push(guardPrograms(VendorProgram.prototype, renderer, f => failures.push(f)));
        return failures;
    }

    /** The context goes again during the restore: after Phaser's lost check, at the compile. */
    function loseAtCompile(fake: ReturnType<typeof vendorRenderer>, admits: boolean) {
        fake.gl.compileShader.mockImplementationOnce(() => {
            fake.state.lost = true;
            fake.state.admits = admits;
        });
    }

    it('throws out of the restore, unguarded: PMD-ONLINE-3M', () => {
        const fake = vendorRenderer();
        makeProgram(fake.renderer);
        loseAtCompile(fake, true);
        expect(() => restore(fake.renderer)).toThrow(/^Vertex Shader failed:\n$/);
    });

    it.each([
        ['and the context says so', true],
        ['before the context says so', false],
    ])('lets the restore finish when the context goes again, %s, and the next one builds the rest', (_, admits) => {
        const fake = vendorRenderer();
        const { state, renderer } = fake;
        const failures = guard(renderer);
        const first = makeProgram(renderer);
        const second = makeProgram(renderer);
        loseAtCompile(fake, admits);
        expect(() => restore(renderer)).not.toThrow();
        expect(failures[0]).toEqual({ program: 'BatchHandlerQuad', contextLost: admits, error: 'Error: Vertex Shader failed:\n' });
        // Its draws are skipped, and polling it does not throw again.
        expect(first.compiling).toBe(true);
        expect(() => first.checkParallelCompile()).not.toThrow();
        expect(first.compiling).toBe(true);
        expect(graphicsLost(renderer)).toBe(true);

        state.lost = false;
        restore(renderer);
        expect([first.compiling, second.compiling]).toEqual([false, false]);
        expect(first.webGLProgram).toEqual({});
        expect(Object.hasOwn(first, 'checkParallelCompile')).toBe(false);
        expect(graphicsLost(renderer)).toBe(false);
    });

    it('lets one be constructed on a context that has just gone, and lists it for the restore', () => {
        const fake = vendorRenderer();
        const failures = guard(fake.renderer);
        loseAtCompile(fake, true);
        const program = makeProgram(fake.renderer);
        expect(program.compiling).toBe(true);
        expect(failures).toHaveLength(1);
        fake.state.lost = false;
        restore(fake.renderer);
        expect(program.compiling).toBe(false);
    });

    it('still throws for a new program a live GPU will not build: that is guardShaderPrograms\' to answer', () => {
        const { gl, renderer } = vendorRenderer();
        const failures = guard(renderer);
        gl.getProgramParameter = () => false;
        gl.getShaderParameter = () => false;
        expect(() => makeProgram(renderer)).toThrow(/^Vertex Shader failed:/);
        expect(failures).toEqual([]);
    });
});

describe('textureFailureReport', () => {
    it('reports once a game, with the size and what the context said', () => {
        const reported = new Set<string>();
        const failure: TextureFailure = { contextLost: false, error: 'TypeError: ' + 'x'.repeat(300), width: 64, height: 32 };
        const report = textureFailureReport(failure, reported);
        expect(report).toMatchObject({ where: 'texture-failed', tags: { context_lost: 'false', size: '64x32' } });
        expect(report?.tags['error']).toHaveLength(200);
        expect(textureFailureReport(failure, reported)).toBeNull();
    });
});
