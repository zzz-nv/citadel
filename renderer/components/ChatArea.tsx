"use client";

import { useState, useRef, useLayoutEffect, useEffect } from "react";
import { Hash, MessageSquare, Phone, PhoneOff, Volume2, Send, X, Loader2, Image as ImageIcon, Mic, MicOff, Headphones, HeadphoneOff, MonitorUp } from 'lucide-react';
import { ConnectionState } from "livekit-client";
import { VoiceStage } from "@/components/VoiceStage";
import { PrivateStage } from "@/components/PrivateStage";
import { useRoomMessages } from "@/hooks/useRoomMessages";
import { uploadImage } from "@/lib/storage";
import imageCompression from 'browser-image-compression';

type Channel = { id: string; name: string; type: 'text' | 'voice' };

type ChatAreaProps = {
  roomName: string;
  isDmMode: boolean;
  isActive: boolean;
  forceEmptyState?: boolean;
  user: any;
  channels: Channel[];
  setActiveView: (view: any) => void;
  allUsers: any[];
  showVoiceStage: boolean;
  setShowVoiceStage: (show: boolean) => void;
  activeVoiceChannel: string | null;
  setActiveVoiceChannel: (channel: string | null) => void;
  activeScreenShareId: string | null;
  currentProfile: any;
  lastServerRoom: string;
  lastDmRoom: string;
  connectionState: ConnectionState;
  voiceAnimation: string;
  globalUsers: any[];
  openProfile: (user: any, e: React.MouseEvent, zone: 'chat' | 'sidebar') => void;
  isMuted: boolean;
  isDeafened: boolean;
  isScreenSharing: boolean;
  unreadRooms: Record<string, string>;
  unreadDots: Record<string, boolean>;
  setUnreadRooms: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  onMuteToggle: () => void;
  onDeafenToggle: () => void;
  onScreenShareToggle: () => void;
  onUserContextMenu: (user: any, e: React.MouseEvent) => void;
  onJoinDMVoice?: () => void;
  userVolumes: Record<string, number>;
  screenVolumes: Record<string, number>;
  onScreenVolumeChange: (identity: string, value: number) => void;
  dismissedShareId: string | null;
  onDismissShare: (identity: string | null) => void;
  onWatchShare: (identity: string) => void;
};

export function ChatArea({
  roomName, isDmMode, isActive, forceEmptyState, user, channels, setActiveView, allUsers,
  showVoiceStage, setShowVoiceStage, activeVoiceChannel, setActiveVoiceChannel, activeScreenShareId,
  currentProfile, lastServerRoom, lastDmRoom, connectionState, voiceAnimation, globalUsers, openProfile,
  isMuted, isDeafened, isScreenSharing, unreadRooms, unreadDots, setUnreadRooms, onMuteToggle, onDeafenToggle, onScreenShareToggle, onUserContextMenu, onJoinDMVoice, userVolumes, screenVolumes, onScreenVolumeChange, dismissedShareId, onDismissShare, onWatchShare
}: ChatAreaProps) {
  const { messages, loading, sendMessage, loadOlderMessages, hasMore, isLoadingOlder } = useRoomMessages(roomName, user, allUsers);
  const [inputText, setInputText] = useState("");
  const [pendingImageUrl, setPendingImageUrl] = useState<string | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isAtBottomRef = useRef(true);
  const prevRoomRef = useRef(roomName);
  const unreadLineRef = useRef<HTMLDivElement>(null);
  // Remember which room+unread timestamp we already jumped to, so the line
  // persists on screen instead of being re-centered on every new message.
  const unreadJumpKeyRef = useRef<string | null>(null);

  const dmTargetId = isDmMode && roomName ? roomName.split(':').find(id => id !== 'dm' && id !== user.id) : null;
  
  const hasUnreadServer = Object.keys(unreadDots).some(key => !key.startsWith('dm:') && key !== roomName);
  const hasUnreadDm = Object.keys(unreadDots).some(key => key.startsWith('dm:') && key !== roomName);
  const dmTarget = dmTargetId ? allUsers.find(u => u.id === dmTargetId) : null;
  const dmStatus = dmTargetId ? globalUsers.find(u => u.user_id === dmTargetId)?.status || 'offline' : 'offline';
  
    

  useLayoutEffect(() => {
    if (loading || !isActive || messages.length === 0) return;

    // 1. If we have an unread line rendered, scroll the container manually
    const unreadJumpKey = `${roomName}|${unreadRooms[roomName] ?? ''}`;
    if (unreadRooms[roomName] && unreadJumpKeyRef.current !== unreadJumpKey && unreadLineRef.current && scrollContainerRef.current) {
      const container = scrollContainerRef.current;
      const line = unreadLineRef.current;
      
      const scrollTarget = line.offsetTop - (container.clientHeight / 2) + (line.clientHeight / 2);
      container.scrollTop = Math.max(0, scrollTarget);
      
      unreadJumpKeyRef.current = unreadJumpKey;
      isAtBottomRef.current = false;
      prevRoomRef.current = roomName;
      return;
    }

    // 2. Standard behavior (no unread messages)
    if (prevRoomRef.current !== roomName) {
      messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
      prevRoomRef.current = roomName;
      isAtBottomRef.current = true;
    } else if (isAtBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
    }
  }, [messages, roomName, loading, isActive, unreadRooms]);

  const hasMessages = messages.length > 0;

  // Keep the view pinned to the bottom whenever the chat box changes size —
  // stage mount, window resize, images finishing load. Only when the user was
  // already at the bottom, so reading back is never interrupted.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const pin = () => {
      if (isAtBottomRef.current) el.scrollTop = el.scrollHeight;
    };

    const observer = new ResizeObserver(pin);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);

    return () => observer.disconnect();
  }, [roomName, loading, hasMessages, isActive]);

  const handleSendMessage = async () => {
    if (!inputText.trim() && !pendingImageUrl) return;
    const textToSend = inputText;
    const imageToSend = pendingImageUrl;
    
    setInputText("");
    setPendingImageUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    
    // Clear the unread line for this room
    setUnreadRooms(prev => {
      if (!prev[roomName]) return prev;
      const next = { ...prev };
      delete next[roomName];
      return next;
    });
    
    await sendMessage(textToSend, imageToSend || undefined, imageToSend ? 'image' : undefined);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    // Only reject insanely huge files (over 25MB) that might crash the browser
    if (file.size > 25 * 1024 * 1024) {
      alert("Image must be smaller than 25MB");
      return;
    }

    setIsUploadingImage(true);
    
    try {
      // Compress the image 
      const compressedFile = await imageCompression(file, {
        maxSizeMB: 0.5,
        maxWidthOrHeight: 1920,
        useWebWorker: true,
        fileType: 'image/jpeg',
      });

     
      const { publicUrl } = await uploadImage('chat-attachments', compressedFile);
      setPendingImageUrl(publicUrl);
      
    } catch (error) {
      console.error("Upload failed:", error);
      alert("Failed to upload image");
    } finally {
      setIsUploadingImage(false);
    }
  };

  return (
      <section className="flex-1 flex flex-col relative min-w-0">
        <header className="absolute top-0 left-0 right-0 h-20 flex items-center justify-between px-6 z-30 pointer-events-none">
        <div className="flex items-center min-w-0">
          
          <div className="grid grid-cols-2 bg-input border border-subtle rounded-full p-1 relative shadow-sm mr-6 flex-shrink-0 pointer-events-auto">
            <div 
              className={`absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] bg-accent shadow-sm rounded-full transition-transform duration-200 ease-out`}
              style={{ transform: isDmMode ? 'translateX(100%)' : 'translateX(0)' }}
            />
            
            <button
              onClick={() => {
                const fallback = channels.find(c => c.type === 'text')?.name || '';
                setActiveView({ type: 'text', name: lastServerRoom || fallback });
                setShowVoiceStage(false);
              }}
          className={`relative z-10 flex flex-1 items-center justify-center gap-1.5 px-4 py-2 rounded-full text-[15px] font-semibold transition-colors duration-200 ${!isDmMode ? 'text-white' : 'text-muted hover:text-main'}`}
            >
            <Hash className="w-4 h-4" />
              <span>Server</span>
              {hasUnreadServer && (
                <div className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500 shadow-sm" />
              )}
            </button>
            
            <button
              onClick={() => {
                if (lastDmRoom === 'dms') {
                  setActiveView({ type: 'dms', name: 'Direct Messages' });
                } else {
                  setActiveView({ type: 'dm', name: lastDmRoom });
                }
                setShowVoiceStage(false);
              }}
          className={`relative z-10 flex flex-1 items-center justify-center gap-1.5 px-4 py-2 rounded-full text-[15px] font-semibold transition-colors duration-200 ${isDmMode ? 'text-white' : 'text-muted hover:text-main'}`}
            >
            <MessageSquare className="w-4 h-4" />
              <span>DMs</span>
              {hasUnreadDm && (
                <div className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-red-500 shadow-sm" />
              )}
            </button>
          </div>

          {isDmMode ? (
            dmTarget && !forceEmptyState ? (
              <div className="flex items-center gap-3">
                <div className="relative flex-shrink-0">
                  <div className={`w-9 h-9 rounded-full overflow-hidden flex items-center justify-center text-sm font-bold text-white ${dmTarget.avatar_color || 'bg-accent'}`}>
                    {dmTarget.avatar_url ? <img src={dmTarget.avatar_url} alt="Avatar" className="w-full h-full object-cover" /> : (dmTarget.display_name || dmTarget.username || '?')[0].toUpperCase()}
                  </div>
                  <div className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-app ${
                    dmStatus === 'online' ? 'bg-green-500' : dmStatus === 'away' ? 'bg-yellow-500' : 'bg-gray-500'
                  }`} />
                </div>
                <div className="flex flex-col min-w-0">
                  <h1 className="font-semibold text-2xl text-main truncate [text-shadow:-1px_-1px_0_#000,1px_-1px_0_#000,-1px_1px_0_#000,1px_1px_0_#000]">
                    {dmTarget.display_name || dmTarget.username}
                  </h1>
                  {globalUsers.find(g => g.user_id === dmTarget.id)?.voiceChannel === roomName && (
                    <span className="text-xs font-bold text-green-500 flex items-center gap-1">
                      <Volume2 className="w-3 h-3" /> In Call
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <h1 className="font-semibold text-2xl text-main truncate [text-shadow:-1px_-1px_0_#000,1px_-1px_0_#000,-1px_1px_0_#000,1px_1px_0_#000]">
                {forceEmptyState ? "Direct Messages" : "Loading..."}
              </h1>
            )
          ) : (
            <h1 className="font-semibold text-2xl text-main truncate [text-shadow:-1px_-1px_0_#000,1px_-1px_0_#000,-1px_1px_0_#000,1px_1px_0_#000]">
              {showVoiceStage ? activeVoiceChannel : roomName}
            </h1>
          )}
        </div>

        {isDmMode && dmTarget && !forceEmptyState && (
          activeVoiceChannel !== roomName || 
          connectionState !== ConnectionState.Connected
        ) && (
          <button 
            onClick={onJoinDMVoice}
            className={`p-2 rounded-lg active:scale-95 transition-all pointer-events-auto ${activeVoiceChannel === roomName ? 'text-red-400  hover:text-red-500' : 'text-muted hover:text-main '}`}
            title={activeVoiceChannel === roomName ? "Disconnect Call" : "Start Voice Call"}
          >
            {activeVoiceChannel === roomName ? <PhoneOff className="w-6 h-6" /> : <Phone className="w-6 h-6" />}
          </button>
        )}
      </header>
        
        <div className="flex-1 flex flex-col relative min-h-0 overflow-hidden">
        
        {/* PRIVATE SPLIT STAGE */}
        {isDmMode && activeVoiceChannel === roomName && !showVoiceStage && connectionState === ConnectionState.Connected && (
          <PrivateStage
            user={user}
            currentProfile={currentProfile}
            dmTarget={dmTarget}
            voiceAnimation={voiceAnimation}
            isMuted={isMuted}
            isDeafened={isDeafened}
            isScreenSharing={isScreenSharing}
            activeScreenShareId={activeScreenShareId}
            onMuteToggle={onMuteToggle}
            onDeafenToggle={onDeafenToggle}
            onScreenShareToggle={onScreenShareToggle}
            setShowVoiceStage={setShowVoiceStage}
            onWatchStream={onWatchShare}
            onHangUp={() => setActiveVoiceChannel(null)}
            onUserContextMenu={onUserContextMenu}
            userVolumes={userVolumes}
          />
        )}

        {/* CHAT AREA */}
        <div className="flex-1 relative flex flex-col min-h-0 overflow-hidden">
          <div className={`absolute inset-0 flex flex-col transition-opacity duration-200 ${showVoiceStage && activeVoiceChannel ? 'opacity-0 pointer-events-none z-0' : 'opacity-100 z-10'}`}>
          {forceEmptyState ? (
            <div className="flex-1 flex flex-col items-center justify-center text-muted">
              <MessageSquare className="w-16 h-16 mb-4 opacity-20" />
              <p className="text-lg">Select a conversation to start messaging.</p>
            </div>
          ) : !roomName ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-10">
              <img
                src="/images/logo.png"
                alt="citadel"
                className="w-24 h-24 object-contain opacity-90 mb-6"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
              />
              <p className="text-3xl text-main font-medium mb-2">
                Welcome, {currentProfile?.display_name || user?.user_metadata?.username || "friend"}
              </p>
              <p className="text-lg text-muted">Pick a channel or a DM to get started.</p>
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
                  {isDmMode ? (
                    <MessageSquare className="w-16 h-16 mb-4 opacity-20" />
                  ) : (
                    <Hash className="w-16 h-16 mb-4 opacity-20" />
                  )}
                  <p className="text-xl">
                    {isDmMode 
                      ? "Welcome to the beginning of your conversation." 
                      : `Welcome to the beginning of # ${roomName}`
                    }
                  </p>
                </div>
              ) : (
                <div 
                  ref={scrollContainerRef}
                  onScroll={(e) => {
                    const target = e.currentTarget;
                    isAtBottomRef.current = target.scrollHeight - target.scrollTop - target.clientHeight < 50;
                  }}
                  className="premium-scrollbar flex-1 overflow-y-auto px-6 pb-20 pt-24 flex flex-col"
                >
                  <div className="mt-auto flex flex-col gap-8">
                  {hasMore && (
                    <div className="flex justify-center pt-2">
                      <button 
                        onClick={async () => {
                          const container = scrollContainerRef.current;
                          const prevHeight = container ? container.scrollHeight : 0;
                          
                          await loadOlderMessages();
                          
                          if (container) {
                            requestAnimationFrame(() => {
                              container.scrollTop += container.scrollHeight - prevHeight;
                            });
                          }
                        }}
                        disabled={isLoadingOlder}
                        className="text-sm font-medium text-muted hover:text-main bg-input hover:bg-hover px-4 py-2 rounded-lg transition-colors duration-75 border border-subtle disabled:opacity-50 flex items-center gap-2"
                      >
                        {isLoadingOlder && <Loader2 className="w-4 h-4 animate-spin" />}
                        {isLoadingOlder ? 'Loading...' : 'Load Older Messages'}
                      </button>
                    </div>
                  )}

                  {messages.map((msg, index) => {
                    const msgUsername = msg.profiles?.display_name || msg.profiles?.username || "User";
                    const msgColor = msg.profiles?.avatar_color || "bg-accent";
                    const msgAvatar = msg.profiles?.avatar_url;
                    const time = new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    
                    // Find the exact message that is the first one after the unread timestamp
                    const unreadTime = unreadRooms[roomName];
                    const isFirstUnread = unreadTime && new Date(msg.created_at) >= new Date(unreadTime);
                    const isActuallyFirst = isFirstUnread && (index === 0 || new Date(messages[index - 1].created_at) < new Date(unreadTime));

                    if (msg.attachment_type === 'system_call') {
                      const isStart = msg.content?.includes('started');
                      const color = isStart ? 'text-green-500' : 'text-red-400';
                      return (
                        <div key={msg.client_id || msg.id} className="flex items-center w-full py-1.5">
                          <div className="flex-1 h-px bg-input"></div>
                          <span className={`px-3 text-xs font-medium ${color}`}>
                            {msg.content}
                          </span>
                          <div className="flex-1 h-px bg-input"></div>
                        </div>
                      );
                    }

                    return (
                      <div key={msg.client_id || msg.id} className="flex flex-col min-w-0 w-full">
                        {isActuallyFirst && (
                          <div ref={unreadLineRef} className="flex items-center w-full py-4">
                            <div className="flex-1 h-px bg-red-500"></div>
                            <span className="px-4 text-xs font-bold text-red-500 uppercase tracking-wider">New Messages</span>
                            <div className="flex-1 h-px bg-red-500"></div>
                          </div>
                        )}
                        
                        <div className="flex items-start space-x-4 min-w-0">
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
                          
                          <div className="min-w-0 flex-1 -mt-1">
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
                              <span className="text-xs text-muted font-mono tabular-nums flex-shrink-0">{time}</span>
                            </div>
                            
                            {msg.content && (
                              <p className={`mt-0.5 text-[17px] leading-relaxed break-words whitespace-pre-wrap transition-colors duration-200 ${msg.isPending ? 'text-muted' : 'text-main/90'}`}>{msg.content}</p>
                            )}

                           {msg.attachment_url && msg.attachment_type === 'image' && (
                              <div className="mt-2">
                                <img 
                                  src={msg.attachment_url} 
                                  alt="Attachment" 
                                  loading="lazy"
                                  className="max-w-full md:max-w-[450px] max-h-[350px] min-h-[150px] min-w-[200px] rounded-lg border border-subtle object-contain cursor-pointer hover:opacity-90 transition-opacity bg-white/5 animate-pulse-once" 
                                  onClick={() => setLightboxImage(msg.attachment_url!)}
                                  onLoad={(e) => {
                                    // Remove the pulsing skeleton effect once loaded
                                    e.currentTarget.classList.remove('animate-pulse-once');
                                    // If the user was already at the bottom, re-scroll to bottom when the image expands
                                    if (isAtBottomRef.current) {
                                      messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
                                    }
                                  }}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                  </div>
                </div>
                
              )}
              <div className="absolute bottom-0 left-0 right-0 p-4 pt-0 flex-shrink-0 z-10">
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

                <div className="w-full bg-input flex items-center px-4 py-3 rounded-2xl border border-subtle">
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

                  <input type="text" value={inputText} onChange={(e) => setInputText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()} placeholder={isDmMode ? "Message" : `Message #${roomName}`} className="flex-1 bg-transparent border-none outline-none text-[17px] text-main placeholder-muted min-w-0 h-full"/>
                  
                  <button onClick={handleSendMessage} className="text-muted hover:text-accent ml-3 flex-shrink-0"><Send className="w-6 h-6" /></button>
                </div>
              </div>
            </>
          )}
          </div>
        </div>
        
        {isActive && (
          <div className={`absolute inset-0 z-50 flex flex-col bg-app transition-opacity duration-200 ${showVoiceStage && activeVoiceChannel ? 'opacity-100' : 'opacity-0 pointer-events-none z-0'}`}>
            {activeVoiceChannel && connectionState !== ConnectionState.Connected ? (
              <div className="flex-1 flex flex-col items-center justify-center text-muted bg-transparent">
                <Loader2 className="w-10 h-10 animate-spin mb-4 text-accent" />
                <p className="text-lg">Connecting to voice...</p>
              </div>
            ) : activeVoiceChannel ? (
              <VoiceStage channelName={activeVoiceChannel} activeScreenShareId={activeScreenShareId} voiceAnimation={voiceAnimation} globalUsers={globalUsers} isMuted={isMuted} isDeafened={isDeafened} userVolumes={userVolumes} screenVolumes={screenVolumes} onScreenVolumeChange={onScreenVolumeChange} dismissedShareId={dismissedShareId} onDismissShare={onDismissShare} />
            ) : null}
          </div>
        )}

        {/* LIGHTBOX OVERLAY */}
        {lightboxImage && (
          <div 
            className="fixed inset-0 z-[100] bg-black/90 flex items-center justify-center p-8 animate-in fade-in duration-200"
            onClick={() => setLightboxImage(null)}
          >
            <img 
              src={lightboxImage} 
              alt="Enlarged attachment" 
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-full object-contain rounded-lg shadow-2xl animate-in zoom-in-95 duration-200 cursor-default"
            />
          </div>
        )}
      </div>
    </section>
  );
}