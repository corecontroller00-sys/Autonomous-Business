import postgres from 'postgres';

if (process.env.NODE_ENV === 'production') {
  console.error('FATAL: db:reset is disabled in production.');
  process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL!);

async function reset() {
  console.log('Dropping and recreating AutonomousBusiness database...');

  // Connect to postgres default DB to drop/create
  const adminUrl = process.env.DATABASE_URL!.replace('/AutonomousBusiness', '/postgres');
  const adminSql = postgres(adminUrl);

  try {
    await adminSql`DROP DATABASE IF EXISTS "AutonomousBusiness" WITH (FORCE)`;
    await adminSql`CREATE DATABASE "AutonomousBusiness"`;
    console.log('Database recreated. Run npm run db:migrate to apply schema.');
  } finally {
    await adminSql.end();
    await sql.end();
  }
}

reset().catch((err) => {
  console.error('Reset failed:', err);
  process.exit(1);
});
