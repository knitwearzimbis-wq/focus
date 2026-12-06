/* Focus — large-meeting video through the Cloudflare Realtime SFU.
 * Each person sends their mic + camera once to Cloudflare, and pulls only the
 * tracks they need (everyone's audio, and video only for tiles on screen).
 * All calls go through /api/sfu/* (a Pages Function that holds the secret). */
(() => {
  'use strict';

  const API = (window.FOCUS_CONFIG && window.FOCUS_CONFIG.sfuApi) || 'api/sfu/';
  const BITRATE = { cam: 600000, screen: 1500000 };

  class SfuClient {
    constructor({ onTrack, onTrackGone, onState }) {
      this.onTrack = onTrack;
      this.onTrackGone = onTrackGone;
      this.onState = onState || (() => {});
      this.pc = null;
      this.sessionId = null;
      this.mids = new Map();   // mid -> { peer, kind }
      this.pulled = new Map(); // "peer|kind" -> { mid, sessionId }
      this.chain = Promise.resolve();
      this.closed = false;
      this.retryTimer = null;
      this.desired = new Map();
    }

    static async available() {
      try {
        const r = await fetch(API + 'ping', { cache: 'no-store' });
        if (!r.ok) return false;
        const j = await r.json();
        return !!j.ok;
      } catch { return false; }
    }

    async api(path, method, body) {
      const r = await fetch(API + path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      let j = {};
      try { j = await r.json(); } catch { /* empty */ }
      if (!r.ok || j.errorCode) throw new Error(j.errorDescription || j.errorCode || 'Video server error ' + r.status);
      return j;
    }

    queue(fn) {
      const next = this.chain.then(() => (this.closed ? null : fn()));
      this.chain = next.catch((e) => console.warn('[sfu]', e));
      return next;
    }

    // Publish my mic + camera. Resolves with my session id.
    start(audioTrack, videoTrack) {
      return this.queue(async () => {
        const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' });
        this.pc = pc;
        pc.ontrack = (e) => {
          const m = this.mids.get(e.transceiver.mid);
          if (m) this.onTrack(m.peer, m.kind, e.track);
        };
        pc.onconnectionstatechange = () => this.onState(pc.connectionState);

        const { sessionId } = await this.api('sessions/new', 'POST');
        this.sessionId = sessionId;
        this.audioTx = pc.addTransceiver(audioTrack || 'audio', { direction: 'sendonly' });
        this.videoTx = pc.addTransceiver(videoTrack || 'video', { direction: 'sendonly', sendEncodings: [{ maxBitrate: BITRATE.cam }] });

        await pc.setLocalDescription(await pc.createOffer());
        const res = await this.api(`sessions/${sessionId}/tracks/new`, 'POST', {
          sessionDescription: { type: 'offer', sdp: pc.localDescription.sdp },
          tracks: [
            { location: 'local', mid: this.audioTx.mid, trackName: 'audio' },
            { location: 'local', mid: this.videoTx.mid, trackName: 'video' },
          ],
        });
        await pc.setRemoteDescription(res.sessionDescription);
        await this.waitConnected();
        return sessionId;
      });
    }

    waitConnected() {
      const pc = this.pc;
      if (pc.connectionState === 'connected') return Promise.resolve();
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Could not connect to the video server.')), 15000);
        const check = () => {
          if (pc.connectionState === 'connected') { clearTimeout(t); resolve(); }
          else if (pc.connectionState === 'failed') { clearTimeout(t); reject(new Error('Could not connect to the video server.')); }
        };
        pc.addEventListener('connectionstatechange', check);
      });
    }

    async setLocal(audioTrack, videoTrack, isScreen) {
      if (!this.audioTx) return;
      await this.audioTx.sender.replaceTrack(audioTrack || null).catch(() => {});
      await this.videoTx.sender.replaceTrack(videoTrack || null).catch(() => {});
      try {
        const p = this.videoTx.sender.getParameters();
        if (p.encodings && p.encodings[0]) {
          p.encodings[0].maxBitrate = isScreen ? BITRATE.screen : BITRATE.cam;
          await this.videoTx.sender.setParameters(p);
        }
      } catch { /* optional */ }
    }

    // desired: Map("peer|kind" -> { peer, kind, sessionId })
    sync(desired) {
      this.desired = desired;
      return this.queue(() => this.reconcile());
    }

    async reconcile() {
      if (!this.sessionId) return;
      const desired = this.desired;
      const toClose = [];
      for (const [key, cur] of this.pulled) {
        const want = desired.get(key);
        if (!want || want.sessionId !== cur.sessionId) toClose.push(key);
      }
      if (toClose.length) await this.close(toClose);

      const toPull = [];
      for (const [key, want] of desired) if (!this.pulled.has(key)) toPull.push(want);
      for (let i = 0; i < toPull.length; i += 24) await this.pull(toPull.slice(i, i + 24));
    }

    async pull(list) {
      const pc = this.pc;
      const res = await this.api(`sessions/${this.sessionId}/tracks/new`, 'POST', {
        tracks: list.map((x) => ({ location: 'remote', sessionId: x.sessionId, trackName: x.kind })),
      });
      let failed = false;
      for (const t of res.tracks || []) {
        const x = list.find((w) => w.sessionId === t.sessionId && w.kind === t.trackName);
        if (!x) continue;
        if (t.errorCode || !t.mid) { failed = true; continue; }
        this.mids.set(t.mid, { peer: x.peer, kind: x.kind });
        this.pulled.set(x.peer + '|' + x.kind, { mid: t.mid, sessionId: x.sessionId });
      }
      if (res.requiresImmediateRenegotiation && res.sessionDescription) {
        await pc.setRemoteDescription(res.sessionDescription);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await this.api(`sessions/${this.sessionId}/renegotiate`, 'PUT', {
          sessionDescription: { type: 'answer', sdp: pc.localDescription.sdp },
        });
      }
      // A track someone just published may not be ready yet: try again shortly.
      if (failed) this.scheduleRetry();
    }

    scheduleRetry() {
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => this.queue(() => this.reconcile()), 2500);
    }

    async close(keys) {
      const pc = this.pc;
      const mids = [];
      for (const key of keys) {
        const cur = this.pulled.get(key);
        this.pulled.delete(key);
        if (!cur) continue;
        const m = this.mids.get(cur.mid);
        this.mids.delete(cur.mid);
        if (m) this.onTrackGone(m.peer, m.kind);
        mids.push(cur.mid);
      }
      if (!mids.length) return;
      for (const t of pc.getTransceivers()) if (mids.includes(t.mid) && !t.stopped) { try { t.stop(); } catch { /* ignore */ } }
      try {
        await pc.setLocalDescription(await pc.createOffer());
        const res = await this.api(`sessions/${this.sessionId}/tracks/close`, 'PUT', {
          tracks: mids.map((mid) => ({ mid })),
          sessionDescription: { type: 'offer', sdp: pc.localDescription.sdp },
          force: false,
        });
        if (res.sessionDescription) await pc.setRemoteDescription(res.sessionDescription);
      } catch (e) {
        // Fall back to closing without renegotiation so we never get stuck.
        console.warn('[sfu] close', e);
        if (pc.signalingState === 'have-local-offer') await pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
        await this.api(`sessions/${this.sessionId}/tracks/close`, 'PUT', { tracks: mids.map((mid) => ({ mid })), force: true }).catch(() => {});
      }
    }

    stop() {
      this.closed = true;
      clearTimeout(this.retryTimer);
      if (this.pc) this.pc.close();
      this.pc = null;
    }
  }

  window.SfuClient = SfuClient;
})();
