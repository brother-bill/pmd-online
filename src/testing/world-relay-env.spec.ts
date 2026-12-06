import { describe, expect, it } from 'vitest';
import { isRelayConfigKey, relayEnv } from '../../e2e/helpers/world-relay-env';

/**
 * The e2e relay's environment (`e2e/helpers/world-relay-env.ts`). On
 * 2026-12-06 a `WORLD_LEASE=kubernetes` in the runner's environment made the
 * suite's relay a standby that seated nobody, and zosma-party failed with
 * "never got into the world".
 */
describe('relayEnv', () => {
    it('drops every relay key the runner exported, the lease first', () => {
        const env = relayEnv(
            {
                WORLD_LEASE: 'kubernetes',
                WORLD_LEASE_IDENTITY: 'pmd-world-0',
                WORLD_LEASE_NAME: 'pmd-world',
                WORLD_OPEN: 'false',
                WORLD_ALLOWED_ORIGINS: 'https://pmd-online.com',
                WORLD_RESTART_NOTICE_MS: '30000',
                PMD_WORLD_TICKET_SECRET: 'the-runner-secret-the-runner-secret',
                SENTRY_DSN: 'https://key@example.invalid/1',
                PORT: '8080',
                LOG_LEVEL: 'debug',
            },
            {},
        );
        expect(env).toEqual({});
    });

    it('keeps the rest of the environment, and sets its own keys over it', () => {
        const env = relayEnv(
            { PATH: '/usr/bin', HOME: '/home/node', WORLD_LEASE: 'kubernetes', UNSET: undefined },
            { WORLD_LEASE: 'off', PORT: '0' },
        );
        expect(env).toEqual({ PATH: '/usr/bin', HOME: '/home/node', WORLD_LEASE: 'off', PORT: '0' });
    });

    it('reads only the relay namespaces as relay keys', () => {
        expect(isRelayConfigKey('WORLD_HANDOFF_NOTICE_MS')).toBe(true);
        expect(isRelayConfigKey('PMD_WORLD_TICKET_SECRET')).toBe(true);
        expect(isRelayConfigKey('PMD_E2E_WORKERS')).toBe(false);
        expect(isRelayConfigKey('NODE_OPTIONS')).toBe(false);
        expect(isRelayConfigKey('PMD_WORLD')).toBe(false);
    });
});
