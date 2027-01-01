import { TestBed } from '@angular/core/testing';
import { FailedRequestsService, unansweredRequest } from './failed-requests.service';

const ORIGINS = { page: 'https://game.test', assets: 'https://cdn.test' };
const row = (name: string, responseStatus = 0, initiatorType = 'fetch') => ({ name, responseStatus, initiatorType });

describe('unansweredRequest', () => {
    it.each([
        ['a file of ours, without its query', row('https://game.test/version.json?v=1'), '/version.json'],
        ['a CDN file', row('https://cdn.test/sprites/0004/manifest.json', 0, 'xmlhttprequest'), 'cdn/sprites/0004/manifest.json'],
        ['an API call, without the id in it', row('https://game.test/api/pmd/rescues/AB12-XY/claim'), '/api/pmd/rescues'],
        ['an API call of plain words', row('https://game.test/api/pmd/save'), '/api/pmd/save'],
        ['an image of our own', row('https://game.test/a.png', 0, 'img'), '/a.png'],
    ])('names %s', (_what, entry, name) => {
        expect(unansweredRequest(entry, ORIGINS)).toBe(name);
    });

    it.each([
        ['one that was answered', row('https://game.test/version.json', 200)],
        ['one that was refused out loud', row('https://game.test/missing.json', 404)],
        ['a browser that cannot say', { name: 'https://game.test/version.json', initiatorType: 'fetch' }],
        ['an image from the CDN, which reads 0 either way', row('https://cdn.test/a.png', 0, 'img')],
        ['somebody else’s address', row('https://elsewhere.test/x')],
        ['no address at all', row('not a url')],
    ])('leaves out %s', (_what, entry) => {
        expect(unansweredRequest(entry, ORIGINS)).toBeNull();
    });
});

describe('FailedRequestsService', () => {
    it('counts them all and keeps the newest few once each', () => {
        const service = TestBed.inject(FailedRequestsService);
        const here = window.location.origin;
        for (let i = 0; i < 8; i++) service.note(row(`${here}/file-${i}.json`));
        service.note(row(`${here}/file-5.json`));
        expect(service.summary()).toEqual({
            total: 9,
            newest: ['/file-2.json', '/file-3.json', '/file-4.json', '/file-6.json', '/file-7.json', '/file-5.json'],
        });
    });
});
