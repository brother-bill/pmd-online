/**
 * The environment the e2e suite's local Zosma relay (`world-relay.ts`) starts
 * with: the runner's own, minus every key the relay reads as configuration,
 * plus the suite's. Pure, so `src/testing/world-relay-env.spec.ts` holds it.
 *
 * The relay validates its configuration from `process.env` (pmd-world's
 * `env.schema.ts`), so a relay key exported in the runner's shell used to
 * reach the suite's relay unasked. Since pmd-world's lease (#1904, #1919),
 * `WORLD_LEASE=kubernetes` with a `WORLD_LEASE_IDENTITY` makes it a standby:
 * it listens and answers HTTP, but bounces every `hello` with `bye{restart}`
 * until it holds a Kubernetes Lease it can never reach from a test box. The
 * client sits in its restart window, and the spec fails with "never got into
 * the world" (2026-12-06), naming nothing about the relay. Every relay key is
 * therefore the suite's to set, and the ones it does not set take the relay's
 * own defaults.
 */

/**
 * The keys pmd-world reads as configuration (its `EnvSchema`): every
 * `WORLD_*` and `PMD_WORLD_*` key, the listen port and log level, and Sentry's
 * DSN, which a test relay must never report to.
 */
export function isRelayConfigKey(key: string): boolean {
    return (
        key.startsWith('WORLD_') ||
        key.startsWith('PMD_WORLD_') ||
        key === 'PORT' ||
        key === 'LOG_LEVEL' ||
        key === 'SENTRY_DSN'
    );
}

/** `inherited` without its relay keys, then `own` over it. */
export function relayEnv(
    inherited: Readonly<Record<string, string | undefined>>,
    own: Readonly<Record<string, string>>,
): Record<string, string> {
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(inherited)) {
        if (value !== undefined && !isRelayConfigKey(key)) env[key] = value;
    }
    return { ...env, ...own };
}
