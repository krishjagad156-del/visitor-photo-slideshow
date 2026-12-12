# Architecture

## Stack and reasons
| Choice | Why |
|---|---|
| **Node.js + Express** | Event-driven I/O suits many small uploads plus long-lived connections; I already know it. |
| **SQLite via Node's built-in `node:sqlite`, WAL mode** | Zero setup, one file, transactions and UNIQUE constraints solve "same number at the same instant". A single-venue visitor log does not need a server DB. Built into Node 22.5+, so nothing native has to be compiled on Windows. |
| **Server-Sent Events** for the TV | One-way push is exactly what a display needs; simpler than WebSockets, auto-reconnects, works in smart-TV browsers. |
| **sharp + heic-convert** | Fast resize/re-encode; HEIC support for iPhones. Re-encoding removes EXIF and malicious payloads. |
| **Vanilla JS frontend** | Three small pages; no build step, easy to run on any TV browser. |
| **node:test + supertest** | No extra test framework; tests exercise the real HTTP API. |
| **Local disk for images** | Fine for one server. Swap for S3-style storage when scaling (see below). |

## Component diagram
```mermaid
flowchart LR
  P[Visitor phone<br/>scan QR] -->|1 POST /api/visits<br/>name, phone, consent| A
  P -->|2 POST /api/visits/:id/photos<br/>token + file, one per photo| A
  subgraph A[Express server]
    V[Validation<br/>magic bytes, size, rate limit] --> I[sharp / heic-convert<br/>resize, strip EXIF]
    I --> S[(SQLite + uploads/)]
    I --> H[Event hub]
  end
  H -->|SSE /events?key| T[TV display<br/>queue + slideshow]
  T -->|GET /media/uuid.jpg?key| A
  O[Owner] -->|/admin basic auth| A
```

## Upload sequence
```mermaid
sequenceDiagram
  participant P as Phone
  participant S as Server
  participant D as SQLite
  participant T as TV
  P->>S: POST /api/visits (phone, name, consent)
  S->>D: upsert visitor, insert visit (token hash)
  S-->>P: visitId + token + returning flag
  loop each photo (2 in parallel)
    P->>S: POST photo + X-Visit-Token
    S->>S: check token, size, real file type
    S->>S: convert to JPEG (max 2 at once)
    S->>D: tx: increment cap counter, insert photo, load previous photos
    S-->>T: SSE "photo" {new photo, previous[]}
    S-->>P: 201
  end
  T->>T: new photos first, earlier photos replayed, 8 s each
```

## Data model
```mermaid
erDiagram
  VISITORS ||--o{ VISITS : makes
  VISITORS ||--o{ PHOTOS : owns
  VISITS ||--o{ PHOTOS : contains
  VISITORS { int id PK  text phone UK  text name  int visit_count  text created_at  text last_visit_at }
  VISITS { int id PK  int visitor_id FK  text token_hash  text consent_version  text consented_at  int photo_count  text created_at }
  PHOTOS { int id PK  int visitor_id FK  int visit_id FK  text filename UK  int size_bytes  text created_at }
```
Deleting a visitor cascades to visits and photos; the admin route also removes the files.

## Key design decisions
- **Returning visitor** = unique normalised phone number (`visitors.phone`).
- **Two queues on the TV:** `fresh` (just uploaded) always wins over `replay` (earlier photos).
- **Security layers:** consent gate, per-visit token, content sniffing, re-encode, rate limits, private media URLs, CSRF header on admin writes, `textContent` everywhere (no XSS from names), Helmet headers.
- **Back-pressure:** in-flight cap + conversion semaphore + client retry.

## Scaling path (not built)
Several servers need a shared event bus (Redis pub/sub) instead of the in-memory hub, Postgres instead of SQLite, and object storage with signed URLs instead of local disk.
