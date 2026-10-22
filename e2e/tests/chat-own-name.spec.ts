import { test, expect } from '../helpers/fixtures';

/**
 * Our own chat lines carry the team name the save has NOW (owner report
 * 2026-10-20: after a rename the square's chat still said "Rescue Team").
 *
 * The cause was a read at boot: `ChatService` copied `profile.teamName` once,
 * and on a browser whose cloud save is imported after the app booted (a fresh
 * device, cleared storage, a sign-in after boot) that copy was the default
 * profile `getProfile` creates when there is none. What only a browser shows
 * is the seam: a real `importBlob` over real IndexedDB raising RxDB's live
 * query, which chat now follows (`SaveService.profileChanges`). The rules
 * around it — rank, the two chat settings, a stale write not undoing a
 * toggle — are unit-pinned in `chat.service.spec.ts`, and presence's half in
 * `party-session-identity.spec.ts`.
 *
 * The import is the save the page is already standing on, renamed, so the
 * square has nothing else to react to; the fixture's next reset wipes it.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via a Node-scope helper.

test('a save imported after boot names the next own Quick Chat line', { tag: '@smoke' }, async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;

    const before = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const blob = await api.exportSave();
        const name = blob.profile.teamName as string;
        await api.importSave({ ...blob, profile: { ...blob.profile, teamName: 'Team Late Import' } });
        return name;
    });
    expect(before, 'the arrangement must actually change the name').not.toBe('Team Late Import');

    // The live query lands a few ticks after the import resolves, so send
    // until a line carries it — each send waits on the throttle rather than
    // spending a refusal, and an own line that keeps the old name forever is
    // exactly the bug, which this poll times out on.
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const api = (window as any).__pmdTestApi;
                    if (api.chatReady() && !api.sendChat('context.wait')) {
                        throw new Error('Quick Chat was refused in the square');
                    }
                    const own = (api.chatLog() as { peerId: string; name: string; kind: string }[])
                        .filter(line => line.peerId === 'self' && line.kind === 'q');
                    return own.at(-1)?.name ?? null;
                }),
            { message: 'own Quick Chat kept the name read before the import' },
        )
        .toBe('Team Late Import');

    expect(
        (await page.evaluate(() => (window as any).__pmdTestApi.getProfile())).teamName,
    ).toBe('Team Late Import');
});
