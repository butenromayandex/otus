const crypto = require('crypto');
const express = require('express');
const { Pool } = require('pg');

const port = Number(process.env.PORT || 3000);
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

function orderOf(row) {
  return { id: row.id, sku: row.sku, qty: row.qty };
}

function requestHash(sku, qty) {
  return crypto.createHash('sha256').update(JSON.stringify({ sku, qty })).digest('hex');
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
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      sku TEXT NOT NULL,
      qty INTEGER NOT NULL
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS idempotency_keys (
      idempotency_key TEXT PRIMARY KEY,
      request_hash TEXT NOT NULL,
      order_id TEXT NOT NULL,
      response_status INTEGER NOT NULL
    )
  `);
}

async function findReplay(key) {
  const saved = await pool.query(
    'SELECT request_hash, order_id, response_status FROM idempotency_keys WHERE idempotency_key = $1',
    [key],
  );
  return saved.rows[0] || null;
}

app.get(
  '/healthz',
  asyncHandler(async (_req, res) => {
    await pool.query('SELECT 1');
    return res.json({ status: 'OK' });
  }),
);

app.get(
  '/orders',
  asyncHandler(async (_req, res) => {
    const result = await pool.query('SELECT id, sku, qty FROM orders ORDER BY sku, id');
    return res.json(result.rows.map(orderOf));
  }),
);

app.get(
  '/orders/:id',
  asyncHandler(async (req, res) => {
    const result = await pool.query('SELECT id, sku, qty FROM orders WHERE id = $1', [req.params.id]);
    const order = result.rows[0];
    if (!order) {
      return res.status(404).json({ message: 'order not found' });
    }
    return res.json(orderOf(order));
  }),
);

app.post(
  '/orders',
  asyncHandler(async (req, res) => {
    const key = String(req.get('idempotency-key') || '').trim();
    if (!key) {
      return res.status(400).json({ message: 'Idempotency-Key is required' });
    }

    const sku = String(req.body?.sku || '').trim();
    const qty = req.body?.qty;
    if (!sku || !Number.isInteger(qty) || qty <= 0) {
      return res.status(400).json({ message: 'sku and positive qty are required' });
    }

    const hash = requestHash(sku, qty);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        'SELECT request_hash, order_id, response_status FROM idempotency_keys WHERE idempotency_key = $1 FOR UPDATE',
        [key],
      );
      if (existing.rowCount > 0) {
        const saved = existing.rows[0];
        if (saved.request_hash !== hash) {
          await client.query('ROLLBACK');
          return res.status(409).json({ message: 'idempotency key reuse with a different request' });
        }
        const order = await client.query('SELECT id, sku, qty FROM orders WHERE id = $1', [saved.order_id]);
        await client.query('COMMIT');
        return res.status(saved.response_status).json(orderOf(order.rows[0]));
      }

      const id = crypto.randomUUID();
      await client.query('INSERT INTO orders (id, sku, qty) VALUES ($1, $2, $3)', [id, sku, qty]);
      await client.query(
        `INSERT INTO idempotency_keys (idempotency_key, request_hash, order_id, response_status)
         VALUES ($1, $2, $3, 201)`,
        [key, hash, id],
      );
      await client.query('COMMIT');
      return res.status(201).location(`/orders/${id}`).json({ id, sku, qty });
    } catch (err) {
      await client.query('ROLLBACK');
      if (err.code !== '23505') {
        throw err;
      }
    } finally {
      client.release();
    }

    const saved = await findReplay(key);
    if (!saved) {
      return res.status(500).json({ message: 'idempotency key conflict' });
    }
    if (saved.request_hash !== hash) {
      return res.status(409).json({ message: 'idempotency key reuse with a different request' });
    }
    const order = await pool.query('SELECT id, sku, qty FROM orders WHERE id = $1', [saved.order_id]);
    return res.status(saved.response_status).json(orderOf(order.rows[0]));
  }),
);

app.use((err, _req, res, _next) => {
  console.error(err);
  return res.status(500).json({ message: 'internal error' });
});

initDb()
  .then(() => {
    app.listen(port, () => console.log(`orders listening on ${port}`));
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
