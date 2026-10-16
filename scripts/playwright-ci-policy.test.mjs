/**
 * Browser-free policy guard: parse source without importing either config,
 * which must continue to refuse execution inside a fleet agent job.
 * Run with node --test scripts/playwright-ci-policy.test.mjs.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

function readConfig(name) {
    const file = ts.createSourceFile(
        name,
        readFileSync(new URL(`../e2e/${name}`, import.meta.url), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS,
    );
    assert.equal(file.parseDiagnostics.length, 0, `${name} must parse`);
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

function value(node, ci) {
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (ts.isStringLiteral(node)) return node.text;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (ts.isIdentifier(node) && node.text === 'CI') return ci;
    if (ts.isConditionalExpression(node)) {
        return value(value(node.condition, ci) ? node.whenTrue : node.whenFalse, ci);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
        return value(node.left, ci) * value(node.right, ci);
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
    assert.equal(value(property(main.config, 'preserveOutput')), 'always');
    assert.equal(value(property(use, 'screenshot')), 'only-on-failure');
    assert.equal(value(property(use, 'video')), 'off');
});

test('main: server budget and parallelism stay unchanged', () => {
    assert.equal(value(property(property(main.config, 'webServer'), 'timeout')), 300_000);
    assert.equal(value(property(main.config, 'fullyParallel')), true);
    const workers = property(main.config, 'workers');
    assert.ok(ts.isConditionalExpression(workers));
    assert.equal(workers.condition.getText(), 'CI');
    assert.equal(workers.whenTrue.getText(), 'CI_WORKERS');
    assert.equal(value(workers.whenFalse), 4);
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
