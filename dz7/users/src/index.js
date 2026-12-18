const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const port = Number(process.env.PORT || 3001);
const internalToken = process.env.INTERNAL_TOKEN;

if (!internalToken) {
  console.error('нужен INTERNAL_TOKEN');
  process.exit(1);
}

const pool = new Pool({
  host: process.env.POSTGRES_HOST,
  port: Number(process.env.POSTGRES_PORT || 5432),
  user: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
  database: process.env.POSTGRES_DB,
});

const app = express();
app.use(express.json());

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function requireInternal(req, res, next) {
  if (req.get('x-internal-token') !== internalToken) {
    return res.status(401).json({ message: 'unauthorized' });
  }
  return next();
}

async function waitForDb() {
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      console.log(`postgres not ready (${attempt}): ${err.message}`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw new Error('postgres unavailable');
}

async function initDb() {
  await waitForDb();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL
    )
  `);
}

app.get(
  '/healthz',
  asyncHandler(async (_req, res) => {
    await pool.query('SELECT 1');
    return res.json({ status: 'OK' });
  }),
);

app.post(
  '/users',
  requireInternal,
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = req.body?.password;
    const name = String(req.body?.name || '').trim();
    if (!email || !password || !name) {
      return res.status(400).json({ message: 'email, password and name are required' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const id = crypto.randomUUID();
    try {
      await pool.query(
        'INSERT INTO users (id, email, password_hash, name) VALUES ($1, $2, $3, $4)',
        [id, email, passwordHash, name],
      );
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ message: 'email already registered' });
      }
      throw err;
    }

    return res.status(201).json({ id, email, name });
  }),
);

app.post(
  '/auth/verify',
  requireInternal,
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = req.body?.password;
    if (!email || !password) {
      return res.status(400).json({ message: 'email and password are required' });
    }

    const result = await pool.query(
      'SELECT id, email, name, password_hash FROM users WHERE email = $1',
      [email],
    );
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ message: 'invalid credentials' });
    }

    return res.json({ id: user.id, email: user.email, name: user.name });
  }),
);

app.get(
  '/users/:id',
  requireInternal,
  asyncHandler(async (req, res) => {
    const result = await pool.query(
      'SELECT id, email, name FROM users WHERE id = $1',
      [req.params.id],
    );
    const user = result.rows[0];
    if (!user) {
      return res.status(404).json({ message: 'user not found' });
    }
    return res.json(user);
  }),
);

app.patch(
  '/users/:id',
  requireInternal,
  asyncHandler(async (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) {
      return res.status(400).json({ message: 'name is required' });
    }

    const result = await pool.query(
      'UPDATE users SET name = $1 WHERE id = $2 RETURNING id, email, name',
      [name, req.params.id],
    );
    const user = result.rows[0];
    if (!user) {
      return res.status(404).json({ message: 'user not found' });
    }
    return res.json(user);
  }),
);

app.use((err, _req, res, _next) => {
  console.error(err);
  return res.status(500).json({ message: 'internal error' });
});

initDb()
  .then(() => {
    app.listen(port, () => {
      console.log(`users listening on ${port}`);
    });
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
