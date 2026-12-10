# Zoom Clone

A Zoom inspired meeting dashboard built with a Next.js single page frontend, a FastAPI service, and SQLite. The home screen follows the supplied Zoom reference with its left navigation, live clock, meeting action shortcuts, and centered day calendar. It implements scheduling and meeting discovery workflows, unique meeting IDs, shareable invite links, and a lightweight meeting lobby/room.

## Requirements

- Node.js 18.17 or newer
- Python 3.10 or newer

## Run locally

Open two terminals from the project folder.

### 1. Start the API

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload
```

The API starts at `http://localhost:8000`; interactive API docs are at `http://localhost:8000/docs`. SQLite is created as `backend/meetings.db` on first startup and seeded with three upcoming and two recent meetings.

### 2. Start the frontend

From the project root:

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`. To use another API URL, set `NEXT_PUBLIC_API_URL` before starting Next.js (the default is `http://localhost:8000/api`).

## Deploy to Railway

Deploy the GitHub repository as two Railway services in one project. This is a monorepo, so set a root directory for each service. Railway's guide recommends creating empty services first, then connecting the repo and setting each service root.

### API service

1. Create an empty service named `api`, connect the `zoom-clone` GitHub repository, and set its root directory to `/backend`.
2. Set the build command to `pip install -r requirements.txt`.
3. Set the start command to `uvicorn main:app --host 0.0.0.0 --port $PORT`.
4. Attach a Railway volume mounted at `/data`.
5. Set `DATABASE_PATH` to `/data/meetings.db` and `CORS_ORIGINS` to `https://${{web.RAILWAY_PUBLIC_DOMAIN}},http://localhost:3000`.
6. Deploy the API and generate a public domain in Settings → Networking.

### Frontend service

1. Create an empty service named `web`, connect the same GitHub repository, and set its root directory to `/`.
2. Set the build command to `npm ci && npm run build` and the start command to `npm start`.
3. Set `NEXT_PUBLIC_API_URL` to `https://${{api.RAILWAY_PUBLIC_DOMAIN}}/api` before building.
4. Deploy the frontend and generate its public domain. The API's `CORS_ORIGINS` reference uses that domain.

Railway mounts volumes at runtime; the API creates the SQLite file on first startup. The volume preserves it across deploys. Railway currently lists a 0.5 GB volume cap on its Free plan; compute and other usage are limited too, and usage beyond included credits may be billable. Check the current [Railway plan limits](https://docs.railway.com/pricing/plans) before deploying.

## Features

- Dashboard with upcoming and recent meetings, search, and responsive layout.
- Create an instant meeting. The backend allocates a unique nine digit ID and saves the meeting.
- Join by ID or full invite URL after entering a display name. The API checks that the meeting exists and returns a clear 404 when it does not.
- Schedule meetings with a title, optional description, date, time, and duration. The API stores the data and returns an automatically assigned invite ID.
- Copy shareable links and enter a meeting room showing the meeting title and participant list. Meeting creators can mute all guests or remove an individual guest.

## Data model

`meetings` is the parent table. It has an integer primary key plus a unique nine digit `meeting_id` used in invite links, title, description, ISO 8601 start time, duration, status, and creation time. Database checks restrict IDs to nine digits, prevent blank titles, limit durations to 5–480 minutes, and constrain status to `instant`, `scheduled`, or `completed`.

`participants` is a child table with a string participant ID, `meeting_pk` foreign key to `meetings.id`, display name, host flag, mute state, and join time. The foreign key cascades deletes, and checks constrain names and boolean flags. Indexes support upcoming-meeting and per-meeting participant lookups. Meeting ID uniqueness is enforced by SQLite, with retries in the API for a collision. Existing databases are migrated on startup from the earlier participant-to-public-code relationship without dropping participant rows. Sample meetings are inserted only when the database is empty.

```text
meetings (1) ────────< participants (many)
  id PK                   meeting_pk FK → meetings.id
  meeting_id UNIQUE       id PK
```

## Room behavior and scope

The room stores participant list, host mute state, and removals in SQLite, and is laid out for desktop and mobile. Open room views poll the attendee list every three seconds. The camera and microphone buttons request browser device permission and toggle local capture; the camera preview is shown only in that browser. Audio/video are not sent to other participants because there is no WebRTC signaling or media transport. Host control visibility is a client-side demo check; there is no authentication or authorization, so do not expose it publicly as-is. Add signed-in host authorization plus a real-time provider such as LiveKit, Daily, or a maintained WebRTC stack for production use.

## Interview walkthrough

1. **Why split the app into two services?** The requested stack calls for Next.js and Python. The browser owns presentation and interaction; FastAPI owns validation, unique ID allocation, and persistence.
2. **How is an ID made unique?** A cryptographically sourced random nine digit code is generated, and the SQLite `UNIQUE` constraint remains the final authority. A collision triggers a retry.
3. **How does joining work?** The client accepts a numeric code or an invite URL, extracts the meeting code, asks the API to validate it, then shows the room only after a successful response.
4. **Why store timestamps as ISO 8601?** It is portable between Python, JSON, and JavaScript and sorts consistently when normalized to UTC.
5. **What would production need?** Authentication and authorization, migrations, rate limits, durable deployment storage, timezone-aware scheduling UX, tests/observability, and a real-time media/signaling provider.

## API outline

- `GET /api/health`
- `GET /api/meetings?kind=upcoming|recent|all`
- `POST /api/meetings`
- `GET /api/meetings/{meeting_id}`
- `POST /api/meetings/{meeting_id}/join?name=...`
- `GET /api/meetings/{meeting_id}/participants`
- `POST /api/meetings/{meeting_id}/mute-all`
- `DELETE /api/meetings/{meeting_id}/participants/{participant_id}`
# zoom-clone
