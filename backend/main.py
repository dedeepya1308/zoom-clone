"""Small FastAPI service backed by SQLite. Run with: uvicorn main:app --reload"""
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import secrets
import sqlite3
import string

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

DB_PATH = Path(os.environ.get("DATABASE_PATH", Path(__file__).with_name("meetings.db")))

def connect():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    return db

def make_id():
    # 9-digit meeting code, formatted for readability in the UI.
    return "".join(secrets.choice(string.digits) for _ in range(9))

def initialize():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with connect() as db:
        db.execute("""CREATE TABLE IF NOT EXISTS meetings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            meeting_id TEXT UNIQUE NOT NULL CHECK(length(meeting_id) = 9 AND meeting_id NOT GLOB '*[^0-9]*'),
            title TEXT NOT NULL CHECK(length(trim(title)) > 0),
            description TEXT NOT NULL DEFAULT '',
            starts_at TEXT NOT NULL,
            duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK(duration_minutes BETWEEN 5 AND 480),
            status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('instant', 'scheduled', 'completed')),
            created_at TEXT NOT NULL
        )""")
        participant_table = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='participants'").fetchone()
        participant_columns = {row[1] for row in db.execute("PRAGMA table_info(participants)")} if participant_table else set()
        if participant_table and "meeting_pk" not in participant_columns:
            # Migrate the earlier schema, which related participants by public meeting code.
            db.execute("""CREATE TABLE participants_new (
                id TEXT PRIMARY KEY,
                meeting_pk INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                display_name TEXT NOT NULL CHECK(length(trim(display_name)) > 0),
                is_host INTEGER NOT NULL DEFAULT 0 CHECK(is_host IN (0, 1)),
                is_muted INTEGER NOT NULL DEFAULT 0 CHECK(is_muted IN (0, 1)),
                joined_at TEXT NOT NULL
            )""")
            db.execute("""INSERT INTO participants_new (id, meeting_pk, display_name, is_host, is_muted, joined_at)
                SELECT p.id, m.id, p.display_name, p.is_host, p.is_muted, p.joined_at
                FROM participants p JOIN meetings m ON m.meeting_id = p.meeting_id""")
            db.execute("DROP TABLE participants")
            db.execute("ALTER TABLE participants_new RENAME TO participants")
        elif not participant_table:
            db.execute("""CREATE TABLE participants (
                id TEXT PRIMARY KEY,
                meeting_pk INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
                display_name TEXT NOT NULL CHECK(length(trim(display_name)) > 0),
                is_host INTEGER NOT NULL DEFAULT 0 CHECK(is_host IN (0, 1)),
                is_muted INTEGER NOT NULL DEFAULT 0 CHECK(is_muted IN (0, 1)),
                joined_at TEXT NOT NULL
            )""")
        db.execute("CREATE INDEX IF NOT EXISTS idx_meetings_status_start ON meetings(status, starts_at)")
        db.execute("CREATE INDEX IF NOT EXISTS idx_participants_meeting_joined ON participants(meeting_pk, joined_at)")
        if db.execute("SELECT COUNT(*) FROM meetings").fetchone()[0] == 0:
            now = datetime.now(timezone.utc)
            samples = [
                ("Product sync", "Weekly product team check-in", now + timedelta(hours=2), 45),
                ("Design review", "Reviewing the Q1 dashboard concepts", now + timedelta(days=1, hours=3), 60),
                ("Project kickoff", "Kickoff and introductions", now + timedelta(days=3), 30),
            ]
            for title, description, start, duration in samples:
                db.execute("INSERT INTO meetings (meeting_id,title,description,starts_at,duration_minutes,status,created_at) VALUES (?,?,?,?,?,'scheduled',?)",
                           (make_id(), title, description, start.isoformat(), duration, now.isoformat()))
            for title, description, days_ago in [
                ("Monday team standup", "Weekly priorities and updates", 2),
                ("Creative brainstorm", "Ideas for the spring campaign", 5),
            ]:
                start = now - timedelta(days=days_ago)
                db.execute("INSERT INTO meetings (meeting_id,title,description,starts_at,duration_minutes,status,created_at) VALUES (?,?,?,?,30,'completed',?)",
                           (make_id(), title, description, start.isoformat(), now.isoformat()))
        # Keep older local databases usable after adding the participant table.
        for meeting in db.execute("SELECT id, meeting_id FROM meetings m WHERE NOT EXISTS (SELECT 1 FROM participants p WHERE p.meeting_pk=m.id)").fetchall():
            db.execute("INSERT INTO participants (id,meeting_pk,display_name,is_host,joined_at) VALUES (?,?,?,1,?)",
                       (secrets.token_urlsafe(12), meeting["id"], "Jordan Davis", datetime.now(timezone.utc).isoformat()))

@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize()
    yield

app = FastAPI(title="Zoom Clone API", version="1.0.0", lifespan=lifespan)
allowed_origins = [origin.strip() for origin in os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(",") if origin.strip()]
app.add_middleware(CORSMiddleware, allow_origins=allowed_origins, allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

class MeetingCreate(BaseModel):
    title: str = Field(default="Instant meeting", min_length=1, max_length=120)
    description: str = Field(default="", max_length=1000)
    starts_at: datetime | None = None
    duration_minutes: int = Field(default=30, ge=5, le=480)

def row_to_dict(row):
    return dict(row)

@app.get("/api/health")
def health():
    return {"status": "ok"}

@app.get("/api/meetings")
def list_meetings(kind: str = Query(default="all", pattern="^(all|upcoming|recent)$")):
    now = datetime.now(timezone.utc).isoformat()
    query = "SELECT * FROM meetings"
    if kind == "upcoming":
        query += " WHERE status = 'scheduled' AND starts_at >= ? ORDER BY starts_at ASC"
        args = (now,)
    elif kind == "recent":
        query += " WHERE status = 'completed' ORDER BY starts_at DESC LIMIT 8"
        args = ()
    else:
        query += " ORDER BY starts_at ASC"
        args = ()
    with connect() as db:
        return [row_to_dict(row) for row in db.execute(query, args).fetchall()]

@app.post("/api/meetings", status_code=201)
def create_meeting(payload: MeetingCreate):
    starts_at = payload.starts_at or datetime.now(timezone.utc)
    with connect() as db:
        for _ in range(5):
            code = make_id()
            try:
                cur = db.execute("INSERT INTO meetings (meeting_id,title,description,starts_at,duration_minutes,status,created_at) VALUES (?,?,?,?,?,?,?)",
                    (code, payload.title.strip() or "Untitled meeting", payload.description.strip(), starts_at.isoformat(), payload.duration_minutes,
                     "scheduled" if payload.starts_at else "instant", datetime.now(timezone.utc).isoformat()))
                host_id = secrets.token_urlsafe(12)
                db.execute("INSERT INTO participants (id,meeting_pk,display_name,is_host,joined_at) VALUES (?,?,?,1,?)",
                           (host_id, cur.lastrowid, "Jordan Davis", datetime.now(timezone.utc).isoformat()))
                result = row_to_dict(db.execute("SELECT * FROM meetings WHERE id=?", (cur.lastrowid,)).fetchone())
                result["host_participant_id"] = host_id
                return result
            except sqlite3.IntegrityError:
                continue
    raise HTTPException(503, "Could not allocate a unique meeting ID. Please retry.")

@app.get("/api/meetings/{meeting_id}")
def get_meeting(meeting_id: str):
    # Accept meeting code or full invite URL.
    code = meeting_id.rstrip("/").split("/")[-1]
    with connect() as db:
        row = db.execute("SELECT * FROM meetings WHERE meeting_id=?", (code,)).fetchone()
    if row is None:
        raise HTTPException(404, "Meeting not found")
    return row_to_dict(row)

@app.post("/api/meetings/{meeting_id}/join")
def join_meeting(meeting_id: str, name: str = Query(min_length=1, max_length=80)):
    meeting = get_meeting(meeting_id)
    display_name = name.strip()
    if not display_name:
        raise HTTPException(422, "Display name cannot be blank")
    participant = {"id": secrets.token_urlsafe(12), "meeting_id": meeting["meeting_id"], "display_name": display_name,
                   "is_host": 0, "is_muted": 0, "joined_at": datetime.now(timezone.utc).isoformat()}
    db_values = {**participant, "meeting_pk": meeting["id"]}
    with connect() as db:
        db.execute("INSERT INTO participants (id,meeting_pk,display_name,is_host,is_muted,joined_at) VALUES (:id,:meeting_pk,:display_name,:is_host,:is_muted,:joined_at)", db_values)
    return {"meeting": meeting, "participant": participant}

@app.get("/api/meetings/{meeting_id}/participants")
def list_participants(meeting_id: str):
    meeting = get_meeting(meeting_id)
    with connect() as db:
        rows = db.execute("""SELECT p.id, m.meeting_id, p.display_name, p.is_host, p.is_muted, p.joined_at
            FROM participants p JOIN meetings m ON m.id = p.meeting_pk
            WHERE p.meeting_pk=? ORDER BY p.is_host DESC, p.joined_at ASC""", (meeting["id"],)).fetchall()
    return [row_to_dict(row) for row in rows]

class MuteAllRequest(BaseModel):
    muted: bool = True

@app.post("/api/meetings/{meeting_id}/mute-all")
def mute_all(meeting_id: str, payload: MuteAllRequest):
    meeting = get_meeting(meeting_id)
    with connect() as db:
        result = db.execute("UPDATE participants SET is_muted=? WHERE meeting_pk=? AND is_host=0", (int(payload.muted), meeting["id"]))
    return {"muted": payload.muted, "updated": result.rowcount}

@app.delete("/api/meetings/{meeting_id}/participants/{participant_id}")
def remove_participant(meeting_id: str, participant_id: str):
    meeting = get_meeting(meeting_id)
    with connect() as db:
        result = db.execute("DELETE FROM participants WHERE id=? AND meeting_pk=? AND is_host=0", (participant_id, meeting["id"]))
    if result.rowcount == 0:
        raise HTTPException(404, "Participant not found or cannot be removed")
    return {"removed": participant_id}
