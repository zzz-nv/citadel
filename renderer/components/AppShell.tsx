"use client";

import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback, Activity } from "react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import {
  Hash, Volume2, Settings, Mic, MicOff, Headphones, HeadphoneOff,
  MessageSquare, PhoneOff, Trash2, AlertTriangle,
  LogOut, Plus, Loader2, MonitorUp,
  User, Palette, Bell, Info, Search, Monitor, AppWindow, Terminal, RotateCw, Github, Check, Settings2
} from 'lucide-react';
import { ConnectionState, LocalParticipant } from "livekit-client";
import { supabase } from "@/lib/supabase";
import { uploadImage, deleteFiles } from "@/lib/storage";
import { setDevNewInstall, readStoredConfig, clearConfig } from "@/lib/config";
import { encodeInvite } from "@/lib/invite";
import { copyText } from "@/components/setup/ui";


const LOGO_FALLBACK =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
      <path d="M32 4 8 14v16c0 13.5 10.2 25.9 24 30 13.8-4.1 24-16.5 24-30V14L32 4Z"
        fill="#4f8cff" fill-opacity=".18" stroke="#4f8cff" stroke-width="3"/>
      <path d="M32 15 20 21v9c0 7 5 13.4 12 15.6 7-2.2 12-8.6 12-15.6v-9L32 15Z"
        fill="#4f8cff" fill-opacity=".45" stroke="#4f8cff" stroke-width="2.5"/>
    </svg>`
  );

import { VoiceRoom } from "@/components/VoiceRoom";
import { VoicePresence } from "@/components/VoicePresence";
import { ChatArea } from "@/components/ChatArea";

import { useGlobalPresence } from "@/hooks/useGlobalPresence";
import { useNetworkStatus } from "@/components/providers/network-provider";
import { clearRoomCache, prefetchRoomMessages, clearAllRoomCaches, appendRoomMessage } from "@/hooks/useRoomMessages";

import imageCompression from 'browser-image-compression';
import { initAudio, preloadSound, playSound } from "@/lib/audio"
import { SOUNDS } from "@/lib/sounds";
import { KeybindRecorder } from "@/components/KeybindRecorder";
import { MicTest } from "@/components/MicTest";


type Channel = { id: string; name: string; type: 'text' | 'voice' };

const SETTINGS_INDEX = [
  { name: "Display Name", tab: "account", keywords: "nickname profile name" },
  { name: "Username", tab: "account", keywords: "handle id" },
  { name: "Avatar", tab: "account", keywords: "picture image profile photo" },
  { name: "Theme (Light/Dark)", tab: "appearance", keywords: "dark light mode system colours" },
  { name: "Accent Color", tab: "appearance", keywords: "color blue red purple orange theme" },
  { name: "Speaking Indicator", tab: "appearance", keywords: "animation ring wave glow grow" },
  { name: "Input Device", tab: "audio", keywords: "microphone mic audio input" },
  { name: "Output Device", tab: "audio", keywords: "speaker headphones audio output volume" },
  { name: "Microphone Test", tab: "audio", keywords: "mic test input level meter" },
  { name: "Keybinds", tab: "audio", keywords: "shortcut hotkey mute deafen screen share keys" },
  { name: "Notifications", tab: "notifications", keywords: "ping sounds alerts" },
  { name: "Invite Code", tab: "setup", keywords: "invite code share join friend link" },
  { name: "Invite a friend", tab: "setup", keywords: "invite code share join friend" },
  { name: "Danger Zone", tab: "setup", keywords: "reset danger disconnect backend leave" },
  { name: "Disconnect this device", tab: "setup", keywords: "reset danger disconnect backend" },
  { name: "Restart App", tab: "developer", keywords: "restart reload relaunch" },
  { name: "Hardware Acceleration", tab: "developer", keywords: "gpu rendering white screen lag performance" },
  { name: "Clear Cache", tab: "developer", keywords: "cache clear local data reset reload" },
  { name: "Pretend this is a new install", tab: "developer", keywords: "dev test setup wizard new install" },
  { name: "Developer", tab: "developer", keywords: "cache restart reload clear developer" },
];

export function AppShell({ user }: { user: any }) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [isAppReady, setIsAppReady] = useState(false);
  const [bootLoaded, setBootLoaded] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [bootError, setBootError] = useState(false);

  // Network state is owned by NetworkProvider (single listener, real probes,
  // automatic recovery). AppShell only consumes it.
  const { isOnline, isOffline, isReconnecting, epoch, retry } = useNetworkStatus();

  // Bumping this re-runs the bootstrap effect, which is how the Retry button
  // recovers without a full page reload.
  const [bootAttempt, setBootAttempt] = useState(0);

  // Custom Keybinds State
  const [keybinds, setKeybinds] = useState(() => {
    const defaults = { mute: 'Ctrl+Shift+M', deafen: 'Ctrl+Shift+D', screenShare: 'Ctrl+Shift+S' };
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('citadel_keybinds');
      
      // Merge defaults with saved keys 
      return saved ? { ...defaults, ...JSON.parse(saved) } : defaults;
    }
    return defaults;
  });

  useEffect(() => {
    localStorage.setItem('citadel_keybinds', JSON.stringify(keybinds));
  }, [keybinds]);

    
  
  const [voiceAnimation, setVoiceAnimation] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('citadel_voice_animation') || 'ring';
    }
    return 'ring';
  });

  

  const [channels, setChannels] = useState<Channel[]>([]);

  
    const [unreadDots, setUnreadDots] = useState<Record<string, boolean>>({});
    const [unreadRooms, setUnreadRooms] = useState<Record<string, string>>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('citadel_unread_v5'); // Bumped to v5 to wipe old data
      return saved ? JSON.parse(saved) : {};
    }
    return {};
  });

  // Save to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem('citadel_unread_v5', JSON.stringify(unreadRooms));
  }, [unreadRooms]);
  
  // The Active View & The Memory (Keep-Alive) State
  const [activeView, setActiveView] = useState({ type: 'text', name: '' });
  const isDmMode = activeView.type === 'dms' || activeView.type === 'dm';
  
  const [lastServerRoom, setLastServerRoom] = useState("");
  const [lastDmRoom, setLastDmRoom] = useState("dms"); 

  useEffect(() => {
    if (activeView.type === 'text' && activeView.name) setLastServerRoom(activeView.name);
    if (activeView.type === 'dm') setLastDmRoom(activeView.name);
    if (activeView.type === 'dms') setLastDmRoom('dms');
  }, [activeView]);

  const serverRoom = activeView.type === 'text' ? activeView.name : lastServerRoom;
  const dmRoom = activeView.type === 'dm' ? activeView.name : lastDmRoom;

  const [showVoiceStage, setShowVoiceStage] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelType, setNewChannelType] = useState<'text' | 'voice'>('text');
  const [isCreating, setIsCreating] = useState(false);

  const [activeVoiceChannel, setActiveVoiceChannel] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('citadel_active_voice');
    }
    return null;
  });
  const [isMuted, setIsMuted] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('citadel_muted') === 'true';
    }
    return false;
  });
  const [isDeafened, setIsDeafened] = useState(false);
  const [muteStateBeforeDeafen, setMuteStateBeforeDeafen] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [activeScreenShareId, setActiveScreenShareId] = useState<string | null>(null);
  const [screenSources, setScreenSources] = useState<any[]>([]);
  const [shareAudio, setShareAudio] = useState(true);
  const [isSourcePickerOpen, setIsSourcePickerOpen] = useState(false);

  const localParticipantRef = useRef<LocalParticipant | null>(null);
  const isScreenShareTransitioning = useRef(false);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isHADisabled, setIsHADisabled] = useState(false);

  useEffect(() => {
    if (window.ipc && typeof window.ipc.invoke === 'function') {
      window.ipc.invoke('get-hardware-acceleration').then(setIsHADisabled);
    }
  }, []);
  const [settingsTab, setSettingsTab] = useState<"account" | "appearance" | "audio" | "notifications" | "setup" | "developer" | "about">("account");  const [settingsSearch, setSettingsSearch] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const [invitePopup, setInvitePopup] = useState(false);
  const [showReset, setShowReset] = useState(false);
  const [resetText, setResetText] = useState("");
  const [resetAck, setResetAck] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ title: string, desc: string, onConfirm: () => void, confirmText?: string, isDanger?: boolean } | null>(null);
  
  const [profilePopout, setProfilePopout] = useState<{ user: any; left: number; top: number; direction: 'left' | 'right'; zone: 'chat' | 'sidebar' } | null>(null);
  const [channelMenu, setChannelMenu] = useState<{ channel: Channel; x: number; y: number } | null>(null);
  
  const [userContextMenu, setUserContextMenu] = useState<{ user: any; x: number; y: number } | null>(null);
  
  const [userVolumes, setUserVolumes] = useState<Record<string, number>>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('citadel_user_volumes');
      return saved ? JSON.parse(saved) : {};
    }
    return {};
  });

  useEffect(() => {
    localStorage.setItem('citadel_user_volumes', JSON.stringify(userVolumes));
  }, [userVolumes]); 

  // Stream audio (screen share) has its own level, separate from the person's mic.
  const [screenVolumes, setScreenVolumes] = useState<Record<string, number>>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('citadel_screen_volumes');
      return saved ? JSON.parse(saved) : {};
    }
    return {};
  });

  useEffect(() => {
    localStorage.setItem('citadel_screen_volumes', JSON.stringify(screenVolumes));
  }, [screenVolumes]);

  const handleScreenVolumeChange = (identity: string, value: number) => {
    setScreenVolumes((prev) => ({
      ...prev,
      [identity]: Math.max(0, Math.min(100, Math.round(value))),
    }));
  };

  const [audioInputDevices, setAudioInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputDevices, setAudioOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedInputId, setSelectedInputId] = useState<string>(() => (typeof window !== "undefined" ? localStorage.getItem("citadel_input_device") : "") || "");
  const [selectedOutputId, setSelectedOutputId] = useState<string>(() => (typeof window !== "undefined" ? localStorage.getItem("citadel_output_device") : "") || "");

  const [settingsDisplayName, setSettingsDisplayName] = useState("");
  const [settingsAvatarUrl, setSettingsAvatarUrl] = useState<string | null>(null);
  const [settingsAvatarColor, setSettingsAvatarColor] = useState("bg-accent");
  const [isUploading, setIsUploading] = useState(false);

  const [currentProfile, setCurrentProfile] = useState<any>(null);
  const [allUsers, setAllUsers] = useState<any[]>([]);
 
  const [liveVoiceRoom, setLiveVoiceRoom] = useState<string | null>(null);
  
   const connectionState = liveVoiceRoom
    ? ConnectionState.Connected
    : ConnectionState.Disconnected;

    const { users: globalUsers, setVoiceState, patchProfile, removeProfile } = useGlobalPresence(
    isOnline ? user : null
  );

  // The hook decides what goes over track() vs broadcast(), and debounces
  // LiveKit blips. immediate = deliberate hang-up, no grace period.
  useEffect(() => {
    setVoiceState({
      voiceChannel: liveVoiceRoom,
      immediate: !activeVoiceChannel,
      isMuted,
      isDeafened,
      isScreenSharing,
    });
  }, [liveVoiceRoom, activeVoiceChannel, isMuted, isDeafened, isScreenSharing, setVoiceState]);

  const username = user?.user_metadata?.username || "User";

  // Live presence for the call-message effect, without resubscribing it.
  const globalUsersRef = useRef<any[]>(globalUsers);
  globalUsersRef.current = globalUsers;
  const liveVoiceRoomRef = useRef<string | null>(liveVoiceRoom);
  liveVoiceRoomRef.current = liveVoiceRoom;
  const callEndTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // One call line per DM call, not one per participant. The first person in the
  // call writes "started"; the last to leave writes "ended" after presence has
  // had a moment to settle. Nobody in between writes anything.
  useEffect(() => {
    const room = liveVoiceRoom;
    if (!room || !room.startsWith('dm:')) return;

    // Rejoining the same call within the settle window cancels its "ended".
    const pendingEnd = callEndTimersRef.current[room];
    if (pendingEnd) {
      clearTimeout(pendingEnd);
      delete callEndTimersRef.current[room];
    }

    const othersPresent = () =>
      globalUsersRef.current.some((u) => u.user_id !== user.id && u.voiceChannel === room);

    // The insert promised by supabase-js only actually fires when awaited.
    // Jitter first so near-simultaneous clients don't all write the same line,
    // then skip if someone already logged it (both leaving together, etc).
    const logCallEvent = async (content: string) => {
      await new Promise((resolve) => setTimeout(resolve, 250 + Math.random() * 500));

      const since = new Date(Date.now() - 6000).toISOString();
      const { data: existing } = await supabase
        .from('messages')
        .select('id')
        .eq('room_id', room)
        .eq('attachment_type', 'system_call')
        .eq('content', content)
        .gte('created_at', since)
        .limit(1);

      if (existing && existing.length > 0) return;

      const { error } = await supabase.from('messages').insert({
        room_id: room,
        user_id: user.id,
        content,
        attachment_type: 'system_call',
      });
      if (error) console.error('CALL EVENT INSERT FAILED:', error);
    };

    // Only the first person into an empty call logs the start.
    if (!othersPresent()) void logCallEvent('Call started');

    return () => {
      // Wait for presence to settle so a near-simultaneous leave still logs
      // exactly one "ended", from whoever saw the room go empty.
      callEndTimersRef.current[room] = setTimeout(() => {
        delete callEndTimersRef.current[room];
        if (liveVoiceRoomRef.current === room) return; // rejoined
        if (othersPresent()) return; // the call still has people in it
        void logCallEvent('Call has ended');
      }, 2500);
    };
  }, [liveVoiceRoom, user.id]);

  useEffect(() => {
    setMounted(true);
    // Initialize audio context and preload all UI sounds
    initAudio();
    Object.values(SOUNDS).forEach(preloadSound);
  }, []);

    // Unmount the splash screen after the exit animation finishes
  useEffect(() => {
    if (isAppReady) {
      const timer = setTimeout(() => {
        setShowSplash(false);
      }, 800); 
      return () => clearTimeout(timer);
    }
  }, [isAppReady]);

  useEffect(() => {
    if (!profilePopout) return;
    const handler = (e: MouseEvent) => {
      if (profilePopoutRef.current && !profilePopoutRef.current.contains(e.target as Node)) {
        setProfilePopout(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [profilePopout]);

  useEffect(() => {
    if (!channelMenu) return;
    const close = (e: MouseEvent) => {
      if (channelMenuRef.current?.contains(e.target as Node)) return;
      setChannelMenu(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setChannelMenu(null); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [channelMenu]);

  const userContextMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!userContextMenu) return;
    const close = (e: MouseEvent) => {
      if (userContextMenuRef.current?.contains(e.target as Node)) return;
      setUserContextMenu(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setUserContextMenu(null); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [userContextMenu]);



  useEffect(() => {
    localStorage.setItem('citadel_voice_animation', voiceAnimation);
  }, [voiceAnimation]);

  // A fresh deferred per boot attempt. Recreating it on retry is what makes
  // the Retry button re-run the sequence instead of reloading the window.
  const bootDeferred = useMemo(() => {
    let resolve!: () => void;
    const promise = new Promise<void>(r => { resolve = r; });
    return { promise, resolve };
  }, [bootAttempt]);
  // 'pending' until bootstrap settles. Read by the splash timeout handler,
  // which needs a ref because its closure would otherwise hold stale state.
  const bootStatusRef = useRef<'pending' | 'ready' | 'failed'>('pending');
  
  // Bootstrap reads connectivity through a ref, so the effect does not have to
  // re-run on every online/offline flip. Reboots are driven by `epoch` below,
  // which fires only after a probe confirms the network is actually back.

  // True once the hard timeout has raised bootError while bootstrap was still
  // running, so a late success knows it must lift the splash itself.
  const splashTimedOutRef = useRef(false);

  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;

  // Full reboot: tear the UI down, show the splash and re-run bootstrap.
  // Used by the Retry button and by automatic recovery after reconnect.
  const reboot = useCallback(() => {
    bootStatusRef.current = 'pending';
    splashTimedOutRef.current = false;
    setBootLoaded(false);
    setBootError(false);
    setIsAppReady(false);
    setShowSplash(true);
    setBootAttempt(a => a + 1);
  }, []);

  // Going offline tears the connected tree down immediately, which unmounts
  // <VoiceRoom> (and with it LiveKit + every Supabase subscription). No fetch
  // spam can follow because nothing that fetches is mounted.
  useEffect(() => {
    if (!isOffline) return;
    bootStatusRef.current = 'pending';
    setBootLoaded(false);
    setIsAppReady(false);
    setShowSplash(true);
  }, [isOffline]);

  // Recovery: the provider bumps `epoch` only after a successful probe, so this
  // is a trustworthy "we are genuinely back" signal.
  const lastEpochRef = useRef(epoch);
  useEffect(() => {
    if (lastEpochRef.current === epoch) return;
    lastEpochRef.current = epoch;
    reboot();
  }, [epoch, reboot]);

  // Bootstrap. Every request settles as success OR failure; a network failure
  // must surface as bootError instead of leaving the splash waiting on data
  // that will never arrive.
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    bootStatusRef.current = 'pending';

    const bootstrap = async () => {
      // Never issue requests while the provider says we are offline.
      if (!isOnlineRef.current) {
        if (!cancelled) {
          bootStatusRef.current = 'failed';
          bootDeferred.resolve();
        }
        return;
      }

      // supabase-js resolves with { data, error } rather than rejecting, so
      // allSettled plus explicit error checks is what actually detects a
      // failed request.
      const [channelsRes, profileRes, usersRes] = await Promise.allSettled([
        supabase.from('channels').select('*').order('created_at'),
        supabase.from('profiles').select('*').eq('id', user.id).single(),
        supabase.from('profiles').select('*'),
      ]);
      if (cancelled) return;

      const channelsApi = channelsRes.status === 'fulfilled' ? channelsRes.value : null;
      const profileApi = profileRes.status === 'fulfilled' ? profileRes.value : null;
      const usersApi = usersRes.status === 'fulfilled' ? usersRes.value : null;

      // The channel table is the app's core data. supabase-js resolves rather
      // than rejects on a network failure, so a non-null error (or a thrown
      // rejection) is what identifies offline / server-down here.
      const failed = !channelsApi || !!channelsApi.error;

      if (channelsApi?.data && channelsApi.data.length > 0) {
        setChannels(channelsApi.data);
      }
      if (profileApi?.data) {
        setCurrentProfile(profileApi.data);
        // Pre-fill the settings
        setSettingsDisplayName(profileApi.data.display_name || "");
        setSettingsAvatarUrl(profileApi.data.avatar_url || null);
        setSettingsAvatarColor(profileApi.data.avatar_color || "bg-accent");
      }
      if (usersApi?.data) setAllUsers(usersApi.data);

      if (failed) {
        bootStatusRef.current = 'failed';
        bootDeferred.resolve();
        return;
      }

      // Data is usable: mount the main UI under the opaque splash so it is
      // fully painted before the fade begins.
      setBootLoaded(true);
      bootStatusRef.current = 'ready';

      // Late success after the hard timeout: clear the error and lift the splash.
      setBootError(false);
      if (splashTimedOutRef.current && isOnlineRef.current) {
        splashTimedOutRef.current = false;
        setIsAppReady(true);
      }

      // Prefetch here, not in a separate effect. A separate effect would have
      // to wait for setChannels to re-render before it could see the channel
      // list, which let the splash lift before any cache was warmed. Using the
      // arrays returned by the requests above removes that dependency.
      // The loop runs to completion; the 10s splash hard timeout is the only
      // cap, so a slow connection still enters with a partially warm cache.
      const prefetchOne = async (roomId: string) => {
        if (cancelled) return;
        await prefetchRoomMessages(roomId).catch(() => {});
      };

      for (const channel of (channelsApi.data ?? []).filter((c: Channel) => c.type === 'text')) {
        if (cancelled) break;
        await prefetchOne(channel.name);
      }
      for (const u of (usersApi?.data ?? []).filter((u: any) => u.id !== user.id)) {
        if (cancelled) break;
        const ids = [user.id, u.id].sort();
        await prefetchOne(`dm:${ids[0]}:${ids[1]}`);
      }

      // Only now is the cache warm enough to drop the splash.
      bootDeferred.resolve();
    };

    bootstrap();
    return () => { cancelled = true; };
  }, [user.id, bootAttempt, bootDeferred]);

  // Splash timers. Start on mount, independent of any fetched data, so a hung
  // request can never hold the splash forever.
  useEffect(() => {
    if (isAppReady) return;
    splashTimedOutRef.current = false;

    let cancelled = false;
    
    let minTimer: NodeJS.Timeout;
    let maxTimer: NodeJS.Timeout;

    // Min display time // 1.5s
    const minimumDisplay = new Promise<void>(resolve => {
      minTimer = setTimeout(resolve, 1500);
    });
    // Max display time // 10.0s
    const hardTimeout = new Promise<never>((_, reject) =>
      maxTimer = setTimeout(() => reject(new Error("timeout")), 10000)
    );

    // Waits for bootstrap + prefetch + the minimum display.
    Promise.race([
      Promise.all([bootDeferred.promise, minimumDisplay]),
      hardTimeout,
    ])
      .then(() => {
        if (cancelled) return;
        // While offline the network screen owns the screen. Stay on the splash
        // behind it; reconnect triggers a reboot that re-arms these timers.
        if (!isOnlineRef.current) return;
        // Failure is signalled explicitly rather than inferred from timing,
        // because prefetch may legitimately resolve well before the timeout.
        if (bootStatusRef.current === 'failed') { setBootError(true); return; }
        setIsAppReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        // Offline: the network screen is already showing the correct message,
        // so do not also raise the boot error underneath it.
        if (!isOnlineRef.current) return;
        // Timed out. If bootstrap already produced usable data, the app is
        // safe to enter with a partially warm cache; otherwise there is
        // nothing to render and the retry screen is the only correct outcome.
        if (bootStatusRef.current === 'ready') { setIsAppReady(true); return; }
        splashTimedOutRef.current = true;
        setBootError(true);
      });
    // bootDeferred changes on retry, which re arms the timers for the new attempt.
    return () => {
      cancelled = true;
      clearTimeout(minTimer);
      clearTimeout(maxTimer);
    };
  }, [isAppReady, bootDeferred]);

  // Room prefetching now happens inside the bootstrap effect, from the arrays
  // returned by its own requests. A separate effect keyed on channels/allUsers
  // could not start until React had re-rendered with that state, which is what
  // let the splash lift before the cache was warm.

  // Profile data is loaded by the bootstrap effect above, which fetches
  // channels, my profile and all profiles together so offline failures are
  // detected in one place. No second mount-time fetch is needed here.

  useEffect(() => {
    if (!isSettingsOpen) return;
    const load = async () => {
      try { await navigator.mediaDevices.getUserMedia({ audio: true }); } catch {}
      const devs = await navigator.mediaDevices.enumerateDevices();
      const inputs = devs.filter(d => d.kind === "audioinput");
      const outputs = devs.filter(d => d.kind === "audiooutput");
      setAudioInputDevices(inputs);
      setAudioOutputDevices(outputs);

      // A saved id can outlive the device. Fall back to "System default"
      // rather than leaving the <select> showing a device that is not applied.
      setSelectedInputId(prev => (prev && inputs.some(d => d.deviceId === prev) ? prev : ""));
      setSelectedOutputId(prev => (prev && outputs.some(d => d.deviceId === prev) ? prev : ""));
    };
    load();
    navigator.mediaDevices.addEventListener("devicechange", load);
    return () => navigator.mediaDevices.removeEventListener("devicechange", load);
  }, [isSettingsOpen]);

  useEffect(() => { if (typeof window !== "undefined") localStorage.setItem("citadel_input_device", selectedInputId); }, [selectedInputId]);
  useEffect(() => { if (typeof window !== "undefined") localStorage.setItem("citadel_output_device", selectedOutputId); }, [selectedOutputId]);

  

  const profilePopoutRef = useRef<HTMLDivElement>(null);
  const channelMenuRef = useRef<HTMLDivElement>(null);

  // Keep track of the active view without triggering re renders in the listener
  const activeViewRef = useRef(activeView);
  activeViewRef.current = activeView;

  // Profiles for the global listener, kept fresh without resubscribing
  const allUsersRef = useRef(allUsers);
  allUsersRef.current = allUsers;

  // Channels and the active voice channel for the realtime handlers, kept fresh
  // without making the subscriptions depend on every state change.
  const channelsRef = useRef(channels);
  channelsRef.current = channels;

  const activeVoiceChannelRef = useRef(activeVoiceChannel);
  activeVoiceChannelRef.current = activeVoiceChannel;

  // 1. Clear the notification dot AND unread line when you OPEN or LEAVE a room
  useLayoutEffect(() => {
    if (!activeView.name) return;
    
    // Clear the dot immediately
    setUnreadDots(prev => {
      if (!prev[activeView.name]) return prev;
      const next = { ...prev };
      delete next[activeView.name];
      return next;
    });

    // Clear the unread line for the PREVIOUS room when leaving
    const leavingRoom = prevActiveViewRef.current;
    if (leavingRoom && leavingRoom !== activeView.name) {
      setUnreadRooms(prev => {
        if (!prev[leavingRoom]) return prev;
        const next = { ...prev };
        delete next[leavingRoom];
        return next;
      });
    }
    prevActiveViewRef.current = activeView.name;
  }, [activeView.name]);

  // 2. Clear the unread LINE when you LEAVE the room
  const prevActiveViewRef = useRef(activeView.name);
  useEffect(() => {
    const leavingRoom = prevActiveViewRef.current;
    prevActiveViewRef.current = activeView.name;

    if (!leavingRoom || leavingRoom === activeView.name) return;

    setUnreadRooms(prev => {
      if (!prev[leavingRoom]) return prev;
      const next = { ...prev };
      delete next[leavingRoom];
      return next;
    });
  }, [activeView.name]);

  useEffect(() => {
    // Do not open a realtime socket while offline; it would immediately fail
    // and retry. It re-subscribes when the flag flips back.
    if (!isOnline) return;

    const channel = supabase
      .channel('global_unread_messages')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const newMsg = payload.new;

          // Warm the room cache so clicking the channel renders instantly
          // instead of waiting for the Supabase round-trip. System call lines
          // are cached too, otherwise they pop in after the room opens.
          const profile = allUsersRef.current.find((u: any) => u.id === newMsg.user_id);
          appendRoomMessage(newMsg.room_id, {
            ...newMsg,
            profiles: profile
              ? {
                  username: profile.username,
                  display_name: profile.display_name ?? null,
                  avatar_url: profile.avatar_url ?? null,
                  avatar_color: profile.avatar_color ?? 'bg-accent',
                }
              : null,
          });

          // Ignore your own messages completely
          if (newMsg.user_id === user.id) return;

          if (activeViewRef.current.name === newMsg.room_id) return;

          setUnreadDots(prev => ({ ...prev, [newMsg.room_id]: true }));

          setUnreadRooms(prev => {
            if (prev[newMsg.room_id]) return prev;
            return { ...prev, [newMsg.room_id]: newMsg.created_at };
          });
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user.id, isOnline]);
  
  // Live profile edits. One subscription fans out to both profile stores:
  // the hook's list (right sidebar, voice tiles) and AppShell's allUsers
  // (DM list, profile popouts, unread-message profile lookups).
  useEffect(() => {
    if (!isOnline) return;

    const channel = supabase
      .channel('global_profiles')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles' },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const id = payload.old?.id;
            if (!id) return;
            setAllUsers(prev => prev.filter(u => u.id !== id));
            removeProfile(id);
            return;
          }

          const row = payload.new;
          if (!row?.id) return;

          patchProfile(row);
          setAllUsers(prev => {
            const index = prev.findIndex(u => u.id === row.id);
            if (index === -1) return [...prev, row];
            const next = [...prev];
            next[index] = { ...next[index], ...row };
            return next;
          });
          if (row.id === user.id) {
            setCurrentProfile((prev) => ({ ...prev, ...row }));
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user.id, isOnline, patchProfile, removeProfile]);

  // Live channel list. Creating or deleting a channel anywhere lands here, so
  // every client shows the change without a refresh. Local writes still update
  // state optimistically; the echo is ignored because the id is already gone.
  useEffect(() => {
    if (!isOnline) return;

    const channel = supabase
      .channel('global_channels')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'channels' },
        (payload) => {
          const row = payload.new as Channel;
          if (!row?.id) return;
          setChannels(prev => (prev.some(c => c.id === row.id) ? prev : [...prev, row]));
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'channels' },
        (payload) => {
          const row = payload.new as Channel;
          if (!row?.id) return;
          setChannels(prev => prev.map(c => (c.id === row.id ? { ...c, ...row } : c)));
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'channels' },
        (payload) => {
          const id = payload.old?.id;
          if (!id) return;

          // Already removed locally (our own delete, or a duplicate event).
          const gone = channelsRef.current.find(c => c.id === id);
          if (!gone) return;

          const remaining = channelsRef.current.filter(c => c.id !== id);
          setChannels(remaining);
          clearRoomCache(gone.name);
          setUnreadRooms(prev => {
            if (!(gone.name in prev)) return prev;
            const next = { ...prev };
            delete next[gone.name];
            return next;
          });

          if (activeViewRef.current.name === gone.name) {
            const replacement = remaining.find(c => c.type === 'text');
            setActiveView({ type: 'text', name: replacement?.name ?? '' });
          }
          if (activeVoiceChannelRef.current === gone.name) {
            // Unmounting the voice room ends the LiveKit session and clears
            // our presence entry via onEffectiveRoomChange.
            setActiveVoiceChannel(null);
          }
        }
      )
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') return;
        // Close the gap between the boot fetch and the socket coming up.
        supabase.from('channels').select('*').order('created_at').then(({ data }) => {
          if (data) setChannels(data);
        });
      });

    return () => { supabase.removeChannel(channel); };
  }, [user.id, isOnline]);

  // Global Keybinds
  useEffect(() => {
    const getKeybindString = (e: KeyboardEvent) => {
      const parts = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      if (e.metaKey) parts.push('Meta');
      
      // Ignore modifier keys themselves
      if (!['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
        parts.push(e.key.toUpperCase());
      }
      return parts.join('+');
    };

      const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore OS key repeat 
      if (e.repeat) return;

      // F11 Fullscreen Toggle
      if (e.key === 'F11') {
        e.preventDefault();
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(console.error);
        } else {
          document.exitFullscreen().catch(console.error);
        }
        return;
      }

      const pressed = getKeybindString(e);

      // 1 Mute/Deafen
      if (pressed === keybinds.mute) {
        e.preventDefault();
        handleMuteToggle();
      }
      if (pressed === keybinds.deafen) {
        e.preventDefault();
        handleDeafenToggle();
      }

      // 2 Quick Share
      if (pressed === keybinds.screenShare) {
        e.preventDefault();
        handleQuickShare();
      }

      // 2 Escape to close modals
      if (e.key === 'Escape') {
        // If typing in an input, just blur it instead of closing the modal
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
          e.target.blur();
          return;
        }

        e.preventDefault();
        e.stopPropagation();
        
        if (isSettingsOpen) { setIsSettingsOpen(false); (document.activeElement as HTMLElement)?.blur(); }
        else if (confirmAction) { setConfirmAction(null); (document.activeElement as HTMLElement)?.blur(); }
        else if (isSourcePickerOpen) { setIsSourcePickerOpen(false); (document.activeElement as HTMLElement)?.blur(); }
        else if (profilePopout) { setProfilePopout(null); (document.activeElement as HTMLElement)?.blur(); }
        else if (channelMenu) { setChannelMenu(null); (document.activeElement as HTMLElement)?.blur(); }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSettingsOpen, confirmAction, isSourcePickerOpen, profilePopout, channelMenu, isMuted, isDeafened, keybinds, isScreenSharing, connectionState]);




  const prevConnectionState = useRef(connectionState);

  useEffect(() => {
    // Play join sound when transitioning to Connected
    if (connectionState === ConnectionState.Connected && prevConnectionState.current !== ConnectionState.Connected) {
      playSound(SOUNDS.CONNECT);
    }
    // Play leave sound when transitioning away from Connected to Disconnected
    else if (connectionState === ConnectionState.Disconnected && prevConnectionState.current === ConnectionState.Connected) {
      playSound(SOUNDS.DISCONNECT);
    }
    
    // Save the current state for the next render
    prevConnectionState.current = connectionState;
  }, [connectionState]);


 









  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setIsUploading(true);
    
    try {
      // 1. Compress the image using s-social logic
      const compressedFile = await imageCompression(file, {
        maxSizeMB: 0.3,
        maxWidthOrHeight: 512,
        useWebWorker: true,
        fileType: 'image/jpeg',
      });

      // 2. Delete the old avatar if it exists to prevent storage bloat
      if (settingsAvatarUrl) {
        // Strip any query params like ?t=123 before extracting the path
        const cleanUrl = settingsAvatarUrl.split('?')[0];
        const oldPath = cleanUrl.split('/avatars/').pop();

        if (oldPath) {
          try {
            await deleteFiles('avatars', [oldPath]);
          } catch (deleteError) {
            console.error("Failed to delete old avatar:", deleteError);
          }
        }
      }

      // 3. Upload through the storage-sign function. It picks the path inside
      // this user's folder, so cache busting comes from the filename.
      const { publicUrl } = await uploadImage('avatars', compressedFile);
      setSettingsAvatarUrl(publicUrl);
      
    } catch (error) {
      console.error("Avatar upload failed:", error);
      alert("Failed to upload avatar. Please try again.");
    } finally {
      setIsUploading(false);
    }
  };


  const inviteConfig = readStoredConfig();
  const inviteCode = inviteConfig
    ? encodeInvite({
        supabaseUrl: inviteConfig.supabaseUrl,
        supabaseKey: inviteConfig.supabaseKey,
      })
    : "";

  useEffect(() => {
    // One-time introduction of the invite code, owners only. Members never see
    // it — though note it is derived from their own settings, so this is
    // presentation, not a permission boundary.
    if (currentProfile?.role !== "owner") return;

    try {
      if (localStorage.getItem("citadel_invite_seen_v1") === "1") return;
      setInvitePopup(true);
    } catch {
      // Storage unavailable: skip the popup, Settings still has the code.
    }
  }, [currentProfile]);

  const handleResetDevice = async () => {
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      // Offline sign-out can fail; the keys are removed below anyway.
    }

    clearConfig();
    clearAllRoomCaches();

    Object.keys(localStorage).forEach((key) => {
      if (key.startsWith("citadel_") && key !== "citadel_keybinds") {
        localStorage.removeItem(key);
      }
      if (key.startsWith("sb-")) {
        localStorage.removeItem(key);
      }
    });

    window.location.replace("/setup");
  };

  const handleUpdateAvatarColor = async (color: string) => {
    // 1. Update UI instantly
    setSettingsAvatarColor(color);
    setCurrentProfile((prev: any) => ({ ...prev, avatar_color: color }));
    setAllUsers(prev => prev.map(u => (u.id === user.id ? { ...u, avatar_color: color } : u)));
    patchProfile({ id: user.id, avatar_color: color });

    // 2. Save to database in the background
    const { error } = await supabase.from('profiles')
      .update({ avatar_color: color })
      .eq('id', user.id);
      
    if (error) {
      console.error("Failed to update avatar color:", error);
    }
  };


  const handleSaveProfile = async () => {
    const { error } = await supabase.from('profiles').update({
      display_name: settingsDisplayName,
      avatar_url: settingsAvatarUrl
    }).eq('id', user.id);
    if (error) {
      console.error("PROFILE UPDATE FAILED:", error);
      alert(`Failed to save profile: ${error.message}`);
      return;
    }
    setCurrentProfile((prev: any) => ({
      ...prev,
      display_name: settingsDisplayName,
      avatar_url: settingsAvatarUrl,
    }));
    // The right sidebar renders the hook's profile list, and the DM list uses
    // allUsers. Patch both so the name/avatar updates without a restart.
    const patch = { display_name: settingsDisplayName, avatar_url: settingsAvatarUrl };
    setAllUsers(prev => prev.map(u => (u.id === user.id ? { ...u, ...patch } : u)));
    patchProfile({ id: user.id, ...patch });
    setIsSettingsOpen(false);
  };

  useEffect(() => {
    setIsScreenSharing(false);
    // Keep the selected sharer across channel switches: the Live badge sets it
    // before switching rooms, and VoiceStage simply finds no match otherwise.
    if (!activeVoiceChannel) {
      setActiveScreenShareId(null);
    }
    if (activeVoiceChannel) {
      localStorage.setItem('citadel_active_voice', activeVoiceChannel);
    } else {
      localStorage.removeItem('citadel_active_voice');
    }
  }, [activeVoiceChannel]);

  const handleCreateChannel = async () => {
    if (!newChannelName.trim() || isCreating) return;
    
    const sanitizedName = newChannelName.trim().toLowerCase().replace(/\s+/g, '-');
    
    // ':' is reserved for private room ids (dm:<id>:<id>).
    if (sanitizedName.includes(':')) {
      alert('Channel names cannot contain ":".');
      return;
    }
    
    setIsCreating(true);
    const { data, error } = await supabase.from('channels').insert([
      { name: sanitizedName, type: newChannelType }
    ]).select();
    if (error) {
      alert(`Failed to create channel: ${error.message}`);
      setIsCreating(false);
      return;
    }
    if (data && data[0]) {
      setChannels(prev => [...prev, data[0]]);
      setIsCreateOpen(false);
      setNewChannelName("");
      if (newChannelType === 'text') {
        setActiveView({ type: 'text', name: sanitizedName });
      }
    }
    setIsCreating(false);
  };

  const handleDeleteChannel = (channel: Channel) => {
    setConfirmAction({
      title: `Delete #${channel.name}`,
      desc: `Are you sure you want to delete this ${channel.type} channel? This cannot be undone.`,
      onConfirm: async () => {
        const { data: msgs } = await supabase
          .from('messages')
          .select('attachment_url')
          .eq('room_id', channel.name)
          .not('attachment_url', 'is', null);

        if (msgs && msgs.length > 0) {
          const filePaths = msgs.map(m => {
            try {
              const url = new URL(m.attachment_url);
              // Keep the folder: paths look like <user id>/<file>.jpg
              return url.pathname.split('/chat-attachments/').pop() || null;
            } catch {
              return null;
            }
          }).filter(Boolean) as string[];

          if (filePaths.length > 0) {
            try {
              await deleteFiles('chat-attachments', filePaths);
            } catch (storageError) {
              console.error("STORAGE DELETE FAILED:", storageError);
              alert("Warning: Messages deleted, but images could not be removed from storage.");
            }
          }
        }

        await supabase.from('channels').delete().eq('id', channel.id);
        clearRoomCache(channel.name);

        setChannels(prev => prev.filter(c => c.id !== channel.id));
        if (activeView.name === channel.name) {
          const remainingText = channels.find(c => c.type === 'text' && c.id !== channel.id);
          if (remainingText) setActiveView({ type: 'text', name: remainingText.name });
          else setActiveView({ type: 'text', name: '' });
        }
        if (activeVoiceChannel === channel.name) {
          setActiveVoiceChannel(null);
          const remainingText = channels.find(c => c.type === 'text' && c.id !== channel.id);
          if (remainingText) setActiveView({ type: 'text', name: remainingText.name });
          else setActiveView({ type: 'text', name: '' });
        }
        setConfirmAction(null);
      }
    });
  };

    const handleMuteToggle = () => {
    const newMuted = !isMuted;
    playSound(newMuted ? SOUNDS.MUTE : SOUNDS.UNMUTE);
    setIsMuted(newMuted);
    localStorage.setItem('citadel_muted', String(newMuted));
    if (isDeafened) setIsDeafened(false);
  };

  const handleDeafenToggle = () => {
    const newDeafened = !isDeafened;
    playSound(newDeafened ? SOUNDS.UNMUTE : SOUNDS.MUTE);
    if (newDeafened) {
      setMuteStateBeforeDeafen(isMuted);
      setIsMuted(true);
      setIsDeafened(true);
    } else {
      setIsMuted(muteStateBeforeDeafen);
      setIsDeafened(false);
    }
  };

  const startScreenShareTrack = async () => {
    const participant = localParticipantRef.current;
    if (!participant) return;

    try {
      await participant.setScreenShareEnabled(true, { audio: shareAudio });
    } catch (error) {
      if (!shareAudio) throw error;
      // Audio capture is Windows-only; keep the video working elsewhere.
      await participant.setScreenShareEnabled(true);
    }
  };

  const handleQuickShare = async () => {
    if (!localParticipantRef.current || connectionState !== ConnectionState.Connected) return;
    if (isScreenShareTransitioning.current) return;

    isScreenShareTransitioning.current = true;

        try {
      if (isScreenSharing) {
        // Stop sharing 
        await localParticipantRef.current.setScreenShareEnabled(false);
        setIsScreenSharing(false);
        setShowVoiceStage(false);
        playSound(SOUNDS.ERROR);
      } else {
        // Start sharing instantly (Screen 1)
        if (window.ipc && typeof window.ipc.invoke === 'function') {
          const sources = await window.ipc.invoke('get-sources');
          const primaryScreen = sources.find((s: any) => s.id.startsWith('screen:')) || sources[0];
          
          if (primaryScreen) {
            await window.ipc.invoke('select-source', primaryScreen.id);
            await startScreenShareTrack();
            setIsScreenSharing(true);
            setShowVoiceStage(true);
            playSound(SOUNDS.SUCCESS);
          }
        }
      }
    } catch (err) {
      console.error("Quick share failed:", err);
    } finally {
     
      setTimeout(() => {
        isScreenShareTransitioning.current = false;
      }, 1500);
    }
  };






  const handleScreenShareToggle = async () => {
    if (!localParticipantRef.current || connectionState !== ConnectionState.Connected) return;
    if (isScreenSharing) {
      setConfirmAction({
        title: "Stop Screen Share",
        desc: "Are you sure you want to stop sharing your screen?",
        confirmText: "Stop Sharing",
        isDanger: true,
        onConfirm: async () => {
          if (localParticipantRef.current) {
            await localParticipantRef.current.setScreenShareEnabled(false);
            setIsScreenSharing(false);
            playSound(SOUNDS.ERROR);
          }
          setConfirmAction(null);
        }
      });
    } else {
      if (window.ipc && typeof window.ipc.invoke === 'function') {
        try {
          const sources = await window.ipc.invoke('get-sources');
          setScreenSources(sources);
          setIsSourcePickerOpen(true); 
        } catch (err) {
          console.error("Failed to get sources", err);
        }
      } else {
        try {
          await startScreenShareTrack();
          setIsScreenSharing(true);
          setShowVoiceStage(true);
        } catch (err) {
          console.error("Browser screen share failed:", err);
        }
      }
    }
  };

  const handleWatchShare = (identity: string) => {
    setActiveScreenShareId(identity);
    setShowVoiceStage(true);
  };

  const startScreenShare = async (sourceId: string) => {
    if (!localParticipantRef.current) return;
    try {
      setIsSourcePickerOpen(false);
      await window.ipc.invoke('select-source', sourceId);
      await startScreenShareTrack();
      setIsScreenSharing(true);
      setShowVoiceStage(true);
      playSound(SOUNDS.SUCCESS)
    } catch (error) {
      console.error("Screen share failed:", error);
    }
  };

  const getFriendlyRoomName = (roomName: string | null) => {
    if (!roomName) return "";
    if (roomName.startsWith('dm:')) {
      const ids = roomName.split(':');
      const targetId = ids.find(id => id !== 'dm' && id !== user.id);
      const targetUser = allUsers.find(u => u.id === targetId);
      return targetUser ? (targetUser.display_name || targetUser.username) : "Private Call";
    }
    return roomName;
  };

  const handleVoiceChannelClick = (channelName: string) => {
    if (activeVoiceChannel === channelName) {
      setShowVoiceStage(true);
      return;
    }
    // Prevent switching while the current connection is still establishing
    if (activeVoiceChannel && connectionState !== ConnectionState.Connected) {
      return;
    }
    if (activeVoiceChannel) {
      setConfirmAction({
        title: "Switch Voice Channel",
        desc: `Are you sure you want to disconnect from "${getFriendlyRoomName(activeVoiceChannel)}" and join "${channelName}"?`,
        confirmText: "Switch",
        isDanger: false,
        onConfirm: () => {
          setActiveVoiceChannel(channelName);
          setShowVoiceStage(true);
          setConfirmAction(null);
        }
      });
    } else {
      setActiveVoiceChannel(channelName);
    }
  };

  const handleJoinDMVoice = (roomName: string) => {
    if (activeVoiceChannel === roomName) {
      setActiveVoiceChannel(null);
      setShowVoiceStage(false);
    } else if (activeVoiceChannel) {
      // Prevent switching while the current connection is still establishing
      if (connectionState !== ConnectionState.Connected) return;

      setConfirmAction({
        title: "Switch to Private Call",
        desc: `Are you sure you want to disconnect from "${getFriendlyRoomName(activeVoiceChannel)}" and start a call with "${getFriendlyRoomName(roomName)}"?`,
        confirmText: "Switch",
        isDanger: false,
        onConfirm: () => {
          setActiveVoiceChannel(roomName);
          setShowVoiceStage(false);
          setConfirmAction(null);
        }
      });
    } else {
      setActiveVoiceChannel(roomName);
      setShowVoiceStage(false);
    }
  };

  const handleStartDM = (targetUser: any) => {
    const ids = [user.id, targetUser.id].sort();
    const roomId = `dm:${ids[0]}:${ids[1]}`;
    setActiveView({ type: 'dm', name: roomId });
    setShowVoiceStage(false);
  };

    const openUserContextMenu = (u: any, e: React.MouseEvent) => {
   
    if (u.id === user.id || u.user_id === user.id) return;
    
    e.preventDefault();
    setUserContextMenu({ user: u, x: e.clientX, y: e.clientY });
    setProfilePopout(null); 
  };

  const openProfile = (u: any, e: React.MouseEvent, zone: 'chat' | 'sidebar') => {
    if (profilePopout && profilePopout.user.id === u.id && profilePopout.zone === zone) {
      setProfilePopout(null);
      return;
    }

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const width = 300;
    const height = 240;
    const placeLeft = rect.right + width + 16 > window.innerWidth;
    const left = placeLeft ? rect.left - width - 16 : rect.right + 16;
    const top = Math.min(rect.top, window.innerHeight - height - 16);
    setProfilePopout({ user: u, left, top, direction: placeLeft ? 'left' : 'right', zone });
  };

  const isActive = (type: string, name: string) => activeView.type === type && activeView.name === name;

  const handleLogout = () => {
    setConfirmAction({
      title: "Log Out",
      desc: "Are you sure you want to log out of citadel?",
      confirmText: "Log Out",
      isDanger: true,
      onConfirm: async () => {
        localStorage.removeItem('citadel_active_voice');
        await supabase.auth.signOut();
        router.push("/login");
      }
    });
  };

    return (
    <>
      {/* GLOBAL OFFLINE / RECONNECTING SCREEN. Shown for both degraded states
          so a reconnect attempt is visible rather than flashing the splash. */}
      {!isOnline && (
        <div className="fixed inset-0 z-[10000] flex h-screen w-full bg-app items-center justify-center flex-col gap-6 transition-all duration-300">
          <img
            src="/images/logo.png"
            alt="citadel"
            onError={(e) => { (e.currentTarget as HTMLImageElement).src = LOGO_FALLBACK; }}
            className={`w-32 h-32 transition-all duration-500 ${isReconnecting ? 'opacity-100 splash-glow-reconnect' : 'opacity-50 grayscale'}`}
          />
          
          <h1 className="text-3xl font-brand font-bold text-main tracking-widest mb-2">
            {isReconnecting ? 'Reconnecting' : 'Connection Lost'}
          </h1>
          <p className="text-muted text-base">
            {isReconnecting ? 'Restoring connection to citadel...' : 'citadel requires an internet connection to function.'}
          </p>
          
          <div className="flex flex-col items-center gap-6 mt-8">
            <div className={`flex items-center gap-3 ${isReconnecting ? 'text-accent' : 'text-red-400'}`}>
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="text-sm font-medium tracking-widest uppercase">
                {isReconnecting ? 'Verifying connection...' : 'Waiting for network...'}
              </span>
            </div>

            {/* Probes immediately. On success the provider bumps `epoch`,
                which the effect above turns into a clean reboot. */}
            <button
              onClick={() => { void retry(); }}
              className="bg-sidebar border border-subtle hover:bg-hover text-main px-6 py-2.5 rounded-lg transition-colors duration-75 font-medium animate-in fade-in duration-300"
            >
              Retry Connection
            </button>
          </div>
        </div>
      )}

      {/* THE SPLASH SCREEN */}
      {showSplash && (
        <div 
          className={`fixed inset-0 z-[9999] flex h-screen w-full bg-app items-center justify-center flex-col gap-6 transition-all duration-700 ease-in-out ${
            isAppReady ? 'opacity-0 scale-105 pointer-events-none' : 'opacity-100 scale-100'
          }`}
        >
          <img
            src="/images/logo.png"
            alt="citadel Logo"
            onError={(e) => { (e.currentTarget as HTMLImageElement).src = LOGO_FALLBACK; }}
            className="w-56 h-56 mb-6 animate-pulse splash-glow-logo"
          />
          <div className="text-6xl font-brand font-bold text-main tracking-[0.3em] animate-pulse splash-glow-word mb-12">
            citadel
          </div>
          
          {bootError ? (
            <div className="flex flex-col items-center gap-4">
              <div className="text-red-400 font-medium">Taking longer than expected to connect.</div>
              {/* Probes, then a successful probe bumps `epoch` and the epoch
                  effect reboots the sequence. No page reload. */}
              <button 
                onClick={() => { void retry(); }}
                className="bg-sidebar border border-subtle hover:bg-hover text-main px-6 py-2 rounded-lg transition-colors duration-75"
              >
                Retry Connection
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3 text-muted">
              <Loader2 className="w-6 h-6 animate-spin text-accent" />
              <span className="text-base font-medium tracking-widest uppercase">Establishing Connection</span>
            </div>
          )}
        </div>
      )}
    
    {/* The main UI only mounts once bootstrap succeeded. While loading it
        renders underneath the opaque splash so it is fully painted before the
        fade; on bootError it is never mounted at all, which is what prevents
        the white-screen crash from missing data. When offline it is unmounted
        entirely, which disconnects LiveKit and every Supabase subscription.
        `bootLoaded` already forces a full remount, so no key is needed here;
        keying on `epoch` would mount a second VoiceRoom before this one was
        torn down. */}
    {bootLoaded && !bootError && isOnline && (
    <div className={!isAppReady ? 'invisible' : undefined}>
    <VoiceRoom
      roomName={activeVoiceChannel || ''}
      isMuted={isMuted}
      isDeafened={isDeafened}
      selectedInputId={selectedInputId}
      selectedOutputId={selectedOutputId}
      onEffectiveRoomChange={setLiveVoiceRoom}
      onLocalParticipantChange={(p) => { localParticipantRef.current = p; }}
      playSound={playSound}
      userVolumes={userVolumes}
      screenVolumes={screenVolumes}
      activeScreenShareId={activeScreenShareId}
      globalUsers={globalUsers}
    >
      <main className="flex h-screen w-full bg-app text-main font-sans overflow-hidden relative p-4 gap-4">
        
        {/* LEFT SIDEBAR */}
        <aside className="w-[340px] bg-sidebar rounded-2xl flex flex-col flex-shrink-0 overflow-hidden">
          <div className="h-20 flex items-center px-6 border-b border-subtle flex-shrink-0">
            <img
              src="/images/logo.png"
              alt="citadel"
              onError={(e) => { (e.currentTarget as HTMLImageElement).src = LOGO_FALLBACK; }}
              className="w-14 h-14 object-contain drop-shadow-md"
            />
          </div>

          <div className={`no-scrollbar flex-1 overflow-y-auto py-8 px-4 space-y-10 ${isDmMode ? 'hidden' : 'block'}`}>
            <div>
              <div className="flex items-center justify-between px-4 mb-3 group">
                <div className="text-sm font-bold text-muted uppercase tracking-wider">Text Channels</div>
                <button onClick={() => { setNewChannelType('text'); setIsCreateOpen(true); }} className="p-1.5 rounded-lg text-muted hover:text-main opacity-0 group-hover:opacity-100 transition-opacity -mr-1.5">
                  <Plus className="w-5 h-5" />
                </button>
              </div>
              <ul className="space-y-0.5">
                {channels.filter(c => c.type === 'text').map(channel => (
                  <li key={channel.id} className="min-w-0">
                    <div
                      onClick={() => { 
                        setActiveView({ type: 'text', name: channel.name }); 
                        setShowVoiceStage(false);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setChannelMenu({ channel, x: e.clientX, y: e.clientY });
                      }}
                      className={`flex items-center px-4 py-3.5 rounded-lg cursor-pointer text-lg ${isActive('text', channel.name) && !showVoiceStage ? 'bg-hover text-main' : 'text-muted hover:bg-hover hover:text-main transition-colors duration-75'}`}
                    >
                      <Hash className="w-6 h-6 mr-4 flex-shrink-0" />
                      <span className="truncate flex-1">{channel.name}</span>
                      {unreadRooms[channel.name] && activeView.name !== channel.name && (
                        <div className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0" />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="flex items-center justify-between px-4 mb-3 group">
                <div className="text-sm font-bold text-muted uppercase tracking-wider">Voice Channels</div>
                <button onClick={() => { setNewChannelType('voice'); setIsCreateOpen(true); }} className="p-1.5 rounded-lg text-muted hover:text-main opacity-0 group-hover:opacity-100 transition-opacity -mr-1.5">
                  <Plus className="w-5 h-5" />
                </button>
              </div>
              <ul className="space-y-0.5">
              {channels.filter(c => c.type === 'voice').map(channel => {
                  const isCurrentRoom = activeVoiceChannel === channel.name;
                  const isConnecting = !!activeVoiceChannel && connectionState !== ConnectionState.Connected;
                  const isDisabled = isConnecting && !isCurrentRoom;

                  return (
                    <li key={channel.id} className="min-w-0">
                      <div
                        onClick={() => handleVoiceChannelClick(channel.name)}
                        onContextMenu={(e) => {
                          if (isCurrentRoom || isDisabled) return;
                          e.preventDefault();
                          setChannelMenu({ channel, x: e.clientX, y: e.clientY });
                        }}
                        className={`flex items-center px-4 py-3.5 rounded-full text-lg cursor-pointer transition-colors duration-75 ${
                          isCurrentRoom 
                            ? 'text-green-400 bg-green-500/10' 
                            : isDisabled
                              ? 'text-muted opacity-50'
                              : 'text-muted hover:bg-hover hover:text-main'
                        }`}
                      >
                        <Volume2 className="w-6 h-6 mr-4 flex-shrink-0" />
                        <span className="truncate flex-1">{channel.name}</span>
                        {isCurrentRoom && (
                          <div
                            className={`w-2.5 h-2.5 rounded-full mr-2 flex-shrink-0 ${
                              connectionState === ConnectionState.Connected
                                ? 'bg-green-500'
                                : 'bg-orange-500 animate-pulse'
                            }`}
                          />
                        )}
                        {isCurrentRoom && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveVoiceChannel(null);
                              setShowVoiceStage(false);
                              // Leave the text view alone: closing the voice
                              // stage reveals whatever channel was already open.
                            }}
                            className="p-1.5 rounded-lg text-red-400 hover:text-red-500 cursor-pointer ml-1 flex-shrink-0"
                          >
                            <PhoneOff className="w-5 h-5" />
                          </button>
                        )}
                      </div>
                      <VoicePresence
                        roomName={channel.name}
                        userVolumes={userVolumes}
                        globalUsers={globalUsers}
                        isDeafened={isDeafened}
                        voiceAnimation={voiceAnimation}
                        onUserContextMenu={openUserContextMenu}
                        onWatchStream={(userId) => {
                          handleWatchShare(userId);
                          if (activeVoiceChannel !== channel.name) {
                            setActiveVoiceChannel(channel.name);
                          }
                        }}
                      />
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          <div className={`no-scrollbar flex-1 overflow-y-auto py-6 px-3 space-y-6 w-full ${isDmMode ? 'block' : 'hidden'}`}>
            <div className="w-full">
              <div className="flex items-center justify-between px-4 mb-3 w-full">
                <div className="text-sm font-bold text-muted uppercase tracking-wider">Direct Messages</div>
              </div>
              <ul className="space-y-1 w-full">
                {allUsers.filter(u => u.id !== user.id).map((u) => {
                  const isActiveDM = activeView.type === 'dm' && activeView.name.includes(u.id);
                  const userStatus = globalUsers.find(g => g.user_id === u.id)?.status || 'offline';
                  return (
                    <li key={u.id} className="w-full">
                      <div 
                        onClick={() => {
                          handleStartDM(u);
                        }}
                        className={`flex items-center gap-4 w-full px-3 py-3 rounded-lg cursor-pointer ${isActiveDM ? 'bg-hover text-main' : 'text-muted hover:bg-hover hover:text-main transition-colors duration-75'}`}
                      >
                        <div className="relative flex-shrink-0">
                          <div className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center text-base font-bold text-white ${u.avatar_color || 'bg-accent'}`}>
                            {u.avatar_url ? <img src={u.avatar_url} alt="Avatar" className="w-full h-full object-cover" /> : (u.display_name || u.username || '?')[0].toUpperCase()}
                          </div>
                          <div className={`absolute bottom-0 right-0 w-4 h-4 rounded-full border-[3px] border-sidebar ${
                            userStatus === 'online' ? 'bg-green-500' : userStatus === 'away' ? 'bg-yellow-500' : 'bg-gray-500'
                          }`} />
                        </div>
                        <div className="truncate flex-1 font-medium text-lg tracking-wide text-main">{u.display_name || u.username}</div>
                        {(() => {
                          const ids = [user.id, u.id].sort();
                          const roomId = `dm:${ids[0]}:${ids[1]}`;
                          return (unreadRooms[roomId] && activeView.name !== roomId) ? <div className="w-2 h-2 rounded-full bg-red-500 flex-shrink-0" /> : null;
                        })()}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          {activeVoiceChannel && (
            <div className="px-5 py-3 bg-sidebar flex items-center gap-2 flex-shrink-0">
              <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${
                connectionState === ConnectionState.Connected
                  ? 'bg-green-500'
                  : 'bg-orange-500 animate-pulse'
              }`} />
              <span className={`font-bold text-sm tracking-wide ${
                connectionState === ConnectionState.Connected
                  ? 'text-green-500'
                  : 'text-orange-500'
              }`}>
                Voice Connected
              </span>
            </div>
          )}

          <div className="h-[72px] bg-input flex items-center px-4 justify-between rounded-2xl border border-subtle m-3 flex-shrink-0">
            <div className="flex items-center space-x-3 min-w-0 pr-2">
              <div className={`w-10 h-10 rounded-full ${currentProfile?.avatar_color || 'bg-accent'} flex items-center justify-center text-base font-bold text-white flex-shrink-0 overflow-hidden`}>
                {currentProfile?.avatar_url ? (
                  <img src={currentProfile.avatar_url} alt="Avatar" className="w-full h-full object-cover" />
                ) : (
                  username[0].toUpperCase()
                )}
              </div>
              <div className="text-[17px] font-medium truncate">
                {currentProfile?.display_name || username}
              </div>
            </div>
            <div className="flex space-x-1 text-muted flex-shrink-0">
              <button
                onClick={handleMuteToggle}
                className={`p-2 rounded-lg hover:text-main cursor-pointer ${isMuted ? 'text-red-400' : ''}`}
              >
                {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>
              <button
                onClick={handleDeafenToggle}
                className={`p-2 rounded-lg hover:text-main cursor-pointer ${isDeafened ? 'text-red-400' : ''}`}
              >
                {isDeafened ? <HeadphoneOff className="w-5 h-5" /> : <Headphones className="w-5 h-5" />}
              </button>
              {activeVoiceChannel && connectionState === ConnectionState.Connected && (
                <button
                  onClick={handleScreenShareToggle}
                  className={`p-2 rounded-lg hover:text-main cursor-pointer ${isScreenSharing ? 'text-green-400' : ''}`}
                  title="Share Screen"
                >
                  <MonitorUp className="w-5 h-5" />
                </button>
              )}
              <button onClick={() => setIsSettingsOpen(true)} className="p-2 rounded-lg hover:text-main cursor-pointer"><Settings className="w-5 h-5" /></button>
            </div>
          </div>
        </aside>

        {/* CENTER CHAT AREAS - Activity keeps them alive in background */}
        <div className="flex-1 flex flex-col min-w-0 relative">
          
          <Activity mode={!isDmMode ? 'visible' : 'hidden'}>
            <div className="flex-1 flex flex-col min-h-0 w-full">
              <ChatArea
                roomName={serverRoom}
                isDmMode={false}
                isActive={!isDmMode}
                user={user}
                channels={channels}
                setActiveView={setActiveView}
                allUsers={allUsers}
                showVoiceStage={showVoiceStage}
                setShowVoiceStage={setShowVoiceStage}
                activeVoiceChannel={activeVoiceChannel}
                setActiveVoiceChannel={setActiveVoiceChannel}
                activeScreenShareId={activeScreenShareId}
                connectionState={connectionState}
                voiceAnimation={voiceAnimation}
                globalUsers={globalUsers}
                openProfile={openProfile}
                currentProfile={currentProfile}
                lastServerRoom={lastServerRoom}
                lastDmRoom={lastDmRoom}
                isMuted={isMuted}
                isDeafened={isDeafened}
                isScreenSharing={isScreenSharing}
                onMuteToggle={handleMuteToggle}
                onDeafenToggle={handleDeafenToggle}
                onScreenShareToggle={handleScreenShareToggle}
                unreadRooms={unreadRooms}
                unreadDots={unreadDots}
                setUnreadRooms={setUnreadRooms}
                onUserContextMenu={openUserContextMenu}
                userVolumes={userVolumes}
                screenVolumes={screenVolumes}
                onScreenVolumeChange={handleScreenVolumeChange}
                onWatchShare={handleWatchShare}
                onLeaveShare={() => setActiveScreenShareId(null)}
              />
            </div>
          </Activity>

          <Activity mode={isDmMode ? 'visible' : 'hidden'}>
            <div className="flex-1 flex flex-col min-h-0 w-full">
              <ChatArea
                roomName={dmRoom}
                isDmMode={true}
                isActive={isDmMode}
                forceEmptyState={activeView.type === 'dms'}
                user={user}
                channels={channels}
                setActiveView={setActiveView}
                allUsers={allUsers}
                showVoiceStage={showVoiceStage}
                setShowVoiceStage={setShowVoiceStage}
                activeVoiceChannel={activeVoiceChannel}
                setActiveVoiceChannel={setActiveVoiceChannel}
                activeScreenShareId={activeScreenShareId}
                connectionState={connectionState}
                voiceAnimation={voiceAnimation}
                globalUsers={globalUsers}
                openProfile={openProfile}
                currentProfile={currentProfile}
                lastServerRoom={lastServerRoom}
                lastDmRoom={lastDmRoom}
                isMuted={isMuted}
                isDeafened={isDeafened}
                isScreenSharing={isScreenSharing}
                onMuteToggle={handleMuteToggle}
                onDeafenToggle={handleDeafenToggle}
                onScreenShareToggle={handleScreenShareToggle}
                unreadRooms={unreadRooms}
                unreadDots={unreadDots}
                setUnreadRooms={setUnreadRooms}
                onJoinDMVoice={() => handleJoinDMVoice(dmRoom)}
                onUserContextMenu={openUserContextMenu}
                userVolumes={userVolumes}
                screenVolumes={screenVolumes}
                onScreenVolumeChange={handleScreenVolumeChange}
                onWatchShare={handleWatchShare}
                onLeaveShare={() => setActiveScreenShareId(null)}
              />
            </div>
          </Activity>

        </div>

        {/* RIGHT SIDEBAR: MEMBERS */}
        <aside className="w-72 bg-sidebar rounded-2xl flex flex-col flex-shrink-0 overflow-hidden">
          <div className="h-20 flex items-center px-6 border-b border-subtle font-bold text-sm uppercase tracking-wider text-muted flex-shrink-0">
            Members — {globalUsers.length}
          </div>
          <div className="no-scrollbar flex-1 overflow-y-auto py-4 px-2">
            <ul className="space-y-0.5">
              {globalUsers.map((u) => (
                <li
                  key={u.user_id}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    openProfile({
                      id: u.user_id,
                      username: u.username,
                      display_name: u.display_name,
                      avatar_url: u.avatar_url,
                      avatar_color: u.avatar_color,
                    }, e, 'sidebar');
                  }}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg cursor-pointer hover:bg-hover transition-colors duration-75 ${u.status === 'offline' ? 'opacity-50' : ''}`}
                >
                  <div className="relative flex-shrink-0">
                    <div className={`w-12 h-12 rounded-full overflow-hidden flex items-center justify-center text-base font-bold text-white ${u.avatar_color}`}>
                      {u.avatar_url ? (
                        <img src={u.avatar_url} alt="Avatar" className="w-full h-full object-cover" />
                      ) : (
                        (u.display_name || u.username || "?")[0].toUpperCase()
                      )}
                    </div>
                    <div className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-[3px] border-app ${
                      u.status === 'online' ? 'bg-green-500' :
                      u.status === 'away' ? 'bg-yellow-500' :
                      'bg-gray-500'
                    }`} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[17px] text-main font-medium">
                      {u.display_name || u.username}
                      {u.isLocal && <span className="text-muted ml-1 text-sm">(you)</span>}
                    </div>
                     {u.voiceChannel && !u.voiceChannel.startsWith('dm:') && (
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <Volume2 className="w-4 h-4 text-green-400 flex-shrink-0" />
                        <span className="text-sm text-green-400 truncate">{u.voiceChannel}</span>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        {/* MODALS */}
        {isCreateOpen && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center backdrop-blur-sm">
            <div className="relative bg-sidebar w-[420px] rounded-xl border border-subtle shadow-2xl p-8">
              <button onClick={() => setIsCreateOpen(false)} className="absolute top-4 right-4 text-base font-medium text-muted hover:text-main px-4 py-3 z-10">
                Close
              </button>
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold text-main">Create Channel</h2>
              </div>
              <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-3">Channel Type</label>
              <div className="flex space-x-4 mb-6">
                <button
                  onClick={() => setNewChannelType('text')}
                  className={`flex-1 py-3 rounded-lg flex items-center justify-center font-medium border ${newChannelType === 'text' ? 'bg-accent border-accent text-white' : 'bg-input border-subtle text-muted hover:bg-hover transition-colors duration-75'}`}
                >
                  <Hash className="w-5 h-5 mr-2" /> Text
                </button>
                <button
                  onClick={() => setNewChannelType('voice')}
                  className={`flex-1 py-3 rounded-lg flex items-center justify-center font-medium border ${newChannelType === 'voice' ? 'bg-accent border-accent text-white' : 'bg-input border-subtle text-muted hover:bg-hover transition-colors duration-75'}`}
                >
                  <Volume2 className="w-5 h-5 mr-2" /> Voice
                </button>
              </div>
              <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">Channel Name</label>
              <input
                type="text"
                value={newChannelName}
                onChange={(e) => setNewChannelName(e.target.value)}
                className="w-full bg-input text-main px-4 py-3 rounded-lg border border-subtle focus:outline-none focus:border-accent mb-6 text-base"
                placeholder={newChannelType === 'text' ? "new-channel" : "New Voice Room"}
                autoFocus
                disabled={isCreating}
              />
              <button
                onClick={handleCreateChannel}
                disabled={isCreating}
                className="w-full bg-accent hover:opacity-90 disabled:opacity-50 text-white font-semibold py-3 rounded-lg transition-all duration-75 flex items-center justify-center"
              >
                {isCreating ? <Loader2 className="w-5 h-5 animate-spin" /> : "Create Channel"}
              </button>
            </div>
          </div>
        )}

        {isSettingsOpen && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center backdrop-blur-sm animate-in fade-in-0 duration-100">
            <div className="bg-sidebar w-[950px] h-[650px] rounded-xl border border-subtle shadow-2xl flex overflow-hidden animate-in fade-in-0 duration-100">
              
              <div className="w-72 bg-input flex flex-col border-r border-subtle flex-shrink-0 pt-10 pb-4 px-4">
                
                <div className="relative flex items-center mb-8 px-2">
                  <Search className="w-5 h-5 text-muted absolute left-2" />
                  <input 
                    type="text" 
                    placeholder="Search..." 
                    value={settingsSearch}
                    onChange={(e) => setSettingsSearch(e.target.value)}
                    className="w-full bg-transparent text-main pl-8 py-2 border-b border-subtle focus:outline-none focus:border-accent text-base font-medium placeholder-muted"
                  />
                </div>

                <div className="no-scrollbar flex-1 overflow-y-auto space-y-1">
                  {settingsSearch.trim() === "" ? (
                    <>
                       <button onClick={() => setSettingsTab("account")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-base font-medium active:scale-[0.98] ${settingsTab === "account" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main transition-colors duration-75"}`}>
                        <User className="w-5 h-5" /> My Account
                      </button>
                       <button onClick={() => setSettingsTab("appearance")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-base font-medium active:scale-[0.98] ${settingsTab === "appearance" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main transition-colors duration-75"}`}>
                        <Palette className="w-5 h-5" /> Appearance
                      </button>
                    <button onClick={() => setSettingsTab("audio")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-base font-medium active:scale-[0.98] ${settingsTab === "audio" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main transition-colors duration-75"}`}>
                      <Mic className="w-5 h-5" /> Audio
                    </button>
                       <button onClick={() => setSettingsTab("notifications")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-base font-medium active:scale-[0.98] ${settingsTab === "notifications" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main transition-colors duration-75"}`}>
                        <Bell className="w-5 h-5" /> Notifications
                      </button>
                       <button onClick={() => setSettingsTab("setup")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-base font-medium active:scale-[0.98] ${settingsTab === "setup" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main transition-colors duration-75"}`}>
                        <Settings2 className="w-5 h-5" /> Setup
                      </button>
                       <button onClick={() => setSettingsTab("developer")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-base font-medium active:scale-[0.98] ${settingsTab === "developer" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main transition-colors duration-75"}`}>
                        <Terminal className="w-5 h-5" /> Developer
                      </button>
                       <button onClick={() => setSettingsTab("about")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-base font-medium active:scale-[0.98] ${settingsTab === "about" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main transition-colors duration-75"}`}>
                        <Info className="w-5 h-5" /> About
                      </button>
                    </>
                  ) : (
                    <>
                      {SETTINGS_INDEX.filter(s => 
                        s.name.toLowerCase().includes(settingsSearch.toLowerCase()) || 
                        s.keywords.toLowerCase().includes(settingsSearch.toLowerCase())
                      ).map((result, i) => (
                        <button 
                          key={i}
                          onClick={() => {
                            setSettingsTab(result.tab as any);
                            setSettingsSearch("");
                          }} 
                          className="w-full flex flex-col items-start px-3 py-2.5 rounded-lg hover:bg-hover transition-colors duration-75 text-main text-sm text-left"
                        >
                          <span className="font-medium">{result.name}</span>
                          <span className="text-xs text-muted capitalize">{result.tab}</span>
                        </button>
                      ))}
                      
                      {SETTINGS_INDEX.filter(s => 
                        s.name.toLowerCase().includes(settingsSearch.toLowerCase()) || 
                        s.keywords.toLowerCase().includes(settingsSearch.toLowerCase())
                      ).length === 0 && (
                        <div className="text-center text-muted text-sm py-4">No results found</div>
                      )}
                    </>
                  )}
                </div>

                <div className="pt-4 mt-auto">
                  <button onClick={handleLogout} className="flex items-center text-base font-medium text-red-400 hover:text-red-500 w-full px-3 py-3 rounded-lg">
                    <LogOut className="w-5 h-5 mr-3" /> Log Out
                  </button>
                </div>
              </div>

              <div className="flex-1 relative flex flex-col bg-sidebar">
                <button 
                  onClick={() => { setIsSettingsOpen(false); setSettingsSearch(""); }} 
                  className="absolute top-4 right-4 text-base font-medium text-muted hover:text-main px-4 py-3 z-10"
                >
                  Close
                </button>
                
                <div className="no-scrollbar flex-1 overflow-y-auto p-10 pr-12">
                  
                  {settingsTab === "account" && (
                    <>
                      <h3 className="text-2xl font-semibold text-main mb-8">My Account</h3>
                      <div className="flex gap-8 items-start mb-10">
                        <div className="flex flex-col items-center gap-3">
                          <label className="cursor-pointer relative group">
                            <div className="w-32 h-32 rounded-full bg-accent flex items-center justify-center text-4xl font-bold text-white overflow-hidden border-4 border-sidebar shadow-lg">
                              {settingsAvatarUrl ? (
                                <img src={settingsAvatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                              ) : (
                                username[0].toUpperCase()
                              )}
                            </div>
                            <div className="absolute inset-0 bg-black/50 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                              <span className="text-white text-sm font-medium text-center px-2">Change<br/>Avatar</span>
                            </div>
                            <input type="file" accept="image/*" className="hidden" onChange={handleAvatarUpload} disabled={isUploading} />
                          </label>
                          {isUploading && <span className="text-xs text-accent animate-pulse">Uploading...</span>}
                        </div>
                        <div className="flex-1 space-y-6 max-w-xl">
                          <div>
                            <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">Display Name</label>
                            <input type="text" value={settingsDisplayName} onChange={(e) => setSettingsDisplayName(e.target.value)} className="w-full bg-input text-main px-4 py-3 rounded-lg border border-subtle focus:outline-none focus:border-accent text-base" placeholder={username} />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">Username</label>
                            <input type="text" value={username} disabled className="w-full bg-sidebar text-muted px-4 py-3 rounded-lg border border-subtle opacity-70 text-base" />
                          </div>
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button onClick={handleSaveProfile} className="bg-accent hover:opacity-90 text-white font-semibold py-2.5 px-8 rounded-lg transition-all duration-75">Save Changes</button>
                      </div>
                    </>
                  )}

                  {settingsTab === "setup" && (
                    <>
                      <h3 className="text-2xl font-semibold text-main mb-8">Setup</h3>

                      <div>
                        <h4 className="text-lg font-semibold text-main mb-2">Invite a friend</h4>
                        <p className="text-sm text-muted mb-5 max-w-xl">
                          They choose &quot;Join a citadel&quot; on first launch and paste this code.
                          It contains your project address and public key — nothing else.
                        </p>

                        <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">Invite Code</label>

                        {currentProfile?.role === "owner" ? (
                          <>
                            <div className="mb-4 max-w-xl break-all rounded-lg border border-subtle bg-input p-4 font-mono text-xs leading-relaxed text-muted">
                              {inviteCode || "No backend saved on this computer."}
                            </div>
                            <button
                              onClick={async () => {
                                if (!inviteCode) return;
                                if (await copyText(inviteCode)) {
                                  setInviteCopied(true);
                                  setTimeout(() => setInviteCopied(false), 2000);
                                }
                              }}
                              disabled={!inviteCode}
                              className="bg-input border border-subtle hover:border-accent text-main font-medium py-2.5 px-6 rounded-lg transition-colors disabled:opacity-50"
                            >
                              {inviteCopied ? "Copied" : "Copy invite code"}
                            </button>
                          </>
                        ) : (
                          <p className="text-sm text-muted max-w-xl leading-relaxed">
                            Invite codes are shared by the owner of this citadel.
                          </p>
                        )}
                      </div>

                      <div className="mt-14 rounded-xl border border-red-500/30 bg-red-500/5 p-6">
                        <h4 className="text-lg font-semibold text-red-400 mb-2">Danger zone</h4>
                        <p className="text-sm text-muted mb-5 max-w-xl">
                          Disconnecting removes the saved backend from this computer and signs
                          you out. Your messages stay on the server. Keybinds are kept.
                        </p>
                        <button
                          onClick={() => {
                            setResetText("");
                            setResetAck(false);
                            setShowReset(true);
                          }}
                          className="border border-red-500/40 text-red-400 hover:bg-red-500/10 font-medium py-2.5 px-6 rounded-lg transition-colors"
                        >
                          Disconnect this device
                        </button>
                      </div>
                    </>
                  )}

                  {settingsTab === "appearance" && (
                    <>
                      <h3 className="text-2xl font-semibold text-main mb-8">Appearance</h3>
                      
                      <div className="space-y-10 max-w-xl">
                        <div>
                          <h4 className="text-lg font-medium text-main mb-4">Theme</h4>
                          {mounted && (
                            <div className="flex bg-input p-1 rounded-lg border border-subtle">
                              <button 
                                onClick={() => setTheme('dark')}
                                className={`flex-1 py-2 text-sm font-medium rounded-lg ${theme === 'dark' ? 'bg-sidebar text-main shadow-sm' : 'text-muted hover:text-main'}`}
                              >
                                Dark
                              </button>
                              <button 
                                onClick={() => setTheme('light')}
                                className={`flex-1 py-2 text-sm font-medium rounded-lg ${theme === 'light' ? 'bg-sidebar text-main shadow-sm' : 'text-muted hover:text-main'}`}
                              >
                                Light
                              </button>
                              <button 
                                onClick={() => setTheme('system')}
                                className={`flex-1 py-2 text-sm font-medium rounded-lg ${theme === 'system' ? 'bg-sidebar text-main shadow-sm' : 'text-muted hover:text-main'}`}
                              >
                                System
                              </button>
                            </div>
                          )}
                        </div>

                

                        <div>
                          <h4 className="text-lg font-medium text-main mb-4">Avatar Color</h4>
                          <div className="flex gap-3">
                            {['bg-accent', 'bg-red-500', 'bg-emerald-500', 'bg-amber-500', 'bg-violet-500', 'bg-rose-500'].map(color => (
                              <button
                                key={color}
                                onClick={() => handleUpdateAvatarColor(color)}
                                className={`w-10 h-10 rounded-full ${color} transition-all duration-100 ${settingsAvatarColor === color ? 'ring-2 ring-white ring-offset-2 ring-offset-sidebar scale-110' : 'hover:scale-105 opacity-80 hover:opacity-100'}`}
                              />
                            ))}
                          </div>
                        </div>

                        <div>
                          <h4 className="text-lg font-medium text-main mb-4">Speaking indicator animation</h4>
                          <div className="flex flex-wrap gap-4">
                            
                            <button
                              onClick={() => setVoiceAnimation("ring")}
                              className={`flex flex-col items-center gap-3 p-4 rounded-xl border-2 transition-all duration-75 ${
                                voiceAnimation === "ring" ? "border-accent bg-accent/10" : "border-subtle bg-input hover:border-muted"
                              }`}
                            >
                              <div className={`w-12 h-12 rounded-full bg-accent flex items-center justify-center text-white font-bold text-lg transition-all duration-75 ${voiceAnimation === "ring" ? 'ring-[3px] ring-green-500 ring-offset-2 ring-offset-input scale-105' : ''}`}>
                                U
                              </div>
                              <span className="text-sm font-medium text-main">Ring</span>
                            </button>

                            <button
                              onClick={() => setVoiceAnimation("wave")}
                              className={`flex flex-col items-center gap-3 p-4 rounded-xl border-2 transition-all duration-75 ${
                                voiceAnimation === "wave" ? "border-accent bg-accent/10" : "border-subtle bg-input hover:border-muted"
                              }`}
                            >
                              <div className="w-12 h-12 flex items-center justify-center text-white font-bold text-lg">
                                <span className={voiceAnimation === "wave" ? "animate-wave" : ""}>U</span>
                              </div>
                              <span className="text-sm font-medium text-main">Wave</span>
                            </button>

                            <button
                              onClick={() => setVoiceAnimation("glow")}
                              className={`flex flex-col items-center gap-3 p-4 rounded-xl border-2 transition-all duration-75 ${
                                voiceAnimation === "glow" ? "border-accent bg-accent/10" : "border-subtle bg-input hover:border-muted"
                              }`}
                            >
                              <div className={`w-12 h-12 flex items-center justify-center font-bold text-lg ${voiceAnimation === "glow" ? "animate-glow" : "text-white"}`}>
                                U
                              </div>
                              <span className="text-sm font-medium text-main">Glow</span>
                            </button>

                            <button
                              onClick={() => setVoiceAnimation("grow")}
                              className={`flex flex-col items-center gap-3 p-4 rounded-xl border-2 transition-all duration-75 ${
                                voiceAnimation === "grow" ? "border-accent bg-accent/10" : "border-subtle bg-input hover:border-muted"
                              }`}
                            >
                              <div className={`w-12 h-12 flex items-center justify-center text-white font-bold text-lg transition-all duration-150 ${voiceAnimation === "grow" ? "scale-125 text-accent" : ""}`}>
                                U
                              </div>
                              <span className="text-sm font-medium text-main">Grow</span>
                            </button>

                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {settingsTab === "audio" && (
                    <>
                      <h3 className="text-2xl font-semibold text-main mb-8">Audio</h3>
                      <div className="space-y-8 max-w-xl">
                        <section>
                          <h4 className="text-lg font-medium text-main mb-4">Devices</h4>

                          <div className="space-y-6">
                            <div>
                              <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">Input Device</label>
                              <select value={selectedInputId} onChange={(e) => setSelectedInputId(e.target.value)} className="w-full bg-input text-main px-4 py-3 rounded-lg border border-subtle focus:outline-none focus:border-accent text-base">
                                <option value="">System default</option>
                                {audioInputDevices.map(d => <option key={d.deviceId} value={d.deviceId}>{d.label || "Microphone"}</option>)}
                              </select>
                            </div>

                            <div>
                              <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">Output Device</label>
                              <select value={selectedOutputId} onChange={(e) => setSelectedOutputId(e.target.value)} className="w-full bg-input text-main px-4 py-3 rounded-lg border border-subtle focus:outline-none focus:border-accent text-base">
                                <option value="">Default Speaker</option>
                                {audioOutputDevices.map(d => <option key={d.deviceId} value={d.deviceId}>{d.label || "Speakers"}</option>)}
                              </select>
                            </div>

                            <div>
                              <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">Microphone Test</label>
                              <MicTest deviceId={selectedInputId} />
                            </div>
                          </div>
                        </section>
                      

                      <div className="border-t border-subtle pt-8">
                        <h4 className="text-lg font-medium text-main mb-4">Keybinds</h4>
                        
                        <div className="bg-input border border-subtle rounded-lg flex flex-col divide-y divide-subtle overflow-hidden">
                          <div className="flex justify-between items-center px-4 py-3">
                            <span className="text-main font-medium text-[15px]">Toggle Mute</span>
                            <div className="flex items-center">
                              <KeybindRecorder 
                                currentBind={keybinds.mute} 
                                onChange={(bind) => setKeybinds((prev: any) => ({ ...prev, mute: bind }))} 
                              />
                              <button 
                                onClick={() => setKeybinds((prev: any) => ({ ...prev, mute: 'Ctrl+Shift+M' }))}
                                className="ml-2 px-3 py-2 -mr-3 text-xs font-medium text-muted hover:text-main"
                              >
                                Reset
                              </button>
                            </div>
                          </div>
                          
                          <div className="flex justify-between items-center px-4 py-3">
                            <span className="text-main font-medium text-[15px]">Toggle Deafen</span>
                            <div className="flex items-center">
                              <KeybindRecorder 
                                currentBind={keybinds.deafen} 
                                onChange={(bind) => setKeybinds((prev: any) => ({ ...prev, deafen: bind }))} 
                              />
                              <button 
                                onClick={() => setKeybinds((prev: any) => ({ ...prev, deafen: 'Ctrl+Shift+D' }))}
                                className="ml-2 px-3 py-2 -mr-3 text-xs font-medium text-muted hover:text-main"
                              >
                                Reset
                              </button>
                            </div>
                          </div>
                          <div className="flex justify-between items-center px-4 py-3">
                            <span className="text-main font-medium text-[15px]">Quick Share (Screen 1)</span>
                            <div className="flex items-center">
                              <KeybindRecorder 
                                currentBind={keybinds.screenShare} 
                                onChange={(bind) => setKeybinds((prev: any) => ({ ...prev, screenShare: bind }))} 
                              />
                              <button 
                                onClick={() => setKeybinds((prev: any) => ({ ...prev, screenShare: 'Ctrl+Shift+S' }))}
                                className="ml-2 px-3 py-2 -mr-3 text-xs font-medium text-muted hover:text-main"
                              >
                                Reset
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                  {settingsTab === "notifications" && (
                    <>
                      <h3 className="text-2xl font-semibold text-main mb-8">Notifications</h3>
                      <div className="text-muted text-base">Ping sounds and toggles will go here.</div>
                    </>
                  )}

                  {settingsTab === "developer" && (
                    <>
                      <h3 className="text-2xl font-semibold text-main mb-8">Developer Options</h3>
                      <p className="text-sm text-muted mb-8">Use these tools to reset your local session or test the app's startup sequence.</p>
                      
                      <div className="flex flex-col gap-10 max-w-xl">
                        <section>
                          <h4 className="text-lg font-medium text-main mb-4">Startup</h4>

                          <div className="flex flex-col gap-4">
                            <div className="bg-input border border-subtle rounded-lg p-4 flex items-center justify-between">
                              <div>
                                <h4 className="text-main font-medium mb-1">Hardware Acceleration</h4>
                                <p className="text-sm text-muted">Disable only if you experience white screens or severe UI lag.</p>
                              </div>
                              <button
                                onClick={() => {
                                  const newValue = !isHADisabled;
                                  setConfirmAction({
                                    title: "Restart Required",
                                    desc: `Are you sure you want to ${newValue ? 'disable' : 'enable'} Hardware Acceleration? This requires an app restart and may affect rendering performance.`,
                                    confirmText: "Restart Now",
                                    isDanger: true,
                                    onConfirm: () => {
                                      setIsHADisabled(newValue);
                                      window.ipc.invoke('set-hardware-acceleration', newValue);
                                      setTimeout(() => {
                                        window.ipc.invoke('relaunch-app');
                                      }, 100);
                                    }
                                  });
                                }}
                                className={`w-12 h-6 rounded-full transition-colors relative flex-shrink-0 ${isHADisabled ? 'bg-accent' : 'bg-sidebar border border-subtle'}`}
                              >
                                <div className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${isHADisabled ? 'translate-x-6' : 'translate-x-0'}`} />
                              </button>
                            </div>

                            <button 
                              onClick={() => {
                                window.location.reload();
                              }}
                              className="restart-btn font-semibold py-3 px-6 rounded-lg transition-all duration-75 flex items-center justify-center gap-2"
                            >
                              <RotateCw className="w-5 h-5" /> Restart App
                            </button>
                          </div>
                        </section>

                        <section>
                          <h4 className="text-lg font-medium text-main mb-4">Local data</h4>

                          <button 
                            onClick={() => {
                              setConfirmAction({
                                title: "Clear Cache & Reload",
                                desc: "Are you sure you want to clear all local data and reload the app? Your settings will be reset.",
                                confirmText: "Clear & Reload",
                                isDanger: true,
                                onConfirm: () => {
                                  clearAllRoomCaches();
                                  // Only clear citadel settings, NOT the Supabase auth token
                                  Object.keys(localStorage).forEach(key => {
                                    if (key.startsWith('citadel_')) localStorage.removeItem(key);
                                  });
                                  setTimeout(() => {
                                    window.location.reload();
                                  }, 100);
                                }
                              });
                            }}
                            className="bg-red-500/10 hover:bg-red-500/20 text-red-400 font-semibold py-3 px-6 rounded-lg transition-all duration-75 border border-red-500/20 flex items-center justify-center gap-2"
                          >
                            <Trash2 className="w-5 h-5" /> Clear Cache & Reload
                          </button>
                        </section>

                        {process.env.NODE_ENV === 'development' && (
                          <section>
                            <h4 className="text-lg font-medium text-main mb-4">Testing</h4>

                            <button
                              onClick={() => {
                                setConfirmAction({
                                  title: "Pretend this is a new install",
                                  desc: "Reloads into the setup wizard and ignores saved settings. Nothing is deleted.",
                                  confirmText: "Reload",
                                  isDanger: true,
                                  onConfirm: () => {
                                    setDevNewInstall(true);
                                    setTimeout(() => window.location.reload(), 100);
                                  }
                                });
                              }}
                              className="bg-red-500/10 hover:bg-red-500/20 text-red-400 font-semibold py-3 px-6 rounded-lg transition-all duration-75 border border-red-500/20 flex items-center justify-center gap-2"
                            >
                              <RotateCw className="w-5 h-5" /> Pretend this is a new install
                            </button>
                          </section>
                        )}
                      </div>
                    </>
                  )}

                  {settingsTab === "about" && (
                    <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto pb-16">
                      <h1 className="text-5xl font-brand font-bold tracking-widest text-main mb-6">citadel</h1>

                      <p className="text-main/80 text-[15px] leading-relaxed mb-10">
                        A private, self-hosted chat and voice application designed for small groups. Built to be fast, native, and completely under your control.
                      </p>

                      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 mb-12">
                        <span className="text-main text-[15px] font-semibold">Electron</span>
                        <span className="text-muted/50 text-[10px]">●</span>
                        <span className="text-main text-[15px] font-semibold">Next.js 16</span>
                        <span className="text-muted/50 text-[10px]">●</span>
                        <span className="text-main text-[15px] font-semibold">Supabase</span>
                        <span className="text-muted/50 text-[10px]">●</span>
                        <span className="text-main text-[15px] font-semibold">LiveKit</span>
                      </div>

                      <a 
                        href="https://github.com/zzz-nv/citadel" 
                        target="_blank" 
                        rel="noreferrer"
                        className="flex items-center justify-center gap-2 bg-sidebar border border-subtle hover:bg-hover text-main px-6 py-3 rounded-lg font-medium transition-colors duration-75 w-full max-w-xs"
                      >
                        <Github className="w-5 h-5" />
                        View Source Code
                      </a>
                    </div>
                  )}

                    

                </div>
              </div>
              
            </div>
          </div>
        )}

        {isSourcePickerOpen && (
          <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center backdrop-blur-sm">
            <div className="relative bg-sidebar w-[700px] max-h-[80vh] rounded-xl border border-subtle shadow-2xl p-6 flex flex-col">
              <button onClick={() => setIsSourcePickerOpen(false)} className="absolute top-4 right-4 text-base font-medium text-muted hover:text-main px-4 py-3 z-10">
                Close
              </button>
              <div className="flex justify-between items-center mb-4 shrink-0">
                <h2 className="text-xl font-bold text-main">Select a Screen or Window</h2>
              </div>

              <label className="mb-4 flex items-start gap-3 rounded-lg border border-subtle bg-input px-4 py-3 text-sm text-main cursor-pointer">
                <input
                  type="checkbox"
                  checked={shareAudio}
                  onChange={(event) => setShareAudio(event.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Share computer sound
                  <span className="mt-1 block text-xs leading-relaxed text-muted">
                    Others hear everything playing on this PC. Use headphones to avoid echo.
                  </span>
                </span>
              </label>
                        <div className="flex-1 overflow-y-auto grid grid-cols-3 gap-4 pr-2 [&::-webkit-scrollbar]:hidden">
              {screenSources.map(source => {
                const isScreen = source.id.startsWith('screen:');
                return (
                  <div
                    key={source.id}
                    onClick={() => startScreenShare(source.id)}
                    className="cursor-pointer group flex flex-col gap-2"
                  >
                    <div className="rounded-lg overflow-hidden border-2 border-transparent group-hover:border-accent bg-input aspect-square flex items-center justify-center p-4">
                      {source.icon ? (
                        <img src={source.icon} alt={source.name} className="w-10 h-10 object-contain drop-shadow-md" />
                      ) : isScreen ? (
                        <Monitor className="w-10 h-10 text-accent" />
                      ) : (
                        <AppWindow className="w-10 h-10 text-muted" />
                      )}
                    </div>
                    <span className="text-xs text-center text-main font-medium truncate px-1">{source.name}</span>
                  </div>
                );
              })}
            </div>
            </div>
          </div>
        )}

        {profilePopout && (
            <div
            key={profilePopout.zone}
            ref={profilePopoutRef}
            style={{ left: profilePopout.left, top: profilePopout.top }}
            className={`fixed z-50 bg-sidebar w-[300px] rounded-xl border border-subtle shadow-2xl p-5 transition-[left,top] duration-200 ease-out animate-in duration-300 ease-out ${profilePopout.direction === 'right' ? 'slide-in-from-right-2' : 'slide-in-from-left-2'}`}
          >
            <div className={`w-16 h-16 rounded-full ${profilePopout.user.avatar_color || 'bg-accent'} flex items-center justify-center text-xl font-bold text-white mb-3 relative`}>
              {(profilePopout.user.display_name || profilePopout.user.username || '?')[0].toUpperCase()}
              {profilePopout.user.avatar_url && (
                <img 
                  src={profilePopout.user.avatar_url} 
                  alt="Avatar" 
                  className="absolute inset-0 w-full h-full object-cover rounded-full"
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              )}
              <div className={`absolute bottom-0 right-0 w-4 h-4 rounded-full border-[3px] border-sidebar ${
                (globalUsers.find(g => g.user_id === profilePopout.user.id)?.status || 'offline') === 'online' 
                  ? 'bg-green-500' 
                  : (globalUsers.find(g => g.user_id === profilePopout.user.id)?.status === 'away' 
                    ? 'bg-yellow-500' 
                    : 'bg-gray-500')
              }`} />
            </div>
            <div className="text-lg font-bold text-main truncate">
              {profilePopout.user.display_name || profilePopout.user.username}
            </div>
            <div className="text-sm text-muted truncate">@{profilePopout.user.username}</div>
            {profilePopout.user.id !== user.id && (
              <button
                onClick={() => {
                  handleStartDM({ id: profilePopout.user.id });
                  setProfilePopout(null);
                }}
                className="w-full mt-4 bg-accent hover:opacity-90 text-white font-semibold py-2 rounded-lg transition-all duration-75 flex items-center justify-center gap-2 text-sm"
              >
                <MessageSquare className="w-4 h-4" /> Send Message
              </button>
            )}
          </div>
        )}

        {channelMenu && currentProfile?.role === "owner" && (
          <div
            ref={channelMenuRef}
            style={{
              left: Math.min(channelMenu.x, window.innerWidth - 200),
              top: Math.min(channelMenu.y + 4, window.innerHeight - 80),
            }}
            className="fixed z-[60] bg-sidebar border border-subtle rounded-xl shadow-2xl overflow-hidden animate-in fade-in-0 zoom-in-95 duration-100"
          >
            <button
              onClick={() => {
                const ch = channelMenu.channel;
                setChannelMenu(null);
                handleDeleteChannel(ch);
              }}
              className="w-full text-left px-3 py-2.5 text-sm text-red-400 hover:text-red-500 flex items-center gap-2 whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" /> Delete Channel
            </button>
          </div>
        )}


            {userContextMenu && (
        <div
          ref={userContextMenuRef}
          style={{
            left: Math.min(userContextMenu.x, window.innerWidth - 200),
            top: Math.min(userContextMenu.y + 4, window.innerHeight - 150),
          }}
          className="fixed z-[60] bg-sidebar border border-subtle rounded-xl shadow-2xl p-3 w-auto min-w-[180px] animate-in fade-in-0 zoom-in-95 duration-100"
        >
          <div className="flex items-center justify-between gap-6 mb-8">
            <span className="text-sm font-bold text-main truncate">
              {userContextMenu.user.display_name || userContextMenu.user.username || userContextMenu.user.name}
            </span>
            <span className="text-xs text-muted font-mono">
              {userVolumes[userContextMenu.user.id || userContextMenu.user.user_id] ?? 100}%
            </span>
          </div>

          <div className="w-full">
            <button
              onClick={() => {
                const id = userContextMenu.user.id || userContextMenu.user.user_id;
                const currentVol = userVolumes[id] ?? 100;
                setUserVolumes(prev => ({ ...prev, [id]: currentVol > 0 ? 0 : 100 }));
              }}
              className="w-full flex items-center justify-between group cursor-pointer mb-3"
            >
              <span className="text-xs font-medium text-main group-hover:text-white transition-colors">
                Mute
              </span>
              <div className={`w-4 h-4 rounded-[4px] border flex items-center justify-center transition-colors ${
                (userVolumes[userContextMenu.user.id || userContextMenu.user.user_id] ?? 100) === 0 
                  ? 'bg-accent border-accent' 
                  : 'border-muted group-hover:border-main'
              }`}>
                {(userVolumes[userContextMenu.user.id || userContextMenu.user.user_id] ?? 100) === 0 && (
                  <Check className="w-3 h-3 text-white" strokeWidth={3} />
                )}
              </div>
            </button>

            <input 
              type="range" 
              min="0" 
              max="100"
              step="5"
              value={userVolumes[userContextMenu.user.id || userContextMenu.user.user_id] ?? 100}
              onChange={(e) => {
                const val = parseInt(e.target.value);
                setUserVolumes(prev => ({ ...prev, [userContextMenu.user.id || userContextMenu.user.user_id]: val }));
              }}
              className="w-[150px] accent-accent h-1.5 bg-input rounded-lg appearance-none cursor-pointer mb-2"
            />
          </div>
          
          <button
            onClick={() => {
              setUserVolumes(prev => {
                const next = { ...prev };
                delete next[userContextMenu.user.id || userContextMenu.user.user_id];
                return next;
              });
            }}
            className="block text-left text-xs font-medium text-muted hover:text-main py-1 mt-2 transition-colors"
          >
            Reset
          </button>
        </div>
      )}





        {invitePopup && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center">
            <div className="bg-sidebar w-[520px] rounded-xl border border-subtle shadow-2xl p-6">
              <h2 className="text-xl font-bold text-main mb-2">
                This is how your friends can join
              </h2>
              <p className="text-sm text-muted mb-4 leading-relaxed">
                Send them this code. They choose &quot;Join a citadel&quot; on first launch and
                paste it in. You can always find it again in Settings → Invite a friend.
              </p>

              <div className="mb-5 break-all rounded-lg border border-subtle bg-input p-4 font-mono text-xs leading-relaxed text-muted">
                {inviteCode}
              </div>

              <div className="flex justify-end gap-3">
                <button
                  onClick={async () => {
                    if (!inviteCode) return;
                    if (await copyText(inviteCode)) {
                      setInviteCopied(true);
                      setTimeout(() => setInviteCopied(false), 2000);
                    }
                  }}
                  className="px-4 py-2.5 text-sm font-medium text-accent hover:opacity-80"
                >
                  {inviteCopied ? "Copied" : "Copy code"}
                </button>
                <button
                  onClick={() => {
                    try {
                      localStorage.setItem("citadel_invite_seen_v1", "1");
                    } catch {
                      // Ignore; it will simply show next launch.
                    }
                    setInvitePopup(false);
                  }}
                  className="px-5 py-3 text-sm font-bold text-main hover:text-accent"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {showReset && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center">
            <div className="bg-sidebar w-[460px] rounded-xl border border-subtle shadow-2xl p-6">
              <div className="flex items-center mb-4 text-red-400">
                <AlertTriangle className="w-6 h-6 mr-3" />
                <h2 className="text-xl font-bold text-main">Disconnect this device</h2>
              </div>

              <p className="text-muted mb-6 text-sm leading-relaxed">
                This computer will forget its backend and return to the setup screen.
                Nothing on the server is deleted.
              </p>

              <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">
                Type RESET to confirm
              </label>
              <input
                value={resetText}
                onChange={(event) => setResetText(event.target.value)}
                className="w-full bg-input text-main px-4 py-3 rounded-lg border border-subtle focus:outline-none focus:border-accent mb-5"
                placeholder="RESET"
                autoComplete="off"
                spellCheck={false}
              />

              <label className="flex items-start gap-3 mb-6 text-sm text-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={resetAck}
                  onChange={(event) => setResetAck(event.target.checked)}
                  className="mt-0.5"
                />
                I understand this device will be disconnected from its database.
              </label>

              <div className="flex justify-end gap-3">
                <button
                  onClick={() => setShowReset(false)}
                  className="px-4 py-2.5 text-sm font-medium text-muted hover:text-main"
                >
                  Cancel
                </button>
                <button
                  onClick={handleResetDevice}
                  disabled={resetText !== "RESET" || !resetAck}
                  className="px-4 py-2.5 text-sm font-bold text-red-400 hover:text-red-300 disabled:opacity-40"
                >
                  Disconnect
                </button>
              </div>
            </div>
          </div>
        )}

        {confirmAction && (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center animate-in fade-in-0 duration-100">
            <div className="bg-sidebar w-[400px] rounded-xl border border-subtle shadow-2xl p-6">
              <div className={`flex items-center mb-4 ${confirmAction.isDanger !== false ? 'text-red-400' : 'text-accent'}`}>
                <AlertTriangle className="w-6 h-6 mr-3" />
                <h2 className="text-xl font-bold text-main">{confirmAction.title}</h2>
              </div>
              <p className="text-muted mb-8 text-base">{confirmAction.desc}</p>
              <div className="flex justify-end space-x-4">
                <button 
                  onClick={() => setConfirmAction(null)} 
                  className="px-4 py-3 text-base font-medium text-muted hover:text-main"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmAction.onConfirm}
                  className={`px-4 py-3 text-base font-bold ${confirmAction.isDanger !== false ? 'text-red-500 hover:text-red-400' : 'text-accent hover:opacity-80'}`}
                >
                  {confirmAction.confirmText || "Delete"}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </VoiceRoom>
    </div>
    )}
    </>
  );
}