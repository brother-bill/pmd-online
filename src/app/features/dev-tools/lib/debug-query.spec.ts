import { afterEach, describe, expect, it } from 'vitest';
import { devFlag } from './debug-query';

describe('devFlag', () => {
    afterEach(() => window.history.replaceState(null, '', '/'));

    it('is true for a bare ?dev, a valued one and one among other params', () => {
        expect(devFlag('?dev')).toBe(true);
        expect(devFlag('?dev=1')).toBe(true);
        expect(devFlag('?assets=http://localhost:8788&dev')).toBe(true);
        expect(devFlag('dev')).toBe(true);
    });

    it('?debug is an alias: every ?dev case answers the same with ?debug', () => {
        for (const [dev, debug] of [
            ['?dev', '?debug'],
            ['?dev=1', '?debug=1'],
            ['?assets=x&dev', '?assets=x&debug'],
            ['?devx', '?debugx'],
            ['?x=dev', '?x=debug'],
            ['?nodev=1', '?nodebug=1'],
        ]) {
            expect(devFlag(debug), debug).toBe(devFlag(dev));
        }
        expect(devFlag('?debug&dev')).toBe(true);
    });

    it('is false without the param, including look-alikes', () => {
        expect(devFlag('')).toBe(false);
        expect(devFlag('?')).toBe(false);
        expect(devFlag('?debugger')).toBe(false);
        expect(devFlag('?developer')).toBe(false);
        expect(devFlag('?nodebug=1')).toBe(false);
        expect(devFlag('?x=dev')).toBe(false);
    });

    it('reads the live URL when no search is passed, on every call', () => {
        window.history.replaceState(null, '', '/?debug');
        expect(devFlag()).toBe(true);
        window.history.replaceState(null, '', '/?dev');
        expect(devFlag()).toBe(true);
        window.history.replaceState(null, '', '/?seed=4');
        expect(devFlag()).toBe(false);
    });
});
