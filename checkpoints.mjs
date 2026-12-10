import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export function runFingerprint(sources, backendIdentity) {
  const contractVersion = 1;
  return createHash('sha256')
    .update(JSON.stringify({ contractVersion, sources, backendIdentity }))
    .digest('hex');
}

export async function openCheckpoints(path, fingerprint) {
  const database = new DatabaseSync(path);
  const transaction = async (operation) => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = await operation();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  };

  try {
    database.exec('PRAGMA busy_timeout = 100000; PRAGMA synchronous = FULL;');
    await transaction(() => {
      database.exec(`
        CREATE TABLE IF NOT EXISTS run (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          fingerprint TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS entries (
          id TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL
        );
      `);
      const stored = database.prepare('SELECT fingerprint FROM run WHERE singleton = 1').get();
      if (stored && stored.fingerprint !== fingerprint) {
        throw new Error('This checkpoint belongs to a different model or input. Pick a fresh --out directory.');
      }
      if (!stored) {
        database.prepare('INSERT INTO run VALUES (1, ?)').run(fingerprint);
      }
    });

    const read = database.prepare('SELECT payload FROM entries WHERE id = ?');
    const save = database.prepare('INSERT INTO entries VALUES (?, ?)');

    return {
      // The write lock also makes checking and processing a source one operation across workers.
      async complete(id, summarize) {
        return transaction(async () => {
          const cached = read.get(id);
          if (cached) return { entry: JSON.parse(cached.payload), reused: true };
          const entry = await summarize();
          save.run(id, JSON.stringify(entry));
          return { entry, reused: false };
        });
      },
      close: () => database.close(),
    };
  } catch (error) {
    database.close();
    throw error;
  }
}
