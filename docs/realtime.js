/* Focus — meeting "socket" built on Supabase Realtime (presence + broadcast).
 * Gives app.js a tiny socket.io-like API: emit(event, data, ack) and on(event, fn).
 * Presence holds who is in the meeting and their mic/camera/hand state.
 * Broadcast carries WebRTC offers/answers, chat, reactions and host actions. */
(() => {
  'use strict';

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
  const clean = (s, max) => String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
  const REACTIONS = ['👍', '👏', '❤️', '😂', '😮', '🎉'];

  class FocusSocket {
    constructor() {
      this.id = uid();
      this.connected = false;
      this.handlers = {};
      this.channel = null;
      this.meta = null;       // my presence data
      this.people = new Map(); // id -> meta (others)
      this.hostId = null;
      this.locked = false;
      this.client = null;
    }

    on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
    fire(ev, ...args) { for (const fn of this.handlers[ev] || []) { try { fn(...args); } catch (e) { console.error(e); } } }
    connect() { /* the channel opens on join */ }

    getClient() {
      if (!this.client) {
        const cfg = window.FOCUS_CONFIG;
        const lib = window.FOCUS_SUPABASE || window.supabase;
        this.client = lib.createClient(cfg.supabaseUrl, cfg.supabaseKey, { realtime: { params: { eventsPerSecond: 40 } } });
      }
      return this.client;
    }

    disconnect() {
      this.connected = false;
      const ch = this.channel;
      this.channel = null;
      this.people.clear();
      if (ch) { ch.untrack && ch.untrack().catch(() => {}); this.getClient().removeChannel(ch); }
      this.id = uid(); // fresh identity for a rejoin
    }

    send(type, payload = {}) {
      if (!this.channel) return;
      this.channel.send({ type: 'broadcast', event: 'm', payload: { ...payload, type, from: this.id } });
    }

    track() { if (this.channel) this.channel.track(this.meta).catch(() => {}); }

    readPresence() {
      const map = new Map();
      const state = this.channel.presenceState();
      for (const key of Object.keys(state)) {
        const metas = state[key];
        const m = metas[metas.length - 1];
        if (m && m.id) map.set(m.id, m);
      }
      return map;
    }

    // Host = most recent claimer; if nobody claims it, whoever has been in the meeting longest.
    pickHost(all) {
      const claim = [...all.values()].filter((m) => m.isHost).sort((a, b) => b.hostSince - a.hostSince || (a.id < b.id ? -1 : 1));
      if (claim.length) return claim[0];
      return [...all.values()].sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1))[0];
    }

    claimHost() {
      this.meta.isHost = true;
      this.meta.hostSince = Date.now();
      this.meta.locked = this.locked;
      this.track();
    }

    onSync() {
      if (!this.channel || !this.connected) return;
      const now = this.readPresence();
      now.set(this.id, this.meta);
      // joins and state changes
      for (const [id, m] of now) {
        if (id === this.id) continue;
        const old = this.people.get(id);
        const pub = this.publicInfo(m);
        if (!old) { this.people.set(id, m); this.fire('peer-joined', pub); }
        else if (JSON.stringify(this.publicInfo(old)) !== JSON.stringify(pub)) { this.people.set(id, m); this.fire('peer-state', pub); }
        else this.people.set(id, m);
      }
      // leaves
      for (const id of [...this.people.keys()]) {
        if (!now.has(id)) { this.people.delete(id); this.fire('peer-left', id); }
      }
      // host + lock
      const host = this.pickHost(now);
      if (host.id === this.id && !this.meta.isHost) this.claimHost();
      if (host.id !== this.id && this.meta.isHost && host.isHost) { this.meta.isHost = false; this.track(); }
      if (host.id !== this.hostId) { this.hostId = host.id; this.fire('host-changed', host.id); }
      const lockNow = host.id === this.id ? this.locked : !!host.locked;
      if (lockNow !== this.locked) { this.locked = lockNow; this.fire('lock-changed', lockNow); }
    }

    publicInfo(m) {
      return { id: m.id, name: m.name, audio: !!m.audio, video: !!m.video, hand: !!m.hand, screen: !!m.screen, sfu: typeof m.sfu === 'string' ? m.sfu.slice(0, 128) : null };
    }

    onMessage(p) {
      if (!p || p.from === this.id && !['chat', 'reaction'].includes(p.type)) return;
      const fromHost = p.from === this.hostId;
      const forMe = p.to === this.id;
      switch (p.type) {
        case 'signal': if (forMe) this.fire('signal', { from: p.from, data: p.data }); break;
        case 'chat': {
          const sender = p.from === this.id ? this.meta : this.people.get(p.from);
          const text = clean(p.text, 1000);
          if (sender && text) this.fire('chat', { from: p.from, name: sender.name, text, ts: p.ts || Date.now() });
          break;
        }
        case 'reaction': if (REACTIONS.includes(p.emoji)) this.fire('reaction', { from: p.from, emoji: p.emoji }); break;
        case 'mute': if (fromHost && (forMe || p.to === 'all')) this.fire('force-mute'); break;
        case 'lower-hand': if (fromHost && forMe) this.fire('force-lower-hand'); break;
        case 'remove': if (fromHost && forMe) { this.fire('removed'); this.disconnect(); } break;
        case 'end': if (fromHost) { this.fire('meeting-ended'); this.disconnect(); } break;
        case 'transfer': if (fromHost && forMe) this.claimHost(); break;
      }
    }

    emit(ev, data, ack) {
      switch (ev) {
        case 'join': return this.join(data, ack);
        case 'signal': return this.send('signal', { to: data.to, data: data.data });
        case 'state':
          if (!this.meta) return;
          for (const k of ['audio', 'video', 'hand', 'screen']) if (k in data) this.meta[k] = !!data[k];
          if (typeof data.sfu === 'string') this.meta.sfu = data.sfu;
          return this.track();
        case 'chat': return this.send('chat', { text: clean(data, 1000), ts: Date.now() });
        case 'reaction': return this.send('reaction', { emoji: data });
        case 'host-mute': return this.isHost() && this.send('mute', { to: data });
        case 'host-lower-hand': return this.isHost() && this.send('lower-hand', { to: data });
        case 'host-remove': return this.isHost() && this.send('remove', { to: data });
        case 'host-end': return this.isHost() && this.send('end');
        case 'host-transfer':
          if (!this.isHost()) return;
          this.send('transfer', { to: data });
          this.meta.isHost = false; // the new host claims it when the message arrives
          this.meta.hostSince = 0;
          return this.track();
        case 'host-lock':
          if (!this.isHost()) return;
          this.locked = !!data;
          this.meta.locked = this.locked;
          this.track();
          return this.fire('lock-changed', this.locked);
      }
    }

    isHost() { return this.hostId === this.id; }

    join(data, ack) {
      const room = clean(data && data.room, 11);
      if (!/^\d{3}-\d{3}-\d{3}$/.test(room)) return ack({ error: 'That meeting ID is not valid. It should look like 123-456-789.' });
      if (this.channel) this.disconnect();
      let client;
      try { client = this.getClient(); } catch (e) { return ack({ error: 'Focus could not load. Check your internet and refresh the page.' }); }
      const ch = client.channel('focus-' + room, { config: { presence: { key: this.id }, broadcast: { self: true } } });
      this.channel = ch;
      this.people.clear();
      this.hostId = null;
      this.locked = false;
      let firstSync = null;
      const gotFirstSync = new Promise((r) => (firstSync = r));
      ch.on('presence', { event: 'sync' }, () => { firstSync(); this.onSync(); });
      ch.on('broadcast', { event: 'm' }, ({ payload }) => this.onMessage(payload));

      let done = false;
      const fail = (msg) => { if (done) return; done = true; this.disconnect(); ack({ error: msg }); };
      const timer = setTimeout(() => fail('Could not reach the Focus meeting service. Check your internet and try again.'), 15000);

      ch.subscribe(async (status) => {
        if (status === 'SUBSCRIBED' && !done) {
          // Give presence a moment to tell us who is already here.
          await Promise.race([gotFirstSync, new Promise((r) => setTimeout(r, 1500))]);
          if (done || this.channel !== ch) return;
          const others = this.readPresence();
          others.delete(this.id);
          const host = others.size ? this.pickHost(others) : null;
          if (host && host.locked) return fail('The host has locked this meeting. Nobody new can join right now.');
          // The first person decides the meeting type; everyone after follows it.
          const big = host ? !!host.big : !!data.big;
          if (big && !data.big) return fail('This meeting needs the large-meeting video server, which is not available here. Open the meeting link exactly as it was sent to you.');
          const max = big ? 100 : 12;
          if (others.size >= max) return fail(`This meeting is full (${max} people max).`);
          const startedAt = others.size ? Math.min(...[...others.values()].map((m) => m.startedAt || Date.now())) : Date.now();
          this.meta = {
            id: this.id, name: clean(data.name, 40) || 'Guest', audio: !!data.audio, video: !!data.video,
            hand: false, screen: false, big, sfu: null, joinedAt: Date.now(), startedAt, isHost: !host, hostSince: host ? 0 : Date.now(), locked: false,
          };
          await ch.track(this.meta);
          done = true;
          clearTimeout(timer);
          this.connected = true;
          for (const [id, m] of others) this.people.set(id, m);
          this.hostId = host ? host.id : this.id;
          this.locked = host ? !!host.locked : false;
          ack({
            self: this.publicInfo(this.meta), hostId: this.hostId, locked: this.locked, startedAt, big,
            participants: [...others.values()].map((m) => this.publicInfo(m)),
          });
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          if (!done) fail('Could not reach the Focus meeting service. Check your internet and try again.');
        }
      });
    }
  }

  window.FocusSocket = FocusSocket;
})();
