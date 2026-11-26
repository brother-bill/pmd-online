// Types for fleet-e2e-guard.mjs, which is plain ESM so every Playwright config
// imports it without a dependency and `node --test` runs its spec without a build.
// Copied byte for byte into the submodules that carry the guard
// (scripts/config-copies/check-copies.mjs).

export const FLEET_AGENT_JOB_ENV: 'FLEET_AGENT_JOB';
export const FLEET_E2E_STATE_ENV: 'FLEET_E2E_STATE_DIR';
export const FLEET_E2E_SUPERVISED_ENV: 'FLEET_E2E_SUPERVISED';
export const FLEET_E2E_MAX_SPECS: number;
export const FLEET_E2E_BUDGET_MS: number;
export const FLEET_E2E_ALLOWED: string;
export const FLEET_E2E_REFUSAL: string;
export const FLEET_E2E_UNSUPPORTED: string;
export const FLEET_E2E_RUNNER_FILE: string;

export type FleetE2ePlan =
    | { action: 'allow' }
    | { action: 'refuse'; message: string }
    | { action: 'supervise'; cliArgs: string[]; specs: string[]; supervisor: string };

export function planFleetE2e(input: {
    argv: readonly string[];
    env: Record<string, string | undefined>;
    cwd: string;
}): FleetE2ePlan;

export function parsePlaywrightTestArgs(args: readonly string[]): {
    options: Map<string, string | true>;
    positionals: string[];
    rest: string[];
};

export function playwrightTestArgsStart(argv: readonly string[]): number;
export function findSupervisor(starts: readonly string[]): string | null;

export function refuseE2eInFleetAgentJob(
    env?: Record<string, string | undefined>,
    argv?: readonly string[],
    options?: { cwd?: string; run?: (request: unknown) => void; now?: () => number },
): void;
