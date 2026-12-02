import { guardShaderPrograms, isShaderBuildError, shaderFailureReport, type ShaderFailure } from './webgl-support';

/**
 * PMD-ONLINE-27 (launch day, 2026-12-02, Firefox 160 on Linux):
 * `Error: Vertex Shader failed:` with an empty log, thrown from Phaser's
 * `ShaderProgramFactory.createShaderProgram` inside the frame step, which
 * stops the loop for good. The guard turns it into a program that is
 * "still compiling", which every Phaser caller already skips a draw for.
 */

const vertexFailed = () => new Error('Vertex Shader failed:\n');

function fakeRenderer(opts: { lost?: boolean; fail?: (name: string) => Error | null }) {
    const built = { compiling: false, name: 'built' };
    const factory = {
        calls: 0,
        getKey(base: { name: string }, additions?: { name: string }[]) {
            return base.name + (additions?.length ? `__${additions.map(a => a.name).join('_')}` : '');
        },
        getShaderProgram(base: { name: string }) {
            this.calls++;
            const error = opts.fail?.(base.name);
            if (error) throw error;
            return built;
        },
    };
    const gl = { isContextLost: () => !!opts.lost };
    return { renderer: { gl, shaderProgramFactory: factory }, factory, built };
}

describe('isShaderBuildError', () => {
    it("knows Phaser 4.2.1's compile and link messages, and nothing else", () => {
        expect(isShaderBuildError(new Error('Vertex Shader failed:'))).toBe(true);
        expect(isShaderBuildError(new Error('Fragment Shader failed:\nERROR: 0:1'))).toBe(true);
        expect(isShaderBuildError(new Error('Link Shader failed:'))).toBe(true);
        expect(isShaderBuildError(new TypeError("can't access property 'x'"))).toBe(false);
        expect(isShaderBuildError('Vertex Shader failed:')).toBe(false);
    });
});

describe('guardShaderPrograms', () => {
    it('hands back a program that is still compiling, so the draw is skipped rather than the loop stopped', () => {
        const { renderer, factory } = fakeRenderer({ fail: name => (name === 'FilterGlow' ? vertexFailed() : null) });
        const failures: ShaderFailure[] = [];
        guardShaderPrograms(renderer, f => failures.push(f));

        const program = factory.getShaderProgram({ name: 'FilterGlow' }) as unknown as { compiling: boolean; checkParallelCompile(): void };
        expect(program.compiling).toBe(true);
        expect(() => program.checkParallelCompile()).not.toThrow();
        expect(failures).toEqual([{ program: 'FilterGlow', contextLost: false, error: 'Error: Vertex Shader failed:\n' }]);
        // Every other program still builds.
        expect(factory.getShaderProgram({ name: 'BatchHandlerQuad' })).toEqual({ compiling: false, name: 'built' });
    });

    it('never retries a program that failed on a live context (it would recompile every frame)', () => {
        const { renderer, factory } = fakeRenderer({ fail: () => vertexFailed() });
        const onFailed = vi.fn();
        guardShaderPrograms(renderer, onFailed);
        factory.getShaderProgram({ name: 'FilterGlow' });
        factory.getShaderProgram({ name: 'FilterGlow' });
        expect(factory.calls).toBe(1);
        expect(onFailed).toHaveBeenCalledTimes(1);
    });

    it('retries one that failed on a lost context, which Phaser rebuilds once it is restored', () => {
        const state = { lost: true };
        const { renderer, factory, built } = fakeRenderer({ fail: () => (state.lost ? vertexFailed() : null) });
        renderer.gl.isContextLost = () => state.lost;
        const onFailed = vi.fn();
        guardShaderPrograms(renderer, onFailed);
        factory.getShaderProgram({ name: 'BatchHandlerQuad' });
        expect(onFailed).toHaveBeenCalledWith(expect.objectContaining({ contextLost: true }));
        state.lost = false;
        expect(factory.getShaderProgram({ name: 'BatchHandlerQuad' })).toBe(built);
    });

    it('lets any other throw through, and undoes itself', () => {
        const bug = new TypeError('not a shader');
        const { renderer, factory } = fakeRenderer({ fail: () => bug });
        const original = factory.getShaderProgram;
        const release = guardShaderPrograms(renderer, vi.fn());
        expect(() => factory.getShaderProgram({ name: 'X' })).toThrow(bug);
        release();
        expect(factory.getShaderProgram).toBe(original);
    });

    it('leaves a Canvas renderer (no factory) alone', () => {
        expect(() => guardShaderPrograms({}, vi.fn())()).not.toThrow();
        expect(() => guardShaderPrograms(null, vi.fn())()).not.toThrow();
    });
});

describe('shaderFailureReport', () => {
    const failure = (program: string, contextLost = false): ShaderFailure => ({
        program,
        contextLost,
        error: 'Error: Vertex Shader failed:',
    });

    it('reports a program once, with its key and the renderer string', () => {
        const seen = new Set<string>();
        const report = shaderFailureReport(failure('FilterGlow'), 'Mesa Intel(R) UHD 620', seen);
        expect(report).toEqual({
            where: 'shader-build-failed',
            message: 'A shader program would not build; drawing without it',
            tags: {
                program: 'FilterGlow',
                context_lost: 'false',
                gpu_renderer: 'Mesa Intel(R) UHD 620',
                error: 'Error: Vertex Shader failed:',
            },
        });
        expect(shaderFailureReport(failure('FilterGlow'), 'Mesa Intel(R) UHD 620', seen)).toBeNull();
        expect(shaderFailureReport(failure('FilterBlur'), null, seen)?.tags['gpu_renderer']).toBe('unknown');
    });

    it('reports a lost context once, however many programs it failed', () => {
        const seen = new Set<string>();
        expect(shaderFailureReport(failure('A', true), null, seen)?.tags['context_lost']).toBe('true');
        expect(shaderFailureReport(failure('B', true), null, seen)).toBeNull();
    });
});
