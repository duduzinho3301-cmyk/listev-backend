// backend/routes/auth.js
// Rotas de autenticação: /signup, /login
// Exporta: router, auth (middleware) e sanitizeUser
// Requisitos: app.locals.readDB, app.locals.writeDB disponíveis (definidos no index.js/app principal)

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { nanoid } = require('nanoid');

const router = express.Router();

// SECRET do JWT vem da variável de ambiente em produção.
// Em dev use: export JWT_SECRET="algo_secreto" (PowerShell: $env:JWT_SECRET="algo")
const SECRET = process.env.JWT_SECRET || 'listev_dev_secret_v1';

// tempo de expiração do token
const TOKEN_EXPIRES = '7d';

// sanitiza o usuário antes de enviar ao frontend
function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || '',
    avatarUrl: user.avatarUrl || '',
    // Não expor passwordHash, items completos nem outros dados sensíveis aqui.
  };
}

// gera token JWT com payload mínimo (id, username)
function tokenFor(user) {
  return jwt.sign({ id: user.id, username: user.username }, SECRET, { expiresIn: TOKEN_EXPIRES });
}

// --- POST /signup
// Body: { username, password }
router.post('/signup', async (req, res) => {
  try {
    const { username = '', password = '' } = req.body || {};
    const cleanUsername = String(username).trim();

    if (!cleanUsername || !password) {
      return res.status(400).json({ ok: false, message: 'Usuário e senha são obrigatórios.' });
    }
    if (cleanUsername.length < 3) {
      return res.status(400).json({ ok: false, message: 'Nome de usuário precisa ter ao menos 3 caracteres.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ ok: false, message: 'Senha deve ter ao menos 6 caracteres.' });
    }

    const readDB = req.app.locals.readDB;
    const writeDB = req.app.locals.writeDB;
    if (!readDB || !writeDB) {
      return res.status(500).json({ ok:false, message: 'Erro interno: DB não inicializado.' });
    }

    const db = await readDB();

    // username único (case-insensitive)
    const exists = (db.users || []).some(u => String(u.username).toLowerCase() === cleanUsername.toLowerCase());
    if (exists) {
      return res.status(409).json({ ok:false, message: 'Nome de usuário já está em uso.' });
    }

    const id = nanoid();
    const passwordHash = await bcrypt.hash(String(password), 10);

    const newUser = {
      id,
      username: cleanUsername,
      passwordHash,
      displayName: '',    // pode ser editado depois
      avatarUrl: '',
      items: []           // lista de presentes do usuário
    };

    db.users = db.users || [];
    db.users.push(newUser);

    await writeDB(db);

    // retorno sucinto
    return res.status(201).json({ ok:true, message: 'Conta criada com sucesso. Já pode entrar.' });
  } catch (err) {
    console.error('Signup error:', err);
    return res.status(500).json({ ok:false, message: 'Erro no servidor ao criar conta.' });
  }
});

// --- POST /login
// Body: { username, password }
// Retorna: { ok:true, token, user }
router.post('/login', async (req, res) => {
  try {
    const { username = '', password = '' } = req.body || {};
    const cleanUsername = String(username).trim();

    if (!cleanUsername || !password) {
      return res.status(400).json({ ok:false, message: 'Usuário e senha são obrigatórios.' });
    }

    const readDB = req.app.locals.readDB;
    if (!readDB) return res.status(500).json({ ok:false, message: 'Erro interno: DB não inicializado.' });

    const db = await readDB();
    const user = (db.users || []).find(u => String(u.username).toLowerCase() === cleanUsername.toLowerCase());
    if (!user) return res.status(401).json({ ok:false, message: 'Credenciais inválidas.' });

    const match = await bcrypt.compare(String(password), user.passwordHash || '');
    if (!match) return res.status(401).json({ ok:false, message: 'Credenciais inválidas.' });

    const token = tokenFor(user);

    return res.json({ ok:true, token, user: sanitizeUser(user) });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ ok:false, message: 'Erro no servidor ao efetuar login.' });
  }
});

// Middleware auth
function auth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ ok: false, message: 'Não autenticado.' });

    jwt.verify(token, SECRET, (err, payload) => {
      if (err) return res.status(401).json({ ok: false, message: 'Token inválido ou expirado.' });
      req.user = payload; // { id, username, iat, exp }
      next();
    });
  } catch (err) {
    console.error('Auth middleware error:', err);
    return res.status(500).json({ ok: false, message: 'Erro no servidor (auth).' });
  }
}

// Exporta tudo organizado
module.exports = {
  router,        // router com /signup e /login
  auth,          // middleware de autenticação
  sanitizeUser,  // função que remove dados sensíveis do usuário
  SECRET         // segredo do JWT
};
