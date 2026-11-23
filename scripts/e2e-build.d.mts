// Types for e2e-build.mjs, for the e2e project (`e2e/helpers/community-build.ts`).

export const E2E_DIST: string;
export const COMMUNITY_E2E_DIST: string;
export const COMMUNITY_BUILD_ARGS: readonly string[];
export const EXIT_GRACE_MS: number;
export const KILL_GRACE_MS: number;

export function readLine(line: string): 'output' | 'complete' | 'failed' | null;
export function builtIndex(dist?: string): string | null;
export function checkBuilt(options?: { dist?: string; now?: number }): number;
export function superviseBuild(options?: {
    command?: string;
    args?: readonly string[];
    env?: NodeJS.ProcessEnv;
    graceMs?: number;
    signal?: AbortSignal;
    log?: (message: string) => void;
}): Promise<{ code: number; killed: boolean; aborted: boolean; result: string | null; sawOutput: boolean }>;
