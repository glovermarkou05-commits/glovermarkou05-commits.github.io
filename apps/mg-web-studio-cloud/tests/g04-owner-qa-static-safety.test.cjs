'use strict';
// G04 protects the inherited synthetic G03 boundary. It certifies NO real Auth or release.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const root = resolve(__dirname, '../../..');
const read = path => readFileSync(resolve(root, path), 'utf8');
const handler = read('apps/mg-web-studio-cloud/qa/g03-owner-loopback-handler.cjs');
const script = read('apps/mg-web-studio-cloud/qa/g03-connected-owner-panel/panel.js');
const html = read('apps/mg-web-studio-cloud/qa/g03-connected-owner-panel/index.html');
const suite = read('apps/mg-web-studio-cloud/tests/g03-owner-loopback-http-pg17-qa.test.cjs');
const workflow = read('.github/workflows/mg-g03-owner-loopback-http-qa.yml');
const report = read('apps/mg-web-studio-cloud/docs/G03-OWNER-LOOPBACK-HTTP-PG17-QA-20261206.md');
const branch = 'qa/mg-g04-owner-auth-preflight-20261206';
if (process.env.GITHUB_ACTIONS === 'true' &&
  (process.env.GITHUB_REF !== 'refs/heads/' + branch ||
   process.env.GITHUB_REPOSITORY !== 'glovermarkou05-commits/glovermarkou05-commits.github.io'))
  throw new Error('G04_BRANCH_SCOPE_DENIED');

test('01 G03 remains documented as disposable mock QA only', () => {
  assert.match(report, /LOOPBACK_HTTP_PG17_MOCK_MFA_QA_PASS/);
  assert.match(report, /No se usó Supabase real/);
  assert.match(report, /18\/18 PASS/);
});
test('02 handler has no public listener or claimed real login', () => {
  assert.doesNotMatch(handler, /\.listen\s*\(/);
  assert.match(handler, /createG03OwnerLoopbackHandler/);
  assert.match(handler, /does not implement Supabase login or real MFA/);
});
test('03 server checks loopback client and hostname', () => {
  assert.match(handler, /address!==['"]127\.0\.0\.1['"]/);
  assert.match(handler, /host!==\(['"]127\.0\.0\.1:['"]\+local\)/);
  assert.match(suite, /server\.address\(\)\.address,'127\.0\.0\.1'/);
});
test('04 cross-origin and cross-site requests are blocked', () => {
  assert.match(handler, /CROSS_ORIGIN_DENIED/);
  assert.match(handler, /CROSS_SITE_DENIED/);
  assert.match(suite, /invalid host, other origin and cross-site requests blocked/);
});
test('05 bootstrap remains explicitly synthetic and secret gated', () => {
  assert.match(handler, /\/qa\/demo-bootstrap/);
  assert.match(handler, /bootstrapSecret/);
  assert.match(handler, /realSupabaseAuth:false,realMfa:false/);
  assert.match(suite, /bootstrap requires an out-of-band test secret/);
});
test('06 fake QA cookie may not be misrepresented as real login', () => {
  assert.match(handler, /HttpOnly; SameSite=Strict; Path=\/qa; Max-Age=600/);
  assert.match(report, /sesión fake/);
  assert.match(report, /nunca deben desplegarse/);
});
test('07 CSRF, content type and body-size limits are present', () => {
  assert.match(handler, /CSRF_DENIED/);
  assert.match(handler, /CONTENT_TYPE_REQUIRED/);
  assert.match(handler, /MAX_BYTES=1024/);
  assert.match(suite, /POST requires matching csrf header/);
});
test('08 response has no-cache, CSP, no-frame and nosniff headers', () => {
  for (const control of ["'X-Frame-Options':'DENY'", "'Cache-Control':'no-store",
   "default-src 'none'", "connect-src 'self'", "'X-Content-Type-Options':'nosniff'"])
    assert.ok(handler.includes(control), 'Missing response control: ' + control);
});
test('09 browser stays DEMO QA without HTML injection or service role secrets', () => {
  assert.match(html, /DEMO QA/);
  assert.match(script, /G03_QA_CONNECTED_UI_ONLY/);
  assert.match(script, /\.textContent=/);
  assert.doesNotMatch(script, /\.innerHTML\s*=/);
  assert.doesNotMatch(script, /service_role|SUPABASE_SERVICE_ROLE_KEY|sb_secret_/i);
});
test('10 PG17 is disposable and its test driver uses a limited role', () => {
  assert.match(workflow, /postgres:17\.11/);
  assert.match(workflow, /POSTGRES_DB: qa_ledger/);
  assert.match(suite, /mg_g03_qa_panel_owner/);
  assert.match(workflow, /persist-credentials: false/);
});
test('11 G03 workflow only runs for its own QA branch, never main', () => {
  assert.match(workflow, /qa\/mg-g03-owner-loopback-http-20261206/);
  assert.match(workflow, /github\.ref == 'refs\/heads\/qa\/mg-g03-owner-loopback-http-20261206'/);
  assert.doesNotMatch(workflow, /\bdeploy\b|\bpublish\b|workflow_dispatch/);
});
test('12 MFA, revocation and version conflict checks use explicit mocks', () => {
  assert.match(suite, /mockMode='revoked'/);
  assert.match(suite, /\['aal1','no-factor','invalid'\]/);
  assert.match(suite, /6 simultaneous posts/);
  assert.match(report, /revocación atómica/);
});
test('13 real authentication and independent security review remain pending', () => {
  assert.match(report, /autorización específica/);
  assert.match(report, /revisión independiente/);
  assert.match(report, /OBS-04 PENDING/);
  assert.match(report, /0\/32/);
  assert.match(report, /NO_GO/);
});
