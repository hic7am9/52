import { createContext, useContext, useState, useRef, useCallback, useEffect, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';

export interface ActiveCall {
  callId: string;
  peerId: string;
  peerName: string;
  role: 'caller' | 'callee';
  status: 'ringing' | 'connecting' | 'active' | 'ended';
}

interface CallContextValue {
  active: ActiveCall | null;
  muted: boolean;
  error: string | null;
  clearError: () => void;
  startCall: (peerId: string, peerName: string) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => void;
}

const CallContext = createContext<CallContextValue>({
  active: null,
  muted: false,
  error: null,
  clearError: () => {},
  startCall: async () => {},
  acceptCall: async () => {},
  declineCall: async () => {},
  endCall: async () => {},
  toggleMute: () => {},
});

export function useCall() {
  return useContext(CallContext);
}

// Public STUN + free TURN relays so calls connect even behind strict NATs
// (mobile data / hotel wifi). TURN carries the audio when direct P2P fails,
// trading a bit of latency for a much higher connect rate.
const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    {
      urls: [
        'turn:a.relay.metered.ca:80',
        'turn:a.relay.metered.ca:80?transport=tcp',
        'turn:a.relay.metered.ca:443',
        'turn:a.relay.metered.ca:443?transport=tcp',
      ],
      username: 'e8dd65d8c3c3359b26d7b12',
      credential: 'mRQFGHDLTxAsIvHN',
    },
  ],
  iceCandidatePoolSize: 4,
};

export function CallProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const [active, setActive] = useState<ActiveCall | null>(null);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeRef = useRef<ActiveCall | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const signalQueueRef = useRef<Promise<void>>(Promise.resolve());
  const signalChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const callRowChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  activeRef.current = active;

  const clearError = useCallback(() => setError(null), []);

  const playRemoteStream = useCallback((stream: MediaStream) => {
    if (!remoteAudioRef.current) {
      remoteAudioRef.current = new Audio();
      remoteAudioRef.current.autoplay = true;
    }
    remoteAudioRef.current.srcObject = stream;
    remoteAudioRef.current.play().catch(() => {});
  }, []);

  const teardown = useCallback(() => {
    if (signalChannelRef.current) {
      supabase.removeChannel(signalChannelRef.current);
      signalChannelRef.current = null;
    }
    if (callRowChannelRef.current) {
      supabase.removeChannel(callRowChannelRef.current);
      callRowChannelRef.current = null;
    }
    pcRef.current?.getSenders().forEach((s) => s.track?.stop());
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    pendingIceRef.current = [];
    signalQueueRef.current = Promise.resolve();
    setMuted(false);
  }, []);

  const finishCall = useCallback((callId: string | null, status: 'ended' | 'declined' | 'missed') => {
    if (callId) {
      supabase.from('chat_calls').update({ status, ended_at: new Date().toISOString() }).eq('id', callId).then(() => {});
    }
    teardown();
    setActive(null);
  }, [teardown]);

  const insertSignal = useCallback((callId: string, kind: 'offer' | 'answer' | 'ice', payload: unknown) => {
    supabase.from('chat_call_signals').insert({
      call_id: callId,
      sender_id: profile?.id,
      kind,
      payload,
    }).then(() => {});
  }, [profile?.id]);

  const setupPeer = useCallback(async (callId: string, isCaller: boolean) => {
    const pc = new RTCPeerConnection(ICE_CONFIG);
    pcRef.current = pc;

    pc.onicecandidate = (e) => {
      if (e.candidate) insertSignal(callId, 'ice', e.candidate.toJSON());
    };
    pc.ontrack = (e) => playRemoteStream(e.streams[0]);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setActive((cur) => (cur && cur.callId === callId ? { ...cur, status: 'active' } : cur));
      } else if (pc.connectionState === 'failed') {
        // try ICE restart once before giving up (recovers from brief drops)
        setTimeout(() => {
          if (pcRef.current?.connectionState === 'failed') {
            const p = pcRef.current;
            if (p && p.restartIce) p.restartIce();
            setTimeout(() => {
              if (pcRef.current?.connectionState === 'failed') finishCall(callId, 'ended');
            }, 4000);
          }
        }, 1500);
      }
    };

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    localStreamRef.current = stream;
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    return pc;
  }, [insertSignal, playRemoteStream, finishCall]);

  const handleSignal = useCallback(async (kind: string, payload: unknown) => {
    // Serialize signal handling: setRemoteDescription/addIceCandidate must run
    // in the order the peer sent them, and candidates sent before the answer
    // must be flushed once the remote description lands.
    signalQueueRef.current = signalQueueRef.current.then(async () => {
      const pc = pcRef.current;
      if (!pc) return;
      try {
        if (kind === 'offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(payload as RTCSessionDescriptionInit));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          const callId = activeRef.current?.callId;
          if (callId) insertSignal(callId, 'answer', answer);
          for (const c of pendingIceRef.current) await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          pendingIceRef.current = [];
        } else if (kind === 'answer') {
          if (pc.signalingState !== 'stable') {
            await pc.setRemoteDescription(new RTCSessionDescription(payload as RTCSessionDescriptionInit));
          }
          for (const c of pendingIceRef.current) await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          pendingIceRef.current = [];
        } else if (kind === 'ice') {
          const cand = payload as RTCIceCandidateInit;
          if (pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            pendingIceRef.current.push(cand);
          }
        }
      } catch (e) {
        console.error('signal handling failed:', e);
      }
    });
    await signalQueueRef.current;
  }, [insertSignal]);

  const subscribeSignals = useCallback((callId: string) => {
    // fetch any signals already queued (e.g. the offer sent while ringing)
    supabase
      .from('chat_call_signals')
      .select('*')
      .eq('call_id', callId)
      .neq('sender_id', profile?.id ?? '')
      .order('created_at', { ascending: true })
      .then(({ data }) => {
        for (const s of (data as { kind: string; payload: unknown }[]) ?? []) {
          void handleSignal(s.kind, s.payload);
        }
      });

    const channel = supabase
      .channel(`call-signals-${callId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_call_signals', filter: `call_id=eq.${callId}` },
        (payload) => {
          const row = payload.new as { sender_id: string; kind: string; payload: unknown };
          if (row.sender_id === profile?.id) return;
          void handleSignal(row.kind, row.payload);
        }
      )
      .subscribe();
    signalChannelRef.current = channel;
  }, [profile?.id, handleSignal]);

  const watchCallRow = useCallback((callId: string) => {
    const channel = supabase
      .channel(`call-row-${callId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_calls', filter: `id=eq.${callId}` },
        (payload) => {
          const row = payload.new as { status: string; caller_id: string; callee_id: string };
          const cur = activeRef.current;
          if (!cur || cur.callId !== callId) return;
          if (row.status === 'accepted' && cur.role === 'caller') {
            setActive((c) => (c ? { ...c, status: 'connecting' } : c));
          } else if (row.status === 'declined') {
            setError('تم رفض المكالمة');
            finishCall(null, 'ended');
          } else if (row.status === 'ended') {
            finishCall(null, 'ended');
          }
        }
      )
      .subscribe();
    callRowChannelRef.current = channel;
  }, [finishCall]);

  const startCall = useCallback(async (peerId: string, peerName: string) => {
    if (!profile || activeRef.current) return;
    setError(null);
    const { data, error: err } = await supabase
      .from('chat_calls')
      .insert({ caller_id: profile.id, callee_id: peerId, status: 'ringing' })
      .select('id')
      .single();
    if (err || !data) {
      setError('تعذر بدء المكالمة' + (err ? ': ' + err.message : ''));
      return;
    }
    const callId = data.id;
    setActive({ callId, peerId, peerName, role: 'caller', status: 'ringing' });
    try {
      const pc = await setupPeer(callId, true);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      insertSignal(callId, 'offer', offer);
    } catch {
      setError('تعذر الوصول إلى الميكروفون — تحقق من صلاحية الميكروفون');
      finishCall(callId, 'ended');
      return;
    }
    watchCallRow(callId);
    subscribeSignals(callId);
  }, [profile?.id, setupPeer, insertSignal, watchCallRow, subscribeSignals, finishCall]);

  const acceptCall = useCallback(async () => {
    const cur = activeRef.current;
    if (!cur || cur.role !== 'callee') return;
    setError(null);
    setActive((c) => (c ? { ...c, status: 'connecting' } : c));
    await supabase
      .from('chat_calls')
      .update({ status: 'accepted', answered_at: new Date().toISOString() })
      .eq('id', cur.callId);
    try {
      await setupPeer(cur.callId, false);
    } catch {
      setError('تعذر الوصول إلى الميكروفون — تحقق من صلاحية الميكروفون');
      finishCall(cur.callId, 'ended');
      return;
    }
    watchCallRow(cur.callId);
    subscribeSignals(cur.callId);
  }, [setupPeer, watchCallRow, subscribeSignals, finishCall]);

  const declineCall = useCallback(async () => {
    const cur = activeRef.current;
    if (!cur) return;
    finishCall(cur.callId, 'declined');
  }, [finishCall]);

  const endCall = useCallback(async () => {
    const cur = activeRef.current;
    if (!cur) return;
    finishCall(cur.callId, 'ended');
  }, [finishCall]);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !muted;
    stream.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  }, [muted]);

  // Global listener: incoming calls + caller cancel while ringing
  useEffect(() => {
    if (!profile) return;
    const uid = profile.id;
    const channel = supabase
      .channel('calls-incoming')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_calls', filter: `callee_id=eq.${uid}` },
        async (payload) => {
          const row = payload.new as { id: string; caller_id: string; status: string };
          if (row.status !== 'ringing') return;
          if (activeRef.current) {
            supabase.from('chat_calls').update({ status: 'missed', ended_at: new Date().toISOString() }).eq('id', row.id).then(() => {});
            return;
          }
          const { data: p } = await supabase
            .from('profiles')
            .select('full_name, email')
            .eq('id', row.caller_id)
            .maybeSingle();
          const name = (p?.full_name?.trim() || p?.email || 'مكالمة واردة');
          setActive({ callId: row.id, peerId: row.caller_id, peerName: name, role: 'callee', status: 'ringing' });
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_calls', filter: `callee_id=eq.${uid}` },
        (payload) => {
          const row = payload.new as { id: string; status: string };
          const cur = activeRef.current;
          if (!cur || cur.callId !== row.id) return;
          if (row.status === 'ended' && cur.status === 'ringing') {
            // caller cancelled before answer
            finishCall(null, 'ended');
          }
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile?.id, finishCall]);

  // cleanup on unmount / sign-out
  useEffect(() => {
    if (!profile && activeRef.current) {
      teardown();
      setActive(null);
    }
  }, [profile, teardown]);

  useEffect(() => () => teardown(), [teardown]);

  return (
    <CallContext.Provider
      value={{ active, muted, error, clearError, startCall, acceptCall, declineCall, endCall, toggleMute }}
    >
      {children}
    </CallContext.Provider>
  );
}
