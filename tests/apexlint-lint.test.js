/**
 * Apexlint rule-engine tests — run with `node --test` (no network, no Workers
 * runtime). Covers all 16 rules (positive + clean cases) and asserts the three
 * shipped samples reproduce their expected findings exactly. This suite tests
 * the server engine (functions/apexlint/lint.js); agreement with its browser
 * twin (src/components/rules.ts) is enforced separately by
 * tests/engine-parity.test.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';

import * as engine from '../functions/apexlint/lint.js';
import {
  runRulePack,
  lint,
  runAP001, runAP002, runAP003, runAP004, runAP005, runAP006, runAP007, runAP008,
  runFL001, runFL002, runFL003, runFL004,
  runN8001, runN8002, runN8003, runN8004,
} from '../functions/apexlint/lint.js';
import { CORPUS } from './corpus.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const samples = JSON.parse(readFileSync(join(here, '../public/data/samples.json'), 'utf8'));

const ruleIds = (findings) => findings.map((f) => f.ruleId);

// ─── Apex rules: positive fires once, clean is silent ───────────────────────

const CLEAN_APEX = `public class AccountService {
    public void handle(List<Account> accts) {
        for (Account a : accts) {
            a.Name = a.Name;
        }
    }
}`;

test('AP-001 fires on SOQL inside a loop, silent on clean', () => {
  const bad = `for (Opportunity o : Trigger.new) {\n  List<Task> t = [SELECT Id FROM Task WHERE WhatId = :o.Id];\n}`;
  assert.ok(runAP001(bad).some((f) => f.ruleId === 'AP-001'));
  assert.equal(runAP001(CLEAN_APEX).length, 0);
});

test('AP-002 fires on DML inside a loop, silent on clean', () => {
  const bad = `for (Account a : accts) {\n  update a;\n}`;
  assert.ok(runAP002(bad).some((f) => f.ruleId === 'AP-002'));
  assert.equal(runAP002(CLEAN_APEX).length, 0);
});

test('AP-003 fires on a single-SObject handler param, silent on List handler', () => {
  const bad = `public void enrich(Opportunity opp) { }`;
  assert.ok(runAP003(bad).some((f) => f.ruleId === 'AP-003'));
  assert.equal(runAP003(`public void enrich(List<Opportunity> opps) { }`).length, 0);
});

test('AP-004 fires on a hardcoded Salesforce ID, silent without one', () => {
  const bad = `o.OwnerId = '0051g00000XyZaBAAV';`;
  assert.ok(runAP004(bad).some((f) => f.ruleId === 'AP-004'));
  assert.equal(runAP004(`o.OwnerId = someVar;`).length, 0);
});

test('AP-005 fires on unguarded relationship deref, silent when guarded', () => {
  const bad = `String x = opp.Account.Industry;`;
  assert.ok(runAP005(bad).some((f) => f.ruleId === 'AP-005'));
  const guarded = `if (opp.AccountId != null) {\n  String x = opp.Account.Industry;\n}`;
  assert.equal(runAP005(guarded).length, 0);
});

test('AP-006 fires on empty/comment-only catch bodies, silent on real handling', () => {
  // Comment-only multi-line body → fires.
  const todoBody = `try {\n  insert a;\n} catch (DmlException e) {\n  // TODO\n}`;
  assert.ok(runAP006(todoBody).some((f) => f.ruleId === 'AP-006'));

  // Truly-empty one-liner → fires.
  const emptyOneLiner = `try { insert a; } catch (DmlException e) {}`;
  assert.ok(runAP006(emptyOneLiner).some((f) => f.ruleId === 'AP-006'));

  // One-liner with a real statement → silent (was a false positive before).
  const debugOneLiner = `try { insert a; } catch (DmlException e) { System.debug(e); }`;
  assert.equal(runAP006(debugOneLiner).length, 0);

  // K&R-style catch with a real body → silent (was a false positive before).
  const rethrow = `try {\n  insert a;\n} catch (DmlException e) {\n  throw new AuraHandledException(e.getMessage());\n}`;
  assert.equal(runAP006(rethrow).length, 0);

  // No catch at all → silent.
  assert.equal(runAP006(CLEAN_APEX).length, 0);
});

test('AP-007 fires on a *Test class with no @isTest, silent when annotated', () => {
  const bad = `public class AccountServiceTest {\n}`;
  assert.ok(runAP007(bad).some((f) => f.ruleId === 'AP-007'));
  const ok = `@isTest\npublic class AccountServiceTest {\n}`;
  assert.equal(runAP007(ok).length, 0);
});

test('AP-008 fires on a test method with no assert, silent when it asserts', () => {
  const bad = `@isTest\nstatic void testThing() {\n  Account a = new Account();\n}`;
  assert.ok(runAP008(bad).some((f) => f.ruleId === 'AP-008'));
  const ok = `@isTest\nstatic void testThing() {\n  System.assertEquals(1, 1);\n}`;
  assert.equal(runAP008(ok).length, 0);
});

// ─── Flow rules ─────────────────────────────────────────────────────────────

test('FL-001 fires on DML node with no faultConnector, silent when present', () => {
  const bad = JSON.stringify({ Flow: { recordUpdates: [{ name: 'U1' }] } });
  assert.ok(runFL001(bad).some((f) => f.ruleId === 'FL-001'));
  const ok = JSON.stringify({ Flow: { recordUpdates: [{ name: 'U1', faultConnector: { targetReference: 'Err' } }] } });
  assert.equal(runFL001(ok).length, 0);
});

test('FL-002 fires on a hardcoded ID in an assignment, silent on a reference', () => {
  const bad = JSON.stringify({
    Flow: { assignments: [{ name: 'A1', assignmentItems: [{ assignToReference: '$Record.OwnerId', value: { stringValue: '00G1g000004ZxYZEA0' } }] }] },
  });
  assert.ok(runFL002(bad).some((f) => f.ruleId === 'FL-002'));
  const ok = JSON.stringify({
    Flow: { assignments: [{ name: 'A1', assignmentItems: [{ assignToReference: '$Record.OwnerId', value: { stringValue: '{!DefaultQueue}' } }] }] },
  });
  assert.equal(runFL002(ok).length, 0);
});

test('FL-003 fires when a fault path lands on a non-descriptive node, silent on a real screen', () => {
  const bad = JSON.stringify({
    Flow: {
      recordUpdates: [{ name: 'U1', faultConnector: { targetReference: 'Empty' } }],
      screens: [{ name: 'Empty' }],
    },
  });
  assert.ok(runFL003(bad).some((f) => f.ruleId === 'FL-003'));
  const ok = JSON.stringify({
    Flow: {
      recordUpdates: [{ name: 'U1', faultConnector: { targetReference: 'ErrScreen' } }],
      screens: [{ name: 'ErrScreen', fields: [{ name: 'msg' }] }],
    },
  });
  assert.equal(runFL003(ok).length, 0);
});

test('FL-004 fires on an orphan node, silent on a connected flow', () => {
  const bad = JSON.stringify({
    Flow: {
      start: { connector: { targetReference: 'A1' } },
      assignments: [{ name: 'A1', connector: { targetReference: 'End' } }],
      screens: [{ name: 'Orphan' }],
    },
  });
  assert.ok(runFL004(bad).some((f) => f.ruleId === 'FL-004'));
  const ok = JSON.stringify({
    Flow: {
      start: { connector: { targetReference: 'A1' } },
      assignments: [{ name: 'A1', connector: { targetReference: 'S1' } }],
      screens: [{ name: 'S1' }],
    },
  });
  assert.equal(runFL004(ok).length, 0);
});

// ─── n8n rules ──────────────────────────────────────────────────────────────

test('N8-001 fires when errorWorkflow is empty, silent when set', () => {
  const bad = JSON.stringify({ settings: {}, nodes: [] });
  assert.ok(runN8001(bad).some((f) => f.ruleId === 'N8-001'));
  const ok = JSON.stringify({ settings: { errorWorkflow: '42' }, nodes: [] });
  assert.equal(runN8001(ok).length, 0);
});

test('N8-002 fires on httpRequest with retryOnFail false, silent when true', () => {
  const bad = JSON.stringify({ nodes: [{ name: 'H', type: 'n8n-nodes-base.httpRequest', parameters: { method: 'GET' }, retryOnFail: false }] });
  assert.ok(runN8002(bad).some((f) => f.ruleId === 'N8-002'));
  const ok = JSON.stringify({ nodes: [{ name: 'H', type: 'n8n-nodes-base.httpRequest', parameters: { method: 'GET' }, retryOnFail: true }] });
  assert.equal(runN8002(ok).length, 0);
});

test('N8-003 fires on an unauthenticated webhook, silent when authenticated', () => {
  const bad = JSON.stringify({ nodes: [{ name: 'W', type: 'n8n-nodes-base.webhook', parameters: { authentication: 'none' } }] });
  assert.ok(runN8003(bad).some((f) => f.ruleId === 'N8-003'));
  const ok = JSON.stringify({ nodes: [{ name: 'W', type: 'n8n-nodes-base.webhook', parameters: { authentication: 'headerAuth' } }] });
  assert.equal(runN8003(ok).length, 0);
});

test('N8-004 fires on a destructive node with no continueOnFail, silent when set', () => {
  const bad = JSON.stringify({ nodes: [{ name: 'E', type: 'n8n-nodes-base.emailSend', parameters: {} }] });
  assert.ok(runN8004(bad).some((f) => f.ruleId === 'N8-004'));
  const ok = JSON.stringify({ nodes: [{ name: 'E', type: 'n8n-nodes-base.emailSend', parameters: {}, continueOnFail: true }] });
  assert.equal(runN8004(ok).length, 0);
});

// ─── Coverage gate: every rule the engine exports fires on the corpus ───────

test('every exported rule fires at least once across the fixture corpus', () => {
  // Derive the rule list from the engine itself — exported runXXNNN functions —
  // instead of a hardcoded array, so a new or renamed rule cannot dodge coverage.
  const engineRuleIds = Object.keys(engine)
    .map((name) => name.match(/^run(AP|FL|N8)(\d{3})$/))
    .filter(Boolean)
    .map((m) => `${m[1]}-${m[2]}`)
    .sort();
  assert.equal(engineRuleIds.length, 16, 'engine should export 16 rule functions');

  const fired = new Set();
  for (const { tab, source } of CORPUS) {
    for (const f of runRulePack(tab, source)) fired.add(f.ruleId);
  }
  for (const id of engineRuleIds) {
    assert.ok(fired.has(id), `${id} never fired across the positive fixtures in tests/corpus.mjs`);
  }
});

// ─── Sample fixtures reproduce expected findings exactly ────────────────────

for (const tab of ['apex', 'flow', 'n8n']) {
  test(`sample fixture: ${tab} reproduces expected findings exactly`, () => {
    const s = samples[tab];
    const got = runRulePack(tab, s.source);
    assert.deepEqual(got, s.findings);
  });
}

test('200-line sample lint passes stay below 50ms at p95', (context) => {
  const iterations = 500;
  const warmups = 100;
  const measurements = [];

  for (const tab of ['apex', 'flow', 'n8n']) {
    const sample = samples[tab].source;
    const padding = Math.max(0, 200 - sample.split('\n').length);
    const source = `${sample}${'\n'.repeat(padding)}`;

    for (let index = 0; index < warmups; index++) runRulePack(tab, source);

    const timings = [];
    for (let index = 0; index < iterations; index++) {
      const startedAt = performance.now();
      runRulePack(tab, source);
      timings.push(performance.now() - startedAt);
    }

    timings.sort((left, right) => left - right);
    const p95 = timings[Math.ceil(iterations * 0.95) - 1];
    assert.ok(p95 < 50, `${tab} p95 was ${p95.toFixed(3)}ms`);
    measurements.push(`${tab}=${p95.toFixed(3)}ms`);
  }

  context.diagnostic(`p95 (${iterations} passes after ${warmups} warmups): ${measurements.join(', ')}`);
});

// ─── lint() entry: shape + validation ───────────────────────────────────────

test('lint() returns { tab, findings, counts } and counts by ruleId', () => {
  const out = lint('n8n', samples.n8n.source);
  assert.equal(out.tab, 'n8n');
  assert.ok(Array.isArray(out.findings));
  assert.equal(out.counts['N8-004'], 2); // two destructive nodes in the sample
  const total = Object.values(out.counts).reduce((a, b) => a + b, 0);
  assert.equal(total, out.findings.length);
});

test('lint() rejects an unknown tab and empty source', () => {
  assert.throws(() => lint('python', 'x'), /tab must be one of/);
  assert.throws(() => lint('apex', '   '), /Paste some source/);
});

test('runRulePack returns the right rule families per tab', () => {
  assert.ok(ruleIds(runRulePack('apex', samples.apex.source)).every((r) => r.startsWith('AP-')));
  assert.ok(ruleIds(runRulePack('flow', samples.flow.source)).every((r) => r.startsWith('FL-')));
  assert.ok(ruleIds(runRulePack('n8n', samples.n8n.source)).every((r) => r.startsWith('N8-')));
});
