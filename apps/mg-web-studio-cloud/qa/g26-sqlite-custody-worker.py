#!/usr/bin/env python3
"""G26 disposable SQLite fixture: no network, no real auth or Supabase access.

Two SQLite files use ATTACH + rollback journals + synchronous FULL so that
local witness and ledger updates commit atomically on one local filesystem.
They share an OS and administrator: NOT external custody, WORM, or anti-rollback.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys

ZERO = '0' * 64
GENESIS = {"revision": 0, "lastDeliverySeq": 0, "lastChangeId": 0,
           "checkpointDigest": ZERO, "records": []}
ID = re.compile(r'^[a-z0-9-]{5,64}$')


def failure(code):
    print(json.dumps({"ok": False, "code": code}, separators=(',', ':')))
    sys.exit(0)


def checksum(state):
    canonical = json.dumps(state, separators=(',', ':'), sort_keys=True)
    return canonical, hashlib.sha256(canonical.encode('utf8')).hexdigest()


def validate_root(suite):
    if os.environ.get('CI') != 'true' or os.environ.get('G26_DISPOSABLE_ONLY') != '1':
        failure('G26_CI_ONLY')
    if not isinstance(suite, str) or not ID.fullmatch(suite):
        failure('G26_INVALID_LAB_ID')
    temp = os.environ.get('RUNNER_TEMP')
    if not temp:
        failure('G26_RUNNER_TEMP_REQUIRED')
    base = Path(temp).resolve(strict=True)
    lab = base / ('mg-g26-custody-' + suite)
    if lab.is_symlink():
        failure('G26_UNSAFE_PATH')
    lab.mkdir(mode=0o700, exist_ok=True)
    if lab.resolve() != lab or lab.parent.resolve() != base:
        failure('G26_UNSAFE_PATH')
    for child in ('ledger.sqlite3', 'witness.sqlite3'):
        if (lab / child).is_symlink():
            failure('G26_UNSAFE_PATH')
    sentinel = base / ('mg-g26-initialized-' + suite)
    if sentinel.is_symlink():
        failure('G26_UNSAFE_PATH')
    return lab, sentinel


def setup(lab, sentinel):
    main, witness = lab / 'ledger.sqlite3', lab / 'witness.sqlite3'
    pair_exists = (main.exists(), witness.exists())
    if pair_exists == (False, False) and sentinel.exists():
        failure('G26_CUSTODY_FILES_MISSING_AFTER_BOOTSTRAP')
    if pair_exists[0] != pair_exists[1]:
        failure('G26_PARTIAL_CUSTODY_STORE')
    fresh = pair_exists == (False, False)
    if not fresh and not sentinel.exists():
        failure('G26_MISSING_BOOTSTRAP_SENTINEL')
    if fresh:
        cx = sqlite3.connect(str(main), timeout=10, isolation_level=None)
    else:
        cx = sqlite3.connect('file:' + main.as_posix() + '?mode=rw',
                             uri=True, timeout=10, isolation_level=None)
    try:
        cx.execute('ATTACH DATABASE ? AS witness', (str(witness),))
        cx.execute('PRAGMA busy_timeout=10000')
        if cx.execute('PRAGMA main.journal_mode=DELETE').fetchone()[0].lower() != 'delete':
            failure('G26_JOURNAL_UNSUPPORTED')
        if cx.execute('PRAGMA witness.journal_mode=DELETE').fetchone()[0].lower() != 'delete':
            failure('G26_JOURNAL_UNSUPPORTED')
        cx.execute('PRAGMA main.synchronous=FULL')
        cx.execute('PRAGMA witness.synchronous=FULL')
        cx.execute('BEGIN IMMEDIATE')
        if fresh:
            cx.execute('CREATE TABLE main.custody_state('
                       'id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL,'
                       'payload TEXT NOT NULL, payload_sha TEXT NOT NULL)')
            cx.execute('CREATE TABLE witness.last_anchor('
                       'id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,'
                       'payload_sha TEXT NOT NULL,checkpoint_digest TEXT NOT NULL)')
            data, sha = checksum(GENESIS)
            cx.execute('INSERT INTO main.custody_state VALUES (1,?,?,?)', (0, data, sha))
            cx.execute('INSERT INTO witness.last_anchor VALUES (1,?,?,?)', (0, sha, ZERO))
        cx.execute('COMMIT')
        if fresh:
            for p in (main, witness):
                os.chmod(p, 0o600)
            # Sentinel is an independent test path, not a separately governed anchor.
            fd = os.open(str(sentinel), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            try:
                os.write(fd, b'G26 disposable initialized\n')
                os.fsync(fd)
            finally:
                os.close(fd)
            try:
                directory_fd = os.open(str(sentinel.parent), os.O_RDONLY)
                try:
                    os.fsync(directory_fd)
                finally:
                    os.close(directory_fd)
            except OSError:
                pass  # filesystem-specific directory fsync; lab not durable/offsite
        return cx
    except BaseException:
        cx.close()
        raise


def current(cx):
    row = cx.execute('SELECT revision,payload,payload_sha FROM main.custody_state WHERE id=1').fetchone()
    anchor = cx.execute('SELECT revision,payload_sha,checkpoint_digest '
                        'FROM witness.last_anchor WHERE id=1').fetchone()
    if row is None or anchor is None:
        raise ValueError('G26_MISSING_CUSTODY_ROW')
    revision, encoded, observed_sha = row
    expected_revision, anchor_sha, anchored_digest = anchor
    if revision != expected_revision or observed_sha != anchor_sha:
        raise ValueError('G26_ANCHOR_OR_REVISION_MISMATCH')
    try:
        state = json.loads(encoded)
    except (ValueError, TypeError):
        raise ValueError('G26_INVALID_PERSISTED_PAYLOAD')
    value, recalculated = checksum(state)
    if observed_sha != recalculated or not isinstance(state, dict):
        raise ValueError('G26_PAYLOAD_HASH_MISMATCH')
    if state.get('revision') != revision or state.get('checkpointDigest') != anchored_digest:
        raise ValueError('G26_ANCHOR_DIGEST_MISMATCH')
    return state


def valid_next(state, previous):
    # G25 validates stronger record invariants in Node; this guard protects
    # the disposable SQL transaction from malformed direct callers.
    if not isinstance(state, dict) or sorted(state) != sorted(GENESIS):
        return False
    if type(state.get('revision')) is not int or state['revision'] != previous['revision'] + 1:
        return False
    if type(state.get('lastDeliverySeq')) is not int or state['lastDeliverySeq'] != state['revision']:
        return False
    if type(state.get('lastChangeId')) is not int or state['lastChangeId'] <= previous['lastChangeId']:
        return False
    if not isinstance(state.get('records'), list) or len(state['records']) != state['revision']:
        return False
    if len(state['records']) > 500 or not isinstance(state.get('checkpointDigest'), str) or not re.fullmatch('[0-9a-f]{64}', state['checkpointDigest']):
        return False
    if state['records'][:-1] != previous['records']:
        return False
    return state['records'][-1].get('checkpointDigest') == state['checkpointDigest']


def run(req):
    if not isinstance(req, dict) or set(req) - {'op', 'suite', 'expectedRevision', 'nextState', 'fault'}:
        failure('G26_INPUT_REJECTED')
    op, suite = req.get('op'), req.get('suite')
    if op not in ('load', 'cas'):
        failure('G26_INPUT_REJECTED')
    lab, sentinel = validate_root(suite)
    try:
        with setup(lab, sentinel) as cx:
            if op == 'load':
                state = current(cx)
                return {'ok': True, 'state': state}
            expected, next_state = req.get('expectedRevision'), req.get('nextState')
            if type(expected) is not int or expected < 0 or req.get('fault') not in (None, 'before_commit', 'after_commit'):
                failure('G26_INPUT_REJECTED')
            cx.execute('BEGIN IMMEDIATE')
            previous = current(cx)
            if previous['revision'] != expected:
                cx.execute('ROLLBACK')
                return {'ok': True, 'swapped': False}
            if not valid_next(next_state, previous):
                cx.execute('ROLLBACK')
                failure('G26_INVALID_NEXT_STATE')
            encoded, digest = checksum(next_state)
            cx.execute('UPDATE main.custody_state SET revision=?,payload=?,payload_sha=? WHERE id=1 AND revision=?',
                       (next_state['revision'], encoded, digest, expected))
            cx.execute('UPDATE witness.last_anchor SET revision=?,payload_sha=?,checkpoint_digest=? WHERE id=1 AND revision=?',
                       (next_state['revision'], digest, next_state['checkpointDigest'], expected))
            if req.get('fault') == 'before_commit':
                os._exit(77)  # Hot rollback journals must be recovered on restart
            cx.execute('COMMIT')
            if req.get('fault') == 'after_commit':
                os._exit(78)  # Commit succeeded but ACK is lost
            return {'ok': True, 'swapped': True}
    except (sqlite3.DatabaseError, OSError, ValueError) as exc:
        code = str(exc)
        return {'ok': False, 'code': code if code.startswith('G26_') else 'G26_STORE_UNAVAILABLE'}


if __name__ == '__main__':
    try:
        payload = sys.stdin.read(500000)
        request = json.loads(payload)
        answer = run(request)
        print(json.dumps(answer, separators=(',', ':')))
    except Exception:
        failure('G26_CUSTODY_UNAVAILABLE')
