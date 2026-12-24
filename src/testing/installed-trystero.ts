import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * A module of the `@trystero-p2p/core` this app actually runs, by its path
 * under `dist/` (`'peer.mjs'`, `'action-wire.mjs'`), for a spec that drives
 * Trystero's own code rather than a fake of it. Those modules are not
 * Trystero's public API, so a spec states the slice of one it uses. The core
 * is resolved the way Node does from `trystero`, which re-exports
 * `@trystero-p2p/nostr`, which imports the core.
 */
export async function importInstalledTrysteroCore<T>(distPath: string): Promise<T> {
    const root = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const trystero = realpathSync(join(root, 'node_modules/trystero'));
    const nostr = realpathSync(join(dirname(trystero), '@trystero-p2p/nostr'));
    const core = realpathSync(join(dirname(nostr), 'core'));
    return (await import(/* @vite-ignore */ pathToFileURL(join(core, 'dist', distPath)).href)) as T;
}

/**
 * A module of the `@trystero-p2p/nostr` this app actually runs, by its path
 * under `dist/` (`'index.mjs'`, its public one, by default), past the
 * worker's `vi.mock('trystero')`: what a spec of the pnpm patch
 * (`patches/@trystero-p2p__nostr@0.27.0.patch`) drives. `'protocol.mjs'` is
 * where the patched clock is read; both paths share one module instance.
 */
export async function importInstalledTrysteroNostr<T>(distPath = 'index.mjs'): Promise<T> {
    const root = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';
    const trystero = realpathSync(join(root, 'node_modules/trystero'));
    const nostr = realpathSync(join(dirname(trystero), '@trystero-p2p/nostr'));
    return (await import(/* @vite-ignore */ pathToFileURL(join(nostr, 'dist', distPath)).href)) as T;
}
