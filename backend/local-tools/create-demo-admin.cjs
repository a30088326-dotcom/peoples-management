const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const { parse } = require('dotenv');

async function main() {
  const env = parse(fs.readFileSync(path.join(__dirname, '..', '.env')));
  const url = new URL(env.DATABASE_URL);
  if (url.protocol !== 'mysql:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.pathname !== '/peoples_hr_demo') {
    throw new Error('The demo account can only be created in local MySQL schema peoples_hr_demo.');
  }
  const connection = await mysql.createConnection(env.DATABASE_URL);
  try {
    const demoEmail = 'admin@peoples-hr.example.invalid';
    const password = randomBytes(24).toString('base64url');
    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await connection.execute(
      "INSERT INTO users (id, email, name, password, role, isActive) SELECT ?, ?, ?, ?, 'SUPER_ADMIN', 1 WHERE NOT EXISTS (SELECT 1 FROM users)",
      [randomUUID(), demoEmail, 'Demo Administrator', passwordHash],
    );
    if (result.affectedRows !== 1) throw new Error('This script requires a fresh demo database without users.');
    console.log('Local demo email:', demoEmail);
    console.log('Generated demo password (shown once):', password);
  } finally {
    await connection.end();
  }
}
main().catch(error => {
  console.error(error.code || (error instanceof TypeError ? 'Check DATABASE_URL.' : error.message));
  process.exitCode = 1;
});