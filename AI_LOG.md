<!-- TODO (student): this log must be YOUR honest record. Keep the entries that match what you really did,
     add your own prompts and your own AI mistakes, and make sure you can explain each one in a live demo. -->
# AI Log

Tool used: Claude (Anthropic). Format: prompt -> what the AI did -> what I checked -> outcome.

## 1. Kick-off prompt (design before code)
**Prompt:** "Act as a senior software developer. Build a project for this assignment (visitor photo slideshow): app, run instructions, steps to upload to Git."
**Result:** AI chose Node/Express + SQLite + Server-Sent Events, proposed phone number as visitor identity, and a consent checkbox. I had already decided on Node/Express and a QR-at-the-gate flow with mobile number + name, so I accepted the stack and kept my own rule "one person per mobile number".
**Decision:** I kept SSE instead of WebSockets because the TV only needs one-way updates.

## 2. Returning-visitor identity and privacy
**Prompt/discussion:** How should a returning visitor be identified without a login, and how do we avoid leaking people's names?
**Result:** Normalise numbers (so `98765 43210`, `+91 98765-43210`, `09876543210` match), UNIQUE index in the database, masked name in lookup (`K****`), stored name cannot be overwritten by a later visit.
**Verification:** unit tests for normalisation; API test that a second visit in a different number format is treated as returning.
**Known gap:** number is not verified by OTP. Documented in ASSUMPTIONS.md #2.

## 3. AI mistake: shell brace expansion created the wrong folders
**What happened:** The AI's scaffold command used `mkdir -p src/{routes,utils}` in `/bin/sh`, which does not expand braces. It created a folder literally named `{src` and every following `cat > src/config.js` failed with "Directory nonexistent".
**How I noticed:** error output from the command, and `find .` showed the odd folder.
**Fix:** deleted the folder, created each directory explicitly, re-wrote the files. Lesson: always check that generated files really exist before moving on.

## 4. AI mistake: background processes froze the smoke test
**What happened:** The first live test started the server and `curl -N` (an endless SSE stream) in the background inside one command. The command never returned and was killed after 300 s.
**How I noticed:** the tool reported a timeout and no output.
**Fix:** wrote a small script that starts the server with `nohup`, bounds the stream with `timeout 6`, then kills the server. The test then showed the SSE event arriving after an upload (`event: photo ...`), proving the real-time path works end to end.

## 5. Security review of AI-generated code (caught before it shipped)
**Issue found:** Helmet's default Content-Security-Policy contains `upgrade-insecure-requests`. On a home LAN the TV opens `http://192.168.x.x`, so the browser would try to load CSS/JS over https and the page would look broken.
**Fix:** disabled that single directive in `src/app.js` and documented that HTTPS is recommended when deployed on the internet.
**Related check:** upload auth happens *before* multer buffers the body (`requireVisitToken` runs first), so unauthenticated clients cannot use up memory.

## 6. Concurrency prompt: "what happens when several people upload at once?"
**Result:** SQLite WAL + `busy_timeout`, atomic `UPDATE ... WHERE photo_count < max` for the per-visit cap, a semaphore (2 conversions at a time), an in-flight cap that returns `503 Retry-After`, and automatic retry in the phone page.
**Verification:** tests that fire 12 people in parallel (all stored, all broadcast exactly once), 6 parallel uploads against a cap of 3 (exactly 3 succeed, rejected files are deleted from disk), and three simultaneous first visits with the same number (exactly one visitor row).

## 7. Consent text must match reality
**Issue found:** the consent notice hard-coded "30 days" while retention is configurable, so the privacy promise could become false.
**Fix:** added `GET /api/config` and the form now reads the real retention period and file-size limit from the server.

## 8. AI mistake: a native dependency that did not install on my machine
**What happened:** The AI chose `better-sqlite3` for the database. When I ran `npm start` on my Windows PC with a very new Node.js (v26) it crashed with "Could not locate the bindings file", because that package is a native add-on with no pre-built binary for my Node version (and compiling needs Visual Studio build tools). The AI had only tested on its own Linux machine.
**How I noticed:** the error output when I ran the project on my own computer.
**Fix:** I asked the AI to remove the native dependency. It replaced it with Node's built-in `node:sqlite` behind a small wrapper (`src/sqlite.js`) so the rest of the code did not change, raised the required Node version to 22.5, and re-ran all 26 tests. Lesson: prefer dependencies that need no compiler, and test on the real target environment.
