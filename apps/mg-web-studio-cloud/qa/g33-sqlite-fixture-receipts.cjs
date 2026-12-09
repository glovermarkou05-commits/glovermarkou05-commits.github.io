'use strict';

const { DatabaseSync } = require('node:sqlite');

// One row records both identifiers. A conflict on either identifier leaves
// both untouched, including when separate processes have the same file open.
function openG33SqliteFixtureReceipts({ scope, filename }) {
  if (scope !== 'G33_DISPOSABLE_SQLITE_ONLY' ||
      typeof filename !== 'string' || filename.length === 0) {
    throw new TypeError('G33 requires an explicit disposable SQLite file');
  }

  const database = new DatabaseSync(filename);
  try {
    database.exec(`
      PRAGMA busy_timeout = 1000;
      CREATE TABLE IF NOT EXISTS owner_fixture_receipts (
        event_id TEXT NOT NULL PRIMARY KEY,
        request_id TEXT NOT NULL UNIQUE
      ) STRICT;
    `);
    const insert = database.prepare(`
      INSERT INTO owner_fixture_receipts (event_id, request_id) VALUES (?, ?)
      ON CONFLICT DO NOTHING
    `);
    return Object.freeze({
      record({ eventId, requestId }) {
        return insert.run(eventId, requestId).changes === 1;
      },
      close() {
        database.close();
      }
    });
  } catch (error) {
    database.close();
    throw error;
  }
}

module.exports = { openG33SqliteFixtureReceipts };
