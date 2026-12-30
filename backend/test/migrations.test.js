import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { migrate } from '../src/migrations.js';

test('migrations adopt existing schema, run once and reject changed history', async () => {
  const db = await PGlite.create();
  const path = await mkdtemp(join(tmpdir(), 'unagi-migrations-'));
  const directory = pathToFileURL(path + '/');
  try {
    await db.exec('CREATE TABLE example(id integer PRIMARY KEY); INSERT INTO example VALUES(1)');
    await writeFile(join(path,'001-baseline.sql'),'CREATE TABLE IF NOT EXISTS example(id integer PRIMARY KEY);');
    await writeFile(join(path,'002-update.sql'),'INSERT INTO example VALUES(2);');
    await migrate(db,directory);
    await migrate(db,directory);
    assert.equal((await db.query('SELECT * FROM example')).rows.length,2);
    await writeFile(join(path,'002-update.sql'),'INSERT INTO example VALUES(3);');
    await assert.rejects(migrate(db,directory),/history mismatch/);
    assert.equal((await db.query('SELECT * FROM example')).rows.length,2);
  } finally { await db.close(); await rm(path,{recursive:true,force:true}); }
});

test('failed migration rolls back data and ledger', async () => {
  const db = await PGlite.create();
  const path = await mkdtemp(join(tmpdir(), 'unagi-migrations-'));
  const directory = pathToFileURL(path + '/');
  try {
    await writeFile(join(path,'001-baseline.sql'),'CREATE TABLE example(id integer PRIMARY KEY);');
    await migrate(db,directory);
    await writeFile(join(path,'002-failing.sql'),'INSERT INTO example VALUES(1); SELECT * FROM nonexistent;');
    await assert.rejects(migrate(db,directory));
    assert.equal((await db.query('SELECT * FROM example')).rows.length,0);
    assert.equal((await db.query('SELECT * FROM schema_migrations')).rows.length,1);
  } finally { await db.close(); await rm(path,{recursive:true,force:true}); }
});
