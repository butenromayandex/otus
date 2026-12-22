const crypto = require('crypto');
const express = require('express');
const { Pool } = require('pg');

const port = Number(process.env.PORT || 3000);
const billingUrl = process.env.BILLING_URL;
const notificationsUrl = process.env.NOTIFICATIONS_URL;

if (!billingUrl || !notificationsUrl) {
  console.error('нужны BILLING_URL и NOTIFICATIONS_URL');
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

async function call(url, { method = 'GET', body } = {}) {
  const response = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  return { status: response.status, data };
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
      name TEXT NOT NULL
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL,
      price INTEGER NOT NULL,
      status TEXT NOT NULL
    )
  `);
}

app.get(
  '/healthz',
  asyncHandler(async (_req, res) => {
    await pool.query('SELECT 1');
    const billing = await fetch(`${billingUrl}/healthz`);
    const notifications = await fetch(`${notificationsUrl}/healthz`);
    if (!billing.ok || !notifications.ok) {
      return res.status(500).json({ status: 'DOWN' });
    }
    return res.json({ status: 'OK' });
  }),
);

app.post(
  '/users',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = String(req.body?.name || '').trim();
    if (!email || !name) {
      return res.status(400).json({ message: 'email and name are required' });
    }

    const id = crypto.randomUUID();
    try {
      await pool.query('INSERT INTO users (id, email, name) VALUES ($1, $2, $3)', [id, email, name]);
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ message: 'email already registered' });
      }
      throw err;
    }

    const account = await call(`${billingUrl}/accounts`, {
      method: 'POST',
      body: { userId: id },
    });
    if (account.status !== 201) {
      await pool.query('DELETE FROM users WHERE id = $1', [id]);
      return res.status(502).json({ message: 'billing account was not created' });
    }

    return res.status(201).location(`/users/${id}`).json({ id, email, name });
  }),
);

app.get(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const result = await pool.query('SELECT id, email, name FROM users WHERE id = $1', [req.params.id]);
    const user = result.rows[0];
    if (!user) {
      return res.status(404).json({ message: 'user not found' });
    }
    return res.json(user);
  }),
);

app.post(
  '/orders',
  asyncHandler(async (req, res) => {
    const userId = String(req.body?.userId || '').trim();
    const price = req.body?.price;
    if (!userId || !Number.isInteger(price) || price <= 0) {
      return res.status(400).json({ message: 'userId and positive integer price are required' });
    }

    const users = await pool.query('SELECT id, email FROM users WHERE id = $1', [userId]);
    const user = users.rows[0];
    if (!user) {
      return res.status(404).json({ message: 'user not found' });
    }

    const id = crypto.randomUUID();
    const withdrawal = await call(`${billingUrl}/accounts/${userId}/withdrawals`, {
      method: 'POST',
      body: { amount: price },
    });

    let status;
    let httpStatus;
    let text;
    if (withdrawal.status === 201) {
      status = 'paid';
      httpStatus = 201;
      text = `Письмо счастья: заказ ${id} на сумму ${price} оплачен.`;
    } else if (withdrawal.status === 409) {
      status = 'rejected';
      httpStatus = 409;
      text = `Письмо горя: заказ ${id} на сумму ${price} не оплачен, недостаточно средств.`;
    } else {
      return res.status(502).json({ message: 'billing error' });
    }

    const letter = await call(`${notificationsUrl}/notifications`, {
      method: 'POST',
      body: { email: user.email, text },
    });
    if (letter.status !== 201) {
      return res.status(502).json({ message: 'notification was not saved' });
    }

    await pool.query(
      'INSERT INTO orders (id, user_id, price, status) VALUES ($1, $2, $3, $4)',
      [id, userId, price, status],
    );
    return res.status(httpStatus).location(`/orders/${id}`).json({ id, userId, price, status });
  }),
);

app.get(
  '/orders/:id',
  asyncHandler(async (req, res) => {
    const result = await pool.query(
      'SELECT id, user_id, price, status FROM orders WHERE id = $1',
      [req.params.id],
    );
    const order = result.rows[0];
    if (!order) {
      return res.status(404).json({ message: 'order not found' });
    }
    return res.json({
      id: order.id,
      userId: order.user_id,
      price: order.price,
      status: order.status,
    });
  }),
);

app.use((err, _req, res, _next) => {
  console.error(err);
  return res.status(500).json({ message: 'internal error' });
});

initDb()
  .then(() => {
    app.listen(port, () => {
      console.log(`orders listening on ${port}`);
    });
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
