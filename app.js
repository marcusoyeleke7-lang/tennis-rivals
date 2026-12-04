(() => {
  const $ = (id) => document.getElementById(id);
  const state = { token: localStorage.getItem('tr_token') || '', adminToken: '', user: null, guest: false, register: false, socket: null, game: null, mode: 'bot', matchWon: false, rewardHandled: false, opponentName: 'RIVAL' };
  const STARTER = { id: 'starter', name: 'Club Starter', price: 0, power: 1, control: 1, speed: 1, rarity: 'Common', color: '#e2e8f0' };
  const fallbackRackets = [
    STARTER,
    { id: 'comet', name: 'Comet Carbon', price: 350, power: 2, control: 1, speed: 1, rarity: 'Rare', color: '#5eead4' },
    { id: 'volt', name: 'Volt Striker', price: 600, power: 3, control: 1, speed: 1, rarity: 'Epic', color: '#facc15' },
    { id: 'aurora', name: 'Aurora Pro', price: 850, power: 2, control: 3, speed: 2, rarity: 'Epic', color: '#c084fc' },
    { id: 'phantom', name: 'Phantom X', price: 1200, power: 3, control: 2, speed: 3, rarity: 'Legendary', color: '#fb7185' }
  ];
  let toastTimer;

  async function api(url, options = {}, token = state.token) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(url, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }
  function toast(message) {
    const el = $('toast'); el.textContent = message; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }
  function setUser(user) {
    state.user = user;
    if (!user) return;
    $('top-coins').textContent = user.coins;
    $('shop-coins').textContent = user.coins;
    $('avatar-initial').textContent = user.username.slice(0, 1).toUpperCase();
    $('mini-avatar').textContent = user.username.slice(0, 1).toUpperCase();
    $('mini-name').textContent = user.username;
    $('mini-level').textContent = `LEVEL ${user.level || 1} · ${levelTitle(user.level || 1)}`;
    $('level-ring').textContent = user.level || 1;
    $('profile-large-avatar').textContent = user.username.slice(0, 1).toUpperCase();
    $('profile-name').textContent = user.username;
    $('profile-wins').textContent = user.wins || 0;
    $('profile-losses').textContent = user.losses || 0;
    $('profile-xp').textContent = user.xp || 0;
    $('profile-coins').textContent = user.coins || 0;
  }
  function levelTitle(level) { return level >= 20 ? 'COURT LEGEND' : level >= 10 ? 'ACE' : level >= 5 ? 'RISING STAR' : level >= 2 ? 'CLUB PLAYER' : 'ROOKIE'; }
  function showAuthError(message) { $('auth-error').textContent = message || ''; }
  function authScreen() { $('auth-screen').classList.remove('hidden'); $('app-shell').classList.add('hidden'); }
  function showApp() { $('auth-screen').classList.add('hidden'); $('app-shell').classList.remove('hidden'); setUser(state.user); goView('home'); }

  $('auth-switch').addEventListener('click', () => {
    state.register = !state.register;
    $('auth-title').textContent = state.register ? 'Create your player' : 'Sign in to play';
    $('auth-subtitle').textContent = state.register ? 'Pick a name. Your journey starts now.' : 'Your next rivalry starts right here.';
    $('auth-submit').innerHTML = state.register ? 'CREATE PLAYER <span>↗</span>' : 'ENTER THE COURT <span>↗</span>';
    $('auth-switch-label').textContent = state.register ? 'Already have an account?' : 'New to Tennis Rivals?';
    $('auth-switch').textContent = state.register ? 'Sign in' : 'Create an account';
    $('auth-password').autocomplete = state.register ? 'new-password' : 'current-password';
    showAuthError('');
  });
  $('auth-form').addEventListener('submit', async (event) => {
    event.preventDefault(); showAuthError('');
    const username = $('auth-username').value.trim(), password = $('auth-password').value;
    $('auth-submit').disabled = true;
    try {
      const data = await api(state.register ? '/api/register' : '/api/login', { method: 'POST', body: JSON.stringify({ username, password }) }, '');
      state.token = data.token; state.guest = false; localStorage.setItem('tr_token', state.token); setUser(data.user); showApp();
      toast(state.register ? 'Player created. Welcome to the club!' : `Welcome back, ${data.user.username}.`);
    } catch (e) { showAuthError(e.message); }
    finally { $('auth-submit').disabled = false; }
  });
  $('guest-play').addEventListener('click', () => {
    state.guest = true; state.token = '';
    state.user = { id: 'guest', username: 'Guest Player', coins: 300, xp: 0, level: 1, wins: 0, losses: 0, inventory: ['starter'], equipped: 'starter', racket: STARTER };
    showApp(); toast('Guest demo ready. Create an account to save your progress.');
  });

  async function bootstrap() {
    if (state.token) {
      try { const data = await api('/api/me'); setUser(data.user); showApp(); return; }
      catch { localStorage.removeItem('tr_token'); state.token = ''; }
    }
    authScreen();
  }

  function goView(view) {
    if (state.game && view !== 'game') destroyGame();
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active-view'));
    const target = $(`view-${view}`); if (target) target.classList.add('active-view');
    document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    if (view === 'shop') renderShop();
    if (view === 'rankings') loadRankings();
    if (view === 'profile') setUser(state.user);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  document.querySelectorAll('.nav-item').forEach(button => button.addEventListener('click', () => goView(button.dataset.view)));
  document.querySelectorAll('[data-go]').forEach(button => button.addEventListener('click', () => goView(button.dataset.go)));
  $('profile-button').addEventListener('click', () => goView('profile'));
  $('sign-out').addEventListener('click', () => {
    destroyGame(); if (state.socket) { state.socket.disconnect(); state.socket = null; }
    state.token = ''; state.guest = false; state.user = null; localStorage.removeItem('tr_token'); authScreen(); toast('Signed out. See you on court.');
  });

  function getRacket() {
    if (!state.user) return STARTER;
    return state.user.racket || fallbackRackets.find(r => r.id === state.user.equipped) || STARTER;
  }
  async function renderShop() {
    let rackets = fallbackRackets;
    try { rackets = (await api('/api/shop', {}, '')).rackets; } catch { /* demo still shows the rackets */ }
    $('shop-coins').textContent = state.user.coins;
    $('racket-grid').innerHTML = rackets.map(r => {
      const owned = (state.user.inventory || ['starter']).includes(r.id);
      const equipped = state.user.equipped === r.id;
      const stats = [['POWER', r.power, 'var(--lime)'], ['CONTROL', r.control, 'var(--cyan)'], ['SPEED', r.speed, 'var(--orange)']];
      return `<article class="racket-card ${equipped ? 'equipped' : ''}">
        <div class="racket-visual" style="--racket-color:${r.color}"><span class="rarity">${r.rarity.toUpperCase()}</span><div class="racket-drawing"></div></div>
        <div class="racket-card-body"><div class="racket-card-title"><h3>${escapeHtml(r.name)}</h3>${equipped ? '<span class="owned-mark">EQUIPPED ✓</span>' : owned ? '<span class="owned-mark">OWNED</span>' : ''}</div><p>${r.power >= 3 ? 'Built to hit hard and finish points.' : r.control >= 3 ? 'A precision frame for smarter placement.' : r.speed >= 3 ? 'Lightweight feel for quick court coverage.' : 'A balanced frame for all-court play.'}</p>
          <div class="racket-stats">${stats.map(([label, value, color]) => `<div class="racket-stat"><span>${label}</span><div class="stat-track"><i style="width:${value / 4 * 100}%;--stat-color:${color}"></i></div><b>${value}</b></div>`).join('')}</div>
          <div class="racket-buy-row"><span class="racket-price">${owned ? 'UNLOCKED' : `✦ ${r.price}`}</span><button class="btn ${equipped ? 'btn-ghost' : 'btn-primary'}" data-racket-action="${owned ? 'equip' : 'buy'}" data-racket="${r.id}" ${equipped ? 'disabled' : ''}>${equipped ? 'EQUIPPED' : owned ? 'EQUIP' : 'UNLOCK ↗'}</button></div>
        </div></article>`;
    }).join('');
    document.querySelectorAll('[data-racket-action]').forEach(button => button.addEventListener('click', () => handleRacket(button.dataset.racketAction, button.dataset.racket)));
  }
  async function handleRacket(action, id) {
    if (state.guest || !state.token) { toast('Create an account to save racket upgrades.'); return; }
    try {
      const data = await api(action === 'buy' ? '/api/shop/buy' : '/api/shop/equip', { method: 'POST', body: JSON.stringify({ item: id }) });
      setUser(data.user); renderShop(); toast(data.message || 'Racket equipped.');
    } catch (e) { toast(e.message); }
  }
  async function loadRankings() {
    try {
      const data = await api('/api/leaderboard', {}, '');
      $('ranking-rows').innerHTML = data.players.length ? data.players.map((p, index) => `<div class="ranking-row"><div class="rank-person"><span class="rank-medal">${index + 1}</span><span class="rank-name"><b>${escapeHtml(p.username)}</b><small>LEVEL ${p.level}</small></span></div><b>${p.wins}</b><span>${p.losses}</span><span>LVL ${p.level}</span></div>`).join('') : '<div class="empty-state">No players yet. Be the first to enter the rankings.</div>';
    } catch { $('ranking-rows').innerHTML = '<div class="empty-state">Leaderboard is unavailable right now.</div>'; }
  }
  function escapeHtml(value) { return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  $('play-bot').addEventListener('click', () => startGame('bot', { difficulty: $('bot-difficulty').value }));
  $('quick-match').addEventListener('click', beginQuickMatch);
  $('create-room').addEventListener('click', () => { $('room-modal').classList.remove('hidden'); $('created-room').classList.add('hidden'); $('room-error').textContent = ''; connectSocket().then(s => s.emit('create_private')).catch(e => $('room-error').textContent = e.message); });
  $('join-room').addEventListener('click', () => {
    const code = $('join-code').value.trim().toUpperCase();
    if (code.length !== 6) { $('room-error').textContent = 'Enter the 6-character room code.'; return; }
    connectSocket().then(s => s.emit('join_private', { code })).catch(e => $('room-error').textContent = e.message);
  });
  $('join-code').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); });
  $('copy-room').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('room-code').textContent); toast('Room code copied.'); }
    catch { toast(`Room code: ${$('room-code').textContent}`); }
  });
  document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => $(button.dataset.close).classList.add('hidden')));
  document.querySelectorAll('.modal').forEach(modal => modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); }));

  function connectSocket() {
    return new Promise((resolve, reject) => {
      if (!state.token || state.guest) { reject(new Error('Sign in to use online multiplayer.')); return; }
      if (!state.socket) {
        state.socket = window.io({ auth: { token: state.token }, transports: ['websocket', 'polling'] });
        state.socket.on('match_found', data => startOnlineMatch(data));
        state.socket.on('private_created', data => { $('created-room').classList.remove('hidden'); $('room-code').textContent = data.code; });
        state.socket.on('queue_joined', data => { $('match-status').textContent = data.message || 'SEARCHING…'; toast('Searching for an opponent…'); });
        state.socket.on('match_error', data => { $('room-error').textContent = data.message; toast(data.message); });
        state.socket.on('opponent_left', () => { if (state.mode === 'online' && state.game && !state.rewardHandled) { const you = Number($('score-you').textContent) || 0; const them = Number($('score-opponent').textContent) || 0; const ended = Math.max(you, them) >= 5; const won = ended ? you > them : true; toast(ended ? 'Rivalry complete.' : 'Your opponent disconnected. Match awarded to you.'); finishMatch({ won, score: { you, opponent: them } }); } });
        state.socket.on('connect_error', error => { toast(error.message || 'Could not connect to multiplayer server.'); });
      }
      const s = state.socket;
      if (s.connected) resolve(s);
      else {
        const onConnect = () => { s.off('connect_error', onError); resolve(s); };
        const onError = err => { s.off('connect', onConnect); reject(new Error(err.message || 'Online connection failed.')); };
        s.once('connect', onConnect); s.once('connect_error', onError); s.connect();
      }
    });
  }
  async function beginQuickMatch() {
    try { const socket = await connectSocket(); socket.emit('quick_match'); $('match-status').textContent = 'SEARCHING…'; toast('Looking for your next rival…'); }
    catch (e) { toast(e.message); }
  }
  function startOnlineMatch(data) {
    $('room-modal').classList.add('hidden');
    $('match-status').textContent = 'LIVE MATCH';
    startGame('online', { side: data.side, opponent: data.opponent, roomId: data.roomId });
    toast(`Matched with ${data.opponent}!`);
  }

  function startGame(mode, options = {}) {
    destroyGame();
    state.mode = mode; state.rewardHandled = false; state.opponentName = mode === 'online' ? options.opponent : ({ rookie: 'Rookie Bot', club: 'Club Ace', pro: 'Pro Machine', legend: 'Court Legend' })[options.difficulty || 'club'];
    goView('game');
    $('match-mode-label').textContent = mode === 'online' ? 'ONLINE 1V1' : `BOT MATCH · ${(options.difficulty || 'club').toUpperCase()}`;
    $('score-you-name').textContent = state.user.username.slice(0, 10).toUpperCase();
    $('score-opponent-name').textContent = String(state.opponentName).slice(0, 10).toUpperCase();
    $('score-you').textContent = '0'; $('score-opponent').textContent = '0';
    $('match-status').textContent = 'FIRST TO 5 POINTS';
    $('court-message').textContent = 'GET READY';
    const onlineSocket = mode === 'online' ? state.socket : null;
    const gameOptions = { mode, difficulty: options.difficulty || 'club', side: options.side, socket: onlineSocket, racket: getRacket(), powerType: $('power-select').value, onFinish: result => finishMatch(result) };
    requestAnimationFrame(() => {
      if (!$('court')) return;
      state.game = window.createTennisRivalsGame($('court'), gameOptions);
    });
  }
  function destroyGame() {
    if (state.game) { state.game.destroy(); state.game = null; }
  }
  $('leave-game').addEventListener('click', () => leaveCurrentMatch());
  $('forfeit-match').addEventListener('click', () => {
    if (!state.game) return;
    if (state.mode === 'online') state.socket?.emit('leave_match');
    state.game.finished = true; finishMatch({ won: false, score: { you: 0, opponent: 5 } });
  });
  function leaveCurrentMatch() {
    if (state.mode === 'online') state.socket?.emit('leave_match');
    destroyGame(); goView('home');
  }
  async function finishMatch(result) {
    if (state.rewardHandled) return;
    state.rewardHandled = true;
    state.matchWon = Boolean(result.won);
    if (state.mode === 'online') state.socket?.emit('leave_match');
    let rewards = { coins: result.won ? 55 : 25, xp: result.won ? 85 : 40 };
    if (state.token && !state.guest) {
      try { const data = await api('/api/match/reward', { method: 'POST', body: JSON.stringify({ won: Boolean(result.won) }) }); setUser(data.user); rewards = { coins: data.coins, xp: data.xp }; }
      catch (e) { toast(e.message); }
    } else {
      state.user.coins += rewards.coins; state.user.xp += rewards.xp; state.user.level = Math.floor(state.user.xp / 250) + 1; setUser(state.user);
    }
    $('result-eyebrow').textContent = state.mode === 'online' ? 'ONLINE RIVALRY COMPLETE' : 'MATCH COMPLETE';
    $('result-title').innerHTML = result.won ? 'You <em>won!</em>' : 'Good <em>match.</em>';
    $('result-copy').textContent = result.won ? 'Big performance. Your rewards are ready.' : 'Every rally is practice. Get back out there.';
    $('result-coins').textContent = `+${rewards.coins}`; $('result-xp').textContent = `+${rewards.xp}`;
    $('result-modal').classList.remove('hidden');
  }
  $('result-home').addEventListener('click', () => { $('result-modal').classList.add('hidden'); destroyGame(); goView('home'); });

  $('daily-reward').addEventListener('click', async () => {
    if (state.guest || !state.token) { toast('Sign in to claim and save daily coins.'); return; }
    try { const data = await api('/api/daily', { method: 'POST', body: '{}' }); setUser(data.user); toast(data.message); }
    catch (e) { toast(e.message); }
  });
  $('power-info').addEventListener('click', () => toast('Land rallies to charge energy. Choose Lightning, Curveball or Turbo Dash before a match; press E at 100%.'));

  // Admin routes are separate from player tokens and the secret stays on the server.
  $('admin-launch').addEventListener('click', () => { $('admin-modal').classList.remove('hidden'); $('admin-login-view').classList.remove('hidden'); $('admin-dashboard').classList.add('hidden'); $('admin-error').textContent = ''; });
  $('admin-login-form').addEventListener('submit', async e => {
    e.preventDefault(); $('admin-error').textContent = '';
    try { const data = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: $('admin-password').value }) }, ''); state.adminToken = data.token; $('admin-login-view').classList.add('hidden'); $('admin-dashboard').classList.remove('hidden'); await loadAdmin(); }
    catch (err) { $('admin-error').textContent = err.message; }
  });
  async function loadAdmin() {
    try {
      const [stats, list] = await Promise.all([api('/api/admin/stats', {}, state.adminToken), api('/api/admin/players', {}, state.adminToken)]);
      $('admin-players-count').textContent = stats.players; $('admin-wins-count').textContent = stats.wins; $('admin-coins-count').textContent = stats.coins; $('admin-banned-count').textContent = stats.banned;
      $('admin-player-list').innerHTML = list.players.length ? list.players.map(p => `<div class="admin-player-row"><div><b>${escapeHtml(p.username)} ${p.banned ? '<span style="color:#ff8189">· BANNED</span>' : ''}</b><small>Level ${Math.floor(p.xp / 250) + 1} · ${p.coins} coins · ${p.wins} wins</small></div><div class="admin-player-actions"><button data-admin="coins" data-id="${p.id}">+ COINS</button><button class="ban" data-admin="ban" data-id="${p.id}" data-banned="${p.banned ? '1' : '0'}">${p.banned ? 'UNBAN' : 'BAN'}</button></div></div>`).join('') : '<div class="empty-state">No registered players yet.</div>';
      document.querySelectorAll('[data-admin]').forEach(button => button.addEventListener('click', async () => {
        try {
          if (button.dataset.admin === 'coins') {
            const amount = Number(prompt('How many coins should this player receive? (Use a negative number to remove coins.)', '100'));
            if (!Number.isFinite(amount) || amount === 0) return;
            await api(`/api/admin/players/${button.dataset.id}/coins`, { method: 'POST', body: JSON.stringify({ amount }) }, state.adminToken);
            toast('Player coins updated.');
          } else {
            const banned = button.dataset.banned !== '1';
            await api(`/api/admin/players/${button.dataset.id}/ban`, { method: 'POST', body: JSON.stringify({ banned }) }, state.adminToken);
            toast(banned ? 'Player banned.' : 'Player unbanned.');
          }
          loadAdmin();
        } catch (err) { toast(err.message); }
      }));
    } catch (e) { toast(e.message); state.adminToken = ''; $('admin-dashboard').classList.add('hidden'); $('admin-login-view').classList.remove('hidden'); }
  }
  $('refresh-admin').addEventListener('click', loadAdmin);

  // Restore a saved login or open guest mode.
  bootstrap();
})();
