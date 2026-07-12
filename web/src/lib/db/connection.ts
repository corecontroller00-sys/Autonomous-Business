import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

/**
 * DATABASE_URL points at the Supavisor SESSION-mode pooler (port 5432).
 * History: the transaction-mode pooler (6543) corrupted postgres.js
 * multi-statement transactions (Cowork import lost 10/20) and stranded
 * zombie ClientRead backends when app processes died mid-query, wedging the
 * whole API. Session mode maps clients 1:1 to backends — transactions and
 * advisory locks behave normally. `prepare: false` kept as belt-and-braces
 * so a future switch back to 6543 can't silently corrupt again.
 *
 * Timeouts make connection trouble fail fast and visibly instead of hanging
 * every DB-backed route behind an exhausted pool.
 */
const client = postgres(process.env.DATABASE_URL!, {
  prepare: false,
  max: 10,
  connect_timeout: 10, // seconds — fail fast when the pooler is unreachable
  idle_timeout: 60, // release idle pooled connections
  max_lifetime: 60 * 30, // recycle connections every 30 min
});
export const db = drizzle(client, { schema });
