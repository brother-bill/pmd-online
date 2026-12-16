import { downloadTextFile, fileNameSlug } from './download-text-file';

describe('download-text-file', () => {
    it('slugs a name for a file name: any script kept, the rest one hyphen, bounded', () => {
        expect(fileNameSlug('Team Ember', 40)).toBe('team-ember');
        expect(fileNameSlug('  Team: <Ember>/"2"?  ', 40)).toBe('team-ember-2');
        expect(fileNameSlug('チーム・ほのお', 40)).toBe('チーム-ほのお');
        expect(fileNameSlug('***', 40)).toBe('');
        expect(fileNameSlug('a'.repeat(80), 40)).toBe('a'.repeat(40));
        expect(fileNameSlug('ab cd', 3)).toBe('ab');
    });

    it('downloads through a Blob URL on a link in the document, and revokes the URL only later', () => {
        vi.useFakeTimers();
        const created: Blob[] = [];
        const create = vi.fn((made: Blob) => {
            created.push(made);
            return 'blob:pmd/1';
        });
        const revoke = vi.fn();
        const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
        URL.createObjectURL = create;
        URL.revokeObjectURL = revoke;
        const clicked: { href: string; download: string; attached: boolean }[] = [];
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
            clicked.push({ href: this.href, download: this.download, attached: this.isConnected });
        });
        try {
            downloadTextFile(document, '{"a":1}', 'pmd-online-team-ember-2026-12-03.json', 60_000);
            expect(clicked).toEqual([{ href: 'blob:pmd/1', download: 'pmd-online-team-ember-2026-12-03.json', attached: true }]);
            expect(created[0]?.type).toBe('application/json');
            expect(document.querySelector('a[download]')).toBeNull();
            expect(revoke).not.toHaveBeenCalled();
            vi.advanceTimersByTime(60_000);
            expect(revoke).toHaveBeenCalledWith('blob:pmd/1');
        } finally {
            click.mockRestore();
            URL.createObjectURL = original.create;
            URL.revokeObjectURL = original.revoke;
            vi.useRealTimers();
        }
    });
});
