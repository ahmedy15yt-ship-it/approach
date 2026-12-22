import { useCallback, useEffect, useRef, useState } from 'react';

export interface StudyRoomPeer {
  peerId: string;
  name: string;
  micOn: boolean;
  speaking: boolean;
}

export interface StudyRoomMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt: string;
}

export interface StudyRoomTimerState {
  durationMinutes: number;
  isRunning: boolean;
  startedAtMs: number | null;
  pausedRemainingMs: number;
}

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function getOrCreatePeerId(): string {
  try {
    const key = 'nahj_study_peer_id';
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const created = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(key, created);
    return created;
  } catch {
    return `p_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function useStudyRoom(params: {
  roomId: string;
  roomTitle: string;
  userName: string;
  initialDurationMinutes?: number;
}) {
  const { roomId, roomTitle, userName, initialDurationMinutes = 50 } = params;
  const peerIdRef = useRef<string>(getOrCreatePeerId());
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const intentionalCloseRef = useRef(false);
  const serverOffsetMsRef = useRef(0);

  // Voice / WebRTC refs
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteAudioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const speakingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastSpeakingRef = useRef(false);
  const isRoomMutedRef = useRef(false);
  const isMicOnRef = useRef(false);

  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [peers, setPeers] = useState<StudyRoomPeer[]>([]);
  const [invitedFriends, setInvitedFriends] = useState<string[]>([]);
  const [messages, setMessages] = useState<StudyRoomMessage[]>([]);
  const [timer, setTimer] = useState<StudyRoomTimerState>({
    durationMinutes: initialDurationMinutes,
    isRunning: false,
    startedAtMs: null,
    pausedRemainingMs: initialDurationMinutes * 60 * 1000,
  });
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [isMicOn, setIsMicOn] = useState(false);
  const [isSelfSpeaking, setIsSelfSpeaking] = useState(false);
  const [isRoomMuted, setIsRoomMuted] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [voiceConnectedCount, setVoiceConnectedCount] = useState(0);

  useEffect(() => {
    isRoomMutedRef.current = isRoomMuted;
    for (const audioEl of remoteAudioRefs.current.values()) {
      audioEl.muted = isRoomMuted;
      if (!isRoomMuted) {
        audioEl.play().catch(() => {
          // Browser may wait for next user gesture before unmuting autoplay
        });
      }
    }
  }, [isRoomMuted]);

  const sendJson = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const updateVoiceCount = useCallback(() => {
    let count = 0;
    for (const pc of peerConnectionsRef.current.values()) {
      if (pc.connectionState === 'connected') count += 1;
    }
    setVoiceConnectedCount(count);
  }, []);

  const cleanupPeerConnection = useCallback(
    (remotePeerId: string) => {
      const pc = peerConnectionsRef.current.get(remotePeerId);
      if (pc) {
        try {
          pc.ontrack = null;
          pc.onicecandidate = null;
          pc.onconnectionstatechange = null;
          pc.close();
        } catch {
          // ignore
        }
        peerConnectionsRef.current.delete(remotePeerId);
      }
      const audioEl = remoteAudioRefs.current.get(remotePeerId);
      if (audioEl) {
        try {
          audioEl.pause();
          audioEl.srcObject = null;
          audioEl.remove();
        } catch {
          // ignore
        }
        remoteAudioRefs.current.delete(remotePeerId);
      }
      updateVoiceCount();
    },
    [updateVoiceCount]
  );

  const cleanupAllVoice = useCallback(() => {
    if (speakingTimerRef.current) {
      clearInterval(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    for (const remotePeerId of Array.from(peerConnectionsRef.current.keys())) {
      cleanupPeerConnection(remotePeerId);
    }
    isMicOnRef.current = false;
    setIsMicOn(false);
    setIsSelfSpeaking(false);
    lastSpeakingRef.current = false;
  }, [cleanupPeerConnection]);

  const attachRemoteAudio = useCallback((remotePeerId: string, stream: MediaStream) => {
    let audioEl = remoteAudioRefs.current.get(remotePeerId);
    if (!audioEl) {
      audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', 'true');
      audioEl.style.display = 'none';
      document.body.appendChild(audioEl);
      remoteAudioRefs.current.set(remotePeerId, audioEl);
    }
    audioEl.srcObject = stream;
    audioEl.muted = isRoomMutedRef.current;
    audioEl.play().catch(() => {
      // Autoplay will resume on next user interaction
    });
  }, []);

  const ensurePeerConnection = useCallback(
    (remotePeerId: string) => {
      const existing = peerConnectionsRef.current.get(remotePeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getAudioTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      } else {
        // Ensure we can still receive remote voice even before opening our own mic
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendJson({
            type: 'rtc:ice',
            toPeerId: remotePeerId,
            candidate: event.candidate,
          });
        }
      };

      pc.ontrack = (event) => {
        const [remoteStream] = event.streams;
        if (remoteStream) {
          attachRemoteAudio(remotePeerId, remoteStream);
        }
      };

      pc.onconnectionstatechange = () => {
        updateVoiceCount();
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupPeerConnection(remotePeerId);
        }
      };

      peerConnectionsRef.current.set(remotePeerId, pc);
      return pc;
    },
    [attachRemoteAudio, cleanupPeerConnection, sendJson, updateVoiceCount]
  );

  const renegotiateWithPeer = useCallback(
    async (remotePeerId: string) => {
      try {
        const pc = ensurePeerConnection(remotePeerId);
        if (localStreamRef.current) {
          const localTrack = localStreamRef.current.getAudioTracks()[0];
          const senders = pc.getSenders();
          const audioSender = senders.find((s) => s.track?.kind === 'audio');
          if (audioSender && localTrack) {
            await audioSender.replaceTrack(localTrack);
          } else if (localTrack) {
            // Upgrade recvonly transceiver if present
            const transceiver = pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio');
            if (transceiver) {
              transceiver.direction = 'sendrecv';
              await transceiver.sender.replaceTrack(localTrack);
            } else {
              pc.addTrack(localTrack, localStreamRef.current);
            }
          }
        }
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendJson({
          type: 'rtc:offer',
          toPeerId: remotePeerId,
          sdp: offer,
        });
      } catch {
        // Ignore transient signaling race
      }
    },
    [ensurePeerConnection, sendJson]
  );

  const startVoiceLevelMonitor = useCallback(
    (stream: MediaStream) => {
      if (speakingTimerRef.current) {
        clearInterval(speakingTimerRef.current);
        speakingTimerRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx: AudioContext = new AudioCtx();
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        const source = ctx.createMediaStreamSource(stream);
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        audioCtxRef.current = ctx;

        speakingTimerRef.current = setInterval(() => {
          if (!isMicOnRef.current) {
            if (lastSpeakingRef.current) {
              lastSpeakingRef.current = false;
              setIsSelfSpeaking(false);
              sendJson({ type: 'room:speaking', speaking: false });
            }
            return;
          }
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          const speaking = avg > 18;
          if (speaking !== lastSpeakingRef.current) {
            lastSpeakingRef.current = speaking;
            setIsSelfSpeaking(speaking);
            sendJson({ type: 'room:speaking', speaking });
          }
        }, 180);
      } catch {
        // AudioContext unavailable — voice still works normally
      }
    },
    [sendJson]
  );

  // WebSocket lifecycle (re-connects automatically on room change or network drop)
  useEffect(() => {
    if (!roomId) {
      intentionalCloseRef.current = true;
      cleanupAllVoice();
      setPeers([]);
      setInvitedFriends([]);
      setMessages([]);
      setTimer({
        durationMinutes: initialDurationMinutes,
        isRunning: false,
        startedAtMs: null,
        pausedRemainingMs: initialDurationMinutes * 60 * 1000,
      });
      setConnectionState('offline');
      return;
    }
    intentionalCloseRef.current = false;

    const connect = () => {
      if (intentionalCloseRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/study-room`;
      setConnectionState(reconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setConnectionState('offline');
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttemptsRef.current = 0;
        setConnectionState('connected');
        sendJson({
          type: 'room:join',
          roomId,
          peerId: peerIdRef.current,
          name: userName || 'طالب نَهج',
          micOn: isMicOnRef.current,
          title: roomTitle,
          durationMinutes: initialDurationMinutes,
        });
      };

      ws.onmessage = async (event) => {
        let msg: any;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'room:state') {
          if (typeof msg.serverTimeMs === 'number') {
            serverOffsetMsRef.current = msg.serverTimeMs - Date.now();
          }
          if (msg.timer) setTimer(msg.timer);
          if (Array.isArray(msg.invitedFriends)) setInvitedFriends(msg.invitedFriends);
          if (Array.isArray(msg.messages)) setMessages(msg.messages);
          if (Array.isArray(msg.peers)) {
            setPeers(msg.peers);
            // Initiate WebRTC offer to existing peers using deterministic tie-breaker
            for (const p of msg.peers as StudyRoomPeer[]) {
              if (p.peerId === peerIdRef.current) continue;
              if (peerIdRef.current < p.peerId) {
                renegotiateWithPeer(p.peerId);
              }
            }
          }
          return;
        }

        if (msg.type === 'peer:joined' && msg.peer) {
          const incoming = msg.peer as StudyRoomPeer;
          setPeers((prev) => {
            if (prev.some((p) => p.peerId === incoming.peerId)) return prev;
            return [...prev, incoming];
          });
          if (incoming.peerId !== peerIdRef.current && peerIdRef.current < incoming.peerId) {
            renegotiateWithPeer(incoming.peerId);
          }
          return;
        }

        if (msg.type === 'peer:left' && msg.peerId) {
          cleanupPeerConnection(msg.peerId);
          setPeers((prev) => prev.filter((p) => p.peerId !== msg.peerId));
          return;
        }

        if (msg.type === 'peer:updated' && msg.peerId) {
          setPeers((prev) =>
            prev.map((p) =>
              p.peerId === msg.peerId
                ? {
                    ...p,
                    micOn: typeof msg.micOn === 'boolean' ? msg.micOn : p.micOn,
                    speaking: typeof msg.speaking === 'boolean' ? msg.speaking : p.speaking,
                  }
                : p
            )
          );
          return;
        }

        if (msg.type === 'room:chat' && msg.message) {
          const incoming = msg.message as StudyRoomMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming].slice(-120);
          });
          return;
        }

        if (msg.type === 'room:chat-locked') {
          return;
        }

        if (msg.type === 'room:invites' && Array.isArray(msg.invitedFriends)) {
          setInvitedFriends(msg.invitedFriends);
          return;
        }

        if (msg.type === 'room:timer' && msg.timer) {
          if (typeof msg.serverTimeMs === 'number') {
            serverOffsetMsRef.current = msg.serverTimeMs - Date.now();
          }
          setTimer(msg.timer);
          return;
        }

        if (msg.type === 'rtc:offer' && msg.fromPeerId && msg.sdp) {
          try {
            const pc = ensurePeerConnection(msg.fromPeerId);
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            if (localStreamRef.current) {
              const localTrack = localStreamRef.current.getAudioTracks()[0];
              const transceiver = pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio');
              if (transceiver && localTrack) {
                transceiver.direction = 'sendrecv';
                await transceiver.sender.replaceTrack(localTrack);
              }
            }
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendJson({
              type: 'rtc:answer',
              toPeerId: msg.fromPeerId,
              sdp: answer,
            });
          } catch {
            // ignore signaling race
          }
          return;
        }

        if (msg.type === 'rtc:answer' && msg.fromPeerId && msg.sdp) {
          try {
            const pc = peerConnectionsRef.current.get(msg.fromPeerId);
            if (pc && pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            }
          } catch {
            // ignore
          }
          return;
        }

        if (msg.type === 'rtc:ice' && msg.fromPeerId && msg.candidate) {
          try {
            const pc = ensurePeerConnection(msg.fromPeerId);
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
          } catch {
            // ignore
          }
        }
      };

      ws.onclose = () => {
        if (intentionalCloseRef.current) return;
        setConnectionState('reconnecting');
        const delay = Math.min(8000, 1000 * Math.pow(1.6, reconnectAttemptsRef.current));
        reconnectAttemptsRef.current += 1;
        reconnectTimerRef.current = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      intentionalCloseRef.current = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
      for (const remotePeerId of Array.from(peerConnectionsRef.current.keys())) {
        cleanupPeerConnection(remotePeerId);
      }
    };
  }, [
    roomId,
    roomTitle,
    userName,
    initialDurationMinutes,
    sendJson,
    ensurePeerConnection,
    renegotiateWithPeer,
    cleanupPeerConnection,
  ]);

  // Cleanup microphone & audio on full unmount
  useEffect(() => {
    return () => {
      cleanupAllVoice();
    };
  }, [cleanupAllVoice]);

  // 1-second local tick synchronized with server clock offset
  useEffect(() => {
    const id = setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const toggleMic = useCallback(async () => {
    setMicError(null);

    // Turning OFF microphone
    if (isMicOnRef.current) {
      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getAudioTracks()) {
          track.enabled = false;
        }
      }
      isMicOnRef.current = false;
      setIsMicOn(false);
      setIsSelfSpeaking(false);
      lastSpeakingRef.current = false;
      sendJson({ type: 'room:mic-status', micOn: false });
      return;
    }

    // Turning ON microphone
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('متصفحك لا يدعم تشغيل الميكروفون حالياً.');
      return;
    }

    try {
      if (!localStreamRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        localStreamRef.current = stream;
        startVoiceLevelMonitor(stream);
      } else {
        for (const track of localStreamRef.current.getAudioTracks()) {
          track.enabled = true;
        }
      }

      isMicOnRef.current = true;
      setIsMicOn(true);
      sendJson({ type: 'room:mic-status', micOn: true });

      // Renegotiate with all currently connected peers so they immediately hear us
      for (const p of peers) {
        if (p.peerId !== peerIdRef.current) {
          renegotiateWithPeer(p.peerId);
        }
      }
    } catch (err: any) {
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setMicError('يرجى السماح للمتصفح بالوصول إلى الميكروفون.');
      } else {
        setMicError('تعذر تشغيل الميكروفون. تأكد من توصيله.');
      }
      isMicOnRef.current = false;
      setIsMicOn(false);
    }
  }, [peers, renegotiateWithPeer, sendJson, startVoiceLevelMonitor]);

  const toggleRoomMute = useCallback(() => {
    setIsRoomMuted((prev) => !prev);
  }, []);

  const isChatLocked = Boolean(
    timer.isRunning &&
      timer.startedAtMs &&
      timer.pausedRemainingMs - Math.max(0, nowTickMs + serverOffsetMsRef.current - timer.startedAtMs) > 0
  );

  const sendMessage = useCallback(
    (text: string) => {
      if (isChatLocked) return false;
      const clean = text.trim();
      if (!clean) return false;
      const msgId = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const ok = sendJson({
        type: 'room:chat',
        id: msgId,
        text: clean,
        senderName: userName || 'طالب نَهج',
      });
      if (!ok) {
        // Optimistic local fallback display if briefly disconnected
        setMessages((prev) => [
          ...prev,
          {
            id: msgId,
            senderId: peerIdRef.current,
            senderName: userName || 'طالب نَهج',
            text: clean,
            createdAt: new Date().toISOString(),
          },
        ]);
      }
      return true;
    },
    [isChatLocked, sendJson, userName]
  );

  const addInvitedFriend = useCallback(
    (friendName: string) => {
      const clean = friendName.trim();
      if (!clean) return;
      const sent = sendJson({ type: 'room:invite-add', friendName: clean });
      if (!sent) {
        setInvitedFriends((prev) =>
          prev.some((n) => n.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean]
        );
      }
    },
    [sendJson]
  );

  const removeInvitedFriend = useCallback(
    (friendName: string) => {
      const sent = sendJson({ type: 'room:invite-remove', friendName });
      if (!sent) {
        setInvitedFriends((prev) => prev.filter((n) => n !== friendName));
      }
    },
    [sendJson]
  );

  const timerAction = useCallback(
    (action: 'start' | 'pause' | 'reset' | 'set-duration', durationMinutes?: number) => {
      const sent = sendJson({ type: 'room:timer', action, durationMinutes });
      if (!sent) {
        // Offline local timer fallback so timer stays usable even without connection
        setTimer((prev) => {
          const nowMs = Date.now();
          if (action === 'set-duration') {
            const mins = Math.min(240, Math.max(5, Math.round(durationMinutes || 50)));
            return {
              durationMinutes: mins,
              isRunning: false,
              startedAtMs: null,
              pausedRemainingMs: mins * 60 * 1000,
            };
          }
          if (action === 'start') {
            const isExpired =
              prev.isRunning &&
              Boolean(prev.startedAtMs) &&
              prev.pausedRemainingMs - Math.max(0, nowMs - (prev.startedAtMs || 0)) <= 0;
            if (!prev.isRunning || isExpired) {
              const remMs =
                !isExpired && prev.pausedRemainingMs > 1000
                  ? prev.pausedRemainingMs
                  : prev.durationMinutes * 60 * 1000;
              return { ...prev, isRunning: true, startedAtMs: nowMs, pausedRemainingMs: remMs };
            }
          }
          if (action === 'pause' && prev.isRunning && prev.startedAtMs) {
            const elapsed = Math.max(0, nowMs - prev.startedAtMs);
            return {
              ...prev,
              isRunning: false,
              startedAtMs: null,
              pausedRemainingMs: Math.max(0, prev.pausedRemainingMs - elapsed),
            };
          }
          if (action === 'reset') {
            return {
              ...prev,
              isRunning: false,
              startedAtMs: null,
              pausedRemainingMs: prev.durationMinutes * 60 * 1000,
            };
          }
          return prev;
        });
      }
    },
    [sendJson]
  );

  // Derived synchronized countdown metrics
  const totalMs = Math.max(1000, timer.durationMinutes * 60 * 1000);
  const syncedNowMs = nowTickMs + serverOffsetMsRef.current;
  const remainingMs = timer.isRunning && timer.startedAtMs
    ? Math.max(0, timer.pausedRemainingMs - Math.max(0, syncedNowMs - timer.startedAtMs))
    : Math.max(0, timer.pausedRemainingMs);
  const elapsedMs = Math.max(0, totalMs - remainingMs);
  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const progressPct = Math.min(100, Math.round((elapsedMs / totalMs) * 100));
  const isFinished = timer.isRunning && remainingMs <= 0;
  const currentMinute = isFinished
    ? timer.durationMinutes
    : Math.min(timer.durationMinutes, Math.floor(elapsedSeconds / 60) + 1);

  return {
    peerId: peerIdRef.current,
    connectionState,
    peers,
    invitedFriends,
    messages,
    timer,
    remainingSeconds,
    elapsedSeconds,
    progressPct,
    currentMinute,
    isFinished,
    isChatLocked,
    isMicOn,
    isSelfSpeaking,
    isRoomMuted,
    micError,
    voiceConnectedCount,
    toggleMic,
    toggleRoomMute,
    sendMessage,
    addInvitedFriend,
    removeInvitedFriend,
    timerAction,
    leaveRoom: cleanupAllVoice,
  };
}
