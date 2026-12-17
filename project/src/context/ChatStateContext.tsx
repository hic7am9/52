import { createContext, useContext, type ReactNode } from 'react';
import { useChat } from '@/lib/useChat';

type ChatState = ReturnType<typeof useChat>;

const ChatStateContext = createContext<ChatState | null>(null);

export function ChatStateProvider({ children }: { children: ReactNode }) {
  const chat = useChat();
  return <ChatStateContext.Provider value={chat}>{children}</ChatStateContext.Provider>;
}

/** One shared chat store for the whole app — avoids duplicate realtime channels. */
export function useSharedChat(): ChatState {
  const ctx = useContext(ChatStateContext);
  if (!ctx) throw new Error('useSharedChat must be used within ChatStateProvider');
  return ctx;
}
