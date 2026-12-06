/* Focus — client */
(() => {
  'use strict';

  // ---------- helpers ----------
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const show = (el, on = true) => el.classList.toggle('hidden', !on);
  const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
  const ICONS = {
    mic: '<svg viewBox="0 0 24 24"><path d="M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3zM19 11a7 7 0 01-14 0M12 18v3"/></svg>',
    micOff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M9 9v3a3 3 0 005.1 2.1M15 9.3V6a3 3 0 00-5.7-1.3M19 11a7 7 0 01-1.2 3.9M5 11a7 7 0 0010.6 6M12 18v3"/></svg>',
    cam: '<svg viewBox="0 0 24 24"><path d="M15 10l4.55-2.28A1 1 0 0121 8.62v6.76a1 1 0 01-1.45.9L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>',
    camOff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M15 10l4.55-2.28A1 1 0 0121 8.62v6.76a1 1 0 01-.4.8M13 18H5a2 2 0 01-2-2V8a2 2 0 012-2h1m4 0h3a2 2 0 012 2v3"/></svg>',
    screen: '<svg viewBox="0 0 24 24"><path d="M3 5h18v11H3zM8 20h8M12 16v4"/></svg>',
    pin: '<svg viewBox="0 0 24 24"><path d="M12 17v5M9 3h6l-1 6 4 3v2H6v-2l4-3z"/></svg>',
    dots: '<svg viewBox="0 0 24 24"><path d="M12 6h.01M12 12h.01M12 18h.01" stroke-width="3"/></svg>',
  };
  const initials = (n) => (n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function toast(msg, ms = 3500) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    $('#toasts').append(t);
    setTimeout(() => t.remove(), ms);
  }
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  };

  // ---------- state ----------
  const APP = (window.FOCUS_CONFIG && window.FOCUS_CONFIG.appName) || 'Focus';
  const socket = new FocusSocket();
  const me = { id: null, name: '', audio: true, video: true, hand: false, screen: false };
  let micTrack = null, camTrack = null, screenTrack = null;
  let roomId = null, hostId = null, locked = false, startedAt = 0;
  let view = 'gallery', pinnedId = null, activeSpeaker = null;
  // Big-meeting mode: video goes through the Cloudflare SFU (when this site has one set up).
  let sfuReady = null; // Promise<boolean>
  let sfu = null;      // SfuClient while in a meeting
  let page = 0;
  const pageSize = () => (window.innerWidth < 700 ? 6 : (window.FOCUS_CONFIG.pageSize || 25));
  const visibleIds = new Set();
  let unread = false, inMeeting = false, timerInt = null;
  const peers = new Map(); // id -> { info, pc, stream, tile, pending: [] }
  let audioCtx = null;
  const analysers = new Map(); // id -> { an, buf, level }

  // ================= HOME / PREVIEW =================
  const parseCode = (v) => {
    const m = String(v).match(/(\d{3})[-\s]?(\d{3})[-\s]?(\d{3})/);
    return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  };

  $('#nameInput').value = store.get('focus.name') || '';
  me.audio = store.get('focus.audio') !== '0';
  me.video = store.get('focus.video') !== '0';

  async function getMedia() {
    // Try camera + mic, then mic only, then camera only. Missing devices are fine.
    const tries = [{ audio: true, video: { width: 1280, height: 720 } }, { audio: true }, { video: true }];
    for (const c of tries) {
      try {
        const s = await navigator.mediaDevices.getUserMedia(c);
        micTrack = s.getAudioTracks()[0] || null;
        camTrack = s.getVideoTracks()[0] || null;
        break;
      } catch (e) { /* try next */ }
    }
    if (micTrack) micTrack.enabled = me.audio; else me.audio = false;
    if (camTrack) camTrack.enabled = me.video; else me.video = false;
    if (!micTrack && !camTrack) $('#previewMsg').textContent = 'No camera or microphone found. You can still join, watch and chat.';
  }

  function renderPreview() {
    const v = $('#previewVideo');
    if (camTrack && v.srcObject?.getVideoTracks()[0] !== camTrack) v.srcObject = new MediaStream([camTrack]);
    show(v, !!(camTrack && me.video));
    show($('#previewOff'), !(camTrack && me.video));
    $('#previewAvatar').textContent = initials($('#nameInput').value);
    if (camTrack && !me.video) $('#previewMsg').textContent = 'Camera is off';
    $('#pvMic').innerHTML = me.audio ? ICONS.mic : ICONS.micOff;
    $('#pvCam').innerHTML = me.video ? ICONS.cam : ICONS.camOff;
    $('#pvMic').classList.toggle('off', !me.audio);
    $('#pvCam').classList.toggle('off', !me.video);
  }

  $('#pvMic').onclick = async () => { await setAudio(!me.audio); renderPreview(); };
  $('#pvCam').onclick = async () => { await setVideo(!me.video); renderPreview(); };
  $('#nameInput').oninput = renderPreview;

  function homeError(msg) {
    $('#homeError').textContent = msg;
    show($('#homeError'), !!msg);
  }

  function readName() {
    const n = $('#nameInput').value.trim();
    if (!n) { homeError('Please type your name first.'); $('#nameInput').focus(); return null; }
    store.set('focus.name', n);
    return n;
  }

  $('#newBtn').onclick = async () => {
    if (!readName()) return;
    const n = String(Math.floor(100000000 + Math.random() * 900000000));
    join(`${n.slice(0, 3)}-${n.slice(3, 6)}-${n.slice(6)}`);
  };
  $('#joinForm').onsubmit = (e) => {
    e.preventDefault();
    if (!readName()) return;
    const code = parseCode($('#codeInput').value);
    if (!code) return homeError('Type a meeting ID like 123-456-789, or paste an invite link.');
    join(code);
  };
  $('#joinLinkBtn').onclick = () => { if (readName()) join(linkId); };

  const linkId = parseCode(new URLSearchParams(location.search).get('m') || '');
  if (linkId) {
    $('#joiningId').textContent = linkId;
    show($('#joiningBanner'));
    show($('#homeActions'), false);
  }

  // Preview mic meter
  let pvAnalyser = null;
  function startPreviewMeter() {
    if (!micTrack) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      pvAnalyser = makeAnalyser(new MediaStream([micTrack]));
      const tick = () => {
        if (inMeeting) return;
        $('#pvMeter').style.height = (me.audio ? Math.min(100, readLevel(pvAnalyser) * 400) : 0) + '%';
        requestAnimationFrame(tick);
      };
      tick();
    } catch { /* audio meter optional */ }
  }
  document.addEventListener('click', () => { if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume(); });

  // ================= MEDIA TOGGLES =================
  async function ensureTrack(kind) {
    if (kind === 'audio' && micTrack) return micTrack;
    if (kind === 'video' && camTrack) return camTrack;
    try {
      const s = await navigator.mediaDevices.getUserMedia(kind === 'audio' ? { audio: true } : { video: { width: 1280, height: 720 } });
      const t = s.getTracks()[0];
      if (kind === 'audio') micTrack = t; else camTrack = t;
      replaceOnAllPeers();
      if (kind === 'audio' && inMeeting) watchAudio(me.id, new MediaStream([t]));
      return t;
    } catch {
      toast(kind === 'audio' ? 'Could not use your microphone. Check browser permissions.' : 'Could not use your camera. Check browser permissions.');
      return null;
    }
  }

  async function setAudio(on) {
    if (on && !(await ensureTrack('audio'))) return;
    me.audio = on;
    if (micTrack) micTrack.enabled = on;
    store.set('focus.audio', on ? '1' : '0');
    if (inMeeting) { socket.emit('state', { audio: on }); renderControls(); updateTile(me.id); renderPeople(); }
  }

  async function setVideo(on) {
    if (on && !(await ensureTrack('video'))) return;
    me.video = on;
    if (camTrack) camTrack.enabled = on;
    store.set('focus.video', on ? '1' : '0');
    if (inMeeting) { socket.emit('state', { video: on }); renderControls(); updateTile(me.id); renderPeople(); }
  }

  const outgoingVideo = () => screenTrack || camTrack;

  function applyLocalTracks(pc) {
    for (const t of pc.getTransceivers()) {
      const kind = t.receiver.track.kind;
      const track = kind === 'audio' ? micTrack : outgoingVideo();
      t.sender.replaceTrack(track || null).catch(() => {});
    }
  }
  function replaceOnAllPeers() {
    if (sfu) return sfu.setLocal(micTrack, outgoingVideo(), !!screenTrack);
    for (const p of peers.values()) applyLocalTracks(p.pc);
  }

  async function toggleShare() {
    if (screenTrack) return stopShare();
    const sharer = [...peers.values()].find((p) => p.info.screen);
    if (sharer) return toast(`${sharer.info.name} is already sharing. Only one person can share at a time.`);
    if (!navigator.mediaDevices.getDisplayMedia) return toast('Screen sharing is not supported in this browser.');
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
      screenTrack = s.getVideoTracks()[0];
      screenTrack.onended = stopShare;
      me.screen = true;
      replaceOnAllPeers();
      socket.emit('state', { screen: true });
      if (view !== 'speaker') setView('speaker');
      refreshAll();
    } catch { /* user cancelled */ }
  }
  function stopShare() {
    if (!screenTrack) return;
    screenTrack.onended = null;
    screenTrack.stop();
    screenTrack = null;
    me.screen = false;
    replaceOnAllPeers();
    socket.emit('state', { screen: false });
    refreshAll();
  }

  // ================= JOIN =================
  async function join(id) {
    homeError('');
    me.name = $('#nameInput').value.trim();
    if (!socket.connected) socket.connect();
    const big = await sfuReady;
    socket.emit('join', { room: id, name: me.name, audio: me.audio, video: me.video, big }, async (res) => {
      if (res.error) {
        homeError(res.error);
        if (!$('#ended').classList.contains('hidden')) { $('#endedTitle').textContent = 'Could not join'; $('#endedMsg').textContent = res.error; }
        socket.disconnect();
        return;
      }
      roomId = id;
      me.id = res.self.id;
      hostId = res.hostId;
      locked = res.locked;
      startedAt = res.startedAt;
      inMeeting = true;
      history.replaceState(null, '', basePath() + '?m=' + id);
      document.title = `${APP} · ${id}`;
      if (res.big) {
        // Large meeting: send my mic/camera once to the video server, then pull others.
        sfu = new SfuClient({ onTrack: sfuTrack, onTrackGone: sfuTrackGone, onState: (st) => { if (st === 'failed') toast('Video connection lost. Please rejoin.', 6000); } });
      }
      enterMeetingUI();
      if (sfu) {
        const mine = sfu;
        for (const p of res.participants) createPeer(p, false);
        refreshAll();
        try {
          const sid = await mine.start(micTrack, outgoingVideo());
          if (sfu !== mine) return;
          socket.emit('state', { sfu: sid });
          syncSfu();
        } catch (e) {
          console.warn(e);
          toast('Could not connect video. Check your internet and rejoin.', 6000);
        }
      } else {
        // Small meeting: the newcomer calls everyone already in the room.
        for (const p of res.participants) createPeer(p, true);
        layout();
      }
    });
  }

  function enterMeetingUI() {
    show($('#home'), false);
    show($('#ended'), false);
    show($('#meeting'));
    $('#mId').textContent = roomId;
    $('#infoId').textContent = roomId;
    $('#infoLink').textContent = inviteLink();
    $('#grid').innerHTML = '';
    $('#mainSlot').innerHTML = '';
    $('#chatLog').innerHTML = '<p class="chat-empty">Messages are seen by everyone in the meeting and disappear when it ends.</p>';
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    audioCtx.resume();
    makeTile(me.id);
    if (micTrack) watchAudio(me.id, new MediaStream([micTrack]));
    clearInterval(timerInt);
    timerInt = setInterval(tickTimer, 1000);
    tickTimer();
    refreshAll();
  }

  const basePath = () => location.pathname.replace(/[^/]*$/, '');
  const inviteLink = () => `${location.origin}${basePath()}?m=${roomId}`;
  function tickTimer() {
    const s = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    $('#timer').textContent = (h ? h + ':' : '') + pad(m) + ':' + pad(sec);
  }

  // ================= PEERS / WebRTC =================
  function createPeer(info, initiator) {
    const old = peers.get(info.id);
    if (old) { old.info = info; return old; }
    if (sfu) {
      const p = { info, pc: null, stream: new MediaStream(), audio: new MediaStream(), audioEl: new Audio(), pending: [], connected: true };
      p.audioEl.autoplay = true;
      peers.set(info.id, p);
      makeTile(info.id);
      return p;
    }
    const pc = new RTCPeerConnection(ICE);
    const p = { info, pc, stream: new MediaStream(), pending: [], connected: false };
    peers.set(info.id, p);

    pc.ontrack = (e) => {
      if (!p.stream.getTracks().includes(e.track)) p.stream.addTrack(e.track);
      const v = p.tile && p.tile.querySelector('video');
      if (v) { v.srcObject = p.stream; v.play().catch(() => {}); }
      if (e.track.kind === 'audio') watchAudio(info.id, p.stream);
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      p.connected = st === 'connected';
      if (st === 'failed' && initiator) restart(p);
      updateTile(info.id);
    };

    makeTile(info.id);

    if (initiator) {
      pc.addTransceiver('audio', { direction: 'sendrecv' });
      pc.addTransceiver('video', { direction: 'sendrecv' });
      applyLocalTracks(pc);
      sendOffer(p);
    }
    return p;
  }

  // Wait until the browser has found its network routes, then send them all in one message.
  function iceDone(pc) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const t = setTimeout(resolve, 2500);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'complete') { clearTimeout(t); resolve(); }
      });
    });
  }

  async function sendOffer(p, opts) {
    const offer = await p.pc.createOffer(opts);
    await p.pc.setLocalDescription(offer);
    await iceDone(p.pc);
    socket.emit('signal', { to: p.info.id, data: { sdp: p.pc.localDescription } });
  }
  function restart(p) { sendOffer(p, { iceRestart: true }).catch(() => {}); }

  // ----- SFU (large meetings) -----
  function sfuTrack(id, kind, track) {
    const p = peers.get(id);
    if (!p) return;
    const target = kind === 'audio' ? p.audio : p.stream;
    for (const t of target.getTracks()) target.removeTrack(t);
    target.addTrack(track);
    if (kind === 'audio') {
      p.audioEl.srcObject = p.audio;
      p.audioEl.play().catch(() => {});
      watchAudio(id, p.audio);
    } else {
      const v = p.tile && p.tile.querySelector('video');
      if (v) { v.srcObject = p.stream; v.play().catch(() => {}); }
    }
  }
  function sfuTrackGone(id, kind) {
    const p = peers.get(id);
    if (!p) return;
    const target = kind === 'audio' ? p.audio : p.stream;
    for (const t of target.getTracks()) target.removeTrack(t);
  }
  // Pull everyone's audio, and video only for tiles that are on screen with camera/screen on.
  let syncTimer = null;
  function syncSfu() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      if (!sfu || !sfu.sessionId) return;
      const want = new Map();
      for (const [id, p] of peers) {
        const sid = p.info.sfu;
        if (!sid) continue;
        want.set(id + '|audio', { peer: id, kind: 'audio', sessionId: sid });
        if ((p.info.video || p.info.screen) && visibleIds.has(id)) want.set(id + '|video', { peer: id, kind: 'video', sessionId: sid });
      }
      sfu.sync(want);
    }, 300);
  }
  const tileObserver = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const id = e.target.dataset.id;
      if (e.isIntersecting) visibleIds.add(id); else visibleIds.delete(id);
    }
    if (sfu) syncSfu();
  });

  socket.on('signal', async ({ from, data }) => {
    let p = peers.get(from);
    if (!p) p = createPeer({ id: from, name: 'Guest', audio: false, video: false }, false);
    const pc = p.pc;
    try {
      if (data.sdp) {
        await pc.setRemoteDescription(data.sdp);
        for (const c of p.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        if (data.sdp.type === 'offer') {
          for (const t of pc.getTransceivers()) if (t.direction !== 'sendrecv') t.direction = 'sendrecv';
          applyLocalTracks(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await iceDone(pc);
          socket.emit('signal', { to: from, data: { sdp: pc.localDescription } });
        }
      } else if (data.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
        else p.pending.push(data.candidate);
      }
    } catch (err) { console.warn('signal error', err); }
  });

  socket.on('peer-joined', (info) => {
    createPeer(info, false);
    if (peers.size < 30) toast(`${info.name} joined`);
    refreshAll();
    if (sfu) syncSfu();
  });

  socket.on('peer-left', (id) => {
    const p = peers.get(id);
    if (!p) return;
    if (p.pc) p.pc.close();
    if (p.audioEl) p.audioEl.srcObject = null;
    if (p.tile) { tileObserver.unobserve(p.tile); p.tile.remove(); }
    tiles.delete(id);
    visibleIds.delete(id);
    peers.delete(id);
    analysers.delete(id);
    if (pinnedId === id) pinnedId = null;
    if (activeSpeaker === id) activeSpeaker = null;
    if (peers.size < 30) toast(`${p.info.name} left`);
    refreshAll();
    if (sfu) syncSfu();
  });

  socket.on('peer-state', (info) => {
    const p = peers.get(info.id);
    if (!p) return;
    const wasHand = p.info.hand, wasScreen = p.info.screen;
    p.info = info;
    if (info.hand && !wasHand) toast(`✋ ${info.name} raised their hand`);
    if (info.screen && !wasScreen) { toast(`${info.name} is sharing their screen`); setView('speaker'); }
    refreshAll();
    if (sfu) syncSfu();
  });

  socket.on('host-changed', (id) => {
    hostId = id;
    if (id === me.id) toast('You are now the host');
    else toast(`${nameOf(id)} is now the host`);
    refreshAll();
  });
  socket.on('lock-changed', (v) => { locked = v; toast(v ? 'Meeting locked. Nobody new can join.' : 'Meeting unlocked'); refreshAll(); });
  socket.on('force-mute', () => { if (me.audio) { setAudio(false); toast('The host muted you'); } });
  socket.on('force-lower-hand', () => { if (me.hand) { me.hand = false; socket.emit('state', { hand: false }); refreshAll(); toast('The host lowered your hand'); } });
  socket.on('removed', () => leave('You were removed', 'The host removed you from this meeting.', false));
  socket.on('meeting-ended', () => leave('Meeting ended', 'The host ended this meeting for everyone.', false));
  socket.on('disconnect', (reason) => {
    if (inMeeting && reason !== 'io client disconnect') leave('Connection lost', 'You were disconnected from the meeting. Check your internet and rejoin.');
  });

  const nameOf = (id) => (id === me.id ? me.name : peers.get(id)?.info.name || 'Someone');
  const infoOf = (id) => (id === me.id ? me : peers.get(id)?.info);

  // ================= TILES =================
  const tiles = new Map(); // id -> element
  function makeTile(id) {
    if (tiles.has(id)) return tiles.get(id);
    const el = document.createElement('div');
    el.className = 'tile' + (id === me.id ? ' self' : '');
    el.dataset.id = id;
    el.innerHTML = `
      <video autoplay playsinline ${id === me.id || sfu ? 'muted' : ''}></video>
      <div class="off"><div class="avatar"></div></div>
      <div class="hand">✋</div>
      <span class="status hidden">Connecting…</span>
      <button class="pin" title="Pin">${ICONS.pin}</button>
      <div class="label"><span class="mic-off">${ICONS.micOff}</span><span class="nm"></span></div>`;
    el.querySelector('.pin').onclick = (e) => {
      e.stopPropagation();
      pinnedId = pinnedId === id ? null : id;
      if (pinnedId) setView('speaker'); else refreshAll();
    };
    el.ondblclick = () => { pinnedId = id; setView('speaker'); };
    tiles.set(id, el);
    tileObserver.observe(el);
    const p = peers.get(id);
    if (p) { p.tile = el; if (p.stream.getTracks().length) el.querySelector('video').srcObject = p.stream; }
    $('#grid').append(el);
    return el;
  }

  function updateTile(id) {
    const el = tiles.get(id);
    const info = infoOf(id);
    if (!el || !info) return;
    const v = el.querySelector('video');
    if (id === me.id) {
      const t = outgoingVideo();
      if (t && v.srcObject?.getVideoTracks()[0] !== t) v.srcObject = new MediaStream([t]);
      v.classList.toggle('mirror', !screenTrack);
    }
    const p = peers.get(id);
    el.classList.toggle('video-off', !(info.video || info.screen) || (id === me.id && !outgoingVideo()));
    el.classList.toggle('muted', !info.audio);
    el.classList.toggle('hand-up', !!info.hand);
    el.classList.toggle('screen', !!info.screen);
    el.querySelector('.avatar').textContent = initials(info.name);
    let label = info.name + (id === me.id ? ' (you)' : '');
    if (info.screen) label += ' · sharing';
    el.querySelector('.nm').textContent = label;
    const status = el.querySelector('.status');
    const connecting = p && !p.connected;
    show(status, !!connecting);
    status.textContent = p && p.pc && p.pc.connectionState === 'failed' ? 'Connection failed' : 'Connecting…';
    el.querySelector('.pin').style.display = connecting ? 'none' : '';
  }

  function setView(v) {
    view = v;
    $$('.vt').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
    refreshAll();
  }
  $$('.vt').forEach((b) => (b.onclick = () => { if (b.dataset.view === 'gallery') pinnedId = null; setView(b.dataset.view); }));

  function focusId() {
    if (pinnedId && tiles.has(pinnedId)) return pinnedId;
    if (me.screen) return me.id;
    const sharer = [...peers.values()].find((p) => p.info.screen);
    if (sharer) return sharer.info.id;
    if (activeSpeaker && tiles.has(activeSpeaker)) return activeSpeaker;
    const first = peers.keys().next().value;
    return first || me.id;
  }

  function layout() {
    const stage = $('#stage');
    stage.className = 'stage ' + view;
    const grid = $('#grid'), main = $('#mainSlot');
    if (view === 'speaker') {
      show($('#pager'), false);
      for (const el of tiles.values()) { el.classList.remove('off-page'); el.style.order = ''; }
      const fid = focusId();
      for (const [id, el] of tiles) {
        if (id === fid) { if (el.parentNode !== main) main.append(el); }
        else if (el.parentNode !== grid) grid.append(el);
      }
      // keep self first in filmstrip for orientation
      const self = tiles.get(me.id);
      if (self && self.parentNode === grid) grid.prepend(self);
    } else {
      for (const el of tiles.values()) if (el.parentNode !== grid) grid.append(el);
      // Pages: me first, then whoever is sharing or has a hand up, then everyone else.
      const ids = [...tiles.keys()];
      const rank = (id) => (id === me.id ? 0 : infoOf(id)?.screen ? 1 : infoOf(id)?.hand ? 2 : 3);
      ids.sort((a, b) => rank(a) - rank(b));
      const per = pageSize();
      const pages = Math.max(1, Math.ceil(ids.length / per));
      page = Math.min(page, pages - 1);
      const onPage = new Set(ids.slice(page * per, page * per + per));
      ids.forEach((id, i) => { const el = tiles.get(id); el.style.order = i; el.classList.toggle('off-page', !onPage.has(id)); });
      show($('#pager'), pages > 1);
      $('#pgInfo').textContent = `${page + 1} / ${pages}`;
      $('#pgPrev').disabled = page === 0;
      $('#pgNext').disabled = page >= pages - 1;
      const n = onPage.size;
      const W = stage.clientWidth, H = stage.clientHeight, gap = 10;
      let best = { w: 0, cols: 1 };
      for (let cols = 1; cols <= n; cols++) {
        const rows = Math.ceil(n / cols);
        let w = (W - gap * (cols - 1)) / cols;
        let h = (w * 9) / 16;
        if (h * rows + gap * (rows - 1) > H) { h = (H - gap * (rows - 1)) / rows; w = (h * 16) / 9; }
        if (w > best.w) best = { w, h, cols };
      }
      grid.style.setProperty('--cols', best.cols);
      grid.style.setProperty('--tile-w', Math.floor(best.w) + 'px');
      grid.style.setProperty('--tile-h', Math.floor(best.h) + 'px');
    }
    // re-attach streams (moving video elements can pause them)
    for (const el of tiles.values()) { const v = el.querySelector('video'); if (v.srcObject && v.paused) v.play().catch(() => {}); }
  }
  window.addEventListener('resize', () => inMeeting && layout());
  $('#pgPrev').onclick = () => { page = Math.max(0, page - 1); layout(); };
  $('#pgNext').onclick = () => { page += 1; layout(); };
  new ResizeObserver(() => inMeeting && view === 'gallery' && layout()).observe($('#stage'));

  // ================= ACTIVE SPEAKER =================
  function makeAnalyser(stream) {
    const src = audioCtx.createMediaStreamSource(stream);
    const an = audioCtx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    return { an, buf: new Uint8Array(an.fftSize), level: 0 };
  }
  function readLevel(a) {
    a.an.getByteTimeDomainData(a.buf);
    let sum = 0;
    for (const v of a.buf) { const x = (v - 128) / 128; sum += x * x; }
    return Math.sqrt(sum / a.buf.length);
  }
  function watchAudio(id, stream) {
    if (!audioCtx || !stream.getAudioTracks().length) return;
    try { analysers.set(id, makeAnalyser(stream)); } catch { /* ignore */ }
  }
  let speakerHold = 0;
  setInterval(() => {
    if (!inMeeting) return;
    let loudest = null, max = 0.04;
    for (const [id, a] of analysers) {
      const info = infoOf(id);
      const lvl = info && info.audio ? readLevel(a) : 0;
      a.level = a.level * 0.6 + lvl * 0.4;
      tiles.get(id)?.classList.toggle('speaking', a.level > 0.03);
      if (id !== me.id && a.level > max) { max = a.level; loudest = id; }
    }
    if (loudest && loudest !== activeSpeaker && Date.now() > speakerHold) {
      activeSpeaker = loudest;
      speakerHold = Date.now() + 1500;
      if (view === 'speaker') layout();
    }
  }, 150);

  // ================= CONTROLS =================
  function renderControls() {
    const mic = $('#micBtn'), cam = $('#camBtn');
    mic.querySelector('.ic').innerHTML = me.audio ? ICONS.mic : ICONS.micOff;
    mic.querySelector('.lbl').textContent = me.audio ? 'Mute' : 'Unmute';
    mic.classList.toggle('off', !me.audio);
    cam.querySelector('.ic').innerHTML = me.video ? ICONS.cam : ICONS.camOff;
    cam.querySelector('.lbl').textContent = me.video ? 'Stop video' : 'Start video';
    cam.classList.toggle('off', !me.video);
    $('#shareBtn').classList.toggle('on', !!screenTrack);
    $('#shareBtn .lbl').textContent = screenTrack ? 'Stop sharing' : 'Share screen';
    $('#handBtn').classList.toggle('on', me.hand);
    $('#handBtn .lbl').textContent = me.hand ? 'Lower hand' : 'Raise hand';
    const count = peers.size + 1;
    $('#peopleBadge').textContent = count;
    $('#peopleCount').textContent = count;
    show($('#lockBadge'), locked);
    show($('#endAll'), hostId === me.id);
  }

  function refreshAll() {
    if (!inMeeting) return;
    renderControls();
    for (const id of tiles.keys()) updateTile(id);
    renderPeople();
    layout();
  }

  $('#micBtn').onclick = () => setAudio(!me.audio);
  $('#camBtn').onclick = () => setVideo(!me.video);
  $('#shareBtn').onclick = toggleShare;
  $('#handBtn').onclick = () => { me.hand = !me.hand; socket.emit('state', { hand: me.hand }); refreshAll(); };

  // keyboard shortcuts: Alt+A mic, Alt+V camera, Alt+S share, Alt+H chat
  document.addEventListener('keydown', (e) => {
    if (!inMeeting || !e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'a') setAudio(!me.audio);
    else if (k === 'v') setVideo(!me.video);
    else if (k === 's') toggleShare();
    else if (k === 'h') openPanel('chat');
    else return;
    e.preventDefault();
  });

  // reactions
  $('#reactBtn').onclick = (e) => { e.stopPropagation(); $('#reactMenu').classList.toggle('hidden'); };
  $$('#reactMenu button').forEach((b) => (b.onclick = () => { socket.emit('reaction', b.textContent); show($('#reactMenu'), false); }));
  socket.on('reaction', ({ from, emoji }) => {
    const el = tiles.get(from);
    if (!el) return;
    const s = document.createElement('div');
    s.className = 'burst';
    s.textContent = emoji;
    el.append(s);
    setTimeout(() => s.remove(), 2700);
  });

  // leave
  $('#leaveBtn').onclick = (e) => {
    e.stopPropagation();
    if (hostId === me.id && peers.size) $('#leaveMenu').classList.toggle('hidden');
    else leave();
  };
  $('#leaveOnly').onclick = () => leave();
  $('#endAll').onclick = () => { socket.emit('host-end'); leave('Meeting ended', 'You ended the meeting for everyone.', false); };

  // info card / copy link
  $('#infoBtn').onclick = (e) => { e.stopPropagation(); $('#infoCard').classList.toggle('hidden'); };
  async function copyInvite() {
    const text = `Join my ${APP} meeting\nMeeting ID: ${roomId}\n${inviteLink()}`;
    try { await navigator.clipboard.writeText(text); toast('Invite link copied'); }
    catch { prompt('Copy this invite link:', inviteLink()); }
  }
  $('#copyLink').onclick = copyInvite;
  $('#inviteBtn').onclick = copyInvite;

  // close popovers when clicking elsewhere
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.react-wrap')) show($('#reactMenu'), false);
    if (!e.target.closest('.leave-wrap')) show($('#leaveMenu'), false);
    if (!e.target.closest('#infoCard, #infoBtn')) show($('#infoCard'), false);
    if (!e.target.closest('.more')) $$('.people .menu').forEach((m) => m.remove());
  });

  // ================= SIDE PANEL =================
  let panelTab = null;
  function openPanel(tab) {
    if (panelTab === tab) return closePanel();
    panelTab = tab;
    show($('#panel'));
    $$('.ptab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    show($('#peopleTab'), tab === 'people');
    show($('#chatTab'), tab === 'chat');
    if (tab === 'chat') { unread = false; show($('#chatBadge'), false); setTimeout(() => $('#chatInput').focus(), 0); scrollChat(); }
    layout();
  }
  function closePanel() { panelTab = null; show($('#panel'), false); layout(); }
  $('#peopleBtn').onclick = () => openPanel('people');
  $('#chatBtn').onclick = () => openPanel('chat');
  $('#closePanel').onclick = closePanel;
  $$('.ptab').forEach((b) => (b.onclick = () => { panelTab = null; openPanel(b.dataset.tab); }));

  function renderPeople() {
    const amHost = hostId === me.id;
    show($('#hostTools'), amHost);
    $('#lockBtn').textContent = locked ? 'Unlock meeting' : 'Lock meeting';
    const list = [me, ...[...peers.values()].map((p) => p.info)];
    list.sort((a, b) => (b.id === hostId) - (a.id === hostId) || (b.id === me.id) - (a.id === me.id) || b.hand - a.hand);
    $('#peopleList').innerHTML = list.map((p) => `
      <li class="person" data-id="${p.id}">
        <div class="avatar">${esc(initials(p.name))}</div>
        <div class="who">
          <div class="n">${esc(p.name)}${p.id === me.id ? ' (you)' : ''}</div>
          <div class="r">${p.id === hostId ? 'Host' : 'Participant'}${p.screen ? ' · sharing screen' : ''}</div>
        </div>
        <div class="icons">
          ${p.hand ? '<span title="Hand raised">✋</span>' : ''}
          <span class="${p.audio ? '' : 'bad'}">${p.audio ? ICONS.mic : ICONS.micOff}</span>
          <span class="${p.video ? '' : 'bad'}">${p.video ? ICONS.cam : ICONS.camOff}</span>
          ${amHost && p.id !== me.id ? `<div class="more"><button title="More">${ICONS.dots}</button></div>` : ''}
        </div>
      </li>`).join('');
    $$('.people .more > button').forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      $$('.people .menu').forEach((m) => m.remove());
      const id = b.closest('.person').dataset.id;
      const info = infoOf(id);
      const m = document.createElement('div');
      m.className = 'menu';
      const items = [];
      if (info.audio) items.push(['Mute', () => socket.emit('host-mute', id)]);
      if (info.hand) items.push(['Lower hand', () => socket.emit('host-lower-hand', id)]);
      items.push(['Make host', () => socket.emit('host-transfer', id)]);
      items.push(['Remove from meeting', () => { if (confirm(`Remove ${info.name} from the meeting?`)) socket.emit('host-remove', id); }, 'danger']);
      for (const [label, fn, cls] of items) {
        const btn = document.createElement('button');
        btn.textContent = label;
        if (cls) btn.className = cls;
        btn.onclick = () => { m.remove(); fn(); };
        m.append(btn);
      }
      b.parentNode.append(m);
    }));
  }
  $('#muteAll').onclick = () => { socket.emit('host-mute', 'all'); toast('Everyone else has been muted'); };
  $('#lockBtn').onclick = () => socket.emit('host-lock', !locked);

  // ================= CHAT =================
  const scrollChat = () => { const l = $('#chatLog'); l.scrollTop = l.scrollHeight; };
  $('#chatForm').onsubmit = (e) => {
    e.preventDefault();
    const t = $('#chatInput').value.trim();
    if (!t) return;
    socket.emit('chat', t);
    $('#chatInput').value = '';
  };
  socket.on('chat', (m) => {
    const log = $('#chatLog');
    log.querySelector('.chat-empty')?.remove();
    const el = document.createElement('div');
    el.className = 'msg' + (m.from === me.id ? ' mine' : '');
    const time = new Date(m.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    el.innerHTML = `<div class="meta"><b>${m.from === me.id ? 'You' : esc(m.name)}</b> · ${time}</div><div class="body"></div>`;
    el.querySelector('.body').textContent = m.text;
    log.append(el);
    scrollChat();
    if (m.from !== me.id && panelTab !== 'chat') {
      unread = true;
      show($('#chatBadge'));
      toast(`💬 ${m.name}: ${m.text.slice(0, 80)}`);
    }
  });

  // ================= LEAVE =================
  function leave(title = 'You left the meeting', msg = `Thanks for meeting with ${APP}.`, canRejoin = true) {
    if (!inMeeting && !roomId) return;
    inMeeting = false;
    stopShare();
    for (const p of peers.values()) { if (p.pc) p.pc.close(); if (p.audioEl) p.audioEl.srcObject = null; }
    if (sfu) { sfu.stop(); sfu = null; }
    for (const el of tiles.values()) tileObserver.unobserve(el);
    visibleIds.clear();
    page = 0;
    peers.clear();
    tiles.clear();
    analysers.clear();
    pinnedId = activeSpeaker = null;
    me.hand = false;
    clearInterval(timerInt);
    if (socket.connected) socket.disconnect();
    closePanel();
    show($('#meeting'), false);
    show($('#ended'));
    $('#endedTitle').textContent = title;
    $('#endedMsg').textContent = msg;
    show($('#rejoinBtn'), canRejoin);
    document.title = `${APP} — video meetings`;
  }
  $('#rejoinBtn').onclick = () => join(roomId);
  window.addEventListener('beforeunload', () => { if (inMeeting) socket.disconnect(); });

  // ================= START =================
  document.title = `${APP} — video meetings`;
  sfuReady = window.SfuClient ? SfuClient.available() : Promise.resolve(false);
  sfuReady.then((big) => { if (big) $('.lede').textContent = $('.lede').textContent.replace('up to 12 people', 'up to 100 people'); });
  $$('.brand span').forEach((el) => (el.textContent = APP));
  $('#endedMsg').textContent = `Thanks for meeting with ${APP}.`;
  (async () => {
    renderPreview();
    if (!navigator.mediaDevices?.getUserMedia) {
      $('#previewMsg').textContent = `This browser cannot use a camera here. Open ${APP} over https or on localhost.`;
      return;
    }
    await getMedia();
    renderPreview();
    startPreviewMeter();
  })();
})();
