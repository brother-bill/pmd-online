import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as contracts from '@singularity/pmd-contracts';
import ts from 'typescript';

/**
 * TURN credentials minted by api-time's own code, not a copy of it: its
 * `TurnCredentialsService` is compiled from the api-time checkout beside this
 * app (`PMD_API_TIME_DIR` names another) and constructed over a plain object
 * standing in for its environment. If api-time and coturn ever disagree on the
 * username, the HMAC or the expiry, coturn answers 401 and the rows fail.
 *
 * Only what the service takes from Nest is stood in for (three names); an
 * import it does not have today fails here by name.
 */

export interface Mint {
    /** A signed-in player's set, as `GET /pmd/turn-credentials` answers it. */
    player(id: number): contracts.TurnCredentials;
    /** A signed-out player's, named by the address the request came from. */
    guest(address: string): contracts.TurnCredentials;
}

interface Service {
    mint(user: { id: number }): unknown;
    mintGuest(address: string): unknown;
}

const SERVICE = 'src/app-modules/pmd/turn/turn-credentials.service.ts';

const NEST: Record<string, unknown> = {
    '@nestjs/common': {
        Injectable: () => () => undefined,
        Logger: class {
            warn(message: string): void {
                throw new Error(`api-time refused the TURN configuration: ${message}`);
            }
        },
        ServiceUnavailableException: class extends Error {
            constructor(answer: unknown) {
                super(JSON.stringify(answer));
            }
        },
    },
    '@nestjs/config': {},
    '@singularity/pmd-contracts': contracts,
};

export function apiTimeMint(secret: string, urls: string[]): Mint {
    const apiTime = process.env['PMD_API_TIME_DIR'] ?? path.resolve(__dirname, '../../../../api-time');
    const file = path.join(apiTime, SERVICE);
    if (!existsSync(file)) throw new Error(`no ${file}: the coturn rows mint with api-time's own service (PMD_API_TIME_DIR names its checkout)`);
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
        fileName: file,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true },
    });
    const module = { exports: {} as { TurnCredentialsService: new (config: { get(name: string): string | undefined }) => Service } };
    const load = (name: string): unknown => {
        if (name.startsWith('node:')) return process.getBuiltinModule(name as 'node:crypto');
        if (name in NEST) return NEST[name];
        throw new Error(`${SERVICE} now imports ${name}; stand in for it in e2e/network/coturn/mint.ts`);
    };
    new Function('exports', 'module', 'require', outputText)(module.exports, module, load);
    const environment: Record<string, string> = { PMD_TURN_SECRET: secret, PMD_TURN_URLS: urls.join(',') };
    const service = new module.exports.TurnCredentialsService({ get: name => environment[name] });
    // Read as the game reads the answer.
    const read = (set: unknown) => contracts.TurnCredentialsSchema.parse(set);
    return {
        player: id => read(service.mint({ id })),
        guest: address => read(service.mintGuest(address)),
    };
}
