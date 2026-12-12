# Visitor Photo Slideshow

A QR-based visitor check-in app. A visitor scans a QR code at the gate, enters their **mobile number and name**, ticks a **consent** box and uploads photos. The moment each upload finishes, the photo plays on a **smart-TV / computer display** for a fixed time. If the person has visited before, their **previous photos are replayed** too. The owner has an admin page to review and delete photos.

**Deployed link:** _add your link here (e.g. Render URL) or "local only"_

## Features
- Returning visitors recognised by normalised mobile number (name auto-filled from the number, never exposed in full)
- Real-time slideshow over Server-Sent Events; new photos jump the queue, earlier photos replay afterwards
- JPG, PNG, WEBP, GIF and **HEIC/HEIF** (iPhone) supported; everything is converted to a resized JPEG, EXIF/GPS removed
- Validation by file *content* (magic bytes), 10 MB limit, per-visit photo cap, rate limiting, back-pressure (503) under load
- Consent checkbox stored with timestamp + version, automatic retention purge, admin "delete everything about this person"
- Private photos: only the TV (secret key) or the admin can fetch images
- 26 automated tests (`npm test`)

## Tech stack
Node.js 22.5+ / Express 4, SQLite via Node's built-in `node:sqlite` (nothing to compile), multer, sharp, heic-convert, helmet, express-rate-limit, qrcode, vanilla HTML/JS frontend, `node:test` + supertest.

## Setup
Requires **Node.js 22.5 or newer** (check with `node -v`). The database is built into Node, so `npm install` needs no compiler or Visual Studio build tools.

```bash
git clone <your-repo-url>
cd visitor-photo-slideshow
npm install
cp .env.example .env        # Windows: copy .env.example .env
# edit .env: set ADMIN_PASSWORD, DISPLAY_KEY and PUBLIC_URL
npm start
```
The console prints three links:

| Who | URL |
|---|---|
| Visitors (QR code points here) | `http://<your-ip>:3000/` |
| TV / display | `http://<your-ip>:3000/display?key=<DISPLAY_KEY>` |
| Owner / admin | `http://<your-ip>:3000/admin` (user `admin`, your password) |

1. Put your computer's LAN IP in `PUBLIC_URL` (e.g. `http://192.168.1.20:3000`) so the QR code works from phones on the same Wi-Fi.
2. Open the **display** URL in the smart TV's browser (or a laptop plugged into the TV) and press full screen.
3. Print `http://<your-ip>:3000/qr.png` and stick it at the gate (also shown on the idle TV screen and in admin).

Run tests: `npm test`. Configuration options are documented in `.env.example`.

## Deploying
Any Node host with a **persistent disk** works (Render, Railway, Fly.io, a VPS). Set the env vars from `.env.example`, `TRUST_PROXY=1`, `DATA_DIR` to the mounted disk path, start command `npm start`. Use HTTPS in production (phone cameras and HEIC uploads work either way, but names/photos should not travel in clear text).

## Project layout
```
src/            server code (app, routes, db, utils)
public/ views/  frontend (visitor form, TV display, admin)
tests/          automated tests
ASSUMPTIONS.md  every gap I filled and why
ARCHITECTURE.md stack, data model, diagrams
AI_LOG.md       how AI was directed and corrected
TESTING.md      automated results + manual test plan
```
