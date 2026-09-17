import { vi } from 'vitest';

// Angular shares bundled chunks between spec files (isolate: false). Install
// the existing Phaser test double before ANY shared chunk is evaluated: a
// per-file mock alone can let a preceding suite load real Phaser, whose
// module-level canvas probe cannot run under jsdom. Keep the same factory
// and emitter semantics as the combat specs; individual specs may extend it.
vi.mock('phaser', async () => (await import('./phaser.mock')).phaserModuleMock());
