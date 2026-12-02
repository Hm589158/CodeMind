import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

export async function migrate() {
  const sql = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'schema.sql'), 'utf8');
  await pool.query(sql);
}

/** Parameterised queries only — never string-concatenate SQL (SQL-injection safe). */
export const q = (text, params) => pool.query(text, params);
