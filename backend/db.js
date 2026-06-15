const { Pool } = require('pg');

// Neon requires SSL; connection string from neon.tech already includes ?sslmode=require
// Local PostgreSQL does not need SSL
const isNeon = (process.env.DATABASE_URL || '').includes('neon.tech');
const sslConfig = isNeon || process.env.NODE_ENV === 'production'
  ? { rejectUnauthorized: false }
  : false;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: sslConfig,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => console.error('Unexpected DB client error', err));

module.exports = {
  query: (text, params) => pool.query(text, params),
  getClient: () => pool.connect(),
};
