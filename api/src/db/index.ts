import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, types } from 'pg';

/**
 * count(*) is BIGINT and sum(integer) is BIGINT/NUMERIC, which node-postgres
 * returns as strings to avoid precision loss. Every aggregate here is a count or
 * a UGX amount far below 2^53, and the code types them `sql<number>`, so a
 * string arriving silently breaks arithmetic ("2" + 1 === "21") and strict
 * comparisons in the console. Parse them as numbers once, at the driver.
 */
types.setTypeParser(20, (value) => Number(value)); // int8
types.setTypeParser(1700, (value) => Number(value)); // numeric
import * as schema from './schema';
import { env } from '@/lib/env';

/** Validates required secrets at boot so a missing value stops the server
 *  instead of falling back silently into an insecure default. */
void env;

const connectionString = env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required. Configure a PostgreSQL connection before starting the API.');
}

let databaseProtocol: string;
try {
  databaseProtocol = new URL(connectionString).protocol;
} catch {
  throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
}
if (databaseProtocol !== 'postgres:' && databaseProtocol !== 'postgresql:') {
  throw new Error('DATABASE_URL must use PostgreSQL (postgres:// or postgresql://).');
}

const globalForDb = globalThis as unknown as { __mkPool?: Pool };

export const pool =
  globalForDb.__mkPool ?? new Pool({ connectionString, max: 5 });
if (process.env.NODE_ENV !== 'production') globalForDb.__mkPool = pool;

export const db = drizzle(pool, { schema });
export { schema };

/** Rows from a raw SQL query. Replaces libsql's db.all(). */
export async function queryRows<T>(query: Parameters<typeof db.execute>[0]): Promise<T[]> {
  const result = await db.execute(query);
  return result.rows as T[];
}
