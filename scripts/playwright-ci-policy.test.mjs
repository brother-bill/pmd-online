/**
 * Browser-free policy guard: parse source without importing either config,
 * which must continue to refuse execution inside an automated agent job.
 * Run with node --test scripts/playwright-ci-policy.test.mjs.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

function readSource(name) {
    const file = ts.createSourceFile(
        name,
        readFileSync(new URL(`../e2e/${name}`, import.meta.url), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS,
    );
    assert.equal(file.parseDiagnostics.length, 0, `${name} must parse`);
    return file;
}

function readConfig(name) {
    const file = readSource(name);
    const exported = file.statements.find(ts.isExportAssignment);
    assert.ok(exported && ts.isCallExpression(exported.expression));
    assert.equal(exported.expression.expression.getText(file), 'defineConfig');
    const config = exported.expression.arguments[0];
    assert.ok(ts.isObjectLiteralExpression(config));
    return { file, config };
}

function property(object, name) {
    assert.ok(ts.isObjectLiteralExpression(object));
    // Reject spreads and duplicate properties that could override the policy.
    assert.ok(object.properties.every(ts.isPropertyAssignment));
    const matches = object.properties.filter(p => p.name.getText().replace(/^['"]|['"]$/g, '') === name);
    assert.equal(matches.length, 1, `exactly one ${name} property`);
    return matches[0].initializer;
}

/** Top-level `export const NAME = <number expression>` of the budget core, evaluated in order. */
function budgetConstants() {
    const file = readSource('reporters/suite-budget-core.ts');
    const constants = new Map();
    for (const statement of file.statements.filter(ts.isVariableStatement)) {
        for (const declaration of statement.declarationList.declarations) {
            const name = declaration.name.getText(file);
            if (!/^[A-Z_]+$/.test(name) || !declaration.initializer) continue;
            if (ts.isStringLiteral(declaration.initializer)) continue;
            constants.set(name, value(declaration.initializer, undefined, constants));
        }
    }
    return constants;
}

function value(node, ci, constants = new Map()) {
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (ts.isStringLiteral(node)) return node.text;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (ts.isIdentifier(node) && node.text === 'CI') return ci;
    if (ts.isIdentifier(node) && constants.has(node.text)) return constants.get(node.text);
    if (ts.isConditionalExpression(node)) {
        return value(value(node.condition, ci, constants) ? node.whenTrue : node.whenFalse, ci, constants);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
        return value(node.left, ci, constants) * value(node.right, ci, constants);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.MinusToken) {
        return value(node.left, ci, constants) - value(node.right, ci, constants);
    }
    assert.fail(`Unsupported policy expression: ${node.getText()}`);
}

/** The reporter names a `reporter:` entry yields, in order; tuples only. */
function reporterNames(node, ci) {
    if (ts.isConditionalExpression(node)) {
        return reporterNames(value(node.condition, ci) ? node.whenTrue : node.whenFalse, ci);
    }
    assert.ok(ts.isArrayLiteralExpression(node), `reporter must be a literal list: ${node.getText()}`);
    return node.elements.map(entry => {
        assert.ok(ts.isArrayLiteralExpression(entry), `reporter entry must be a tuple: ${entry.getText()}`);
        assert.ok(ts.isStringLiteral(entry.elements[0]));
        return entry.elements[0].text;
    });
}

const BUDGET_REPORTER = './reporters/suite-budget.ts';

const main = readConfig('playwright.config.ts');
const party = readConfig('party-connectivity.config.ts');

for (const { file, config } of [main, party]) {
    test(`${file.fileName}: zero retries and independent CI flaky rejection`, () => {
        const ciDeclaration = file.statements
            .filter(ts.isVariableStatement)
            .flatMap(statement => [...statement.declarationList.declarations])
            .find(declaration => declaration.name.getText() === 'CI');
        assert.ok(ciDeclaration);
        const initializer = ciDeclaration.initializer;
        assert.ok(ts.isPrefixUnaryExpression(initializer));
        assert.equal(initializer.operator, ts.SyntaxKind.ExclamationToken);
        assert.ok(ts.isPrefixUnaryExpression(initializer.operand));
        assert.equal(initializer.operand.operator, ts.SyntaxKind.ExclamationToken);
        const env = initializer.operand.operand;
        assert.ok(ts.isElementAccessExpression(env));
        assert.equal(env.expression.getText(), 'process.env');
        assert.equal(value(env.argumentExpression), 'CI');
        for (const ci of [false, true]) {
            assert.equal(value(property(config, 'retries'), ci), 0);
            // Independent of retries, including a CLI --retries override.
            assert.equal(value(property(config, 'failOnFlakyTests'), ci), ci);
        }
    });

    test(`${file.fileName}: test and assertion budgets stay unchanged`, () => {
        assert.equal(value(property(config, 'timeout')), 90_000);
        assert.equal(value(property(property(config, 'expect'), 'timeout')), 10_000);
    });
}

test('main: retain attempt-zero diagnostics even if a diagnostic retry passes', () => {
    const use = property(main.config, 'use');
    const trace = property(use, 'trace');
    assert.equal(value(property(trace, 'mode')), 'retain-on-first-failure');
    assert.equal(value(property(trace, 'sources')), false);
    // The trace's network recorder fetches every response body through the
    // page's main thread, and on a starved CPU that held a dungeon floor
    // past its 90s wait (the config's comment has the numbers).
    assert.equal(value(property(trace, 'snapshots')), false);
    assert.equal(value(property(main.config, 'preserveOutput')), 'always');
    assert.equal(value(property(use, 'screenshot')), 'only-on-failure');
    assert.equal(value(property(use, 'video')), 'off');
});

test('main: the webServer only serves; the e2e build is a step of its own', () => {
    const webServer = property(main.config, 'webServer');
    assert.equal(value(property(webServer, 'command')), 'npm run e2e:serve');
    // A start, not a build: http-server listens in about a second.
    assert.equal(value(property(webServer, 'timeout')), 60_000);
    const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    // Fails fast without a build, then serves; never builds (#3563: a build that
    // never exited kept http-server from starting until the webServer timed out).
    // Served through e2e-serve.mjs, never a bare `http-server --proxy`: that one
    // proxied every POST to itself until ~8,000 connections later (run 41575993168).
    assert.equal(scripts['e2e:serve'], 'node scripts/e2e-serve.mjs');
    const serve = readFileSync(new URL('./e2e-serve.mjs', import.meta.url), 'utf8');
    // The same check for either build it serves (`--community` is the community spec's).
    assert.match(serve, /if \(checkBuilt\(\{ dist: root, build \}\) !== 0\) return 1;/);
    // The method gate is on every run; the enforced-CSP run (PMD_E2E_CSP)
    // puts its report endpoint, the one POST let through, in front of it, and
    // the asset path (lib/asset-proxy.mjs, GET and HEAD to the CDN) goes after it.
    assert.match(
        serve,
        /if \(csp\) before\.push\(enforceCsp\(csp, cspReports, log\)\);\n\s*before\.push\(refuseUnservedMethods\);\n\s*if \(assetUpstream\) before\.push\(proxyAssetPath\(/,
    );
    assert.doesNotMatch(scripts['e2e:serve'], /ng build|e2e:build/);
    assert.match(scripts['e2e:build'], /node scripts\/e2e-build\.mjs$/);
});

test('main: parallelism stays unchanged', () => {
    assert.equal(value(property(main.config, 'fullyParallel')), true);
    const workers = property(main.config, 'workers');
    assert.ok(ts.isConditionalExpression(workers));
    assert.equal(workers.condition.getText(), 'CI');
    assert.equal(workers.whenTrue.getText(), 'CI_WORKERS');
    assert.equal(value(workers.whenFalse), 4);
});

test('main: CI stops the whole run before the job limit; locally it is unbounded', () => {
    const budget = budgetConstants();
    // build-sites-site.yml's e2e job, then what the job spends outside Playwright.
    assert.equal(budget.get('JOB_LIMIT_MINUTES'), 60);
    assert.equal(budget.get('PRE_PLAYWRIGHT_MINUTES'), 10);
    assert.equal(budget.get('UPLOAD_MARGIN_MINUTES'), 5);
    assert.equal(budget.get('CI_GLOBAL_TIMEOUT_MINUTES'), 45);
    // Derived from the limit, not a second copy of it.
    const derived = readSource('reporters/suite-budget-core.ts').statements
        .filter(ts.isVariableStatement)
        .flatMap(statement => [...statement.declarationList.declarations])
        .find(declaration => declaration.name.getText() === 'CI_GLOBAL_TIMEOUT_MINUTES');
    assert.equal(derived.initializer.getText(), 'JOB_LIMIT_MINUTES - PRE_PLAYWRIGHT_MINUTES - UPLOAD_MARGIN_MINUTES');
    // Still well past the 20-minute budget the live warning watches.
    assert.ok(budget.get('CI_GLOBAL_TIMEOUT_MINUTES') > 2 * budget.get('DEFAULT_BUDGET_MINUTES'));

    const imported = main.file.statements
        .filter(ts.isImportDeclaration)
        .find(i => i.moduleSpecifier.text === './reporters/suite-budget-core');
    assert.ok(imported, 'the config takes the timeout from the budget core');
    assert.deepEqual(imported.importClause.namedBindings.elements.map(e => e.name.text), ['CI_GLOBAL_TIMEOUT_MINUTES']);

    const globalTimeout = property(main.config, 'globalTimeout');
    assert.equal(value(globalTimeout, true, budget), 45 * 60_000);
    assert.equal(value(globalTimeout, false, budget), 0);
    // Above the webServer's own start allowance, which it contains.
    assert.ok(value(globalTimeout, true, budget) > value(property(property(main.config, 'webServer'), 'timeout')));
});

test('party probe: keep its own artifacts, parallelism and server inheritance', () => {
    assert.equal(value(property(party.config, 'workers')), 2);
    assert.equal(value(property(party.config, 'fullyParallel')), false);
    assert.equal(property(party.config, 'webServer').getText(), 'base.webServer');
    const use = property(party.config, 'use');
    for (const name of ['trace', 'screenshot', 'video']) {
        assert.equal(value(property(use, name)), 'off');
    }
});

test('main: the suite budget reporter runs after html, under CI and locally', () => {
    const reporter = property(main.config, 'reporter');
    for (const ci of [false, true]) {
        const names = reporterNames(reporter, ci);
        assert.equal(names.filter(name => name === BUDGET_REPORTER).length, 1, `ci=${ci}: ${names}`);
        // html empties its folder in its own onEnd; the timings file goes in after.
        assert.ok(names.indexOf('html') >= 0, `ci=${ci}: ${names}`);
        assert.ok(names.indexOf(BUDGET_REPORTER) > names.indexOf('html'), `ci=${ci}: ${names}`);
    }
    // A killed CI shard still needs to say which test was running.
    assert.deepEqual(reporterNames(reporter, true), ['list', 'html', BUDGET_REPORTER]);
});
