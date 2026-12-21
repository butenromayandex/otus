const express = require('express');
const { Pool } = require('pg');

const port = Number(process.env.PORT || 3001);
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

function amountOf(body) {
  const amount = body?.amount;
  if (!Number.isInteger(amount) || amount <= 0) {
    return null;
  }
  return amount;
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
    CREATE TABLE IF NOT EXISTS accounts (
      user_id UUID PRIMARY KEY,
      balance INTEGER NOT NULL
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
  '/accounts',
  asyncHandler(async (req, res) => {
    const userId = String(req.body?.userId || '').trim();
    if (!userId) {
      return res.status(400).json({ message: 'userId is required' });
    }

    try {
      await pool.query('INSERT INTO accounts (user_id, balance) VALUES ($1, 0)', [userId]);
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ message: 'account already exists' });
      }
      if (err.code === '22P02') {
        return res.status(400).json({ message: 'userId must be a uuid' });
      }
      throw err;
    }

    return res.status(201).location(`/accounts/${userId}`).json({ userId, balance: 0 });
  }),
);

app.get(
  '/accounts/:userId',
  asyncHandler(async (req, res) => {
    const result = await pool.query(
      'SELECT user_id, balance FROM accounts WHERE user_id = $1',
      [req.params.userId],
    );
    const account = result.rows[0];
    if (!account) {
      return res.status(404).json({ message: 'account not found' });
    }
    return res.json({ userId: account.user_id, balance: account.balance });
  }),
);

app.post(
  '/accounts/:userId/deposits',
  asyncHandler(async (req, res) => {
    const amount = amountOf(req.body);
    if (amount === null) {
      return res.status(400).json({ message: 'amount must be a positive integer' });
    }

    const result = await pool.query(
      'UPDATE accounts SET balance = balance + $1 WHERE user_id = $2 RETURNING user_id, balance',
      [amount, req.params.userId],
    );
    const account = result.rows[0];
    if (!account) {
      return res.status(404).json({ message: 'account not found' });
    }
    return res.status(201).json({ userId: account.user_id, balance: account.balance });
  }),
);

app.post(
  '/accounts/:userId/withdrawals',
  asyncHandler(async (req, res) => {
    const amount = amountOf(req.body);
    if (amount === null) {
      return res.status(400).json({ message: 'amount must be a positive integer' });
    }

    const result = await pool.query(
      `UPDATE accounts
       SET balance = balance - $1
       WHERE user_id = $2 AND balance >= $1
       RETURNING user_id, balance`,
      [amount, req.params.userId],
    );
    const account = result.rows[0];
    if (account) {
      return res.status(201).json({ userId: account.user_id, balance: account.balance });
    }

    const existing = await pool.query('SELECT 1 FROM accounts WHERE user_id = $1', [req.params.userId]);
    if (existing.rowCount === 0) {
      return res.status(404).json({ message: 'account not found' });
    }
    return res.status(409).json({ message: 'insufficient funds' });
  }),
);

app.use((err, _req, res, _next) => {
  console.error(err);
  return res.status(500).json({ message: 'internal error' });
});

initDb()
  .then(() => {
    app.listen(port, () => {
      console.log(`billing listening on ${port}`);
    });
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
