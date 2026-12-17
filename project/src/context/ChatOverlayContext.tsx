import { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import type { Conversation } from '@/lib/useChat';

interface ChatOverlayState {
  open: boolean;
  conv: Conversation | null;
  openChat: (conv?: Conversation | null) => void;
  closeChat: () => void;
}

const ChatOverlayContext = createContext<ChatOverlayState>({
  open: false,
  conv: null,
  openChat: () => {},
  closeChat: () => {},
});

export function useChatOverlay() {
  return useContext(ChatOverlayContext);
}

export function ChatOverlayProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [conv, setConv] = useState<Conversation | null>(null);

  const openChat = useCallback((c?: Conversation | null) => {
    setConv(c ?? null);
    setOpen(true);
  }, []);

  const closeChat = useCallback(() => setOpen(false), []);

  return (
    <ChatOverlayContext.Provider value={{ open, conv, openChat, closeChat }}>
      {children}
    </ChatOverlayContext.Provider>
  );
}
