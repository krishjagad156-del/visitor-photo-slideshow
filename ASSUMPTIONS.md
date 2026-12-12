# Assumptions

Each item lists the gap in the brief, what I chose, and why.

## Identity and returning visitors
1. **A returning visitor is identified by mobile number** (normalised to `+<country><number>`, default country code 91). *Why:* simple, no app/login, works from a QR scan, and one number = one person (a stated requirement of the gate scenario).
2. **The number is not verified (no OTP).** *Why:* OTP needs an SMS provider and cost; out of scope. *Risk:* someone could type another person's number and cause that person's earlier photos to replay. *Mitigations:* photos only show for a person who also uploads a new one, owner sees the TV and can delete instantly, retention purge, rate-limited lookups. A production version should add OTP or owner approval.
3. **The stored name wins for returning visitors.** A visit with an existing number cannot rename it. *Why:* otherwise anybody could put offensive text on the TV under someone else's identity. The owner can fix a name via admin.
4. **Name lookup reveals only a masked name** (`K****`) and is rate-limited (20/min/IP). *Why:* stops harvesting names from phone numbers.

## Slideshow behaviour
5. **Each slide shows for 8 seconds** (`SLIDE_SECONDS`). The brief says "a specific duration"; this is configurable.
6. **Photos are processed in upload order; new photos jump ahead of replays.** Replay = the visitor's latest 5 earlier photos (`PREVIOUS_PHOTOS_LIMIT`), played after all pending new photos.
7. **Earlier photos are queued once per visit** (with the first photo), not on every upload, to avoid repeated replays.
8. **If no display is connected, nothing is queued** for later; the photo is still stored and appears in replays on the person's next visit. *Why:* keeps the server stateless; the TV page reconnects automatically.
9. **One display group:** every connected screen shows the same stream.

## Privacy and consent
10. **Consent = a required checkbox before any upload**, stored with timestamp and wording version. The text states that the photo is public on screen and may be shown again on later visits.
11. **Retention: photos are deleted after 30 days** (`RETENTION_DAYS`, 0 = never). The notice reads the real value from the server.
12. **Right to erasure:** the owner can delete one photo or a visitor with all data from `/admin`. A visitor asks the owner (no self-service, because without OTP self-service deletion would be abusable).
13. **Photos are never public URLs.** Image files need the TV key or the admin login. Filenames are random UUIDs.
14. **EXIF (including GPS) is stripped** by re-encoding every image.
15. **Only adults/people who choose to take part** are expected; no age verification is implemented.
16. Phone numbers are stored in plain text because the owner needs to recognise visitors. Disk encryption / host-level security is assumed.

## Files, limits, concurrency
17. Allowed formats: JPG, PNG, WEBP, GIF, **HEIC/HEIF**, detected by content, not by extension or MIME type. Animated GIFs become a still image.
18. **Max 10 MB per file, 10 photos per visit, 50 megapixels per image.** Larger images are downscaled to 1920 px on the long edge for the TV.
19. **A visit lasts 30 minutes.** Uploading needs a random one-time token returned when the visit starts.
20. **Simultaneous uploads:** SQLite in WAL mode with a busy timeout, atomic per-visit counter, max 2 image conversions at once, and at most 20 uploads in flight; beyond that the server answers `503 Retry-After` and the phone page retries automatically.
21. Photos are uploaded one request per photo so each can appear on the TV as soon as *its* upload completes.

## Deployment
22. **Target environment is a home/office LAN** with a smart TV browser that supports Server-Sent Events. Plain HTTP on the LAN is accepted; HTTPS is recommended when deployed on the internet.
23. **Single server instance.** The in-memory event hub does not span multiple servers (see ARCHITECTURE.md for the scaling path).
24. The admin uses HTTP Basic Auth with one shared password from `.env`.
