// Types for e2e-serve.mjs, for the e2e project (`e2e/helpers/community-build.ts`).

import type { Server } from 'node:http';

export const E2E_PORT: number;
export const SERVED_METHODS: readonly string[];

/** http-server's server: `listen` and `close` are all the e2e project uses. */
export interface E2eServer {
    listen(port: number, host: string, callback?: () => void): void;
    close(callback?: () => void): void;
    server?: Server;
}

export function createE2eServer(options?: { root?: string; port?: number }): E2eServer;
