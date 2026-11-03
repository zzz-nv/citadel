"use client";

import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import {
  Hash, Volume2, Settings, Mic, MicOff, Headphones, HeadphoneOff,
  MessageSquare, PhoneOff, Send, ChevronLeft, Trash2, AlertTriangle,
  LogOut, Plus, X, Loader2, MonitorUp, Image as ImageIcon,
  User, Palette, Bell, Info, Search, Phone
} from 'lucide-react';
import { ConnectionState } from "livekit-client";
import { LocalParticipant } from "livekit-client";
import { supabase } from "@/lib/supabase";

import { VoiceRoom } from "@/components/VoiceRoom";
import { VoicePresence } from "@/components/VoicePresence";
import { VoiceStage } from "@/components/VoiceStage";

import { useGlobalPresence } from "@/hooks/useGlobalPresence";
import { useRoomMessages, clearRoomCache } from "@/hooks/useRoomMessages";

type Channel = { id: string; name: string; type: 'text' | 'voice' };

const SETTINGS_INDEX = [
  { name: "Display Name", tab: "account", keywords: "nickname profile name" },
  { name: "Username", tab: "account", keywords: "handle id" },
  { name: "Avatar", tab: "account", keywords: "picture image profile" },
  { name: "Theme (Light/Dark)", tab: "appearance", keywords: "dark light mode system" },
  { name: "Accent Color", tab: "appearance", keywords: "color blue red purple orange theme" },
  { name: "Input Device", tab: "voice", keywords: "microphone mic audio" },
  { name: "Output Device", tab: "voice", keywords: "speaker headphones audio" },
  { name: "Notifications", tab: "notifications", keywords: "ping sounds alerts" },
];

export function ChatUI({ user }: { user: any }) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  
  const [voiceAnimation, setVoiceAnimation] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('citadel_voice_animation') || 'ring';
    }
    return 'ring';
  });

  const [accentColor, setAccentColor] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('citadel_accent') || '#4f8cff';
    }
    return '#4f8cff';
  });

  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeView, setActiveView] = useState({ type: 'text', name: '' });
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
  const [connectionState, setConnectionState] = useState<ConnectionState>(ConnectionState.Disconnected);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [activeScreenShareId, setActiveScreenShareId] = useState<string | null>(null);
  const [screenSources, setScreenSources] = useState<any[]>([]);
  const [isSourcePickerOpen, setIsSourcePickerOpen] = useState(false);

  const localParticipantRef = useRef<LocalParticipant | null>(null);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"account" | "appearance" | "voice" | "notifications" | "about">("account");
  const [settingsSearch, setSettingsSearch] = useState("");
  const [confirmAction, setConfirmAction] = useState<{ title: string, desc: string, onConfirm: () => void, confirmText?: string, isDanger?: boolean } | null>(null);
  
  const [profilePopout, setProfilePopout] = useState<{ user: any; left: number; top: number; direction: 'left' | 'right'; zone: 'chat' | 'sidebar' } | null>(null);
  const [channelMenu, setChannelMenu] = useState<{ channel: Channel; x: number; y: number } | null>(null);

  const [audioInputDevices, setAudioInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputDevices, setAudioOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedInputId, setSelectedInputId] = useState<string>(() => (typeof window !== "undefined" ? localStorage.getItem("citadel_input_device") : "") || "");
  const [selectedOutputId, setSelectedOutputId] = useState<string>(() => (typeof window !== "undefined" ? localStorage.getItem("citadel_output_device") : "") || "");

  const [settingsDisplayName, setSettingsDisplayName] = useState("");
  const [settingsAvatarUrl, setSettingsAvatarUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const { messages, loading, sendMessage } = useRoomMessages(
    (activeView.type === 'text' || activeView.type === 'dm') ? activeView.name : '',
    user
  );
  
  const [currentProfile, setCurrentProfile] = useState<any>(null);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const { users: globalUsers } = useGlobalPresence(user, activeVoiceChannel);

  const isDmMode = activeView.type === 'dms' || activeView.type === 'dm';
  
  const dmTargetId = activeView.type === 'dm' ? activeView.name.split(':').find(id => id !== 'dm' && id !== user.id) : null;
  const dmTarget = dmTargetId ? allUsers.find(u => u.id === dmTargetId) : null;
  const dmStatus = dmTargetId ? globalUsers.find(u => u.user_id === dmTargetId)?.status || 'offline' : 'offline';

  const [inputText, setInputText] = useState("");
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [pendingImageUrl, setPendingImageUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const profilePopoutRef = useRef<HTMLDivElement>(null);
  const channelMenuRef = useRef<HTMLDivElement>(null);

  const username = user?.user_metadata?.username || "User";

  useEffect(() => {
    setMounted(true);
  }, []);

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

  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accentColor);
    localStorage.setItem('citadel_accent', accentColor);
  }, [accentColor]);

  useEffect(() => {
    localStorage.setItem('citadel_voice_animation', voiceAnimation);
  }, [voiceAnimation]);

  useEffect(() => {
    const fetchChannels = async () => {
      const { data } = await supabase.from('channels').select('*').order('created_at');
      if (data && data.length > 0) {
        setChannels(data);
        const firstText = data.find((c: Channel) => c.type === 'text');
        if (firstText && !activeView.name) {
          setActiveView({ type: 'text', name: firstText.name });
        }
      }
    };
    fetchChannels();
  }, []);

  useEffect(() => {
    const fetchMyProfile = async () => {
      const { data } = await supabase.from('profiles').select('*').eq('id', user.id).single();
      if (data) setCurrentProfile(data);
    };
    const fetchAllUsers = async () => {
      const { data } = await supabase.from('profiles').select('*');
      if (data) setAllUsers(data);
    };
    if (user?.id) {
      fetchMyProfile();
      fetchAllUsers();
    }
  }, [user.id]);

  useEffect(() => {
    if (!isSettingsOpen) return;
    const load = async () => {
      try { await navigator.mediaDevices.getUserMedia({ audio: true }); } catch {}
      const devs = await navigator.mediaDevices.enumerateDevices();
      setAudioInputDevices(devs.filter(d => d.kind === "audioinput"));
      setAudioOutputDevices(devs.filter(d => d.kind === "audiooutput"));
    };
    load();
    navigator.mediaDevices.addEventListener("devicechange", load);
    return () => navigator.mediaDevices.removeEventListener("devicechange", load);
  }, [isSettingsOpen]);

  useEffect(() => { if (typeof window !== "undefined") localStorage.setItem("citadel_input_device", selectedInputId); }, [selectedInputId]);
  useEffect(() => { if (typeof window !== "undefined") localStorage.setItem("citadel_output_device", selectedOutputId); }, [selectedOutputId]);

  useEffect(() => {
    if (!isSettingsOpen) return;
    const fetchProfile = async () => {
      const { data } = await supabase.from('profiles').select('*').eq('id', user.id).single();
      if (data) {
        setSettingsDisplayName(data.display_name || "");
        setSettingsAvatarUrl(data.avatar_url || null);
      }
    };
    fetchProfile();
  }, [isSettingsOpen, user.id]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    const fileExt = file.name.split('.').pop();
    const filePath = `${user.id}-${Math.random()}.${fileExt}`;
    const { error: uploadError } = await supabase.storage.from('avatars').upload(filePath, file);
    if (!uploadError) {
      const { data: { publicUrl } } = supabase.storage.from('avatars').getPublicUrl(filePath);
      setSettingsAvatarUrl(publicUrl);
    } else {
      console.error("Upload failed:", uploadError);
    }
    setIsUploading(false);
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
      avatar_url: settingsAvatarUrl
    }));
    setIsSettingsOpen(false);
  };

  useLayoutEffect(() => {
    if (loading) return;
    messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
  }, [messages, activeView.name, loading]);

  useEffect(() => {
    setConnectionState(ConnectionState.Disconnected);
    setIsScreenSharing(false);
    setActiveScreenShareId(null);
    if (activeVoiceChannel) {
      localStorage.setItem('citadel_active_voice', activeVoiceChannel);
    } else {
      localStorage.removeItem('citadel_active_voice');
    }
  }, [activeVoiceChannel]);

  const handleCreateChannel = async () => {
    if (!newChannelName.trim() || isCreating) return;
    setIsCreating(true);
    const sanitizedName = newChannelName.toLowerCase().replace(/\s+/g, '-');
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
            const parts = m.attachment_url.split('/chat-attachments/');
            return parts.length > 1 ? parts[1] : null;
          }).filter(Boolean) as string[];

          if (filePaths.length > 0) {
            await supabase.storage.from('chat-attachments').remove(filePaths);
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

  const handleSendMessage = async () => {
    if (!inputText.trim() && !pendingImageUrl) return;
    const textToSend = inputText;
    const imageToSend = pendingImageUrl;
    
    setInputText("");
    setPendingImageUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    
    await sendMessage(textToSend, imageToSend || undefined, imageToSend ? 'image' : undefined);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    if (file.size > 10 * 1024 * 1024) {
      alert("Image must be smaller than 10MB");
      return;
    }

    setIsUploadingImage(true);
    const fileExt = file.name.split('.').pop();
    const filePath = `${user.id}-${Date.now()}.${fileExt}`;

    const { error: uploadError } = await supabase.storage.from('chat-attachments').upload(filePath, file);
    
    if (uploadError) {
      console.error("Upload failed:", uploadError);
      alert("Failed to upload image");
      setIsUploadingImage(false);
      return;
    }

    const { data: { publicUrl } } = supabase.storage.from('chat-attachments').getPublicUrl(filePath);
    setPendingImageUrl(publicUrl);
    setIsUploadingImage(false);
  };

  const handleMuteToggle = () => {
    const newMuted = !isMuted;
    setIsMuted(newMuted);
    localStorage.setItem('citadel_muted', String(newMuted)); 
    if (isDeafened) setIsDeafened(false);
    if (localParticipantRef.current) {
      localParticipantRef.current.setMicrophoneEnabled(!newMuted).catch(console.error);
    }
  };

  const handleDeafenToggle = () => {
    const newDeafened = !isDeafened;
    if (newDeafened) {
      setMuteStateBeforeDeafen(isMuted);
      setIsMuted(true);
      setIsDeafened(true);
      if (localParticipantRef.current) {
        localParticipantRef.current.setMicrophoneEnabled(false).catch(console.error);
      }
    } else {
      setIsMuted(muteStateBeforeDeafen);
      setIsDeafened(false);
      if (localParticipantRef.current) {
        localParticipantRef.current.setMicrophoneEnabled(!muteStateBeforeDeafen).catch(console.error);
      }
    }
  };

  const handleScreenShareToggle = async () => {
    if (!localParticipantRef.current) return;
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
          await localParticipantRef.current.setScreenShareEnabled(true);
          setIsScreenSharing(true);
          setShowVoiceStage(true);
        } catch (err) {
          console.error("Browser screen share failed:", err);
        }
      }
    }
  };

  const startScreenShare = async (sourceId: string) => {
    if (!localParticipantRef.current) return;
    try {
      setIsSourcePickerOpen(false);
      await window.ipc.invoke('select-source', sourceId);
      await localParticipantRef.current.setScreenShareEnabled(true);
      setIsScreenSharing(true);
      setShowVoiceStage(true);
    } catch (error) {
      console.error("Screen share failed:", error);
    }
  };

  const handleVoiceChannelClick = (channelName: string) => {
    if (activeVoiceChannel === channelName) {
      setShowVoiceStage(true);
      return;
    }
    if (activeVoiceChannel) {
      setConfirmAction({
        title: "Switch Voice Channel",
        desc: `Are you sure you want to disconnect from "${activeVoiceChannel}" and join "${channelName}"?`,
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

  const handleStartDM = (targetUser: any) => {
    const ids = [user.id, targetUser.id].sort();
    const roomId = `dm:${ids[0]}:${ids[1]}`;
    setActiveView({ type: 'dm', name: roomId });
    setShowVoiceStage(false);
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

  const handleLogout = async () => {
    localStorage.removeItem('citadel_active_voice');
    await supabase.auth.signOut();
    router.push("/login");
  };

  const mainUI = (
    <main className="flex h-screen w-full bg-app text-main font-sans overflow-hidden relative">
      
      {/* LEFT SIDEBAR */}
            <aside className={`bg-sidebar flex flex-col border-r border-subtle flex-shrink-0 transition-[width] duration-300 ${isDmMode ? 'w-72' : 'w-[340px]'}`}>
        <div className="h-20 flex items-center px-6 border-b border-subtle font-bold text-2xl tracking-wide text-main flex-shrink-0">
          Citadel
        </div>

        {isDmMode ? (
          <div className="flex-1 overflow-y-auto py-6 px-3 space-y-6 w-full">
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
                        onClick={() => handleStartDM(u)}
                        className={`flex items-center gap-4 w-full px-3 py-3 rounded-md cursor-pointer ${isActiveDM ? 'bg-hover text-main' : 'text-muted hover:bg-hover hover:text-main'}`}
                      >
                        <div className="relative flex-shrink-0">
                          
                          <div className={`w-20 h-12 rounded-full overflow-hidden flex items-center justify-center text-base font-bold text-white ${u.avatar_color || 'bg-accent'}`}>
                            {u.avatar_url ? <img src={u.avatar_url} alt="Avatar" className="w-full h-full object-cover" /> : (u.display_name || u.username || '?')[0].toUpperCase()}
                          </div>
                          <div className={`absolute bottom-0 right-0 w-4 h-4 rounded-full border-[3px] border-sidebar ${
                            userStatus === 'online' ? 'bg-green-500' : userStatus === 'away' ? 'bg-yellow-500' : 'bg-gray-500'
                          }`} />
                        </div>
                        
                        <div className="truncate flex-1 font-medium text-lg tracking-wide text-main">{u.display_name || u.username}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto py-8 px-4 space-y-10">
            <div>
              <div className="flex items-center justify-between px-4 mb-3 group">
                <div className="text-sm font-bold text-muted uppercase tracking-wider">Text Channels</div>
                <button onClick={() => { setNewChannelType('text'); setIsCreateOpen(true); }} className="p-1.5 rounded-md text-muted hover:text-main opacity-0 group-hover:opacity-100 transition-opacity -mr-1.5">
                  <Plus className="w-5 h-5" />
                </button>
              </div>
              <ul className="space-y-0.5">
                {channels.filter(c => c.type === 'text').map(channel => (
                  <li key={channel.id} className="min-w-0">
                    <div
                      onClick={() => { setActiveView({ type: 'text', name: channel.name }); setShowVoiceStage(false); }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setChannelMenu({ channel, x: e.clientX, y: e.clientY });
                      }}
                      className={`flex items-center px-4 py-3.5 rounded-md cursor-pointer text-lg ${isActive('text', channel.name) ? 'bg-hover text-main' : 'text-muted hover:bg-hover hover:text-main'}`}
                    >
                      <Hash className="w-6 h-6 mr-4 text-muted flex-shrink-0" />
                      <span className="truncate flex-1">{channel.name}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="flex items-center justify-between px-4 mb-3 group">
                <div className="text-sm font-bold text-muted uppercase tracking-wider">Voice Channels</div>
                <button onClick={() => { setNewChannelType('voice'); setIsCreateOpen(true); }} className="p-1.5 rounded-md text-muted hover:text-main opacity-0 group-hover:opacity-100 transition-opacity -mr-1.5">
                  <Plus className="w-5 h-5" />
                </button>
              </div>
              <ul className="space-y-0.5">
                {channels.filter(c => c.type === 'voice').map(channel => {
                  const isCurrentRoom = activeVoiceChannel === channel.name;
                  return (
                    <li key={channel.id} className="min-w-0">
                      <div
                        onClick={() => handleVoiceChannelClick(channel.name)}
                        onContextMenu={(e) => {
                          if (isCurrentRoom) return;
                          e.preventDefault();
                          setChannelMenu({ channel, x: e.clientX, y: e.clientY });
                        }}
                        className={`flex items-center px-4 py-3.5 rounded-md text-lg cursor-pointer ${isCurrentRoom ? 'text-green-400 bg-hover' : 'text-muted hover:bg-hover hover:text-main'}`}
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
                              const firstText = channels.find(c => c.type === 'text');
                              if (firstText) setActiveView({ type: 'text', name: firstText.name });
                              else setActiveView({ type: 'text', name: '' });
                            }}
                            className="p-1.5 rounded-md text-red-400 hover:text-red-300 cursor-pointer ml-1 flex-shrink-0"
                          >
                            <PhoneOff className="w-5 h-5" />
                          </button>
                        )}
                      </div>
                      <VoicePresence
                        roomName={channel.name}
                        currentUser={user}
                        trackPresence={isCurrentRoom}
                        isMuted={isMuted}
                        isScreenSharing={isScreenSharing}
                        isDeafened={isDeafened}
                        globalUsers={globalUsers}
                        voiceAnimation={voiceAnimation}
                        onWatchStream={(userId) => {
                          setActiveScreenShareId(userId);
                          setShowVoiceStage(true);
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
        )}

        <div className="h-24 bg-app flex items-center px-5 justify-between border-t border-subtle flex-shrink-0">
          <div className="flex items-center space-x-3 min-w-0 pr-2">
            <div className="w-12 h-12 rounded-full bg-accent flex items-center justify-center text-lg font-bold text-white flex-shrink-0 overflow-hidden">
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
              className={`p-2 rounded-md hover:text-main cursor-pointer ${isMuted ? 'text-red-400' : ''}`}
            >
              {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            <button
              onClick={handleDeafenToggle}
              className={`p-2 rounded-md hover:text-main cursor-pointer ${isDeafened ? 'text-red-400' : ''}`}
            >
              {isDeafened ? <HeadphoneOff className="w-5 h-5" /> : <Headphones className="w-5 h-5" />}
            </button>
            {activeVoiceChannel && (
              <button
                onClick={handleScreenShareToggle}
                className={`p-2 rounded-md hover:text-main cursor-pointer ${isScreenSharing ? 'text-green-400' : ''}`}
                title="Share Screen"
              >
                <MonitorUp className="w-5 h-5" />
              </button>
            )}
            <button onClick={() => setIsSettingsOpen(true)} className="p-2 rounded-md hover:text-main cursor-pointer"><Settings className="w-5 h-5" /></button>
          </div>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <section className="flex-1 flex flex-col relative min-w-0">
        <header className="h-20 flex items-center justify-between px-6 border-b border-subtle bg-app shadow-sm z-10 flex-shrink-0">
          <div className="flex items-center min-w-0">
            
            {/* THE FLOATING PILL */}
            <div className="flex items-center bg-sidebar border border-subtle rounded-full p-1 relative shadow-sm mr-6 flex-shrink-0">
              <div 
                className={`absolute top-1 bottom-1 w-[calc(50%-4px)] bg-input rounded-full transition-transform duration-200 ease-out`}
                style={{ transform: isDmMode ? 'translateX(100%)' : 'translateX(0)' }}
              />
              
              <button
                onClick={() => {
                  const firstText = channels.find(c => c.type === 'text');
                  if (firstText) setActiveView({ type: 'text', name: firstText.name });
                  else setActiveView({ type: 'text', name: '' });
                  setShowVoiceStage(false);
                }}
                className={`relative z-10 flex items-center gap-2 px-4 py-1.5 rounded-full text-sm font-semibold transition-colors duration-200 ${!isDmMode ? 'text-main' : 'text-muted hover:text-main'}`}
              >
                <Hash className="w-4 h-4" /> Server
              </button>
              
              <button
                onClick={() => {
                  setActiveView({ type: 'dms', name: 'Direct Messages' });
                  setShowVoiceStage(false);
                }}
                className={`relative z-10 flex items-center gap-2 px-4 py-1.5 rounded-full text-sm font-semibold transition-colors duration-200 ${isDmMode ? 'text-main' : 'text-muted hover:text-main'}`}
              >
                <MessageSquare className="w-4 h-4" /> DMs
              </button>
            </div>

            {activeView.type === 'dm' && dmTarget ? (
              <div className="flex items-center gap-3">
                <div className="relative flex-shrink-0">
                  <div className={`w-9 h-9 rounded-full overflow-hidden flex items-center justify-center text-sm font-bold text-white ${dmTarget.avatar_color || 'bg-accent'}`}>
                    {dmTarget.avatar_url ? <img src={dmTarget.avatar_url} alt="Avatar" className="w-full h-full object-cover" /> : (dmTarget.display_name || dmTarget.username || '?')[0].toUpperCase()}
                  </div>
                  <div className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-app ${
                    dmStatus === 'online' ? 'bg-green-500' : dmStatus === 'away' ? 'bg-yellow-500' : 'bg-gray-500'
                  }`} />
                </div>
                <h1 className="font-semibold text-2xl text-main truncate">
                  {dmTarget.display_name || dmTarget.username}
                </h1>
              </div>
            ) : (
              <h1 className="font-semibold text-2xl text-main truncate">
                {showVoiceStage ? activeVoiceChannel : activeView.name || "No Channels"}
              </h1>
            )}
          </div>

          {activeView.type === 'dm' && dmTarget && (
            <button className="p-2 rounded-md text-muted hover:text-main hover:bg-hover active:scale-95 transition-all" title="Start Voice Call">
              <Phone className="w-6 h-6" />
            </button>
          )}
        </header>

        <div className="flex-1 relative flex flex-col min-h-0 overflow-hidden">
          <div className={`absolute inset-0 flex flex-col transition-opacity duration-200 ${showVoiceStage && activeVoiceChannel ? 'opacity-0 pointer-events-none z-0' : 'opacity-100 z-10'}`}>
            {!activeView.name ? (
              <div className="flex-1 overflow-y-auto p-10 flex flex-col items-center justify-center text-muted">
                <Hash className="w-20 h-20 mb-4 opacity-20" />
                <p className="text-2xl text-main font-medium mb-2">No channels yet</p>
                <p className="text-base">Create a text channel in the sidebar to start chatting.</p>
              </div>
            ) : activeView.type === 'dms' ? (
              <div className="flex-1 flex flex-col items-center justify-center text-muted">
                <MessageSquare className="w-16 h-16 mb-4 opacity-20" />
                <p className="text-lg">Select a conversation to start messaging.</p>
              </div>
            ) : (
              <>
                {loading ? (
                  <div className="flex-1 p-6 space-y-6 animate-pulse">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="flex items-start space-x-4 min-w-0">
                        <div className="w-12 h-12 rounded-full bg-hover flex-shrink-0" />
                        <div className="flex-1 space-y-3 py-1">
                          <div className="h-4 bg-hover rounded w-1/4" />
                          <div className="h-4 bg-hover rounded w-3/4" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-muted">
                    <Hash className="w-16 h-16 mb-4 opacity-20" />
                    <p className="text-xl">Welcome to the beginning of # {activeView.name}</p>
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto p-6 space-y-4">
                    {messages.map((msg) => {
                      const msgUsername = msg.profiles?.display_name || msg.profiles?.username || "User";
                      const msgColor = msg.profiles?.avatar_color || "bg-accent";
                      const msgAvatar = msg.profiles?.avatar_url;
                      const time = new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                      return (
                        <div key={msg.id} className="flex items-start space-x-4 min-w-0">
                          <div 
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              openProfile({
                                id: msg.user_id,
                                username: msg.profiles?.username || 'User',
                                display_name: msg.profiles?.display_name || null,
                                avatar_url: msg.profiles?.avatar_url || null,
                                avatar_color: msg.profiles?.avatar_color || 'bg-accent',
                              }, e, 'chat');
                            }}
                            className={`w-12 h-12 rounded-full ${msgColor} flex-shrink-0 flex items-center justify-center text-base font-bold text-white overflow-hidden cursor-pointer hover:opacity-90 transition-opacity`}>
                            {msgAvatar ? (
                              <img src={msgAvatar} alt="Avatar" className="w-full h-full object-cover" />
                            ) : (
                              msgUsername[0].toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline space-x-2">
                              <span 
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  openProfile({
                                    id: msg.user_id,
                                    username: msg.profiles?.username || 'User',
                                    display_name: msg.profiles?.display_name || null,
                                    avatar_url: msg.profiles?.avatar_url || null,
                                    avatar_color: msg.profiles?.avatar_color || 'bg-accent',
                                  }, e, 'chat');
                                }}
                                className="font-semibold text-[17px] text-main cursor-pointer hover:underline"
                              >{msgUsername}</span>
                              <span className="text-xs text-muted flex-shrink-0">{time}</span>
                            </div>
                            
                            {msg.content && (
                              <p className="text-main/90 mt-1 text-[17px] leading-relaxed break-words whitespace-pre-wrap">{msg.content}</p>
                            )}

                            {msg.attachment_url && msg.attachment_type === 'image' && (
                              <div className="mt-2">
                                <img 
                                  src={msg.attachment_url} 
                                  alt="Attachment" 
                                  className="max-w-[450px] max-h-[350px] rounded-lg border border-subtle object-contain" 
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    <div ref={messagesEndRef} />
                  </div>
                )}
                <div className="p-6 pt-2 flex-shrink-0">
                  
                  {pendingImageUrl && (
                    <div className="mb-3 relative inline-block">
                      <img src={pendingImageUrl} alt="Preview" className="h-24 rounded-lg border border-subtle object-contain" />
                      <button 
                        onClick={() => { setPendingImageUrl(null); if (fileInputRef.current) fileInputRef.current.value = ""; }}
                        className="absolute -top-2 -right-2 bg-red-500 hover:bg-red-600 text-white rounded-full p-1.5 shadow-md"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="bg-input flex items-center px-4 py-3.5 rounded-xl border border-subtle focus-within:border-muted/50 ">
                    
                    <button 
                      onClick={() => fileInputRef.current?.click()} 
                      disabled={isUploadingImage}
                      className="text-muted hover:text-accent mr-3 flex-shrink-0 cursor-pointer disabled:opacity-50"
                      title="Upload Image"
                    >
                      {isUploadingImage ? <Loader2 className="w-6 h-6 animate-spin text-accent" /> : <ImageIcon className="w-6 h-6" />}
                    </button>
                    <input 
                      type="file" 
                      accept="image/*" 
                      className="hidden" 
                      ref={fileInputRef} 
                      onChange={handleImageUpload} 
                    />

                    <input type="text" value={inputText} onChange={(e) => setInputText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()} placeholder={activeView.type === 'dm' ? "Message" : `Message #${activeView.name}`} className="flex-1 bg-transparent border-none outline-none text-[17px] text-main placeholder-muted min-w-0"/>
                    
                    <button onClick={handleSendMessage} className="text-muted hover:text-accent ml-3 flex-shrink-0"><Send className="w-6 h-6" /></button>
                  </div>
                </div>
              </>
            )}
          </div>
          <div className={`absolute inset-0 flex flex-col transition-opacity duration-200 ${showVoiceStage && activeVoiceChannel ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'}`}>
            {activeVoiceChannel && connectionState !== ConnectionState.Connected ? (
              <div className="flex-1 flex flex-col items-center justify-center text-muted bg-app">
                <Loader2 className="w-10 h-10 animate-spin mb-4 text-accent" />
                <p className="text-lg">Connecting to voice...</p>
              </div>
            ) : activeVoiceChannel ? (
              <VoiceStage channelName={activeVoiceChannel} activeScreenShareId={activeScreenShareId} voiceAnimation={voiceAnimation} globalUsers={globalUsers} />
            ) : null}
          </div>
        </div>
      </section>

      {/* RIGHT SIDEBAR: MEMBERS */}
      <aside className="w-72 bg-app flex flex-col border-l border-subtle flex-shrink-0">
        <div className="h-20 flex items-center px-6 border-b border-subtle font-bold text-sm uppercase tracking-wider text-muted flex-shrink-0">
          Members — {globalUsers.length}
        </div>
        <div className="flex-1 overflow-y-auto py-4 px-2">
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
                className={`flex items-center gap-3 px-3 py-2.5 rounded-md cursor-pointer hover:bg-hover ${u.status === 'offline' ? 'opacity-50' : ''}`}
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
                  {u.voiceChannel && (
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

      {isCreateOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center backdrop-blur-sm">
          <div className="bg-sidebar w-[420px] rounded-xl border border-subtle shadow-2xl p-8">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-bold text-main">Create Channel</h2>
              <button onClick={() => setIsCreateOpen(false)} className="p-2 rounded-md text-muted hover:text-main"><X className="w-6 h-6" /></button>
            </div>
            <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-3">Channel Type</label>
            <div className="flex space-x-4 mb-6">
              <button
                onClick={() => setNewChannelType('text')}
                className={`flex-1 py-3 rounded-lg flex items-center justify-center font-medium border ${newChannelType === 'text' ? 'bg-accent border-accent text-white' : 'bg-input border-subtle text-muted hover:bg-hover'}`}
              >
                <Hash className="w-5 h-5 mr-2" /> Text
              </button>
              <button
                onClick={() => setNewChannelType('voice')}
                className={`flex-1 py-3 rounded-lg flex items-center justify-center font-medium border ${newChannelType === 'voice' ? 'bg-accent border-accent text-white' : 'bg-input border-subtle text-muted hover:bg-hover'}`}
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
              className="w-full bg-accent hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-lg transition-all duration-75 flex items-center justify-center"
            >
              {isCreating ? <Loader2 className="w-5 h-5 animate-spin" /> : "Create Channel"}
            </button>
          </div>
        </div>
      )}

      {isSettingsOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center backdrop-blur-sm animate-in fade-in-0 duration-100">
          <div className="bg-sidebar w-[950px] h-[650px] rounded-xl border border-subtle shadow-2xl flex overflow-hidden animate-in fade-in-0 duration-100">
            
            {/* Settings Left Sidebar */}
            <div className="w-72 bg-app flex flex-col border-r border-subtle flex-shrink-0 pt-10 pb-4 px-4">
              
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

              <div className="flex-1 overflow-y-auto space-y-1">
                {settingsSearch.trim() === "" ? (
                  <>
                     <button onClick={() => setSettingsTab("account")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-md text-base font-medium active:scale-[0.98] ${settingsTab === "account" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main"}`}>
                      <User className="w-5 h-5" /> My Account
                    </button>
                     <button onClick={() => setSettingsTab("appearance")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-md text-base font-medium active:scale-[0.98] ${settingsTab === "appearance" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main"}`}>
                      <Palette className="w-5 h-5" /> Appearance
                    </button>
                     <button onClick={() => setSettingsTab("voice")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-md text-base font-medium active:scale-[0.98] ${settingsTab === "voice" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main"}`}>
                      <Mic className="w-5 h-5" /> Voice & Video
                    </button>
                     <button onClick={() => setSettingsTab("notifications")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-md text-base font-medium active:scale-[0.98] ${settingsTab === "notifications" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main"}`}>
                      <Bell className="w-5 h-5" /> Notifications
                    </button>
                     <button onClick={() => setSettingsTab("about")} className={`w-full flex items-center gap-3 px-3 py-3 rounded-md text-base font-medium active:scale-[0.98] ${settingsTab === "about" ? "bg-hover text-main" : "text-muted hover:bg-hover hover:text-main"}`}>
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
                        className="w-full flex flex-col items-start px-3 py-2.5 rounded-md hover:bg-hover text-main text-sm text-left"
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
                <button onClick={handleLogout} className="flex items-center text-base font-medium text-red-400 hover:text-red-300 w-full px-3 py-3 rounded-md">
                  <LogOut className="w-5 h-5 mr-3" /> Log Out
                </button>
              </div>
            </div>

            {/* Settings Right Content Area */}
            <div className="flex-1 relative flex flex-col bg-sidebar">
              <button 
                onClick={() => { setIsSettingsOpen(false); setSettingsSearch(""); }} 
                className="absolute top-4 right-4 text-base font-medium text-muted hover:text-main px-4 py-3 z-10"
              >
                Close
              </button>
              
              <div className="flex-1 overflow-y-auto p-10 pr-16">
                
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
                      <div className="flex-1 space-y-6 max-w-md">
                        <div>
                          <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">Display Name</label>
                          <input type="text" value={settingsDisplayName} onChange={(e) => setSettingsDisplayName(e.target.value)} className="w-full bg-input text-main px-4 py-3 rounded-lg border border-subtle focus:outline-none focus:border-accent text-base" placeholder={username} />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">Username</label>
                          <input type="text" value={username} disabled className="w-full bg-sidebar text-muted px-4 py-3 rounded-lg border border-subtle opacity-70 cursor-not-allowed text-base" />
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button onClick={handleSaveProfile} className="bg-accent hover:opacity-90 text-white font-semibold py-2.5 px-8 rounded-lg transition-all duration-75">Save Changes</button>
                    </div>
                  </>
                )}

                {settingsTab === "appearance" && (
                  <>
                    <h3 className="text-2xl font-semibold text-main mb-8">Appearance</h3>
                    
                    <div className="space-y-10 max-w-lg">
                      <div>
                        <h4 className="text-lg font-medium text-main mb-4">Theme</h4>
                        {mounted && (
                          <div className="flex bg-input p-1 rounded-lg border border-subtle">
                            <button 
                              onClick={() => setTheme('dark')}
                              className={`flex-1 py-2 text-sm font-medium rounded-md ${theme === 'dark' ? 'bg-sidebar text-main shadow-sm' : 'text-muted hover:text-main'}`}
                            >
                              Dark
                            </button>
                            <button 
                              onClick={() => setTheme('light')}
                              className={`flex-1 py-2 text-sm font-medium rounded-md ${theme === 'light' ? 'bg-sidebar text-main shadow-sm' : 'text-muted hover:text-main'}`}
                            >
                              Light
                            </button>
                            <button 
                              onClick={() => setTheme('system')}
                              className={`flex-1 py-2 text-sm font-medium rounded-md ${theme === 'system' ? 'bg-sidebar text-main shadow-sm' : 'text-muted hover:text-main'}`}
                            >
                              System
                            </button>
                          </div>
                        )}
                      </div>

                      <div>
                        <h4 className="text-lg font-medium text-main mb-4">Accent Color</h4>
                        <div className="flex gap-4">
                          {[
                            { name: 'Blue', value: '#4f8cff' },
                            { name: 'Purple', value: '#9b5de5' },
                            { name: 'Red', value: '#ef4444' },
                            { name: 'Green', value: '#22c55e' },
                            { name: 'Orange', value: '#f97316' },
                          ].map((color) => (
                            <button
                              key={color.name}
                              onClick={() => setAccentColor(color.value)}
                              className={`w-12 h-12 rounded-full cursor-pointer flex items-center justify-center border-2 ${accentColor === color.value ? 'border-main' : 'border-transparent'}`}
                              style={{ backgroundColor: color.value }}
                              title={color.name}
                            >
                              {accentColor === color.value && (
                                <div className="w-2.5 h-2.5 rounded-full bg-white shadow-sm" />
                              )}
                            </button>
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

                {settingsTab === "voice" && (
                  <>
                    <h3 className="text-2xl font-semibold text-main mb-8">Voice & Video</h3>
                    <div className="space-y-6 max-w-md">
                      <div>
                        <label className="block text-xs font-bold text-muted uppercase tracking-wider mb-2">Input Device</label>
                        <select value={selectedInputId} onChange={(e) => setSelectedInputId(e.target.value)} className="w-full bg-input text-main px-4 py-3 rounded-lg border border-subtle focus:outline-none focus:border-accent text-base">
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
                    </div>
                  </>
                )}

                {settingsTab === "notifications" && (
                  <>
                    <h3 className="text-2xl font-semibold text-main mb-8">Notifications</h3>
                    <div className="text-muted text-base">Ping sounds and toggles will go here.</div>
                  </>
                )}

                {settingsTab === "about" && (
                  <>
                    <h3 className="text-2xl font-semibold text-main mb-8">About</h3>
                    <div className="text-muted text-base leading-relaxed">Citadel Version 1.0<br/>Built with Next.js, LiveKit, and Supabase.</div>
                  </>
                )}

              </div>
            </div>
            
          </div>
        </div>
      )}

      {isSourcePickerOpen && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center backdrop-blur-sm">
          <div className="bg-sidebar w-[850px] max-h-[80vh] rounded-xl border border-subtle shadow-2xl p-6 flex flex-col">
            <div className="flex justify-between items-center mb-6 shrink-0">
              <h2 className="text-xl font-bold text-main">Select a Screen or Window</h2>
              <button onClick={() => setIsSourcePickerOpen(false)} className="p-2 rounded-md text-muted hover:text-main"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto grid grid-cols-2 gap-4 pr-2">
              {screenSources.map(source => (
                <div
                  key={source.id}
                  onClick={() => startScreenShare(source.id)}
                  className="cursor-pointer group flex flex-col gap-2"
                >
                  <div className="rounded-lg overflow-hidden border-2 border-transparent group-hover:border-accent bg-black aspect-video flex items-center justify-center">
                    <img src={source.thumbnail} alt={source.name} className="w-full h-full object-contain" />
                  </div>
                  <span className="text-sm text-main truncate">{source.name}</span>
                </div>
              ))}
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

      {channelMenu && (
        <div
          ref={channelMenuRef}
          style={{
            left: Math.min(channelMenu.x, window.innerWidth - 200),
            top: Math.min(channelMenu.y + 4, window.innerHeight - 80),
          }}
          className="fixed z-[60] bg-sidebar border border-subtle rounded-lg shadow-2xl overflow-hidden animate-in fade-in-0 zoom-in-95 duration-100"
        >
          <button
            onClick={() => {
              const ch = channelMenu.channel;
              setChannelMenu(null);
              handleDeleteChannel(ch);
            }}
            className="w-full text-left px-3 py-2.5 text-sm text-red-400 hover:bg-hover flex items-center gap-2 whitespace-nowrap"
          >
            <Trash2 className="w-4 h-4" /> Delete Channel
          </button>
        </div>
      )}

      {confirmAction && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center backdrop-blur-sm">
          <div className="bg-sidebar w-[400px] rounded-xl border border-subtle shadow-2xl p-6">
            <div className="flex items-center text-red-400 mb-4">
              <AlertTriangle className="w-6 h-6 mr-3" />
              <h2 className="text-xl font-bold text-main">{confirmAction.title}</h2>
            </div>
            <p className="text-muted mb-8 text-base">{confirmAction.desc}</p>
            <div className="flex justify-end space-x-4">
              <button onClick={() => setConfirmAction(null)} className="px-5 py-2 rounded-md text-main hover:bg-hover text-base font-medium">Cancel</button>
              <button
                onClick={confirmAction.onConfirm}
                className={`px-5 py-2 rounded-md text-white transition-all duration-75 text-base font-medium ${confirmAction.isDanger !== false ? 'bg-red-500 hover:opacity-90' : 'bg-accent hover:opacity-90'}`}
              >
                {confirmAction.confirmText || "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );

  return (
    <VoiceRoom
      roomName={activeVoiceChannel || ''}
      isMuted={isMuted}
      isDeafened={isDeafened}
      selectedInputId={selectedInputId}
      selectedOutputId={selectedOutputId}
      onConnectionStateChange={setConnectionState}
      onLocalParticipantChange={(p) => { localParticipantRef.current = p; }}
    >
      {mainUI}
    </VoiceRoom>
  );
}