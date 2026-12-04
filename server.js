require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Database = require('better-sqlite3');
const { Server } = require('socket.io');

const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'data', 'tennis-rivals.sqlite');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    coins INTEGER NOT NULL DEFAULT 300,
    xp INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0,
    losses INTEGER NOT NULL DEFAULT 0,
    inventory TEXT NOT NULL DEFAULT '["starter"]',
    equipped TEXT NOT NULL DEFAULT 'starter',
    banned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_reward_at INTEGER NOT NULL DEFAULT 0,
    daily_claim_at INTEGER NOT NULL DEFAULT 0
  );
  
`);

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true, credentials: false }, pingInterval: 25000, pingTimeout: 20000 });
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor', express.static(path.join(__dirname, 'node_modules', 'three', 'build')));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 35, standardHeaders: 'draft-7', legacyHeaders: false });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
app.use('/api', apiLimiter);

try { db.exec('ALTER TABLE users ADD COLUMN daily_claim_at INTEGER NOT NULL DEFAULT 0'); } catch (e) { if (!String(e.message).includes('duplicate column')) throw e; }

const RACKETS = {
  starter: { id: 'starter', name: 'Club Starter', price: 0, power: 1, control: 1, speed: 1, rarity: 'Common', color: '#e2e8f0' },
  comet: { id: 'comet', name: 'Comet Carbon', price: 350, power: 2, control: 1, speed: 1, rarity: 'Rare', color: '#5eead4' },
  volt: { id: 'volt', name: 'Volt Striker', price: 600, power: 3, control: 1, speed: 1, rarity: 'Epic', color: '#facc15' },
  aurora: { id: 'aurora', name: 'Aurora Pro', price: 850, power: 2, control: 3, speed: 2, rarity: 'Epic', color: '#c084fc' },
  phantom: { id: 'phantom', name: 'Phantom X', price: 1200, power: 3, control: 2, speed: 3, rarity: 'Legendary', color: '#fb7185' }
};

function safeUser(row) {
  if (!row) return null;
  let inventory = [];
  try { inventory = JSON.parse(row.inventory); } catch { inventory = ['starter']; }
  const racket = RACKETS[row.equipped] || RACKETS.starter;
  return {
    id: row.id, username: row.username, coins: row.coins, xp: row.xp,
    level: Math.floor(row.xp / 250) + 1, wins: row.wins, losses: row.losses,
    inventory, equipped: row.equipped, racket, joined: row.created_at
  };
}
function signToken(user, role = 'player') {
  return jwt.sign({ sub: String(user.id), username: user.username, role }, JWT_SECRET, { expiresIn: role === 'admin' ? '8h' : '14d' });
}
function requireAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'player') return res.status(403).json({ error: 'Player access required.' });
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(decoded.sub));
    if (!row || row.banned) return res.status(401).json({ error: 'Account unavailable.' });
    req.user = row;
    next();
  } catch { return res.status(401).json({ error: 'Please sign in again.' }); }
}
function requireAdmin(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
    req.admin = decoded;
    next();
  } catch { return res.status(401).json({ error: 'Admin session expired. Sign in again.' }); }
}
function constantTimeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

app.get('/api/health', (_req, res) => res.json({ ok: true, game: 'Tennis Rivals', multiplayer: true }));
app.post('/api/register', authLimiter, async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (!/^[a-zA-Z0-9_]{3,16}$/.test(username)) return res.status(400).json({ error: 'Username must be 3–16 letters, numbers or underscores.' });
  if (password.length < 8 || password.length > 72) return res.status(400).json({ error: 'Password must be 8–72 characters.' });
  try {
    const hash = await bcrypt.hash(password, 12);
    const result = db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, hash);
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
    res.json({ token: signToken(row), user: safeUser(row) });
  } catch (error) {
    if (String(error.message).includes('UNIQUE')) return res.status(409).json({ error: 'That username is already taken.' });
    console.error(error); res.status(500).json({ error: 'Could not create account.' });
  }
});
app.post('/api/login', authLimiter, async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const row = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username);
  if (!row || row.banned || !(await bcrypt.compare(password, row.password_hash))) return res.status(401).json({ error: 'Username or password is incorrect.' });
  res.json({ token: signToken(row), user: safeUser(row) });
});
app.get('/api/me', requireAuth, (req, res) => res.json({ user: safeUser(req.user) }));
app.get('/api/shop', (_req, res) => res.json({ rackets: Object.values(RACKETS) }));
app.get('/api/leaderboard', (_req, res) => { const players = db.prepare('SELECT username, wins, losses, xp FROM users WHERE banned = 0 ORDER BY wins DESC, xp DESC LIMIT 25').all().map(p => ({ ...p, level: Math.floor(p.xp / 250) + 1 })); res.json({ players }); });
app.post('/api/shop/buy', requireAuth, (req, res) => {
  const item = RACKETS[String(req.body.item || '')];
  if (!item) return res.status(404).json({ error: 'Racket not found.' });
  const inventory = JSON.parse(req.user.inventory || '["starter"]');
  if (inventory.includes(item.id)) return res.status(409).json({ error: 'You already own this racket.' });
  const transaction = db.transaction(() => {
    const current = db.prepare('SELECT coins, inventory FROM users WHERE id = ?').get(req.user.id);
    if (current.coins < item.price) throw new Error('NOT_ENOUGH_COINS');
    const updated = JSON.parse(current.inventory);
    updated.push(item.id);
    db.prepare('UPDATE users SET coins = coins - ?, inventory = ? WHERE id = ?').run(item.price, JSON.stringify(updated), req.user.id);
  });
  try { transaction(); } catch (e) { return res.status(e.message === 'NOT_ENOUGH_COINS' ? 400 : 500).json({ error: e.message === 'NOT_ENOUGH_COINS' ? 'Not enough coins yet.' : 'Purchase failed.' }); }
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: safeUser(row), message: `${item.name} unlocked!` });
});
app.post('/api/shop/equip', requireAuth, (req, res) => {
  const itemId = String(req.body.item || '');
  const inventory = JSON.parse(req.user.inventory || '["starter"]');
  if (!RACKETS[itemId] || !inventory.includes(itemId)) return res.status(400).json({ error: 'You do not own that racket.' });
  db.prepare('UPDATE users SET equipped = ? WHERE id = ?').run(itemId, req.user.id);
  res.json({ user: safeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
});
app.post('/api/match/reward', requireAuth, (req, res) => {
  const now = Date.now();
  if (now - req.user.last_reward_at < 25000) return res.status(429).json({ error: 'Match reward is cooling down. Try again in a moment.' });
  const won = Boolean(req.body.won);
  const coins = won ? 55 : 25;
  const xp = won ? 85 : 40;
  db.prepare('UPDATE users SET coins = coins + ?, xp = xp + ?, wins = wins + ?, losses = losses + ?, last_reward_at = ? WHERE id = ?')
    .run(coins, xp, won ? 1 : 0, won ? 0 : 1, now, req.user.id);
  res.json({ user: safeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)), coins, xp });
});
app.post('/api/daily', requireAuth, (req, res) => {
  const now = Date.now();
  const day = Math.floor(now / 86400000);
  const stmt = db.prepare('SELECT last_reward_at FROM users WHERE id = ?');
  const last = db.prepare('SELECT daily_claim_at FROM users WHERE id = ?').get(req.user.id).daily_claim_at;
  if (Math.floor(last / 86400000) === day) return res.status(409).json({ error: 'Daily reward already claimed. Come back tomorrow.' });
  db.prepare('UPDATE users SET coins = coins + 100, daily_claim_at = ? WHERE id = ?').run(now, req.user.id);
  res.json({ user: safeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)), message: '100 coins added!' });
});

app.post('/api/admin/login', authLimiter, (req, res) => {
  if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Admin password is not configured on the hosting server yet.' });
  if (!constantTimeEqual(String(req.body.password || ''), ADMIN_PASSWORD)) return res.status(401).json({ error: 'Incorrect admin password.' });
  const admin = { id: 'admin', username: 'Admin' };
  res.json({ token: signToken(admin, 'admin'), username: 'Admin' });
});
app.get('/api/admin/stats', requireAdmin, (_req, res) => {
  const totals = db.prepare('SELECT COUNT(*) AS players, COALESCE(SUM(wins),0) AS wins, COALESCE(SUM(coins),0) AS coins, SUM(CASE WHEN banned=1 THEN 1 ELSE 0 END) AS banned FROM users').get();
  res.json({ ...totals, players: Number(totals.players || 0), banned: Number(totals.banned || 0) });
});
app.get('/api/admin/players', requireAdmin, (_req, res) => {
  const players = db.prepare('SELECT id, username, coins, xp, wins, losses, banned, created_at FROM users ORDER BY created_at DESC LIMIT 100').all();
  res.json({ players });
});
app.post('/api/admin/players/:id/coins', requireAdmin, (req, res) => {
  const amount = Math.max(-10000, Math.min(10000, Math.trunc(Number(req.body.amount) || 0)));
  const row = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Player not found.' });
  db.prepare('UPDATE users SET coins = MAX(0, coins + ?) WHERE id = ?').run(amount, row.id);
  res.json({ ok: true });
});
app.post('/api/admin/players/:id/ban', requireAdmin, (req, res) => {
  const banned = req.body.banned ? 1 : 0;
  const result = db.prepare('UPDATE users SET banned = ? WHERE id = ?').run(banned, Number(req.params.id));
  if (!result.changes) return res.status(404).json({ error: 'Player not found.' });
  res.json({ ok: true, banned: Boolean(banned) });
});

// Authenticated real-time matchmaking. Clients never receive passwords or database records.
const socketsByUser = new Map();
const quickQueue = [];
const rooms = new Map();
const privateRooms = new Map();
function makeCode() { return crypto.randomBytes(3).toString('hex').toUpperCase(); }
function makeRoomId() { return crypto.randomBytes(8).toString('hex'); }
function startRoom(a, b, mode, code = null) {
  const roomId = makeRoomId();
  const room = { id: roomId, mode, code, sockets: [a, b] };
  rooms.set(roomId, room);
  a.data.roomId = roomId; a.data.side = 0;
  b.data.roomId = roomId; b.data.side = 1;
  a.join(roomId); b.join(roomId);
  a.emit('match_found', { roomId, side: 0, mode, opponent: b.data.username, code });
  b.emit('match_found', { roomId, side: 1, mode, opponent: a.data.username, code });
}
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'player') return next(new Error('Player login required.'));
    const row = db.prepare('SELECT id, username, banned FROM users WHERE id = ?').get(Number(decoded.sub));
    if (!row || row.banned) return next(new Error('Account unavailable.'));
    socket.data.userId = row.id; socket.data.username = row.username;
    next();
  } catch { next(new Error('Please sign in to use online multiplayer.')); }
});
io.on('connection', socket => {
  socketsByUser.set(socket.data.userId, socket.id);
  socket.on('quick_match', () => {
    if (socket.data.roomId) return;
    const index = quickQueue.findIndex(s => s.connected && s.data.userId !== socket.data.userId);
    if (index >= 0) {
      const opponent = quickQueue.splice(index, 1)[0];
      startRoom(opponent, socket, 'quick');
    } else if (!quickQueue.some(s => s.id === socket.id)) {
      quickQueue.push(socket);
      socket.emit('queue_joined', { message: 'Searching for an opponent…' });
    }
  });
  socket.on('create_private', () => {
    if (socket.data.roomId) return;
    const code = makeCode();
    privateRooms.set(code, socket);
    socket.data.privateCode = code;
    socket.emit('private_created', { code });
  });
  socket.on('join_private', payload => {
    const code = String(payload && payload.code || '').trim().toUpperCase();
    const host = privateRooms.get(code);
    if (!host || !host.connected || host.id === socket.id) return socket.emit('match_error', { message: 'Room code not found.' });
    privateRooms.delete(code);
    startRoom(host, socket, 'private', code);
  });
  socket.on('match_state', state => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    const peer = room.sockets.find(s => s.id !== socket.id);
    if (!peer || !peer.connected) return;
    const clean = { position: state && state.position, swing: Boolean(state && state.swing), player: socket.data.username, power: ['lightning', 'curve'].includes(state && state.power) ? state.power : null };
    if (socket.data.side === 0 && state) { if (state.ball) clean.ball = state.ball; if (state.score) clean.score = state.score; }
    peer.emit('opponent_state', clean);
  });
  socket.on('leave_match', () => leaveRoom(socket, true));
  socket.on('disconnect', () => {
    socketsByUser.delete(socket.data.userId);
    const qi = quickQueue.findIndex(s => s.id === socket.id);
    if (qi >= 0) quickQueue.splice(qi, 1);
    if (socket.data.privateCode) privateRooms.delete(socket.data.privateCode);
    leaveRoom(socket, true);
  });
});
function leaveRoom(socket, notify) {
  const room = rooms.get(socket.data.roomId);
  if (!room) return;
  rooms.delete(room.id);
  for (const peer of room.sockets) {
    peer.leave(room.id);
    delete peer.data.roomId;
    delete peer.data.side;
    if (notify && peer.id !== socket.id && peer.connected) peer.emit('opponent_left');
  }
}

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'), err => { if (err) next(err); });
});
server.listen(PORT, () => {
  console.log(`Tennis Rivals running on port ${PORT}`);
  if (!ADMIN_PASSWORD) console.warn('ADMIN_PASSWORD is not set. Configure it in the hosting environment to enable the admin panel.');
});
