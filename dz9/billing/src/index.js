const crypto = require('crypto');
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

function positiveInt(value) {
  return Number.isInteger(value) && value > 0 ? value : null;
}

function paymentOf(row) {
  return {
    id: row.id,
    orderId: row.order_id,
    userId: row.user_id,
    amount: row.amount,
    status: row.status,
  };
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
      user_id TEXT PRIMARY KEY,
      balance INTEGER NOT NULL
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL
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
  '/billing/accounts',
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
      throw err;
    }
    return res.status(201).json({ userId, balance: 0 });
  }),
);

app.get(
  '/billing/accounts/:userId',
  asyncHandler(async (req, res) => {
    const result = await pool.query('SELECT user_id, balance FROM accounts WHERE user_id = $1', [
      req.params.userId,
    ]);
    const account = result.rows[0];
    if (!account) {
      return res.status(404).json({ message: 'account not found' });
    }
    return res.json({ userId: account.user_id, balance: account.balance });
  }),
);

app.post(
  '/billing/accounts/:userId/deposits',
  asyncHandler(async (req, res) => {
    const amount = positiveInt(req.body?.amount);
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
  '/billing/payments',
  asyncHandler(async (req, res) => {
    const orderId = String(req.body?.orderId || '').trim();
    const userId = String(req.body?.userId || '').trim();
    const amount = positiveInt(req.body?.amount);
    if (!orderId || !userId || amount === null) {
      return res.status(400).json({ message: 'orderId, userId and positive amount are required' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        'UPDATE accounts SET balance = balance - $1 WHERE user_id = $2 AND balance >= $1 RETURNING user_id',
        [amount, userId],
      );
      if (updated.rowCount === 0) {
        await client.query('ROLLBACK');
        const existing = await pool.query('SELECT 1 FROM accounts WHERE user_id = $1', [userId]);
        if (existing.rowCount === 0) {
          return res.status(404).json({ message: 'account not found' });
        }
        return res.status(409).json({ message: 'insufficient funds' });
      }
      const id = crypto.randomUUID();
      const inserted = await client.query(
        `INSERT INTO payments (id, order_id, user_id, amount, status)
         VALUES ($1, $2, $3, $4, 'paid')
         RETURNING id, order_id, user_id, amount, status`,
        [id, orderId, userId, amount],
      );
      await client.query('COMMIT');
      return res.status(201).json(paymentOf(inserted.rows[0]));
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }),
);

app.get(
  '/billing/payments/:id',
  asyncHandler(async (req, res) => {
    const result = await pool.query(
      'SELECT id, order_id, user_id, amount, status FROM payments WHERE id = $1',
      [req.params.id],
    );
    const payment = result.rows[0];
    if (!payment) {
      return res.status(404).json({ message: 'payment not found' });
    }
    return res.json(paymentOf(payment));
  }),
);

app.post(
  '/billing/payments/:id/cancel',
  asyncHandler(async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const found = await client.query(
        'SELECT id, order_id, user_id, amount, status FROM payments WHERE id = $1 FOR UPDATE',
        [req.params.id],
      );
      const payment = found.rows[0];
      if (!payment) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'payment not found' });
      }
      if (payment.status === 'cancelled') {
        await client.query('COMMIT');
        return res.json(paymentOf(payment));
      }
      await client.query('UPDATE accounts SET balance = balance + $1 WHERE user_id = $2', [
        payment.amount,
        payment.user_id,
      ]);
      const updated = await client.query(
        `UPDATE payments SET status = 'cancelled' WHERE id = $1
         RETURNING id, order_id, user_id, amount, status`,
        [payment.id],
      );
      await client.query('COMMIT');
      return res.json(paymentOf(updated.rows[0]));
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }),
);

app.use((err, _req, res, _next) => {
  console.error(err);
  return res.status(500).json({ message: 'internal error' });
});

initDb()
  .then(() => {
    app.listen(port, () => console.log(`billing listening on ${port}`));
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
