import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Send,
  Play,
  Pause,
  RotateCcw,
  UserPlus,
  X,
  Copy,
  Check,
  Users,
  MessageSquare,
  CheckCircle2,
  DoorOpen,
  LogOut,
  Plus,
  Lock,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { DailyStudyHoursLog, FriendChallenge, StreakHistoryEntry } from '../types';
import { formatMinutesSeconds } from '../utils/challengeCodes';
import { playBellChime, announceSessionComplete } from '../utils/voiceAlerts';
import { useWakeLock } from '../utils/useWakeLock';
import { useStudyRoom } from '../hooks/useStudyRoom';

interface FriendsChallengeViewProps {
  studentName: string;
  isStudentVerified?: boolean;
  studyLog: DailyStudyHoursLog;
  challenges: FriendChallenge[];
  streakHistory?: Record<string, StreakHistoryEntry>;
  onAdjustTodayHours: (deltaHours: number) => void;
  onSetTodayHours: (exactHours: number) => void;
  onUpdateDailyGoal: (goalHours: number) => void;
  onCreateChallenge: (input: {
    title: string;
    friendName: string;
    targetHours: number;
    friendInitialHours?: number;
    sessionDurationMinutes?: number;
    startSessionNow?: boolean;
  }) => FriendChallenge;
  onImportChallengeCode: (code: string) => {
    ok: boolean;
    challengeId?: string;
    message: string;
  };
  onUpdateFriendHours: (challengeId: string, deltaHours: number) => void;
  onClaimChallengeReward: (challengeId: string) => void;
  onDeleteChallenge: (challengeId: string) => void;
  onStartOrUpdateSession: (
    challengeId: string,
    options?: {
      durationMinutes?: number;
      startNow?: boolean;
      reset?: boolean;
      syncStartedAt?: string | null;
    }
  ) => void;
  onCompleteChallengeSession: (challengeId: string, elapsedMinutes: number) => void;
}

const DURATION_OPTIONS = [25, 45, 50, 60, 90];

function sanitizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
}

function getInitialRoomCode(): string {
  try {
    const urlParam = new URLSearchParams(window.location.search).get('room');
    if (urlParam) {
      const cleaned = sanitizeRoomCode(urlParam);
      if (cleaned) return cleaned;
    }
    const saved = localStorage.getItem('nahj_active_study_room');
    if (saved) {
      const cleaned = sanitizeRoomCode(saved);
      if (cleaned) return cleaned;
    }
    const generated = `NAHJ-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    localStorage.setItem('nahj_active_study_room', generated);
    return generated;
  } catch {
    return 'NAHJ-ROOM1';
  }
}

function formatMsgTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const FriendsChallengeView: React.FC<FriendsChallengeViewProps> = ({
  studentName,
  challenges,
  onCompleteChallengeSession,
}) => {
  const [roomCode, setRoomCode] = useState<string | null>(getInitialRoomCode);
  const [joinRoomOpen, setJoinRoomOpen] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [inviteNameInput, setInviteNameInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [sessionDoneNotice, setSessionDoneNotice] = useState<string | null>(null);
  const alertedRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const displayName = (studentName || 'طالب نَهج').trim();

  useEffect(() => {
    try {
      if (roomCode) {
        localStorage.setItem('nahj_active_study_room', roomCode);
      } else {
        localStorage.removeItem('nahj_active_study_room');
      }
    } catch {
      // ignore storage failure
    }
  }, [roomCode]);

  const room = useStudyRoom({
    roomId: roomCode || '',
    roomTitle: roomCode ? `غرفة ${roomCode}` : '',
    userName: displayName,
    initialDurationMinutes: 50,
  });

  // Keep screen awake while timer is actively running
  useWakeLock(room.timer.isRunning && !room.isFinished);

  // Bell alert once when timer finishes
  useEffect(() => {
    if (room.isFinished && !alertedRef.current) {
      alertedRef.current = true;
      playBellChime();
      announceSessionComplete(`جلسة غرفة ${roomCode}`);
    } else if (!room.isFinished) {
      alertedRef.current = false;
    }
  }, [room.isFinished, roomCode]);

  // Auto-scroll chat feed when new messages arrive
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [room.messages.length]);

  const otherOnlinePeers = useMemo(
    () => room.peers.filter((p) => p.peerId !== room.peerId),
    [room.peers, room.peerId]
  );

  // Merge live connected names + invited names without duplicates
  const pendingInvitedFriends = useMemo(() => {
    const onlineNames = new Set(room.peers.map((p) => p.name.trim().toLowerCase()));
    return room.invitedFriends.filter((n) => !onlineNames.has(n.trim().toLowerCase()));
  }, [room.invitedFriends, room.peers]);

  const handleCopyInvite = () => {
    if (!roomCode) return;
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomCode)}`;
    const names = room.invitedFriends.length > 0 ? ` (${room.invitedFriends.join('، ')})` : '';
    const text = `انضم لغرفة المذاكرة${names} على نَهج\nرمز الغرفة: ${roomCode}\nالرابط: ${shareUrl}`;

    const fallbackCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      } catch {
        // ignore
      }
    };

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2200);
  };

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = inviteNameInput.trim();
    if (!name) return;
    room.addInvitedFriend(name);
    setInviteNameInput('');
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (room.isChatLocked || !chatInput.trim()) return;
    room.sendMessage(chatInput);
    setChatInput('');
  };

  const handleJoinRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizeRoomCode(joinCodeInput);
    if (!clean) return;
    setRoomCode(clean);
    setJoinCodeInput('');
    setJoinRoomOpen(false);
  };

  const handleCreateFreshRoom = () => {
    const fresh = `NAHJ-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    setRoomCode(fresh);
    setJoinRoomOpen(false);
    setSessionDoneNotice(null);
  };

  const handleLeaveRoom = () => {
    room.leaveRoom();
    setRoomCode(null);
    setJoinRoomOpen(false);
    setChatInput('');
    setSessionDoneNotice(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore
    }
  };

  const handleFinishSession = () => {
    const mins = Math.max(1, Math.round(room.elapsedSeconds / 60) || room.timer.durationMinutes);
    const linkedChallengeId = challenges[0]?.id;
    if (linkedChallengeId) {
      onCompleteChallengeSession(linkedChallengeId, mins);
    }
    room.timerAction('reset');
    confetti({ particleCount: 70, spread: 65, origin: { y: 0.65 } });
    setSessionDoneNotice(`تم إنهاء الجلسة (${mins} دقيقة) بنجاح.`);
    setTimeout(() => setSessionDoneNotice(null), 4000);
  };

  const statusDotClass =
    room.connectionState === 'connected'
      ? 'bg-emerald-500'
      : room.connectionState === 'offline'
        ? 'bg-rose-500'
        : 'bg-amber-400 animate-pulse';

  const statusLabel =
    room.connectionState === 'connected'
      ? 'متصل'
      : room.connectionState === 'offline'
        ? 'غير متصل'
        : 'جارٍ الاتصال...';

  // Clean Lobby Screen when user leaves a room
  if (!roomCode) {
    return (
      <div dir="rtl" className="max-w-lg mx-auto py-8 font-['Cairo',sans-serif]">
        <div className="bg-white dark:bg-[#19191F] border border-zinc-200 dark:border-[#D4AF37]/25 rounded-3xl p-6 sm:p-8 text-center space-y-6">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-[#D4AF37]/40 flex items-center justify-center">
            <Users className="w-7 h-7 text-[#D4AF37]" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-black text-zinc-950 dark:text-[#F6E2A6]">
              غرف المذاكرة
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-[#B5AA92]">
              أنشئ غرفة جديدة أو ادخل برمز غرفة صديقك
            </p>
          </div>

          <button
            type="button"
            onClick={handleCreateFreshRoom}
            className="w-full py-3 rounded-2xl btn-luxury-gold text-[#09090B] text-sm font-black flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>إنشاء غرفة جديدة</span>
          </button>

          <form onSubmit={handleJoinRoomSubmit} className="space-y-2.5 pt-2 border-t border-zinc-200 dark:border-[#D4AF37]/20">
            <input
              type="text"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value)}
              placeholder="ادخل رمز الغرفة (مثال: NAHJ-4K2M)"
              dir="ltr"
              className="w-full bg-zinc-50 dark:bg-[#0D0D10] border border-zinc-300 dark:border-[#D4AF37]/30 rounded-xl px-4 py-2.5 text-sm font-mono font-bold text-center text-zinc-950 dark:text-[#F4EFE6] focus:outline-none focus:border-[#D4AF37]"
            />
            <button
              type="submit"
              disabled={!joinCodeInput.trim()}
              className="w-full py-2.5 rounded-xl bg-zinc-900 dark:bg-[#23232C] hover:bg-black text-white dark:text-[#E8CE88] border border-transparent dark:border-[#D4AF37]/30 text-xs font-black disabled:opacity-40 cursor-pointer flex items-center justify-center gap-1.5"
            >
              <DoorOpen className="w-4 h-4" />
              <span>دخول للغرفة</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div dir="rtl" className="max-w-5xl mx-auto space-y-4 font-['Cairo',sans-serif]">
      {/* Minimal Top Bar */}
      <div className="bg-white dark:bg-[#19191F] border border-zinc-200 dark:border-[#D4AF37]/25 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${statusDotClass}`} />
            <h1 className="text-base sm:text-lg font-black text-zinc-950 dark:text-[#F6E2A6] truncate">
              غرفة المذاكرة
            </h1>
          </div>
          <span
            dir="ltr"
            className="px-2.5 py-0.5 rounded-lg bg-zinc-100 dark:bg-[#0D0D10] border border-zinc-200 dark:border-[#D4AF37]/30 font-mono text-xs font-bold text-zinc-800 dark:text-[#E8CE88]"
          >
            {roomCode}
          </span>
          <span className="hidden sm:inline text-[11px] font-bold text-zinc-500 dark:text-[#B5AA92]">
            {statusLabel} · {room.peers.length || 1} متصل
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCreateFreshRoom}
            title="إنشاء غرفة جديدة"
            className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-[#D4AF37]/30 bg-zinc-50 dark:bg-[#0D0D10] text-xs font-bold text-zinc-700 dark:text-[#E8CE88] hover:border-[#D4AF37] flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>غرفة جديدة</span>
          </button>

          <button
            type="button"
            onClick={() => setJoinRoomOpen((v) => !v)}
            className="px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-[#D4AF37]/30 bg-zinc-50 dark:bg-[#0D0D10] text-xs font-bold text-zinc-700 dark:text-[#E8CE88] hover:border-[#D4AF37] flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <DoorOpen className="w-3.5 h-3.5" />
            <span>دخول برمز</span>
          </button>

          <button
            type="button"
            onClick={handleCopyInvite}
            className="px-3 py-1.5 rounded-xl btn-luxury-gold text-[#09090B] text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedInvite ? 'تم النسخ' : 'نسخ الدعوة'}</span>
          </button>

          <button
            type="button"
            onClick={handleLeaveRoom}
            title="الخروج من الغرفة"
            className="px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-xs font-black text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>خروج</span>
          </button>
        </div>
      </div>

      {/* Collapsible Switch/Join Room Bar */}
      {joinRoomOpen && (
        <form
          onSubmit={handleJoinRoomSubmit}
          className="bg-white dark:bg-[#19191F] border border-zinc-200 dark:border-[#D4AF37]/25 rounded-2xl p-3 flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={joinCodeInput}
            onChange={(e) => setJoinCodeInput(e.target.value)}
            placeholder="ادخل رمز غرفة صديقك (مثال: NAHJ-4K2M)"
            dir="ltr"
            className="flex-1 min-w-[180px] bg-zinc-50 dark:bg-[#0D0D10] border border-zinc-300 dark:border-[#D4AF37]/30 rounded-xl px-3 py-2 text-xs font-mono font-bold text-zinc-950 dark:text-[#F4EFE6] focus:outline-none focus:border-[#D4AF37]"
          />
          <button
            type="submit"
            disabled={!joinCodeInput.trim()}
            className="px-4 py-2 rounded-xl btn-luxury-gold text-[#09090B] text-xs font-black disabled:opacity-40 cursor-pointer"
          >
            دخول
          </button>
          <button
            type="button"
            onClick={handleCreateFreshRoom}
            className="px-3.5 py-2 rounded-xl border border-zinc-300 dark:border-[#D4AF37]/30 text-xs font-bold text-zinc-700 dark:text-[#E8CE88] hover:border-[#D4AF37] cursor-pointer"
          >
            غرفة جديدة
          </button>
        </form>
      )}

      {/* Main Clean 2-Column Room Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Timer + Voice Controls + Friends (7 cols) */}
        <section className="lg:col-span-7 bg-white dark:bg-[#19191F] border border-zinc-200 dark:border-[#D4AF37]/25 rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-6">
          {/* Timer Display */}
          <div className="flex flex-col items-center text-center gap-4">
            <span className="text-xs font-bold text-zinc-500 dark:text-[#B5AA92]">
              {room.isFinished
                ? `اكتملت الجلسة (${room.timer.durationMinutes} دقيقة)`
                : room.timer.isRunning
                  ? `الدقيقة ${room.currentMinute} من ${room.timer.durationMinutes}`
                  : `مؤقت مشترك · ${room.timer.durationMinutes} دقيقة`}
            </span>

            {/* Clean Countdown Number */}
            <div
              dir="ltr"
              className={`font-mono text-6xl sm:text-7xl font-black tracking-tight tabular-nums leading-none ${
                room.isFinished
                  ? 'text-emerald-500'
                  : room.timer.isRunning
                    ? 'text-zinc-950 dark:text-[#F6E2A6]'
                    : 'text-zinc-800 dark:text-[#E8CE88]'
              }`}
            >
              {formatMinutesSeconds(room.remainingSeconds)}
            </div>

            {/* Thin Minimal Progress Bar */}
            <div className="w-full max-w-sm h-1.5 bg-zinc-200 dark:bg-[#0D0D10] rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  room.isFinished
                    ? 'bg-emerald-500'
                    : 'bg-gradient-to-l from-[#F6E2A6] via-[#D4AF37] to-[#B58722]'
                }`}
                style={{ width: `${room.progressPct}%` }}
              />
            </div>

            {/* Duration Pills (when paused/idle) */}
            {!room.timer.isRunning && (
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {DURATION_OPTIONS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => room.timerAction('set-duration', mins)}
                    className={`px-3 py-1 rounded-full text-xs font-bold border transition-colors cursor-pointer tabular-nums ${
                      room.timer.durationMinutes === mins
                        ? 'btn-luxury-gold text-[#09090B] border-transparent'
                        : 'bg-zinc-50 dark:bg-[#0D0D10] text-zinc-600 dark:text-[#B5AA92] border-zinc-200 dark:border-[#D4AF37]/25 hover:border-[#D4AF37]'
                    }`}
                  >
                    {mins} د
                  </button>
                ))}
              </div>
            )}

            {/* Timer Action Buttons */}
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {room.timer.isRunning && !room.isFinished ? (
                <button
                  type="button"
                  onClick={() => room.timerAction('pause')}
                  className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-[#09090B] text-sm font-black flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Pause className="w-4 h-4 fill-current" />
                  <span>إيقاف مؤقت</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => room.timerAction('start')}
                  className="px-6 py-2.5 rounded-xl btn-luxury-gold text-[#09090B] text-sm font-black flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>{room.isFinished ? 'بدء من جديد' : 'بدء المؤقت'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => room.timerAction('reset')}
                title="إعادة ضبط المؤقت"
                className="p-2.5 rounded-xl border border-zinc-200 dark:border-[#D4AF37]/30 bg-zinc-50 dark:bg-[#0D0D10] text-zinc-700 dark:text-[#E8CE88] hover:border-[#D4AF37] cursor-pointer transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              {(room.elapsedSeconds >= 60 || room.isFinished) && (
                <button
                  type="button"
                  onClick={handleFinishSession}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>إنهاء واحتساب</span>
                </button>
              )}
            </div>

            {sessionDoneNotice && (
              <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                {sessionDoneNotice}
              </p>
            )}
          </div>

          {/* Voice Chat Controls (Mic On/Off + Mute Room Audio) */}
          <div className="bg-zinc-50 dark:bg-[#0D0D10] border border-zinc-200 dark:border-[#D4AF37]/25 rounded-2xl p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={room.toggleMic}
                className={`w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                  room.isMicOn
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-500 shadow-sm'
                    : 'bg-white dark:bg-[#19191F] hover:border-[#D4AF37] text-zinc-800 dark:text-[#F4EFE6] border-zinc-300 dark:border-[#D4AF37]/30'
                }`}
              >
                {room.isMicOn ? (
                  <>
                    <Mic className={`w-4 h-4 ${room.isSelfSpeaking ? 'animate-pulse' : ''}`} />
                    <span>غلق الميكروفون</span>
                  </>
                ) : (
                  <>
                    <MicOff className="w-4 h-4 text-rose-500" />
                    <span>تشغيل الميكروفون</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={room.toggleRoomMute}
                className={`w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-black flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                  room.isRoomMuted
                    ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-500 shadow-sm'
                    : 'bg-white dark:bg-[#19191F] hover:border-[#D4AF37] text-zinc-800 dark:text-[#F4EFE6] border-zinc-300 dark:border-[#D4AF37]/30'
                }`}
              >
                {room.isRoomMuted ? (
                  <>
                    <VolumeX className="w-4 h-4" />
                    <span>تشغيل صوت الغرفة</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 text-[#D4AF37]" />
                    <span>كتم صوت الغرفة</span>
                  </>
                )}
              </button>
            </div>

            {room.micError && (
              <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400 text-center">
                {room.micError}
              </p>
            )}
          </div>

          {/* Friends Inside Room & Invite by Name */}
          <div className="space-y-3 border-t border-zinc-200 dark:border-[#D4AF37]/20 pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-black text-zinc-800 dark:text-[#E8CE88]">
                <Users className="w-4 h-4 text-[#D4AF37]" />
                <span>الأصدقاء في الغرفة</span>
              </div>
              <span className="text-[11px] font-bold text-zinc-500 dark:text-[#B5AA92]">
                {room.peers.length || 1} متصل · {pendingInvitedFriends.length} مدعو
              </span>
            </div>

            {/* Participant Chips */}
            <div className="flex flex-wrap gap-2">
              {/* Self */}
              <div
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                  room.isSelfSpeaking
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300 ring-2 ring-emerald-500/30'
                    : 'bg-amber-50 dark:bg-[#0D0D10] border-[#D4AF37]/50 text-zinc-900 dark:text-[#F3DFA2]'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>{displayName} (أنت)</span>
                {room.isMicOn ? (
                  <Mic className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <MicOff className="w-3.5 h-3.5 text-zinc-400" />
                )}
              </div>

              {/* Connected Friends */}
              {otherOnlinePeers.map((peer) => (
                <div
                  key={peer.peerId}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                    peer.speaking
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300 ring-2 ring-emerald-500/30'
                      : 'bg-zinc-50 dark:bg-[#0D0D10] border-zinc-200 dark:border-[#D4AF37]/25 text-zinc-800 dark:text-[#F4EFE6]'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span>{peer.name}</span>
                  {peer.micOn ? (
                    <Mic className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <MicOff className="w-3.5 h-3.5 text-zinc-400" />
                  )}
                </div>
              ))}

              {/* Invited Friends (Waiting to Join) */}
              {pendingInvitedFriends.map((friend) => (
                <div
                  key={friend}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-dashed border-zinc-300 dark:border-[#D4AF37]/35 text-zinc-600 dark:text-[#B5AA92] bg-zinc-50/70 dark:bg-[#0D0D10]/60"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                  <span>{friend}</span>
                  <button
                    type="button"
                    onClick={() => room.removeInvitedFriend(friend)}
                    aria-label={`إزالة ${friend}`}
                    className="hover:text-rose-500 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {/* Clean Inline Invite Form */}
            <form onSubmit={handleInviteSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={inviteNameInput}
                onChange={(e) => setInviteNameInput(e.target.value)}
                placeholder="اكتب اسم صديق لدعوته للغرفة..."
                maxLength={40}
                className="flex-1 bg-zinc-50 dark:bg-[#0D0D10] border border-zinc-200 dark:border-[#D4AF37]/30 rounded-xl px-3.5 py-2 text-xs font-bold text-zinc-950 dark:text-[#F4EFE6] focus:outline-none focus:border-[#D4AF37]"
              />
              <button
                type="submit"
                disabled={!inviteNameInput.trim()}
                className="px-4 py-2 rounded-xl bg-zinc-900 dark:bg-[#23232C] hover:bg-black text-white dark:text-[#E8CE88] border border-transparent dark:border-[#D4AF37]/30 text-xs font-black flex items-center gap-1.5 disabled:opacity-40 cursor-pointer transition-colors"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>دعوة</span>
              </button>
            </form>
          </div>
        </section>

        {/* Room Text Chat Panel (5 cols) */}
        <section className="lg:col-span-5 bg-white dark:bg-[#19191F] border border-zinc-200 dark:border-[#D4AF37]/25 rounded-3xl flex flex-col overflow-hidden min-h-[420px] lg:min-h-0">
          <div className="px-4 py-3.5 border-b border-zinc-200 dark:border-[#D4AF37]/20 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-black text-zinc-950 dark:text-[#F6E2A6]">
              <MessageSquare className="w-4 h-4 text-[#D4AF37]" />
              <span>رسائل الغرفة</span>
            </div>
            <div className="flex items-center gap-2.5">
              {room.isChatLocked && (
                <span className="text-[11px] font-bold text-amber-600 dark:text-[#F3DFA2] flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5" />
                  <span>مغلق أثناء المؤقت</span>
                </span>
              )}
              {room.isRoomMuted && (
                <span className="text-[11px] font-bold text-rose-500 flex items-center gap-1">
                  <VolumeX className="w-3.5 h-3.5" />
                  <span>الصوت مكتوم</span>
                </span>
              )}
            </div>
          </div>

          {/* Messages Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5 max-h-[380px] lg:max-h-[440px]">
            {room.messages.length === 0 ? (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center gap-2 text-zinc-400 dark:text-[#B5AA92]/70 px-4">
                {room.isChatLocked ? (
                  <>
                    <Lock className="w-8 h-8 text-amber-400/70" />
                    <p className="text-xs font-bold">
                      الشات مغلق الآن للتركيز أثناء المؤقت
                    </p>
                  </>
                ) : (
                  <>
                    <MessageSquare className="w-8 h-8 opacity-40" />
                    <p className="text-xs font-bold">
                      ابدأ المحادثة مع أصدقائك داخل الغرفة
                    </p>
                  </>
                )}
              </div>
            ) : (
              room.messages.map((msg) => {
                const isMine = msg.senderId === room.peerId;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? 'items-start' : 'items-end'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                        isMine
                          ? 'bg-[#D4AF37]/20 border border-[#D4AF37]/40 text-zinc-950 dark:text-[#F6E2A6]'
                          : 'bg-zinc-100 dark:bg-[#0D0D10] border border-zinc-200 dark:border-white/10 text-zinc-900 dark:text-[#F4EFE6]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 mb-0.5">
                        <span className="text-[10px] font-black opacity-80">
                          {isMine ? 'أنت' : msg.senderName}
                        </span>
                        <span className="text-[10px] opacity-60 tabular-nums">
                          {formatMsgTime(msg.createdAt)}
                        </span>
                      </div>
                      <p className="font-semibold break-words whitespace-pre-wrap">{msg.text}</p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Composer (Locked automatically while timer runs) */}
          {room.isChatLocked ? (
            <div className="p-3.5 border-t border-zinc-200 dark:border-[#D4AF37]/20 bg-amber-50/70 dark:bg-[#0D0D10]/80 flex items-center justify-center gap-2 text-xs font-bold text-amber-800 dark:text-[#E8CE88]">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>الشات مغلق أثناء التركيز — يُفتح تلقائياً عند الإيقاف</span>
            </div>
          ) : (
            <form
              onSubmit={handleChatSubmit}
              className="p-3 border-t border-zinc-200 dark:border-[#D4AF37]/20 flex items-center gap-2 bg-zinc-50/50 dark:bg-[#0D0D10]/50"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="اكتب رسالة..."
                maxLength={500}
                className="flex-1 bg-white dark:bg-[#19191F] border border-zinc-300 dark:border-[#D4AF37]/30 rounded-xl px-3.5 py-2 text-xs font-bold text-zinc-950 dark:text-[#F4EFE6] focus:outline-none focus:border-[#D4AF37]"
              />
              <button
                type="submit"
                disabled={!chatInput.trim()}
                aria-label="إرسال الرسالة"
                className="p-2.5 rounded-xl btn-luxury-gold text-[#09090B] disabled:opacity-40 cursor-pointer transition-colors shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
};
