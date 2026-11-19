import { useState, useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';

// A simple memory cache to hold messages for each room
const messageCache: Record<string, any[]> = {};

// Per-room listeners. Without these, a mutation of `messageCache` performed
// outside the owning hook (the global unread listener) would never trigger a
// re-render, so the UI and the cache could disagree indefinitely.
const roomSubscribers = new Map<string, Set<() => void>>();

function notifyRoom(roomId: string) {
  const subs = roomSubscribers.get(roomId);
  if (!subs) return;
  subs.forEach(fn => fn());
}

function subscribeRoom(roomId: string, fn: () => void) {
  let subs = roomSubscribers.get(roomId);
  if (!subs) {
    subs = new Set();
    roomSubscribers.set(roomId, subs);
  }
  subs.add(fn);
  return () => {
    subs!.delete(fn);
    if (subs!.size === 0) roomSubscribers.delete(roomId);
  };
}

// Single write path: update the cache, then notify. Every mutation goes through
// here so the cache can never drift from what subscribers have rendered.
function mutateRoomCache(roomId: string, updater: (prev: any[]) => any[]) {
  const next = updater(messageCache[roomId] ?? []);
  messageCache[roomId] = next;
  notifyRoom(roomId);
  return next;
}

export function clearRoomCache(roomId: string) {
  delete messageCache[roomId];
  notifyRoom(roomId);
}

export function clearAllRoomCaches() {
  Object.keys(messageCache).forEach(key => delete messageCache[key]);
  roomSubscribers.forEach((_subs, key) => notifyRoom(key));
}

// Warm an already-cached room with a message that arrived while it was closed.
// If the room has no cache yet we do nothing, so we never create a
// one-message "cache" that would render an almost empty room.
export function appendRoomMessage(roomId: string, message: any) {
  if (!messageCache[roomId]) return;
  if (messageCache[roomId].some((m: any) => m.id === message.id)) return;
  
  // Check if we already have an optimistic version of this message
  const existingIndex = messageCache[roomId].findIndex(
    (m: any) => m.client_id && m.client_id === message.client_id
  );

  if (existingIndex !== -1) {
    // Replace the optimistic message with the real one
    mutateRoomCache(roomId, (prev) => {
      const next = [...prev];
      next[existingIndex] = message;
      return next;
    });
    return;
  }

  // Otherwise, it's a completely new message from someone else
  mutateRoomCache(roomId, prev => [...prev, message]);

  // Preload the image in the background so it's instant when the user opens the room
  if (message.attachment_url && message.attachment_type === 'image') {
    const img = new Image();
    img.src = message.attachment_url;
  }
}






const PAGE_SIZE = 50;
// DMs also collect call lines ("system_call"). They get 20 extra slots so a
// call-heavy DM keeps roughly a full screen of actual conversation: 50 + 20.
const DM_PAGE_SIZE = 70;

const pageSizeFor = (roomId: string) => roomId.startsWith('dm:') ? DM_PAGE_SIZE : PAGE_SIZE;

const msgKey = (m: any) => m.client_id || m.id;
const msgTime = (m: any) => new Date(m.created_at).getTime();

// Merge a freshly fetched newest page into the cache without losing optimistic
// sends, realtime inserts or older paginated pages. Fetched rows win on a key
// match because they carry the real id and the joined profile.
function mergeFetched(cached: any[], fetched: any[], pageSize = PAGE_SIZE): any[] {
  let base = cached;

  // Full page with zero overlap and an older cache means we missed messages in
  // between. Drop the stale older part so the list has no hole; newer cached
  // rows (realtime, optimistic) are kept.
  if (fetched.length === pageSize && cached.length > 0) {
    const fetchedKeys = new Set(fetched.map(msgKey));
    if (!cached.some((m) => fetchedKeys.has(msgKey(m)))) {
      const oldestFetched = msgTime(fetched[0]);
      base = cached.filter((m) => msgTime(m) >= oldestFetched);
    }
  }

  const byKey = new Map<string, any>();
  for (const m of base) byKey.set(msgKey(m), m);
  for (const m of fetched) byKey.set(msgKey(m), m);
  return [...byKey.values()].sort((a, b) => msgTime(a) - msgTime(b));
}




const toMessageProfile = (p: any) => p ? {
  username: p.username,
  display_name: p.display_name,
  avatar_url: p.avatar_url,
  avatar_color: p.avatar_color || 'bg-accent'
} : null;

export function useRoomMessages(roomId: string, user: any, allUsers: any[]) {
  const allUsersRef = useRef(allUsers);
  allUsersRef.current = allUsers;
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  
  
  // Pagination States
  const [paginationState, setPaginationState] = useState({ roomId: '', hasMore: false });
  const hasMore = paginationState.roomId === roomId ? paginationState.hasMore : false;
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);

  // Which room the `messages`/`loading` state currently belongs to. On the very
  // first paint after a room change the state still holds the previous room, so
  // the effect below has not synced yet and we must fall back to the cache
  // snapshot. Reading the cache during render is a pure read; all writes go
  // through mutateRoomCache, which never runs during render.
  const syncedRoomRef = useRef<string | null>(null);
  const cacheSnapshot = roomId ? messageCache[roomId] : undefined;
  const isSynced = syncedRoomRef.current === roomId;
  const initialMessages = isSynced ? messages : cacheSnapshot;

  // Get the current user's profile once so we can render optimistic messages instantly
  

  useEffect(() => {
    if (!roomId) {
      setMessages([]);
      setLoading(false);
      return;
    }

    let ignore = false;

    // 1. INSTANT CACHE LOAD. Reset pagination too.
    setPaginationState({ roomId, hasMore: false });
    setIsLoadingOlder(false);
    syncedRoomRef.current = roomId;

    if (messageCache[roomId]) {
      setMessages(messageCache[roomId]);
      setLoading(false);
    } else {
      setMessages([]);
      setLoading(true);
    }

    // Any cache mutation (including appendRoomMessage from the global unread
    // listener) notifies us, which is what keeps the UI in sync with the cache.
    const unsubscribe = subscribeRoom(roomId, () => {
      if (!ignore) setMessages(messageCache[roomId] ?? []);
    });

    // 2. Fetch newest page (50 for channels, 70 for DMs so call lines don't
    // push conversation out of the window)
      const fetchMessages = async () => {
      const pageSize = pageSizeFor(roomId);
      const { data, error } = await supabase
        .from('messages')
        .select('*, profiles(username, display_name, avatar_color, avatar_url)')
        .eq('room_id', roomId)
        .order('created_at', { ascending: false })
        .limit(pageSize);

      if (!ignore && !error && data) {
        const next = mutateRoomCache(roomId, (prev) =>
          mergeFetched(prev, [...data].reverse(), pageSize)
        );
        setMessages(next);
        setPaginationState({ roomId, hasMore: data.length === pageSize });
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
        (payload) => {
          if (ignore) return;
          
          const senderProfile = allUsersRef.current.find(u => u.id === payload.new.user_id);
          const data: any = { ...payload.new, profiles: toMessageProfile(senderProfile) };

          mutateRoomCache(roomId, (prev) => {
            const existingIndex = prev.findIndex(
              (m) => (m.client_id && m.client_id === data.client_id) || m.id === data.id
            );

            if (existingIndex !== -1) {
              // Merge, don't replace: keep whichever has the richer profile data
              const updated = [...prev];
              const existing = updated[existingIndex];
              updated[existingIndex] = {
                ...existing,
                ...data,
                profiles: data.profiles || existing.profiles,
                isPending: false,
              };
              return updated;
            }
            return [...prev, data];
          });
        }
      )
      .on(
        'postgres_changes',
        { 
          event: 'UPDATE', 
          schema: 'public', 
          table: 'messages', 
          filter: `room_id=eq.${roomId}` 
        },
        (payload) => {
          if (ignore) return;

          const senderProfile = allUsersRef.current.find(u => u.id === payload.new.user_id);
          const data: any = { ...payload.new, profiles: toMessageProfile(senderProfile) };

          mutateRoomCache(roomId, (prev) =>
            prev.map((m) => {
              if (m.id !== data.id) return m;
              return { ...m, ...data, profiles: data.profiles || m.profiles };
            })
          );
        }
      )
      .on(
        'postgres_changes',
        { 
          event: 'DELETE', 
          schema: 'public', 
          table: 'messages', 
          filter: `room_id=eq.${roomId}` 
        },
        (payload) => {
          if (ignore) return;
          // With default replica identity only the primary key is present.
          const deletedId = payload.old?.id;
          if (!deletedId) return;
          mutateRoomCache(roomId, (prev) => prev.filter((m) => m.id !== deletedId));
        }
      )
      .subscribe();

    return () => {
      ignore = true; 
      unsubscribe();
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
      profiles: toMessageProfile(allUsersRef.current.find(u => u.id === user.id)) || { 
        username: user?.user_metadata?.username || 'User', 
        avatar_color: 'bg-accent' 
      },
      isPending: true,
    };

    // Cache write happens outside the updater: React may replay or discard
    // updaters, and a side effect inside one is not guaranteed to run once.
    mutateRoomCache(roomId, (prev) => [...prev, optimisticMessage]);
    setMessages(messageCache[roomId] ?? []);

    const { error } = await supabase.from('messages').insert({
      room_id: roomId,
      user_id: user.id,
      content: content || null,
      attachment_url: attachmentUrl || null,
      attachment_type: attachmentType || null,
      client_id: clientId,
    });

    // Resolved = the row is in the database, so the message can turn solid.
    // A failure stays pending on purpose: it disappears with the room cache
    // instead of parking an error state in the conversation.
    if (!error) {
      mutateRoomCache(roomId, (prev) =>
        prev.map((m) => (m.client_id === clientId ? { ...m, isPending: false } : m))
      );
    }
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
      .limit(pageSizeFor(roomId));

    if (!error && data) {
      setPaginationState({ roomId, hasMore: data.length === pageSizeFor(roomId) });
      
      const reversed = [...data].reverse();

      mutateRoomCache(roomId, (prev) => [...reversed, ...prev]);
      setMessages(messageCache[roomId] ?? []);
    }
    setIsLoadingOlder(false);
  };

  // `messages` is the single source of truth for rendering. It is kept in sync
  // with the module cache by the subscriber registered above; `initialMessages`
  // covers the one render before that effect has run for a newly selected room.
  const messagesForRoom = roomId
    ? (isSynced ? messages : (initialMessages ?? []))
    : [];
  const isLoading = roomId
    ? (isSynced ? loading : cacheSnapshot === undefined)
    : false;

  return { messages: messagesForRoom, loading: isLoading, sendMessage, loadOlderMessages, hasMore, isLoadingOlder };
}

// Prefetch function for the Splash Screen
// Deduplicates concurrent prefetches for the same room, so the splash loop and
// an early room open cannot issue two identical queries.
const prefetchInFlight = new Map<string, Promise<void>>();

export async function prefetchRoomMessages(roomId: string) {
  if (messageCache[roomId]) return;

  const existing = prefetchInFlight.get(roomId);
  if (existing) return existing;

  const run = (async () => {
    const { data, error } = await supabase
      .from('messages')
      .select('*, profiles(username, display_name, avatar_color, avatar_url)')
      .eq('room_id', roomId)
      .order('created_at', { ascending: false })
      .limit(pageSizeFor(roomId)); 
      
    if (!error && data) {
      // Skip if a live fetch/cache won the race while we were in flight: its
      // data is fresher and may already include newer messages.
      if (!messageCache[roomId]) {
        const reversed = [...data].reverse();
        mutateRoomCache(roomId, () => reversed);
        
        // Only prefetch the last slice(?) 
        const imageMessages = reversed.filter(msg => msg.attachment_url && msg.attachment_type === 'image');
        const recentImages = imageMessages.slice(-5); // Get the last slice(?)
        
        recentImages.forEach(msg => {
          const img = new Image();
          img.src = msg.attachment_url;
        });
      }
    }
  })();

  prefetchInFlight.set(roomId, run);
  try {
    await run;
  } finally {
    prefetchInFlight.delete(roomId);
  }
}