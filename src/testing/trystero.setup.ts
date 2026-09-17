import { vi } from 'vitest';

// Like Phaser, the transport must be mocked BEFORE any shared service chunk
// loads. With Angular's isolate:false, FloorSync can load PartySession before
// the emote suite installs its per-file mock; that leaves the service calling
// real joinRoom while the spec configures a different mock. Keep one transport
// double per worker, which transport specs configure with their own room bus.
vi.mock('trystero', async () => (await import('./trystero.mock')).trysteroModuleMock);
