import pg from 'pg';
import 'dotenv/config';

const client = new pg.Client(process.env.DATABASE_URL);
await client.connect();

const now = Date.now();
await client.query(
  'INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)',
  ['a4d8bcb13488d7a263deb3ae17b2e61ea32e74452a961c76ffef40af3006ce7f', String(now - 2000)],
);
await client.query(
  'INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)',
  ['c5c991f102d2808f9858083f6b23d2ad4db61040ebc8aed378a834a6f4aee772', String(now - 1000)],
);

console.log('Registered migrations 0003 and 0004 in drizzle journal');
await client.end();
