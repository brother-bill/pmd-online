import { TestBed } from '@angular/core/testing';
import { LOG_LEVEL, LogLevel, LoggerService } from './logger.service';

describe('LoggerService', () => {
    function logger(level: LogLevel): LoggerService {
        TestBed.configureTestingModule({ providers: [{ provide: LOG_LEVEL, useValue: level }] });
        return TestBed.inject(LoggerService);
    }

    function spyConsole() {
        return {
            error: vi.spyOn(console, 'error').mockImplementation(() => undefined),
            warn: vi.spyOn(console, 'warn').mockImplementation(() => undefined),
            info: vi.spyOn(console, 'info').mockImplementation(() => undefined),
        };
    }

    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('sends each level to its own console method', () => {
        const out = spyConsole();
        const log = logger(LogLevel.DEBUG);
        log.error('broke', 1);
        log.warn('odd', 2);
        log.info('note', 3);
        log.debug('detail', 4);

        expect(out.error).toHaveBeenCalledOnce();
        expect(out.error.mock.calls[0]?.[0]).toContain('broke');
        expect(out.error.mock.calls[0]?.at(-1)).toBe(1);
        expect(out.warn).toHaveBeenCalledOnce();
        expect(out.warn.mock.calls[0]?.[0]).toContain('odd');
        // Debug and info both print through console.info.
        expect(out.info).toHaveBeenCalledTimes(2);
        expect(out.info.mock.calls.map(call => call[0])).toEqual([
            expect.stringContaining('note'),
            expect.stringContaining('detail'),
        ]);
    });

    it('prints nothing above the level (the production build: errors only)', () => {
        const out = spyConsole();
        const log = logger(LogLevel.ERROR);
        log.warn('odd');
        log.info('INIT');
        log.debug('detail');
        expect(out.warn).not.toHaveBeenCalled();
        expect(out.info).not.toHaveBeenCalled();

        log.error('broke');
        expect(out.error).toHaveBeenCalledOnce();
    });

    it('checks the level before reading a stack', () => {
        spyConsole();
        const log = logger(LogLevel.ERROR);
        // A stack is read through the `stack` accessor of a fresh Error;
        // counting constructions counts the work a filtered call would do.
        const RealError = globalThis.Error;
        let built = 0;
        const Counting = class extends RealError {
            constructor(...args: ConstructorParameters<typeof Error>) {
                super(...args);
                built++;
            }
        };
        vi.stubGlobal('Error', Counting);
        try {
            log.info('INIT', { scene: 'Hub' });
            log.debug('detail');
            expect(built).toBe(0);
            log.error('broke');
            expect(built).toBe(1);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('names the calling function', () => {
        const out = spyConsole();
        const log = logger(LogLevel.DEBUG);
        function callerUnderTest() {
            log.warn('odd');
        }
        callerUnderTest();
        expect(out.warn.mock.calls[0]?.[0]).toContain('[callerUnderTest]');
    });

    it('prints nothing at OFF', () => {
        const out = spyConsole();
        const log = logger(LogLevel.OFF);
        log.error('broke');
        expect(out.error).not.toHaveBeenCalled();
    });
});
