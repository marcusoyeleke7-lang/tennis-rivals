# Tennis Rivals

A browser-first 3D arcade tennis game starter with bot matches, player accounts, racket unlocks, power shots, rankings, private rooms, quick online matchmaking, and a protected admin dashboard.

## What's included

- 3D court and playable tennis rally built with Three.js.
- Bot opponents with Rookie, Club, Pro and Legend difficulty settings.
- Quick-match matchmaking and 6-character private room codes using Socket.IO.
- Player registration and login, hashed passwords, saved coins/XP/stats, equipped rackets and inventory.
- Five rackets with different power, control and speed attributes.
- Lightning-shot power meter.
- Daily coin reward and match rewards.
- Public player leaderboard.
- Admin login, player list, player coin adjustments, ban/unban and basic game statistics.
- Responsive web interface; no desktop app or local installer is produced.

## Run on a web host

This is a Node.js web app, not a static-only HTML page. The server is required for accounts, saved progress, admin actions and online multiplayer.

1. Put this folder in a Git repository and push it to a hosting provider that supports Node.js web services, WebSockets/Socket.IO and persistent storage.
2. Set the service's build command to `npm install` and start command to `npm start`.
3. Set these private environment variables in the hosting dashboard:
   - `JWT_SECRET`: a long, random secret string.
   - `ADMIN_PASSWORD`: the admin password you chose. Use the password from your setup conversation, but enter it only in the host's private environment settings. Do not put it in a public source file.
   - `DATABASE_PATH`: a file path on the host's persistent disk, for example `/var/data/tennis-rivals.sqlite`.
   - `PORT`: normally supplied automatically by the host; the app defaults to `3000` for local testing.
4. Attach a persistent disk/volume mounted at `/var/data` (or change `DATABASE_PATH` to the mount path your host provides). Without persistent storage, accounts and progress may be lost when the host replaces its instance.
5. Open the deployed service URL. The health endpoint is `/api/health`.

The web service must allow WebSocket connections. A static hosting service by itself cannot run this backend or online matchmaking.

## Optional local development

For development only, copy `.env.example` to `.env`, set `JWT_SECRET`, `ADMIN_PASSWORD` and `DATABASE_PATH`, then run:

```bash
npm install
npm start
```

Open `http://localhost:3000`. This local development option is not required for players; the intended release is a hosted website.

## Controls

- Move: `W`, `A`, `S`, `D` or arrow keys.
- Swing / serve: `Space`.
- Activate a charged Lightning Shot: `E`.
- Sprint: hold `Shift`.

Move into the ball's range and swing when it is coming toward your side. Rally hits and points charge the power meter.

## Important launch notes

- The admin password is intentionally read from a private server environment variable. It is not shipped in browser JavaScript.
- The multiplayer implementation is an early real-time 1v1 foundation. A public launch should include playtesting across multiple browsers/devices, server monitoring, stronger anti-cheat validation and a persistent database backup plan.
- The current physics are arcade-style and simplified rather than a professional tennis simulation.
- The game uses a first-to-five-points match format for faster rounds.
