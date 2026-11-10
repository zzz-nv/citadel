import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';

// A simple memory cache to hold messages for each room
const messageCache: Record<string, any[]> = {};

export function clearRoomCache(roomId: string) {
  delete messageCache[roomId];
}

export function clearAllRoomCaches() {
  Object.keys(messageCache).forEach(key => delete messageCache[key]);
}

// Warm an already-cached room with a message that arrived while it was closed.
// If the room has no cache yet we do nothing, so we never create a
// one-message "cache" that would render an almost empty room.
export function appendRoomMessage(roomId: string, message: any) {
  const cached = messageCache[roomId];
  if (!cached) return;
  if (cached.some(m => m.id === message.id)) return;
  messageCache[roomId] = [...cached, message];
}

export function useRoomMessages(roomId: string, user: any) {
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentUserProfile, setCurrentUserProfile] = useState<any>(null);

  
  
  // Pagination States
  const [hasMore, setHasMore] = useState(true);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);

  // Get the current user's profile once so we can render optimistic messages instantly
  useEffect(() => {
    const fetchProfile = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data } = await supabase
          .from('profiles')
          .select('username, display_name, avatar_color, avatar_url')
          .eq('id', user.id)
          .single();
        setCurrentUserProfile(data);
      }
    };
    fetchProfile();
  }, []);

  useEffect(() => {
    if (!roomId) {
      setMessages([]);
      setLoading(false);
      return;
    }

    let ignore = false;

    // 1. INSTANT CACHE LOAD
    if (messageCache[roomId]) {
      setMessages(messageCache[roomId]);
      setLoading(false);
    } else {
      setMessages([]); 
      setLoading(true);
    }

    // 2. Fetch newest 50 messages
    const fetchMessages = async () => {
      const { data, error } = await supabase
        .from('messages')
        .select('*, profiles(username, display_name, avatar_color, avatar_url)')
        .eq('room_id', roomId)
        .order('created_at', { ascending: false }) 
        .limit(50); 

      if (!ignore && !error && data) {
        const reversed = [...data].reverse(); 
        setMessages(reversed);
        messageCache[roomId] = reversed;
        
        // If we got less than 50, there are no more messages
        if (data.length < 50) setHasMore(false);
        else setHasMore(true);
      }
      if (!ignore) setLoading(false);
    };

    fetchMessages();

    // 3. Subscribe to new incoming messages
    const channel = supabase
      .channel(`room:${roomId}`)
      .on(
        'postgres_changes',
        { 
          event: 'INSERT', 
          schema: 'public', 
          table: 'messages', 
          filter: `room_id=eq.${roomId}` 
        },
        async (payload) => {
          const { data } = await supabase
            .from('messages')
            .select('*, profiles(username, display_name, avatar_color, avatar_url)')
            .eq('id', payload.new.id)
            .single();
          
          if (data) {
            setMessages((prev) => {
              let updated;
              const existingIndex = prev.findIndex(
                (m) => m.client_id && m.client_id === data.client_id
              );

              if (existingIndex !== -1) {
                updated = [...prev];
                updated[existingIndex] = data; 
              } else if (prev.some((m) => m.id === data.id)) {
                // Reconcile in place so a profile-less cache entry added by the
                // global listener is upgraded with the joined row.
                updated = prev.map((m) => (m.id === data.id ? data : m));
              } else {
                updated = [...prev, data];
              }

              messageCache[roomId] = updated;
              return updated;
            });
          }
        }
      )
      .subscribe();

    return () => {
      ignore = true; 
      supabase.removeChannel(channel);
    };
  }, [roomId]);

  // 4. Send message (Optimistic)
  const sendMessage = async (content: string, attachmentUrl?: string, attachmentType?: string) => {
    const clientId = crypto.randomUUID();
    const optimisticMessage = {
      id: clientId,
      client_id: clientId,
      room_id: roomId,
      user_id: user.id,
      content: content || null,
      attachment_url: attachmentUrl || null,
      attachment_type: attachmentType || null,
      created_at: new Date().toISOString(),
      profiles: currentUserProfile || { username: user?.user_metadata?.username || 'User', avatar_color: 'bg-accent' },
      isPending: true,
    };

    setMessages((prev) => {
      const updated = [...prev, optimisticMessage];
      messageCache[roomId] = updated;
      return updated;
    });

    await supabase.from('messages').insert({
      room_id: roomId,
      user_id: user.id,
      content: content || null,
      attachment_url: attachmentUrl || null,
      attachment_type: attachmentType || null,
      client_id: clientId,
    });
  };

    // 5. Function to load older messages (Pagination)
  const loadOlderMessages = async () => {
    if (isLoadingOlder || !hasMore || messages.length === 0) return;
    setIsLoadingOlder(true);

    // Get the timestamp of the oldest message currently displayed
    const oldestMessage = messages[0];
    
    const { data, error } = await supabase
      .from('messages')
      .select('*, profiles(username, display_name, avatar_color, avatar_url)')
      .eq('room_id', roomId)
      .lt('created_at', oldestMessage.created_at) // Fetch older than the current oldest
      .order('created_at', { ascending: false })
      .limit(50);

    if (!error && data) {
      if (data.length < 50) setHasMore(false);
      
      const reversed = [...data].reverse();
      
      setMessages(prev => {
        const updated = [...reversed, ...prev];
        messageCache[roomId] = updated;
        return updated;
      });
    }
    setIsLoadingOlder(false);
  };

  const cachedMessages = roomId ? messageCache[roomId] : undefined;
  const isCached = cachedMessages !== undefined;
  
  const isLoading = roomId ? (!isCached || loading) : false;
  const displayMessages = isCached ? cachedMessages : messages;

  return { messages: displayMessages, loading: isLoading, sendMessage, loadOlderMessages, hasMore, isLoadingOlder };
}

// Prefetch function for the Splash Screen
export async function prefetchRoomMessages(roomId: string) {
  if (messageCache[roomId]) return;
  
  const { data, error } = await supabase
    .from('messages')
    .select('*, profiles(username, display_name, avatar_color, avatar_url)')
    .eq('room_id', roomId)
    .order('created_at', { ascending: false })
    .limit(50); 
    
  if (!error && data) {
    const reversed = [...data].reverse();
    messageCache[roomId] = reversed;
    
    reversed.forEach(msg => {
      if (msg.attachment_url && msg.attachment_type === 'image') {
        const img = new Image();
        img.src = msg.attachment_url;
      }
    });
  }
}