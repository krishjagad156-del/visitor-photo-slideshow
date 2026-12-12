# Testing

## Automated (run `npm test`) - 26 tests, all passing
| Area | What is verified |
|---|---|
| Identity | phone formats normalise to one number; garbage rejected; name cleaning and masking |
| Consent | visit cannot start without `consent: true` (false, string "true" and missing all rejected) |
| Upload happy path | stored as JPEG, event sent to display, no previous photos for a new visitor |
| File validation | text file renamed `.jpg` -> 415; JPEG header with corrupt body -> 422; file over limit -> 413 |
| Tokens | wrong token 403, missing token 401, expired visit 403 |
| Returning visitor | same person across number formats, stored name kept, earlier photos replayed once per visit |
| Concurrency | 12 simultaneous visitors; 6 parallel uploads vs cap of 3; 3 simultaneous first visits with one number; 503 when overloaded; semaphore limit |
| Privacy | photo files need display key or admin; path traversal rejected; display page and event stream need the key |
| Admin | auth required, CSRF header required, delete removes DB rows and files, disabled without password |
| Retention | old photos and files purged |

## Manual test plan (fill in the Result column on your own devices)
| # | Steps | Expected | Result |
|---|---|---|---|
| M1 | Open `/display?key=...` on the TV browser | Idle screen with QR code | |
| M2 | Scan QR on a phone, fill form, tick consent, pick 1 JPG | Photo on TV within ~2 s, shown 8 s with the visitor's name | |
| M3 | Upload a photo straight from an iPhone (HEIC) | Accepted and shown upright | |
| M4 | Pick 3 photos at once | Each appears on TV as soon as its own upload completes | |
| M5 | Visit again with the same number (different formatting) | "Welcome back", name pre-saved; new photo first, then earlier photos | |
| M6 | Try a `.txt` renamed `.jpg`, and a >10 MB file | Clear error message, nothing on TV | |
| M7 | Untick consent and submit | Blocked with message | |
| M8 | Two phones upload at the same time | Both photos play, one after another, none lost | |
| M9 | Open a photo URL without the key | 401 | |
| M10 | Admin: delete one photo, then a visitor | Gone from admin and from future replays | |
| M11 | Switch the TV Wi-Fi off/on | Page shows "reconnecting..." then continues | |
