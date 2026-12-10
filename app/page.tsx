"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Video, VideoOff, House, NotebookPen, CalendarDays, MessageSquare, MoreHorizontal, Settings, Plus, ChevronDown, ChevronLeft, ChevronRight, Copy, ExternalLink, Users, Link2, X, ArrowRight, Mic, MicOff, PhoneOff, ShieldCheck, Check, Ellipsis, ScreenShare, PanelLeft, CircleHelp } from "lucide-react";

type Meeting = { id: number; meeting_id: string; title: string; description: string; starts_at: string; duration_minutes: number; status: string; host_participant_id?: string };
type Participant = { id: string; display_name: string; is_host: number; is_muted: number };
const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
const pad = (n: number) => `${n}`.padStart(2, "0");
const initials = (name: string) => name.split(" ").map(part => part[0]).slice(0, 2).join("").toUpperCase();
const dateLabel = (date: Date) => new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(date);

export default function Home() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [dialog, setDialog] = useState<"join" | "schedule" | null>(null);
  const [selectedDate, setSelectedDate] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()));
  const [clock, setClock] = useState(() => new Date());
  const [name, setName] = useState("");
  const [room, setRoom] = useState<Meeting | null>(null);
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [activeParticipantId, setActiveParticipantId] = useState("");
  const [isHost, setIsHost] = useState(false);
  const [mutedAll, setMutedAll] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  async function refresh() {
    try { const response = await fetch(`${API}/meetings`); if (response.ok) setMeetings(await response.json()); }
    catch { setError("Could not reach the meeting service. Make sure FastAPI is running."); }
  }
  async function refreshParticipants(meetingId: string) {
    try { const response = await fetch(`${API}/meetings/${meetingId}/participants`); if (response.ok) { const roster: Participant[] = await response.json(); setParticipants(roster); const guests = roster.filter(person => !person.is_host); setMutedAll(guests.length > 0 && guests.every(person => Boolean(person.is_muted))); } }
    catch { setError("Could not refresh the participant list."); }
  }
  useEffect(() => { void refresh(); const timer = window.setInterval(() => setClock(new Date()), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 2400); return () => window.clearTimeout(timer); }, [toast]);
  useEffect(() => { if (!room) return; const timer = window.setInterval(() => void refreshParticipants(room.meeting_id), 3000); return () => window.clearInterval(timer); }, [room?.meeting_id]);
  useEffect(() => { if (videoRef.current) videoRef.current.srcObject = cameraOn ? mediaStream : null; }, [cameraOn, mediaStream]);
  useEffect(() => () => { streamRef.current?.getTracks().forEach(track => track.stop()); }, []);

  const dayMeetings = useMemo(() => meetings.filter(meeting => {
    const date = new Date(meeting.starts_at);
    return date.toDateString() === selectedDate.toDateString() && meeting.status !== "completed";
  }).sort((a,b) => a.starts_at.localeCompare(b.starts_at)), [meetings, selectedDate]);
  const upcoming = useMemo(() => meetings.filter(m => m.status !== "completed" && new Date(m.starts_at) >= new Date()).sort((a,b) => a.starts_at.localeCompare(b.starts_at)), [meetings]);
  const recent = useMemo(() => meetings.filter(m => m.status === "completed").slice(0, 4), [meetings]);

  async function createInstant() {
    setLoading(true); setError("");
    try {
      const response = await fetch(`${API}/meetings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Instant meeting" }) });
      const meeting = await response.json(); if (!response.ok) throw new Error(meeting.detail || "Could not create meeting");
      setRoom(meeting); setName("Jordan Davis"); setIsHost(true); setActiveParticipantId(meeting.host_participant_id); localStorage.setItem(`host:${meeting.meeting_id}`, meeting.host_participant_id);
      await refreshParticipants(meeting.meeting_id); await refresh();
    } catch { setError("Could not create a meeting. Check that the backend is running."); }
    finally { setLoading(false); }
  }
  function extractCode(raw: string) { const value = raw.trim(); return value.match(/([0-9]{9})(?:\/?(?:\?.*)?)$/)?.[1] || value.replace(/\s/g, ""); }
  async function joinMeeting(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setError("");
    const form = event.currentTarget; const code = extractCode((form.elements.namedItem("meetingId") as HTMLInputElement).value); const displayName = (form.elements.namedItem("displayName") as HTMLInputElement).value.trim();
    try {
      const response = await fetch(`${API}/meetings/${encodeURIComponent(code)}/join?name=${encodeURIComponent(displayName)}`, { method: "POST" }); const data = await response.json(); if (!response.ok) throw new Error(data.detail || "Meeting not found");
      setRoom(data.meeting); setName(displayName); setActiveParticipantId(data.participant.id); setIsHost(false); setDialog(null); await refreshParticipants(data.meeting.meeting_id);
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to join meeting"); }
    finally { setLoading(false); }
  }
  async function scheduleMeeting(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setError(""); const form = new FormData(event.currentTarget); const startsAt = new Date(`${form.get("date")}T${form.get("time")}`).toISOString();
    try {
      const response = await fetch(`${API}/meetings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: form.get("title"), description: form.get("description"), starts_at: startsAt, duration_minutes: Number(form.get("duration")) }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.detail || "Could not schedule meeting"); localStorage.setItem(`host:${data.meeting_id}`, data.host_participant_id); setDialog(null); await refresh(); setToast("Meeting scheduled");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not schedule meeting"); }
    finally { setLoading(false); }
  }
  async function openMeeting(meeting: Meeting) {
    const hostId = localStorage.getItem(`host:${meeting.meeting_id}`);
    if (hostId) { setRoom(meeting); setName("Jordan Davis"); setActiveParticipantId(hostId); setIsHost(true); await refreshParticipants(meeting.meeting_id); return; }
    try { const response = await fetch(`${API}/meetings/${meeting.meeting_id}/join?name=Jordan%20Davis`, { method: "POST" }); const data = await response.json(); if (!response.ok) throw new Error(); setRoom(meeting); setName("Jordan Davis"); setActiveParticipantId(data.participant.id); setIsHost(false); await refreshParticipants(meeting.meeting_id); }
    catch { setError("Could not join this meeting. Check the backend connection."); }
  }
  async function copyLink(meeting: Meeting) { await navigator.clipboard.writeText(`${window.location.origin}/?meeting=${meeting.meeting_id}`); setToast("Invite link copied"); }
  async function muteAll() {
    if (!room) return;
    try { const response = await fetch(`${API}/meetings/${room.meeting_id}/mute-all`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ muted: !mutedAll }) }); if (!response.ok) throw new Error(); await refreshParticipants(room.meeting_id); setToast(mutedAll ? "Participants can unmute" : "All participants muted"); }
    catch { setError("Could not update mute controls."); }
  }
  async function removeParticipant(participantId: string) {
    if (!room) return;
    try { const response = await fetch(`${API}/meetings/${room.meeting_id}/participants/${participantId}`, { method: "DELETE" }); if (!response.ok) throw new Error(); await refreshParticipants(room.meeting_id); setToast("Participant removed"); }
    catch { setError("Could not remove that participant."); }
  }
  function addLocalTracks(incoming: MediaStream) {
    const combined = streamRef.current ?? new MediaStream();
    incoming.getTracks().forEach(track => combined.addTrack(track));
    streamRef.current = combined;
    setMediaStream(new MediaStream(combined.getTracks()));
  }
  function stopLocalTracks(kind: "audio" | "video") {
    const current = streamRef.current;
    current?.getTracks().filter(track => track.kind === kind).forEach(track => { track.stop(); current.removeTrack(track); });
    const active = current?.getTracks().filter(track => track.readyState === "live") ?? [];
    const updated = active.length ? new MediaStream(active) : null;
    streamRef.current = updated;
    setMediaStream(updated);
  }
  async function toggleCamera() {
    setMediaError("");
    if (cameraOn) { stopLocalTracks("video"); setCameraOn(false); return; }
    try { const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); addLocalTracks(stream); setCameraOn(true); }
    catch (cause) { setMediaError(cause instanceof Error && cause.name === "NotAllowedError" ? "Camera access was blocked. Allow camera permission in your browser, then try again." : "Could not start the camera. Check that a camera is connected and available."); }
  }
  async function toggleMicrophone() {
    setMediaError("");
    if (micOn) { stopLocalTracks("audio"); setMicOn(false); return; }
    try { const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); addLocalTracks(stream); setMicOn(true); }
    catch (cause) { setMediaError(cause instanceof Error && cause.name === "NotAllowedError" ? "Microphone access was blocked. Allow microphone permission in your browser, then try again." : "Could not start the microphone. Check that a microphone is connected and available."); }
  }
  function leaveRoom() {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null; setMediaStream(null); setCameraOn(false); setMicOn(false); setMediaError(""); setRoom(null); void refresh();
  }
  function changeDate(days: number) { setSelectedDate(date => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)); }

  if (room) return <main className="room-screen">
    <div className="room-top"><div className="room-brand"><span className="zoom-mark"><Video size={17}/></span>zoom</div><span className="room-title">{room.title}</span><button className="room-exit" onClick={leaveRoom}>Leave meeting</button></div>
    <div className="room-stage"><div className={`room-empty ${cameraOn ? "camera-active" : ""}`}>
      {cameraOn ? <video className="self-video" ref={videoRef} autoPlay muted playsInline/> : <div className="avatar-large">{initials(name || "You")}</div>}
      <h2>{name || "You"}</h2><p>{cameraOn ? "Camera on · Preview is only visible to you" : "Your camera is off"}</p>
      {micOn && <span className="mic-status"><Mic size={13}/> Microphone on</span>}
      {mediaError ? <span className="media-error" role="alert">{mediaError}</span> : <span className="media-note"><ShieldCheck size={16}/> Camera and microphone preview are local to this browser.</span>}
    </div><div className="room-people"><div className="people-heading"><span>Participants</span><span className="pill">{participants.length}</span></div>{isHost && <div className="host-tools"><button onClick={() => void muteAll()}><Mic size={14}/>{mutedAll ? "Allow unmute" : "Mute all"}</button><span>Host controls</span></div>}{participants.map(person => <div className="person-row" key={person.id}><span className="avatar small">{initials(person.display_name)}</span><span className="person-name">{person.display_name}{person.id === activeParticipantId ? <small> (You)</small> : null}{person.is_muted ? <small> · Muted</small> : null}</span><span className="muted">{person.is_host ? "Host" : "Guest"}</span>{isHost && !person.is_host && <button className="remove-person" title={`Remove ${person.display_name}`} onClick={() => void removeParticipant(person.id)}><X size={14}/></button>}</div>)}</div></div>
    <div className="room-controls"><button className={`control-button ${micOn ? "device-on" : ""}`} onClick={() => void toggleMicrophone()}>{micOn ? <Mic/> : <MicOff/>}<span>{micOn ? "Mute" : "Unmute"}</span></button><button className={`control-button ${cameraOn ? "device-on" : ""}`} onClick={() => void toggleCamera()}>{cameraOn ? <Video/> : <VideoOff/>}<span>{cameraOn ? "Stop video" : "Start video"}</span></button><button className="control-button" onClick={() => setToast("Screen sharing needs a media service")}><PanelLeft/><span>Share screen</span></button><button className="control-button"><Users/><span>Participants</span></button><button className="hangup" onClick={leaveRoom}><PhoneOff/><span>Leave</span></button></div>
  </main>;

  return <main className="zoom-app">
    <aside className="zoom-sidebar"><div className="nav-list"><button className="nav-item selected"><House/><span>Home</span></button><button className="nav-item" onClick={() => setToast("ZoomMate is coming soon")}><CircleHelp/><span>ZoomMate</span></button><button className="nav-item" onClick={() => setToast("My Notes is coming soon")}><NotebookPen/><span>My Notes</span></button><button className="nav-item" onClick={() => document.getElementById("calendar-card")?.scrollIntoView({ behavior: "smooth" })}><Video/><span>Meetings</span></button><button className="nav-item" onClick={() => setToast("Chat is coming soon")}><MessageSquare/><span>Chat</span></button><button className="nav-item" onClick={() => setToast("More apps are coming soon")}><MoreHorizontal/><span>More</span></button></div><button className="nav-item settings-nav" onClick={() => setToast("Settings are coming soon")}><Settings/><span>Settings</span></button></aside>
    <section className="zoom-main"><button className="profile-button" aria-label="Jordan Davis profile" title="Jordan Davis" onClick={() => setToast("Profile settings are coming soon")}>JD</button>
      <header className="home-clock"><div className="clock-time">{clock.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</div><div className="clock-date">{dateLabel(clock)}</div></header>
      {error && <div className="error-banner"><span>{error}</span><button onClick={() => setError("")}><X size={15}/></button></div>}
      <nav className="action-row" aria-label="Meeting actions"><button className="action" onClick={createInstant} disabled={loading}><span className="action-icon orange"><Video size={25} fill="currentColor"/></span><span className="action-label">{loading ? "Starting…" : "New meeting"}<ChevronDown size={15}/></span></button><button className="action" onClick={() => { setError(""); setDialog("join"); }}><span className="action-icon blue"><Plus size={24}/></span><span className="action-label">Join</span></button><button className="action" onClick={() => { setError(""); setDialog("schedule"); }}><span className="action-icon blue"><CalendarDays size={24}/><b>31</b></span><span className="action-label">Schedule</span></button><button className="action" onClick={() => setToast("Screen sharing is available inside a live meeting")}><span className="action-icon blue"><ScreenShare size={24}/></span><span className="action-label">Share screen</span></button><button className="action" onClick={() => setToast("My Notes is coming soon")}><span className="action-icon blue"><NotebookPen size={23}/></span><span className="action-label">My Notes</span></button></nav>

      <section className="calendar-card" id="calendar-card"><div className="calendar-titlebar"><button className="calendar-add" title="Schedule a meeting" onClick={() => setDialog("schedule")}><Plus size={21}/></button><button className="calendar-title" onClick={() => setSelectedDate(new Date())}>{selectedDate.toDateString() === new Date().toDateString() ? `Today, ${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(selectedDate)}` : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(selectedDate)}<ChevronDown size={15}/></button><span/></div><div className="calendar-toolbar"><div className="calendar-tools-left"><button className="today-button" onClick={() => setSelectedDate(new Date())}><CalendarDays size={14}/>Today</button><button className="arrow-button" aria-label="Previous day" onClick={() => changeDate(-1)}><ChevronLeft size={19}/></button><button className="arrow-button" aria-label="Next day" onClick={() => changeDate(1)}><ChevronRight size={19}/></button></div><button className="more-calendar" onClick={() => setToast("Calendar options")}><Ellipsis size={20}/></button></div><div className="calendar-body">{dayMeetings.length === 0 ? <div className="calendar-empty"><div className="umbrella-art"><div className="umbrella-canopy"><i/><i/><i/></div><div className="umbrella-pole"/><div className="umbrella-shadow"/></div><p>No meetings scheduled.</p><button onClick={() => setDialog("schedule")}><Plus size={18}/>Schedule a meeting</button></div> : <div className="day-event-list">{dayMeetings.map(meeting => <article className="day-event" key={meeting.meeting_id}><div className="event-time">{new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date(meeting.starts_at))}<small>{meeting.duration_minutes} min</small></div><div className="event-card"><div><strong>{meeting.title}</strong><span>{meeting.description || "Meeting"}</span></div><div className="event-buttons"><button title="Copy invite link" onClick={() => void copyLink(meeting)}><Copy size={15}/></button><button title="Join meeting" onClick={() => void openMeeting(meeting)}><ExternalLink size={15}/></button></div></div></article>)}</div>}</div><button className="recordings-link" onClick={() => setToast("No recordings available yet")}>Open recordings <ChevronRight size={17}/></button></section>

      <section className="below-calendar"><div className="lower-heading"><div><small>YOUR SCHEDULE</small><h2>Upcoming meetings <span>{upcoming.length}</span></h2></div><button onClick={() => setDialog("schedule")}><Plus size={15}/>Schedule</button></div>{upcoming.slice(0,5).map(meeting => <div className="lower-meeting" key={meeting.meeting_id}><span className="lower-date">{new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(meeting.starts_at))}</span><div><strong>{meeting.title}</strong><span>{new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(meeting.starts_at))} · {meeting.duration_minutes} min</span></div><button onClick={() => void copyLink(meeting)}><Copy size={15}/></button><button onClick={() => void openMeeting(meeting)}><ExternalLink size={15}/></button></div>)}{recent.length > 0 && <div className="recent-mini"><span>RECENT</span>{recent.slice(0,2).map(meeting => <div key={meeting.meeting_id}><strong>{meeting.title}</strong><small>{new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(meeting.starts_at))}</small></div>)}</div>}</section>
    </section>
    {dialog && <div className="modal-backdrop" onClick={() => setDialog(null)}><section className="modal" onClick={e => e.stopPropagation()}><button className="modal-close" onClick={() => setDialog(null)}><X size={18}/></button><div className="modal-icon">{dialog === "join" ? <Link2 size={19}/> : <CalendarDays size={19}/>}</div><div className="section-label">{dialog === "join" ? "JOIN A MEETING" : "SCHEDULE A MEETING"}</div><h2>{dialog === "join" ? "Join meeting" : "Schedule meeting"}</h2><p>{dialog === "join" ? "Enter a meeting ID or paste an invite link." : "Choose a time and add a few details."}</p>{error && <div className="form-error">{error}</div>}{dialog === "join" ? <form onSubmit={joinMeeting}><label>Meeting ID or invite link<input name="meetingId" placeholder="123 456 789 or paste link" required autoFocus/></label><label>Your name<input name="displayName" placeholder="Enter your display name" required maxLength={80}/></label><button className="form-submit" disabled={loading}>{loading ? "Joining…" : "Join"}<ArrowRight size={16}/></button></form> : <form onSubmit={scheduleMeeting}><label>Meeting title<input name="title" placeholder="e.g. Weekly team sync" required maxLength={120}/></label><label>Description <span className="optional">Optional</span><textarea name="description" placeholder="What would you like to cover?" rows={2} maxLength={1000}/></label><div className="form-grid"><label>Date<input name="date" type="date" required min={new Date().toISOString().slice(0,10)} defaultValue={new Date().toISOString().slice(0,10)}/></label><label>Time<input name="time" type="time" required defaultValue="10:00"/></label></div><label>Duration<select name="duration" defaultValue="30"><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">1 hour</option><option value="90">1 hour 30 minutes</option></select></label><button className="form-submit" disabled={loading}>{loading ? "Scheduling…" : "Schedule meeting"}<ArrowRight size={16}/></button></form>}</section></div>}
    {toast && <div className="toast"><span><Check size={15}/></span>{toast}</div>}
  </main>;
}
