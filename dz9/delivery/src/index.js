const crypto = require('crypto');
const express = require('express');
const { Pool } = require('pg');

const port = Number(process.env.PORT || 3003);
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

function reservationOf(row) {
  return {
    id: row.id,
    orderId: row.order_id,
    slot: row.slot,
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
    CREATE TABLE IF NOT EXISTS slots (
      slot TEXT PRIMARY KEY,
      free BOOLEAN NOT NULL
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS reservations (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      slot TEXT NOT NULL,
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
  '/delivery/slots',
  asyncHandler(async (req, res) => {
    const slot = String(req.body?.slot || '').trim();
    if (!slot) {
      return res.status(400).json({ message: 'slot is required' });
    }
    try {
      await pool.query('INSERT INTO slots (slot, free) VALUES ($1, true)', [slot]);
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ message: 'slot already exists' });
      }
      throw err;
    }
    return res.status(201).json({ slot, free: true });
  }),
);

app.get(
  '/delivery/slots/:slot',
  asyncHandler(async (req, res) => {
    const result = await pool.query('SELECT slot, free FROM slots WHERE slot = $1', [req.params.slot]);
    const slot = result.rows[0];
    if (!slot) {
      return res.status(404).json({ message: 'slot not found' });
    }
    return res.json(slot);
  }),
);

app.post(
  '/delivery/reservations',
  asyncHandler(async (req, res) => {
    const orderId = String(req.body?.orderId || '').trim();
    const slot = String(req.body?.slot || '').trim();
    if (!orderId || !slot) {
      return res.status(400).json({ message: 'orderId and slot are required' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        'UPDATE slots SET free = false WHERE slot = $1 AND free = true RETURNING slot',
        [slot],
      );
      if (updated.rowCount === 0) {
        await client.query('ROLLBACK');
        const existing = await pool.query('SELECT free FROM slots WHERE slot = $1', [slot]);
        if (existing.rowCount === 0) {
          return res.status(404).json({ message: 'slot not found' });
        }
        return res.status(409).json({ message: 'slot is taken' });
      }
      const id = crypto.randomUUID();
      const inserted = await client.query(
        `INSERT INTO reservations (id, order_id, slot, status)
         VALUES ($1, $2, $3, 'reserved')
         RETURNING id, order_id, slot, status`,
        [id, orderId, slot],
      );
      await client.query('COMMIT');
      return res.status(201).json(reservationOf(inserted.rows[0]));
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }),
);

app.get(
  '/delivery/reservations/:id',
  asyncHandler(async (req, res) => {
    const result = await pool.query(
      'SELECT id, order_id, slot, status FROM reservations WHERE id = $1',
      [req.params.id],
    );
    const reservation = result.rows[0];
    if (!reservation) {
      return res.status(404).json({ message: 'reservation not found' });
    }
    return res.json(reservationOf(reservation));
  }),
);

app.post(
  '/delivery/reservations/:id/cancel',
  asyncHandler(async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const found = await client.query(
        'SELECT id, order_id, slot, status FROM reservations WHERE id = $1 FOR UPDATE',
        [req.params.id],
      );
      const reservation = found.rows[0];
      if (!reservation) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'reservation not found' });
      }
      if (reservation.status === 'cancelled') {
        await client.query('COMMIT');
        return res.json(reservationOf(reservation));
      }
      await client.query('UPDATE slots SET free = true WHERE slot = $1', [reservation.slot]);
      const updated = await client.query(
        `UPDATE reservations SET status = 'cancelled' WHERE id = $1
         RETURNING id, order_id, slot, status`,
        [reservation.id],
      );
      await client.query('COMMIT');
      return res.json(reservationOf(updated.rows[0]));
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
    app.listen(port, () => console.log(`delivery listening on ${port}`));
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
