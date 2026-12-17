import { Phone, PhoneOff, Mic, MicOff, Loader2 } from 'lucide-react';
import { useCall } from '@/context/CallContext';
import { AvatarBubble } from '@/components/ChatConversationView';

const STATUS_TEXT: Record<string, string> = {
  ringing_caller: 'جاري الاتصال...',
  ringing_callee: 'مكالمة صوتية واردة',
  connecting: 'جاري التوصيل...',
  active: 'المكالمة جارية',
};

export function CallOverlay() {
  const { active, muted, error, clearError, acceptCall, declineCall, endCall, toggleMute } = useCall();

  if (!active) return null;

  const statusKey =
    active.status === 'ringing'
      ? active.role === 'caller' ? 'ringing_caller' : 'ringing_callee'
      : active.status;

  const isIncoming = active.role === 'callee' && active.status === 'ringing';

  return (
    <div className="fixed inset-0 z-[90] bg-slate-950/95 backdrop-blur-sm flex flex-col items-center justify-center gap-6 p-6 animate-fade-in">
      <div className="relative">
        <AvatarBubble url={null} name={active.peerName} sizeClass="w-24 h-24" />
        {active.status === 'ringing' && (
          <span className="absolute inset-0 rounded-full ring-4 ring-emerald-500/40 animate-ping" />
        )}
      </div>

      <div className="text-center">
        <p className="text-lg font-bold text-white">{active.peerName}</p>
        <p className="text-xs text-slate-300 mt-1">
          {STATUS_TEXT[statusKey] ?? ''}
          {active.status === 'active' && ' — بالصوت فقط'}
        </p>
      </div>

      {error && (
        <p className="text-xs text-red-400 text-center max-w-xs">{error}</p>
      )}

      <div className="flex items-center gap-4 mt-2">
        {isIncoming ? (
          <>
            <button
              onClick={acceptCall}
              className="p-5 rounded-full bg-emerald-600 text-white shadow-lg hover:bg-emerald-500 hover:scale-105 transition-all"
              aria-label="قبول المكالمة"
              title="قبول"
            >
              <Phone size={26} />
            </button>
            <button
              onClick={() => { declineCall(); clearError(); }}
              className="p-5 rounded-full bg-red-600 text-white shadow-lg hover:bg-red-500 hover:scale-105 transition-all"
              aria-label="رفض المكالمة"
              title="رفض"
            >
              <PhoneOff size={26} />
            </button>
          </>
        ) : (
          <>
            <button
              onClick={toggleMute}
              className={`p-4 rounded-full shadow-lg transition-all ${
                muted ? 'bg-amber-500 text-white hover:bg-amber-400' : 'bg-slate-700 text-white hover:bg-slate-600'
              }`}
              aria-label={muted ? 'إلغاء كتم الصوت' : 'كتم الصوت'}
              title={muted ? 'إلغاء الكتم' : 'كتم'}
            >
              {muted ? <MicOff size={20} /> : <Mic size={20} />}
            </button>
            <button
              onClick={() => { endCall(); clearError(); }}
              className="p-5 rounded-full bg-red-600 text-white shadow-lg hover:bg-red-500 hover:scale-105 transition-all"
              aria-label="إنهاء المكالمة"
              title="إنهاء المكالمة"
            >
              {active.status === 'connecting' ? <Loader2 size={26} className="animate-spin" /> : <PhoneOff size={26} />}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
