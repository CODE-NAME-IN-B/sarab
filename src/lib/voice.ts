'use client';

import type { RoomSignalMessage } from './roomStore';

/**
 * Lightweight WebRTC peer-to-peer mesh audio manager using room SSE signaling.
 * Uses free public STUN server only (zero media server cost).
 */
export class VoiceMeshManager {
  private code: string;
  private selfId: string;
  private localStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private audios = new Map<string, HTMLAudioElement>();
  private userMuted = false;
  private nightMuted = false;
  private active = false;

  constructor(code: string, selfId: string) {
    this.code = code;
    this.selfId = selfId;
  }

  private getIceServers(): RTCIceServer[] {
    const stun = process.env.NEXT_PUBLIC_STUN_URL || 'stun:stun.l.google.com:19302';
    return [{ urls: stun }];
  }

  public async enable(): Promise<boolean> {
    if (this.active) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      this.active = true;
      this.applyMuteState();
      return true;
    } catch {
      return false;
    }
  }

  public setUserMuted(muted: boolean): void {
    this.userMuted = muted;
    this.applyMuteState();
  }

  public setNightMuted(muted: boolean): void {
    this.nightMuted = muted;
    this.applyMuteState();
  }

  public isEffectivelyMuted(): boolean {
    return this.userMuted || this.nightMuted;
  }

  private applyMuteState(): void {
    const enabled = this.active && !this.userMuted && !this.nightMuted;
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = enabled;
      }
    }
    for (const audio of this.audios.values()) {
      audio.muted = this.nightMuted;
    }
  }

  private async postSignal(msg: Omit<RoomSignalMessage, 'fromId'>): Promise<void> {
    await fetch(`/api/rooms/${encodeURIComponent(this.code)}/signal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromId: this.selfId, ...msg }),
    }).catch(() => {});
  }

  private getOrCreatePeer(peerId: string): RTCPeerConnection {
    const existing = this.peers.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: this.getIceServers() });
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        void this.postSignal({ toId: peerId, kind: 'ice', payload: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      let audio = this.audios.get(peerId);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        this.audios.set(peerId, audio);
      }
      if (ev.streams[0]) {
        audio.srcObject = ev.streams[0];
      }
      audio.muted = this.nightMuted;
    };

    this.peers.set(peerId, pc);
    return pc;
  }

  public async connectToPeers(peerIds: string[]): Promise<void> {
    if (!this.active) return;
    for (const peerId of peerIds) {
      if (peerId === this.selfId || this.peers.has(peerId)) continue;
      // Only the lexicographically smaller ID initiates the offer to avoid glare.
      if (this.selfId < peerId) {
        const pc = this.getOrCreatePeer(peerId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await this.postSignal({ toId: peerId, kind: 'offer', payload: offer });
      }
    }
  }

  public async handleSignal(msg: RoomSignalMessage): Promise<void> {
    if (!this.active || msg.fromId === this.selfId) return;
    if (msg.toId && msg.toId !== this.selfId) return;

    const pc = this.getOrCreatePeer(msg.fromId);
    try {
      if (msg.kind === 'offer') {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.payload as RTCSessionDescriptionInit));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await this.postSignal({ toId: msg.fromId, kind: 'answer', payload: answer });
      } else if (msg.kind === 'answer') {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.payload as RTCSessionDescriptionInit));
      } else if (msg.kind === 'ice') {
        await pc.addIceCandidate(new RTCIceCandidate(msg.payload as RTCIceCandidateInit));
      }
    } catch {
      // Ignore transient ICE/SDP negotiation race.
    }
  }

  public destroy(): void {
    this.active = false;
    for (const pc of this.peers.values()) {
      pc.close();
    }
    this.peers.clear();
    for (const audio of this.audios.values()) {
      audio.srcObject = null;
    }
    this.audios.clear();
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        track.stop();
      }
      this.localStream = null;
    }
  }
}
