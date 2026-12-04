import * as THREE from 'three';

class TennisRivalsGame {
  constructor(container, options = {}) {
    this.container = container;
    this.options = options;
    this.mode = options.mode || 'bot';
    this.difficulty = options.difficulty || 'club';
    this.powerType = options.powerType || 'lightning';
    this.dashUntil = 0;
    this.socket = options.socket || null;
    this.isHost = this.mode !== 'online' || options.side === 0;
    this.running = true;
    this.keys = new Set();
    this.energy = 0;
    this.powerReady = false;
    this.remotePosition = { x: 0, z: -7.2 };
    this.lastSend = 0;
    this.lastSwing = 0;
    this.pointResetAt = 0;
    this.finished = false;
    this.score = { you: 0, opponent: 0 };
    this.botSpeed = ({ rookie: 2.5, club: 3.25, pro: 4.1, legend: 4.8 })[this.difficulty] || 3.25;
    this.ball = { x: 0, y: 1.2, z: 6.45, vx: 0, vy: 0, vz: 0, active: false, bounces: 0, lastHit: 'you' };
    this.clock = new THREE.Clock();
    this.buildScene();
    this.buildPlayers();
    this.syncBallMesh();
    this.bindEvents();
    this.animate();
    this.showMessage(this.mode === 'online' ? 'ONLINE MATCH · FIRST TO 5' : 'PRESS SPACE TO SERVE');
    setTimeout(() => this.hideLoading(), 450);
  }

  buildScene() {
    const w = Math.max(320, this.container.clientWidth);
    const h = Math.max(320, this.container.clientHeight);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x123d43);
    this.scene.fog = new THREE.Fog(0x123d43, 23, 42);
    this.camera = new THREE.PerspectiveCamera(42, w / h, .1, 100);
    this.camera.position.set(0, 14.3, 19.5);
    this.camera.lookAt(0, 0, 0);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.container.appendChild(this.renderer.domElement);

    const hemi = new THREE.HemisphereLight(0xc6fff1, 0x193b35, 2.0);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(-6, 14, 9); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -12; key.shadow.camera.right = 12; key.shadow.camera.top = 16; key.shadow.camera.bottom = -16;
    this.scene.add(key);
    const rim = new THREE.PointLight(0x8af1da, 30, 20); rim.position.set(6, 5, -5); this.scene.add(rim);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(28, 32), new THREE.MeshStandardMaterial({ color: 0x17494a, roughness: .95 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -.16; ground.receiveShadow = true; this.scene.add(ground);
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(11.3, 18.7), new THREE.MeshStandardMaterial({ color: 0x155a65, roughness: .8 }));
    apron.rotation.x = -Math.PI / 2; apron.position.y = -.08; apron.receiveShadow = true; this.scene.add(apron);
    const court = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 18), new THREE.MeshStandardMaterial({ color: 0x267e88, roughness: .72 }));
    court.rotation.x = -Math.PI / 2; court.position.y = -.025; court.receiveShadow = true; this.scene.add(court);
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xe6f5d8, roughness: .75 });
    const line = (x, z, width, depth) => { const m = new THREE.Mesh(new THREE.BoxGeometry(width, .026, depth), lineMat); m.position.set(x, .005, z); m.receiveShadow = true; this.scene.add(m); };
    line(0, -8.65, 9.2, .075); line(0, 8.65, 9.2, .075);
    line(-4.55, 0, .075, 17.3); line(4.55, 0, .075, 17.3);
    line(-4.05, 0, .045, 17.3); line(4.05, 0, .045, 17.3);
    line(0, -4.15, 8.1, .065); line(0, 4.15, 8.1, .065);
    line(0, 0, .055, 8.3);
    // Net posts, top tape and a fine mesh give the court depth without obscuring the ball.
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe5f2d9, metalness: .25, roughness: .4 });
    for (const x of [-4.72, 4.72]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(.055, .07, 1.05, 10), postMat); post.position.set(x, .53, 0); post.castShadow = true; this.scene.add(post); }
    const netMat = new THREE.MeshStandardMaterial({ color: 0x18383a, roughness: .95, transparent: true, opacity: .86, side: THREE.DoubleSide });
    const net = new THREE.Mesh(new THREE.PlaneGeometry(9.35, .88, 22, 5), netMat); net.position.set(0, .48, 0); this.scene.add(net);
    const tape = new THREE.Mesh(new THREE.BoxGeometry(9.4, .08, .09), new THREE.MeshStandardMaterial({ color: 0xe9f0db })); tape.position.set(0, .94, 0); this.scene.add(tape);
    for (let x = -4.5; x <= 4.5; x += .42) { const v = new THREE.Mesh(new THREE.BoxGeometry(.012, .82, .012), new THREE.MeshBasicMaterial({ color: 0xa8c8bb, transparent: true, opacity: .5 })); v.position.set(x, .47, 0); this.scene.add(v); }
    for (let y = .1; y < .9; y += .17) { const v = new THREE.Mesh(new THREE.BoxGeometry(9.2, .012, .012), new THREE.MeshBasicMaterial({ color: 0xa8c8bb, transparent: true, opacity: .5 })); v.position.set(0, y, 0); this.scene.add(v); }
    // Minimal stadium lights in the distance.
    for (const x of [-8, 8]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(.09, .13, 7, 8), new THREE.MeshStandardMaterial({ color: 0x2c5451 })); pole.position.set(x, 3.4, -8); this.scene.add(pole); const lamp = new THREE.PointLight(0xb8f5dc, 14, 12); lamp.position.set(x, 7, -8); this.scene.add(lamp); }

    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(.19, 20, 16), new THREE.MeshStandardMaterial({ color: 0xd5ff57, roughness: .42, emissive: 0x485d10, emissiveIntensity: .3 }));
    this.ballMesh.castShadow = true; this.scene.add(this.ballMesh);
    this.ballGlow = new THREE.PointLight(0xcaff5e, 1.8, 3); this.scene.add(this.ballGlow);
    this.trail = [];
    this.trailGroup = new THREE.Group(); this.scene.add(this.trailGroup);
    this.resizeObserver = new ResizeObserver(() => this.resize()); this.resizeObserver.observe(this.container);
  }

  createPlayer(color, racketColor, facing = -1) {
    const group = new THREE.Group();
    const jerseyMat = new THREE.MeshStandardMaterial({ color, roughness: .62 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: 0x102e34, roughness: .78 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xc68e69, roughness: .85 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(.34, .66, 5, 9), jerseyMat); body.position.y = 1.02; body.castShadow = true; group.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(.23, 16, 14), skinMat); head.position.y = 1.65; head.castShadow = true; group.add(head);
    const shorts = new THREE.Mesh(new THREE.CylinderGeometry(.34, .38, .42, 12), shortsMat); shorts.position.y = .43; shorts.castShadow = true; group.add(shorts);
    const limbMat = new THREE.MeshStandardMaterial({ color: 0x1b393b, roughness: .8 });
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(.105, .54, 4, 7), limbMat); leg.position.set(side * .17, .11, 0); leg.castShadow = true; group.add(leg);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(.09, .46, 4, 7), skinMat); arm.position.set(side * .42, 1.05, 0); arm.rotation.z = side * -.25; arm.castShadow = true; group.add(arm);
    }
    const racket = new THREE.Group();
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(.32, .045, 8, 28), new THREE.MeshStandardMaterial({ color: racketColor, metalness: .25, roughness: .3, emissive: racketColor, emissiveIntensity: .13 }));
    hoop.position.y = .26; racket.add(hoop);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(.045, .05, .56, 8), new THREE.MeshStandardMaterial({ color: 0xe3e7cc })); grip.position.y = -.17; racket.add(grip);
    const strings = new THREE.Group();
    for (let i = -2; i <= 2; i++) {
      const v = new THREE.Mesh(new THREE.BoxGeometry(.009, .5, .008), new THREE.MeshBasicMaterial({ color: 0xe8f5db, transparent: true, opacity: .62 })); v.position.x = i * .095; v.position.y = .25; racket.add(v);
      const h = new THREE.Mesh(new THREE.BoxGeometry(.5, .009, .008), new THREE.MeshBasicMaterial({ color: 0xe8f5db, transparent: true, opacity: .62 })); h.position.y = .25 + i * .095; racket.add(h);
    }
    racket.position.set(.55, 1.03, -.02); racket.rotation.z = -.25; group.add(racket);
    group.userData.racket = racket; group.userData.facing = facing; group.userData.swingUntil = 0;
    return group;
  }

  buildPlayers() {
    const racket = this.options.racket || { power: 1, control: 1, speed: 1, color: '#d8e9dc' };
    const localColor = this.options.playerColor || 0xb8e96d;
    this.player = this.createPlayer(localColor, new THREE.Color(racket.color || '#d8e9dc'));
    this.player.position.set(0, 0, 7.25); this.scene.add(this.player);
    this.opponent = this.createPlayer(this.mode === 'online' ? 0xf39a75 : 0x74d5c5, 0xffb77b, 1);
    this.opponent.position.set(0, 0, -7.25); this.opponent.rotation.y = Math.PI; this.scene.add(this.opponent);
    this.racketStats = racket;
    this.playerSpeed = 5.3 + ((racket.speed || 1) - 1) * .45;
  }

  bindEvents() {
    this.onKeyDown = e => {
      if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (e.code === 'Space' && !e.repeat) this.swing();
      if (e.code === 'KeyE' && !e.repeat) this.activatePower();
    };
    this.onKeyUp = e => this.keys.delete(e.code);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.onOpponentState = data => this.receiveOpponentState(data);
    this.onOpponentLeft = () => { if (this.mode === 'online' && !this.finished) this.showMessage('OPPONENT DISCONNECTED'); };
    if (this.socket) {
      this.socket.on('opponent_state', this.onOpponentState);
      this.socket.on('opponent_left', this.onOpponentLeft);
    }
  }

  receiveOpponentState(data) {
    if (data.position) {
      this.remotePosition.x = Number(data.position.x) || 0;
      this.remotePosition.z = -(Number(data.position.z) || 7.2);
      this.opponent.position.x = this.remotePosition.x;
      this.opponent.position.z = this.remotePosition.z;
      this.opponent.rotation.y = Math.PI;
    }
    if (data.swing && this.isHost) this.tryRemoteHit(data.power);
    if (!this.isHost && data.ball) {
      this.ball = { ...data.ball, z: -data.ball.z, vz: -data.ball.vz };
      this.syncBallMesh();
    }
    if (!this.isHost && data.score) {
      this.score.you = data.score.opponent;
      this.score.opponent = data.score.you;
      this.updateScore();
      if (Math.max(this.score.you, this.score.opponent) >= 5 && !this.finished) { this.finished = true; this.finish(this.score.you > this.score.opponent); }
    }
  }

  resize() {
    if (!this.renderer) return;
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer.setSize(w, h);
  }
  hideLoading() { const el = document.getElementById('court-loading'); if (el) { el.style.opacity = '0'; setTimeout(() => el.remove(), 550); } }
  showMessage(message) { const el = document.getElementById('court-message'); if (el) el.textContent = message; }
  updateScore() {
    const you = document.getElementById('score-you'), opp = document.getElementById('score-opponent');
    if (you) you.textContent = this.score.you;
    if (opp) opp.textContent = this.score.opponent;
  }
  setEnergy(value) {
    this.energy = Math.max(0, Math.min(100, value));
    const fill = document.getElementById('energy-fill'); if (fill) fill.style.width = `${this.energy}%`;
  }
  activatePower() {
    if (this.energy < 100) { this.showMessage('ENERGY NEEDS TO REACH 100%'); return; }
    if (this.powerType === 'dash') { this.dashUntil = Date.now() + 3000; this.setEnergy(0); this.showMessage('TURBO DASH · MOVE!'); return; }
    this.powerReady = true; this.showMessage(this.powerType === 'curve' ? 'CURVEBALL READY · SWING!' : 'LIGHTNING SHOT READY · SWING!');
  }
  swing() {
    if (this.finished || Date.now() - this.lastSwing < 280) return;
    this.lastSwing = Date.now();
    this.player.userData.swingUntil = performance.now() + 260;
    if (!this.isHost && this.mode === 'online') {
      const power = this.powerReady ? this.powerType : null;
      this.socket?.emit('match_state', { position: { x: this.player.position.x, z: this.player.position.z }, swing: true, power });
      if (power) { this.powerReady = false; this.setEnergy(0); }
      this.showMessage(power ? `${power.toUpperCase()}!` : 'SWING!'); return;
    }
    if (!this.ball.active) { this.launchShot('you', true); return; }
    const dx = this.ball.x - this.player.position.x;
    const dz = this.ball.z - this.player.position.z;
    if (Math.hypot(dx, dz) < 2.2 && this.ball.vz > -.8 && this.ball.y < 3.1) this.launchShot('you', false);
    else this.showMessage('MOVE CLOSER TO THE BALL');
  }

  launchShot(side, serve = false, fromRemote = false, remotePower = null) {
    const hitter = side === 'you' ? this.player : this.opponent;
    const isYou = side === 'you';
    const stats = isYou ? this.racketStats : { power: 1, control: 1 };
    const activePower = isYou ? (this.powerReady ? this.powerType : null) : remotePower;
    const mult = 1 + ((stats.power || 1) - 1) * .12 + (activePower === 'lightning' ? .65 : 0);
    const targetZ = isYou ? -1 : 1;
    const baseX = isYou ? -hitter.position.x * .42 : -hitter.position.x * .42;
    const error = isYou ? (Math.random() - .5) * (.75 / (stats.control || 1)) : (Math.random() - .5) * .65;
    this.ball.x = hitter.position.x + (isYou ? .3 : -.3);
    this.ball.y = Math.max(1.05, this.ball.y);
    this.ball.z = hitter.position.z + (isYou ? -.15 : .15);
    this.ball.vx = THREE.MathUtils.clamp(baseX + error, -2.8, 2.8);
    this.ball.vy = activePower === 'lightning' ? 6.4 : 5.1;
    this.ball.curve = activePower === 'curve' ? (Math.random() > .5 ? 1 : -1) * (isYou ? 3.1 : -3.1) : 0;
    this.ball.vz = targetZ * (serve ? 7.8 : (7.2 + (stats.power || 1) * .35)) * mult;
    this.ball.active = true; this.ball.bounces = 0; this.ball.lastHit = side;
    if (isYou && !this.powerReady) this.setEnergy(this.energy + 18);
    if (activePower && isYou) { this.powerReady = false; this.setEnergy(0); this.showMessage(activePower === 'curve' ? 'CURVEBALL!' : '⚡ LIGHTNING SHOT!'); }
    else if (activePower === 'curve') this.showMessage('CURVEBALL!');
    else if (activePower === 'lightning') this.showMessage('⚡ LIGHTNING SHOT!');
    else this.showMessage(serve ? 'SERVE!' : (isYou ? 'NICE SHOT!' : 'RALLY ON!'));
    if (isYou && this.mode === 'online' && this.isHost) this.syncToOpponent(true);
  }

  tryRemoteHit(power = null) {
    if (!this.isHost || !this.ball.active || this.finished) return;
    const dx = this.ball.x - this.opponent.position.x;
    const dz = this.ball.z - this.opponent.position.z;
    if (Math.hypot(dx, dz) < 2.45 && this.ball.vz < .8 && this.ball.y < 3.2) this.launchShot('opponent', false, true, power);
  }

  updatePlayer(dt) {
    let x = 0, z = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    const len = Math.hypot(x, z) || 1;
    let speed = this.playerSpeed;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) speed *= 1.32;
    if (Date.now() < this.dashUntil) speed *= 1.8;
    this.player.position.x = THREE.MathUtils.clamp(this.player.position.x + (x / len) * speed * dt, -4.15, 4.15);
    this.player.position.z = THREE.MathUtils.clamp(this.player.position.z + (z / len) * speed * dt, 1.2, 8.1);
    if (x || z) this.player.rotation.y = Math.atan2(x, -z) * .28;
    else this.player.rotation.y *= .92;
  }

  updateBot(dt) {
    if (this.mode !== 'bot' || !this.isHost || !this.ball.active || this.finished) return;
    const targetX = THREE.MathUtils.clamp(this.ball.x + this.ball.vx * .12, -4.0, 4.0);
    const targetZ = THREE.MathUtils.clamp(this.ball.z - .45, -8, -1.45);
    const dx = targetX - this.opponent.position.x, dz = targetZ - this.opponent.position.z;
    const d = Math.hypot(dx, dz);
    if (d > .05) { const step = Math.min(d, this.botSpeed * dt); this.opponent.position.x += dx / d * step; this.opponent.position.z += dz / d * step; }
    if (this.ball.vz < .5 && Math.hypot(this.ball.x - this.opponent.position.x, this.ball.z - this.opponent.position.z) < 1.65 && this.ball.y < 2.8) {
      this.opponent.userData.swingUntil = performance.now() + 240;
      this.launchShot('opponent');
    }
  }

  updateBall(dt) {
    if (!this.ball.active || !this.isHost || this.finished) return;
    this.ball.vy -= 10.5 * dt;
    if (this.ball.curve) { this.ball.vx += this.ball.curve * dt; this.ball.curve *= .985; if (Math.abs(this.ball.curve) < .08) this.ball.curve = 0; }
    this.ball.x += this.ball.vx * dt; this.ball.y += this.ball.vy * dt; this.ball.z += this.ball.vz * dt;
    // A low ball that reaches the net loses speed and drops back toward the hitter.
    if (Math.abs(this.ball.z) < .12 && this.ball.y < .93) {
      this.ball.vz *= -.34; this.ball.vy = Math.max(1, this.ball.vy * .45); this.ball.vx *= .65;
    }
    if (this.ball.y <= .2) {
      this.ball.y = .2;
      const inCourt = Math.abs(this.ball.x) <= 4.55 && Math.abs(this.ball.z) <= 8.7;
      if (!inCourt) { this.awardPoint(this.ball.lastHit === 'you' ? 'opponent' : 'you'); return; }
      if (this.ball.bounces === 0) {
        this.ball.bounces = 1; this.ball.vy = Math.abs(this.ball.vy) * .57; this.ball.vx *= .76; this.ball.vz *= .78;
      } else {
        this.awardPoint(this.ball.lastHit === 'you' ? 'you' : 'opponent'); return;
      }
    }
    if (Math.abs(this.ball.z) > 9.3 || Math.abs(this.ball.x) > 5.0) {
      this.awardPoint(this.ball.lastHit === 'you' ? 'opponent' : 'you'); return;
    }
    this.syncBallMesh();
    if (this.ball.lastHit === 'opponent' && this.ball.vz > 0 && Math.hypot(this.ball.x - this.player.position.x, this.ball.z - this.player.position.z) < 1.7 && this.ball.y < 2.4) {
      // Give the player a fair contact window; SPACE is still required to hit.
      this.showMessage('BALL IN RANGE · SWING!');
    }
  }

  syncBallMesh() {
    this.ballMesh.position.set(this.ball.x, this.ball.y, this.ball.z);
    this.ballGlow.position.set(this.ball.x, this.ball.y + .2, this.ball.z);
  }

  awardPoint(winner) {
    if (this.finished) return;
    if (winner === 'you') this.score.you++; else this.score.opponent++;
    this.updateScore(); this.setEnergy(this.energy + 18);
    this.showMessage(winner === 'you' ? 'POINT · YOU!' : 'POINT · RIVAL!');
    this.ball.active = false; this.ball.x = 0; this.ball.y = 1.2; this.ball.z = 6.45; this.ball.vx = 0; this.ball.vy = 0; this.ball.vz = 0; this.ball.curve = 0;
    this.syncBallMesh();
    if (Math.max(this.score.you, this.score.opponent) >= 5) {
      this.finished = true;
      if (this.mode === 'online' && this.isHost) this.syncToOpponent(true);
      setTimeout(() => this.finish(this.score.you > this.score.opponent), 850);
      return;
    }
    if (this.mode === 'bot') { this.opponent.position.set(0, 0, -7.25); this.opponent.rotation.y = Math.PI; }
    this.player.position.set(0, 0, 7.25);
    this.pointResetAt = performance.now() + 1100;
    if (this.mode === 'online' && this.isHost) this.syncToOpponent(true);
  }

  finish(won) {
    if (this.options.onFinish) this.options.onFinish({ won, score: { ...this.score } });
    this.showMessage(won ? 'MATCH WON!' : 'MATCH LOST');
  }

  syncToOpponent(includeBall = false) {
    if (!this.socket || this.mode !== 'online' || !this.isHost) return;
    const state = { position: { x: this.player.position.x, z: this.player.position.z }, swing: false, score: { ...this.score } };
    if (includeBall) state.ball = { ...this.ball };
    this.socket.emit('match_state', state);
  }

  updatePlayerAnimation() {
    const now = performance.now();
    for (const p of [this.player, this.opponent]) {
      if (p.userData.swingUntil > now) {
        const t = (p.userData.swingUntil - now) / 260;
        p.userData.racket.rotation.z = -.25 - Math.sin((1 - t) * Math.PI) * 1.35;
      } else p.userData.racket.rotation.z += (-.25 - p.userData.racket.rotation.z) * .22;
    }
  }

  animate = () => {
    if (!this.running) return;
    this.frame = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), .033);
    if (!this.finished) {
      this.updatePlayer(dt);
      if (this.mode === 'bot') this.updateBot(dt);
      if (this.isHost) this.updateBall(dt);
      if (!this.ball.active && this.pointResetAt && performance.now() > this.pointResetAt) {
        this.pointResetAt = 0;
        this.showMessage('PRESS SPACE TO SERVE');
      }
      if (this.isHost && this.mode === 'online' && performance.now() - this.lastSend > 40) {
        this.lastSend = performance.now(); this.syncToOpponent(true);
      } else if (!this.isHost && this.mode === 'online' && performance.now() - this.lastSend > 40) {
        this.lastSend = performance.now(); this.socket?.emit('match_state', { position: { x: this.player.position.x, z: this.player.position.z }, swing: false });
      }
    }
    this.updatePlayerAnimation();
    this.renderer.render(this.scene, this.camera);
  };

  destroy() {
    this.running = false;
    cancelAnimationFrame(this.frame);
    window.removeEventListener('keydown', this.onKeyDown); window.removeEventListener('keyup', this.onKeyUp);
    if (this.socket) { this.socket.off('opponent_state', this.onOpponentState); this.socket.off('opponent_left', this.onOpponentLeft); }
    this.resizeObserver?.disconnect();
    this.renderer?.dispose();
    this.scene?.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { const mats = Array.isArray(o.material) ? o.material : [o.material]; mats.forEach(m => m.dispose()); } });
    this.renderer?.domElement.remove();
  }
}

window.createTennisRivalsGame = (container, options) => new TennisRivalsGame(container, options);
