import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';

// A simple memory cache to hold messages for each room
const messageCache: Record<string, any[]> = {};

export function clearRoomCache(roomId: string) {
  delete messageCache[roomId];
}

export function useRoomMessages(roomId: string, user: any) {
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentUserProfile, setCurrentUserProfile] = useState<any>(null);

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

    let ignore = false; // <-- Add this

    // 1. INSTANT CACHE LOAD: If we've been here recently, show it immediately
    if (messageCache[roomId]) {
      setMessages(messageCache[roomId]);
      setLoading(false);
    } else {
      // Clear old room's messages immediately to prevent flash
      setMessages([]); 
      setLoading(true);
    }

    // 2. Fetch fresh history in the background
    const fetchMessages = async () => {
      const { data, error } = await supabase
        .from('messages')
        .select('*, profiles(username, display_name, avatar_color, avatar_url)')
        .eq('room_id', roomId)
        .order('created_at', { ascending: true });

      // Only update if we haven't switched rooms yet
      if (!ignore && !error && data) {
        setMessages(data);
        messageCache[roomId] = data;
      }
      if (!ignore) setLoading(false);
    };

    fetchMessages();

    // 2. Subscribe to new incoming messages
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
          // Fetch the full message to get the joined profile data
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
                updated = prev;
              } else {
                updated = [...prev, data];
              }

              // Keep the cache in sync with Realtime updates
              messageCache[roomId] = updated;
              return updated;
            });
          }
        }
      )
      .subscribe();

    // 3. Cleanup when switching channels
    return () => {
      ignore = true; 
      supabase.removeChannel(channel);
    };
  }, [roomId]);

  // 4. Function to send a message (Optimistic)
  const sendMessage = async (content: string, attachmentUrl?: string, attachmentType?: string) => {
    // 1. Instantly add to UI (No awaits before this!)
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

    // 2. Send to database in the background
    await supabase.from('messages').insert({
      room_id: roomId,
      user_id: user.id,
      content: content || null,
      attachment_url: attachmentUrl || null,
      attachment_type: attachmentType || null,
      client_id: clientId,
    });
  };

  const cachedMessages = roomId ? messageCache[roomId] : undefined;
  const isCached = cachedMessages !== undefined;
  
 
  const isLoading = roomId ? (!isCached || loading) : false;
  const displayMessages = isCached ? cachedMessages : messages;

  return { messages: displayMessages, loading: isLoading, sendMessage };
}