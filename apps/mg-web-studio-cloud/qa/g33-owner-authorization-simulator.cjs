'use strict';

const { KeyObject, verify } = require('node:crypto');

const DOMAIN = 'mg-g33-owner-authorization-offline-v1';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const OPERATIONS = new Set(['grant', 'update', 'revoke']);
const ACTIONS = new Set(['billing', 'members', 'publish']);
const INTENT_FIELDS = [
  'requestId', 'beneficiary', 'organizationId', 'siteId',
  'operation', 'actions', 'expectedVersion'
];
const IDENTITY_FIELDS = ['actor', 'sessionId'];
const AUTHORIZATION_FIELDS = [
  'domain', 'issuer', 'audience', ...IDENTITY_FIELDS, ...INTENT_FIELDS,
  'eventId', 'mfaVerifiedAtSec', 'issuedAtSec', 'expiresAtSec'
];

function exactRecord(value, keys) {
  return value !== null && typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(Object.getOwnPropertyDescriptor(value, key) ?? {}, 'value'));
}

function isUuid(value) {
  return typeof value === 'string' && UUID.test(value);
}

function isSecond(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function normalizeIntent(intent) {
  if (!exactRecord(intent, INTENT_FIELDS) ||
      ![intent.requestId, intent.beneficiary, intent.organizationId, intent.siteId].every(isUuid) ||
      !OPERATIONS.has(intent.operation) ||
      !Number.isSafeInteger(intent.expectedVersion) || intent.expectedVersion < 0 ||
      !Array.isArray(intent.actions) || intent.actions.length > ACTIONS.size) return null;

  const actions = Array.from(intent.actions);
  if (!actions.every(action => ACTIONS.has(action)) ||
      new Set(actions).size !== actions.length ||
      (intent.operation === 'revoke') !== (actions.length === 0)) return null;

  return Object.freeze({ ...intent, actions: Object.freeze(actions.sort()) });
}

function isFresh(authorization, now) {
  const { mfaVerifiedAtSec, issuedAtSec, expiresAtSec } = authorization;
  return [now, mfaVerifiedAtSec, issuedAtSec, expiresAtSec].every(isSecond) &&
    mfaVerifiedAtSec <= issuedAtSec && issuedAtSec <= now && now < expiresAtSec &&
    now - mfaVerifiedAtSec <= 300 && expiresAtSec - issuedAtSec <= 30;
}

function matchesAuthorization(authorization, intent, identity, issuer, audience, now) {
  if (!exactRecord(authorization, AUTHORIZATION_FIELDS) ||
      authorization.domain !== DOMAIN || authorization.issuer !== issuer ||
      authorization.audience !== audience || !isUuid(authorization.eventId) ||
      !isFresh(authorization, now) ||
      !IDENTITY_FIELDS.every(key => authorization[key] === identity[key])) return false;

  const signedIntent = normalizeIntent(Object.fromEntries(
    INTENT_FIELDS.map(key => [key, authorization[key]])
  ));
  return signedIntent !== null && INTENT_FIELDS.every(key => key === 'actions' ||
    signedIntent[key] === intent[key]) &&
    signedIntent.actions.join(',') === intent.actions.join(',');
}

const DENIED = Object.freeze({ simulated: false, decision: 'NO_GO' });
const ACCEPTED = Object.freeze({ simulated: true, decision: 'NO_GO' });

function createMemoryReceiptRecorder() {
  const consumedEvents = new Set();
  const recordedRequests = new Set();
  return ({ eventId, requestId }) => {
    if (consumedEvents.has(eventId) || recordedRequests.has(requestId)) return false;
    consumedEvents.add(eventId);
    recordedRequests.add(requestId);
    return true;
  };
}

// Review fixture only. Dependencies model a trusted issuer, clock and current
// authority. The receipt is a standalone lab record with no business mutation.
function createG33OwnerAuthorizationSimulator({
  scope, publicKey, issuer, audience, nowSec, readFixtureAuthority,
  recordFixtureReceipt = createMemoryReceiptRecorder()
}) {
  if (scope !== 'G33_OFFLINE_ONLY' ||
      !(publicKey instanceof KeyObject) || publicKey.type !== 'public' ||
      publicKey.asymmetricKeyType !== 'ed25519' ||
      typeof issuer !== 'string' || !issuer ||
      typeof audience !== 'string' || !audience ||
      typeof nowSec !== 'function' || typeof readFixtureAuthority !== 'function' ||
      typeof recordFixtureReceipt !== 'function') {
    throw new TypeError('G33 requires offline fixtures and an Ed25519 public key');
  }

  let reviewing = false;

  function dryRun({ request, authenticatedIdentity, payload, signature } = {}) {
    if (reviewing) return DENIED;
    reviewing = true;
    try {
      const intent = normalizeIntent(request);
      if (!intent || !exactRecord(authenticatedIdentity, IDENTITY_FIELDS) ||
          !IDENTITY_FIELDS.every(key => isUuid(authenticatedIdentity[key])) ||
          !Buffer.isBuffer(payload) || payload.length > 4096 ||
          !Buffer.isBuffer(signature) || signature.length !== 64) return DENIED;

      const identity = Object.freeze({ ...authenticatedIdentity });
      const signedBytes = Buffer.from(payload);
      if (!verify(null, signedBytes, publicKey, signature)) return DENIED;
      const authorization = JSON.parse(signedBytes.toString('utf8'));
      if (!matchesAuthorization(authorization, intent, identity, issuer, audience, nowSec())) {
        return DENIED;
      }

      const authority = readFixtureAuthority(Object.freeze({ ...identity, ...intent }));
      if (!exactRecord(authority, [
        'sessionActive', 'delegationApproved', 'beneficiaryInScope', 'bindingVersion'
      ]) || authority.sessionActive !== true || authority.delegationApproved !== true ||
          authority.beneficiaryInScope !== true ||
          authority.bindingVersion !== intent.expectedVersion ||
          !isFresh(authorization, nowSec())) return DENIED;

      const receipt = Object.freeze({
        eventId: authorization.eventId, requestId: intent.requestId
      });
      return recordFixtureReceipt(receipt) === true ? ACCEPTED : DENIED;
    } catch {
      return DENIED;
    } finally {
      reviewing = false;
    }
  }

  return Object.freeze({ dryRun });
}

module.exports = { createG33OwnerAuthorizationSimulator, DOMAIN };
