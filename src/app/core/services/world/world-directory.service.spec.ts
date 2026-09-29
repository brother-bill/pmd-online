import { worldDirectoryUrl } from './world-directory.service';

/** `GET /worlds` lives on the relay's own host, over http(s) (doc 50 §14). */
describe('worldDirectoryUrl', () => {
    it('turns the socket URL into its directory', () => {
        expect(worldDirectoryUrl('wss://world.pmd-online.com')).toBe('https://world.pmd-online.com/worlds');
        expect(worldDirectoryUrl('wss://world.pmd-online.com/')).toBe('https://world.pmd-online.com/worlds');
        expect(worldDirectoryUrl('ws://localhost:8080')).toBe('http://localhost:8080/worlds');
    });

    it('has no directory when no world is configured', () => {
        expect(worldDirectoryUrl('')).toBeNull();
        expect(worldDirectoryUrl('not a url')).toBeNull();
    });
});
