'use strict';

const assert = require('node:assert/strict');
const { generateKeyPairSync, randomUUID, sign } = require('node:crypto');
const { test } = require('node:test');
const {
  createG33OwnerAuthorizationSimulator, DOMAIN
} = require('../qa/g33-owner-authorization-simulator.cjs');

const keys = generateKeyPairSync('ed25519');
const otherKeys = generateKeyPairSync('ed25519');
const ISSUER = 'synthetic-mfa-authority';
const AUDIENCE = 'synthetic-owner-executor';
const NOW = 1_800_000_000;
const DENIED = { simulated: false, decision: 'NO_GO' };
const ACCEPTED = { simulated: true, decision: 'NO_GO' };

function fixture() {
  const request = {
    requestId: randomUUID(),
    beneficiary: randomUUID(),
    organizationId: randomUUID(),
    siteId: randomUUID(),
    operation: 'grant',
    actions: ['members', 'billing'],
    expectedVersion: 0
  };
  const authenticatedIdentity = { actor: randomUUID(), sessionId: randomUUID() };
  const authorization = {
    domain: DOMAIN,
    issuer: ISSUER,
    audience: AUDIENCE,
    ...authenticatedIdentity,
    ...request,
    eventId: randomUUID(),
    mfaVerifiedAtSec: NOW - 10,
    issuedAtSec: NOW - 5,
    expiresAtSec: NOW + 20
  };
  const authority = {
    sessionActive: true,
    delegationApproved: true,
    beneficiaryInScope: true,
    bindingVersion: 0
  };
  const config = {
    scope: 'G33_OFFLINE_ONLY',
    publicKey: keys.publicKey,
    issuer: ISSUER,
    audience: AUDIENCE,
    nowSec: () => NOW,
    readFixtureAuthority: () => authority
  };
  const simulator = createG33OwnerAuthorizationSimulator(config);
  function input(changes = {}, privateKey = keys.privateKey) {
    const payload = Buffer.from(JSON.stringify({ ...authorization, ...changes }));
    return { request, authenticatedIdentity, payload, signature: sign(null, payload, privateKey) };
  }
  return { simulator, request, authority, input, config, authorization };
}

test('accepts only an offline scope and a public verification key', () => {
  const { config } = fixture();
  assert.throws(() => createG33OwnerAuthorizationSimulator({ ...config, scope: 'hosted' }), TypeError);
  assert.throws(() => createG33OwnerAuthorizationSimulator({ ...config, publicKey: keys.privateKey }), TypeError);
});

test('accepts one matching offline authorization regardless of action ordering', () => {
  const { simulator, input } = fixture();
  const valid = input();
  const request = { ...valid.request, actions: ['billing', 'members'] };
  assert.deepEqual(simulator.dryRun({ ...valid, request }), ACCEPTED);
  assert.deepEqual(simulator.dryRun(valid), DENIED);
});

test('requires the configured issuer key and signature over the exact bytes', () => {
  const { simulator, input } = fixture();
  assert.deepEqual(simulator.dryRun(input({}, otherKeys.privateKey)), DENIED);
  const valid = input();
  const changed = Buffer.concat([valid.payload, Buffer.from(' ')]);
  assert.deepEqual(simulator.dryRun({ ...valid, payload: changed }), DENIED);
  assert.deepEqual(simulator.dryRun(valid), ACCEPTED);
});

const invalidProofs = [
  ['domain', { domain: 'another-purpose' }],
  ['issuer', { issuer: 'another-issuer' }],
  ['audience', { audience: 'another-executor' }],
  ['actor', { actor: randomUUID() }],
  ['session', { sessionId: randomUUID() }],
  ['beneficiary', { beneficiary: randomUUID() }],
  ['organization', { organizationId: randomUUID() }],
  ['site', { siteId: randomUUID() }],
  ['request ID', { requestId: randomUUID() }],
  ['operation', { operation: 'update' }],
  ['delegated actions', { actions: ['publish'] }],
  ['binding version', { expectedVersion: 1 }],
  ['expiry', { expiresAtSec: NOW }],
  ['maximum lifetime', { expiresAtSec: NOW + 26 }],
  ['MFA freshness', { mfaVerifiedAtSec: NOW - 301 }],
  ['MFA timestamp order', { mfaVerifiedAtSec: NOW }],
  ['future issuance', { issuedAtSec: NOW + 1 }]
];
for (const [field, change] of invalidProofs) {
  test(`denies authorization with invalid ${field}`, () => {
    const { simulator, input } = fixture();
    assert.deepEqual(simulator.dryRun(input(change)), DENIED);
    assert.deepEqual(simulator.dryRun(input()), ACCEPTED);
  });
}

test('requires current session, delegation, beneficiary membership and version', () => {
  const changes = [
    ['sessionActive', false], ['delegationApproved', false],
    ['beneficiaryInScope', false], ['bindingVersion', 1]
  ];
  for (const [key, value] of changes) {
    const { simulator, input, authority } = fixture();
    const initial = authority[key];
    authority[key] = value;
    assert.deepEqual(simulator.dryRun(input()), DENIED);
    authority[key] = initial;
    assert.deepEqual(simulator.dryRun(input()), ACCEPTED);
  }
});

test('checks update and revoke against the current binding version', () => {
  for (const [operation, actions] of [['update', ['publish']], ['revoke', []]]) {
    const { simulator, input, authority } = fixture();
    const change = { operation, actions, expectedVersion: 2 };
    const proof = input(change);
    const request = { ...proof.request, ...change };
    assert.deepEqual(simulator.dryRun({ ...proof, request }), DENIED);
    authority.bindingVersion = 2;
    assert.deepEqual(simulator.dryRun({ ...proof, request }), ACCEPTED);
  }
});

test('requires the authorization to remain fresh after reading current authority', () => {
  const { input, config, authority, authorization } = fixture();
  let now = NOW;
  const simulator = createG33OwnerAuthorizationSimulator({
    ...config,
    nowSec: () => now,
    readFixtureAuthority() {
      now = authorization.expiresAtSec;
      return authority;
    }
  });
  assert.deepEqual(simulator.dryRun(input()), DENIED);
});

test('rejects reuse of a request with a different event and vice versa', () => {
  const { simulator, input } = fixture();
  assert.deepEqual(simulator.dryRun(input()), ACCEPTED);
  assert.deepEqual(simulator.dryRun(input({ eventId: randomUUID() })), DENIED);
  const requestId = randomUUID();
  const retry = input({ requestId });
  const request = { ...retry.request, requestId };
  assert.deepEqual(simulator.dryRun({ ...retry, request }), DENIED);
  assert.deepEqual(simulator.dryRun({ ...input({ requestId, eventId: randomUUID() }), request }), ACCEPTED);
});

test('fails closed if the current-authority provider fails', () => {
  const { input, config } = fixture();
  const simulator = createG33OwnerAuthorizationSimulator({
    ...config,
    readFixtureAuthority() { throw new Error('fixture unavailable'); }
  });
  assert.deepEqual(simulator.dryRun(input()), DENIED);
});
