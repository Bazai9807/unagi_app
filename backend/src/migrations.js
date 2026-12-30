import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// A database lock serializes startup across processes; each migration and its
// ledger entry commit together. Existing installations adopt the idempotent 001.
export async function migrate(db, directory = new URL('../sql/', import.meta.url)) {
  const files = (await readdir(directory)).filter(name => /^\d{3}-[\w-]+\.sql$/.test(name)).sort();
  const versions = new Set();
  const migrations = [];
  for (const name of files) {
    const version = name.slice(0, 3);
    if (versions.has(version)) throw new Error(`Duplicate migration version: ${version}`);
    versions.add(version);
    const sql = (await readFile(new URL(name, directory), 'utf8')).replace(/\r\n/g, '\n');
    migrations.push({ name, sql, checksum: createHash('sha256').update(sql).digest('hex') });
  }
  await db.transaction(async tx => {
    await tx.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    await tx.query('LOCK TABLE schema_migrations IN EXCLUSIVE MODE');
    const applied = (await tx.query('SELECT name, checksum FROM schema_migrations')).rows;
    for (const entry of applied) {
      const source = migrations.find(m => m.name === entry.name);
      if (!source || source.checksum !== entry.checksum) throw new Error(`Migration history mismatch: ${entry.name}`);
    }
    for (const migration of migrations) {
      if (applied.some(entry => entry.name === migration.name)) continue;
      // pg uses query for scripts; PGlite exposes exec for multiple statements.
      if (tx.exec) await tx.exec(migration.sql);
      else await tx.query(migration.sql);
      await tx.query('INSERT INTO schema_migrations(name, checksum) VALUES($1,$2)', [migration.name, migration.checksum]);
    }
  });
}
