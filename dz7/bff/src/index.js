const crypto = require('crypto');
const express = require('express');
const jwt = require('jsonwebtoken');

const port = Number(process.env.PORT || 3000);
const jwtSecret = process.env.JWT_SECRET;
const usersUrl = process.env.USERS_URL;
const internalToken = process.env.INTERNAL_TOKEN;
const revoked = new Set();

if (!jwtSecret || !usersUrl || !internalToken) {
  console.error('нужны JWT_SECRET, USERS_URL и INTERNAL_TOKEN');
  process.exit(1);
}

const app = express();
app.use(express.json());

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

async function usersRequest(path, { method = 'GET', body } = {}) {
  const response = await fetch(`${usersUrl}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-internal-token': internalToken,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  return { status: response.status, data };
}

function requireUser(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
  if (!token) {
    return res.status(401).json({ message: 'unauthorized' });
  }

  try {
    const payload = jwt.verify(token, jwtSecret);
    if (!payload.jti || revoked.has(payload.jti)) {
      return res.status(401).json({ message: 'unauthorized' });
    }
    req.user = payload;
    return next();
  } catch {
    return res.status(401).json({ message: 'unauthorized' });
  }
}

function requireOwner(req, res, next) {
  if (req.user.sub !== req.params.userId) {
    return res.status(403).json({ message: 'forbidden' });
  }
  return next();
}

app.get(
  '/healthz',
  asyncHandler(async (_req, res) => {
    const response = await fetch(`${usersUrl}/healthz`);
    if (!response.ok) {
      return res.status(500).json({ status: 'DOWN' });
    }
    return res.json({ status: 'OK' });
  }),
);

app.post(
  '/auth/register',
  asyncHandler(async (req, res) => {
    const { email, password, name } = req.body || {};
    if (!email || !password || !name) {
      return res.status(400).json({ message: 'email, password and name are required' });
    }

    const result = await usersRequest('/users', {
      method: 'POST',
      body: { email, password, name },
    });
    return res.status(result.status).json(result.data);
  }),
);

app.post(
  '/auth/login',
  asyncHandler(async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ message: 'email and password are required' });
    }

    const result = await usersRequest('/auth/verify', {
      method: 'POST',
      body: { email, password },
    });
    if (result.status !== 200) {
      return res.status(result.status).json(result.data);
    }

    const accessToken = jwt.sign(
      { sub: result.data.id, email: result.data.email },
      jwtSecret,
      { expiresIn: '1h', jwtid: crypto.randomUUID() },
    );
    return res.json({ accessToken });
  }),
);

app.post('/auth/logout', requireUser, (req, res) => {
  revoked.add(req.user.jti);
  return res.status(204).send();
});

app.get(
  '/profile/:userId',
  requireUser,
  requireOwner,
  asyncHandler(async (req, res) => {
    const result = await usersRequest(`/users/${req.params.userId}`);
    return res.status(result.status).json(result.data);
  }),
);

app.patch(
  '/profile/:userId',
  requireUser,
  requireOwner,
  asyncHandler(async (req, res) => {
    const { name } = req.body || {};
    if (!name) {
      return res.status(400).json({ message: 'name is required' });
    }

    const result = await usersRequest(`/users/${req.params.userId}`, {
      method: 'PATCH',
      body: { name },
    });
    return res.status(result.status).json(result.data);
  }),
);

app.use((err, _req, res, _next) => {
  console.error(err);
  return res.status(500).json({ message: 'internal error' });
});

app.listen(port, () => {
  console.log(`bff listening on ${port}`);
});
