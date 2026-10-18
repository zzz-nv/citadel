"use client";

import { useState, useRef, useEffect } from "react";
import { Hash, Volume2, Settings, Mic, MicOff, Headphones, HeadphoneOff, MessageSquare, PhoneOff, Send, ChevronLeft, Trash2, X, AlertTriangle } from 'lucide-react';

const TEXT_CHANNELS = ['general', 'clips'];
const VOICE_CHANNELS = ['Lounge'];

const INITIAL_MESSAGES: Record<string, any[]> = {
  general: [
    { id: '1', sender: 'Friend 1', color: 'bg-green-500', text: 'This is the Citadel chat. No Discord Nitro required.', time: '10:42 AM' },
    { id: '2', sender: 'Shahin', color: 'bg-accent', text: 'And we have 1080p screen share. Let\'s test LiveKit soon.', time: '10:43 AM' }
  ],
  clips: [],
  'Friend 1': [{ id: '3', sender: 'Friend 1', color: 'bg-green-500', text: 'Yo, are we playing tonight?', time: 'Yesterday' }],
  'Friend 2': []
};

export default function Home() {
  const [activeView, setActiveView] = useState({ type: 'text', name: 'general' });
  const [isVoiceConnected, setIsVoiceConnected] = useState(false);
  
  // Audio State
  const [isMuted, setIsMuted] = useState(false);
  const [isDeafened, setIsDeafened] = useState(false);

  // Modal States
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ title: string, desc: string, onConfirm: () => void } | null>(null);

  // Chat State
  const [dmList, setDmList] = useState(['Friend 1', 'Friend 2']); // Made state so we can delete
  const [messages, setMessages] = useState<Record<string, any[]>>(INITIAL_MESSAGES);
  const [inputText, setInputText] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, activeView.name]);

  const handleSendMessage = () => {
    if (!inputText.trim()) return;
    const newMessage = {
      id: Date.now().toString(),
      sender: 'Shahin',
      color: 'bg-accent',
      text: inputText,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    setMessages(prev => ({ ...prev, [activeView.name]: [...(prev[activeView.name] || []), newMessage] }));
    setInputText("");
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') handleSendMessage();
  };

  const isActive = (type: string, name: string) => activeView.type === type && activeView.name === name;

  // --- ACTIONS ---
  
  

  const handleDeleteFriend = (friendName: string) => {
    setConfirmAction({
      title: `Remove ${friendName}`,
      desc: `Are you sure you want to remove ${friendName} from your direct messages?`,
      onConfirm: () => {
        setDmList(prev => prev.filter(f => f !== friendName));
        if (activeView.name === friendName) {
          setActiveView({ type: 'dms', name: 'Direct Messages' });
        }
        setConfirmAction(null);
      }
    });
  };

  return (
    <main className="flex h-screen w-full bg-app text-main font-sans overflow-hidden relative">
      
      {/* 1. LEFT SIDEBAR */}
      <aside className="w-80 bg-sidebar flex flex-col border-r border-subtle flex-shrink-0">
        <div className="h-20 flex items-center px-8 border-b border-subtle font-bold text-2xl tracking-wide text-main">
          Citadel
        </div>

        <div className="px-4 pt-6 pb-4 border-b border-subtle">
          <div 
            onClick={() => setActiveView({ type: 'dms', name: 'Direct Messages' })}
            className={`flex items-center px-4 py-3 rounded-md cursor-pointer text-lg transition-colors ${
              activeView.type === 'dms' ? 'bg-hover text-main' : 'text-muted hover:bg-hover hover:text-main'
            }`}
          >
            <MessageSquare className="w-6 h-6 mr-3 text-muted" /> Direct Messages
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-6 px-4 space-y-8">
          {/* Text Channels */}
          <div>
            <div className="px-4 text-sm font-semibold text-muted uppercase tracking-wider mb-3">Text Channels</div>
            <ul className="space-y-2">
              {TEXT_CHANNELS.map(channel => (
                <li 
                  key={channel}
                  onClick={() => setActiveView({ type: 'text', name: channel })}
                  className={`flex items-center px-4 py-3 rounded-md cursor-pointer text-lg transition-colors ${
                    isActive('text', channel) ? 'bg-hover text-main' : 'text-muted hover:bg-hover hover:text-main'
                  }`}
                >
                  <Hash className="w-6 h-6 mr-3 text-muted" /> {channel}
                </li>
              ))}
            </ul>
          </div>

          {/* Voice Channels */}
          <div>
            <div className="px-4 text-sm font-semibold text-muted uppercase tracking-wider mb-3">Voice Channels</div>
            <ul className="space-y-2">
              {VOICE_CHANNELS.map(channel => (
                <li key={channel}>
                                    <div 
                    onClick={() => {
                      if (!isVoiceConnected) setIsVoiceConnected(true);
                    }}
                    className={`flex items-center px-4 py-3 rounded-md text-lg transition-colors ${
                      isVoiceConnected 
                        ? 'text-green-400 cursor-default' 
                        : 'text-muted hover:bg-hover hover:text-main cursor-pointer'
                    }`}
                  >
                    <Volume2 className="w-6 h-6 mr-3" /> {channel}
                    {isVoiceConnected && (
                      <button 
                        onClick={(e) => {
                          e.stopPropagation(); 
                          setIsVoiceConnected(false);
                        }}
                        className="ml-auto text-red-400 hover:text-red-300 transition-colors cursor-pointer"
                      >
                        <PhoneOff className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                  
                  {isVoiceConnected && (
                    <ul className="ml-10 mt-2 space-y-3">
                      <li className="flex items-center text-base text-main">
                        <div className="w-8 h-8 rounded-full bg-accent mr-3 flex items-center justify-center text-xs font-bold text-white">S</div>
                        Shahin
                        {isMuted && <MicOff className="w-4 h-4 ml-auto text-red-400" />}
                      </li>
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* User Profile & Audio Controls */}
        <div className="h-24 bg-app flex items-center px-6 justify-between border-t border-subtle">
          <div className="flex items-center space-x-4">
            <div className="w-12 h-12 rounded-full bg-accent flex items-center justify-center text-lg font-bold text-white">S</div>
            <div className="text-lg font-medium">Shahin</div>
          </div>
          <div className="flex space-x-4 text-muted">
            {/* Mute Toggle */}
            <button onClick={() => setIsMuted(!isMuted)} className={`hover:text-main cursor-pointer transition-colors ${isMuted ? 'text-red-400' : ''}`}>
              {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            {/* Deafen Toggle */}
            <button onClick={() => {
              setIsDeafened(!isDeafened);
              if (!isDeafened) setIsMuted(true); // Auto-mute when deafening
            }} className={`hover:text-main cursor-pointer transition-colors ${isDeafened ? 'text-red-400' : ''}`}>
              {isDeafened ? <HeadphoneOff className="w-5 h-5" /> : <Headphones className="w-5 h-5" />}
            </button>
            {/* Settings */}
            <button onClick={() => setIsSettingsOpen(true)} className="hover:text-main cursor-pointer transition-colors">
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </aside>

      {/* 2. MAIN CHAT AREA */}
      <section className="flex-1 flex flex-col relative min-w-0">
        <header className="h-20 flex items-center px-8 border-b border-subtle bg-app shadow-sm z-10 flex-shrink-0">
          {activeView.type === 'dm' && (
            <button onClick={() => setActiveView({ type: 'dms', name: 'Direct Messages' })} className="mr-4 text-muted hover:text-main transition-colors focus:outline-none">
              <ChevronLeft className="w-8 h-8" />
            </button>
          )}
          {activeView.type === 'text' ? <Hash className="w-7 h-7 text-muted mr-4" /> : 
           activeView.type === 'dm' || activeView.type === 'dms' ? <MessageSquare className="w-7 h-7 text-muted mr-4" /> : null}
          <h1 className="font-semibold text-2xl text-main">{activeView.name}</h1>
        </header>

        {activeView.type === 'dms' ? (
          <div className="flex-1 overflow-y-auto p-10">
            <h2 className="text-3xl font-bold mb-8 text-main">Direct Messages</h2>
            <div className="space-y-4 max-w-3xl">
              {dmList.map(friend => (
                <div key={friend} className="flex items-center justify-between p-4 bg-sidebar rounded-xl border border-subtle hover:bg-hover transition-all group">
                  <div onClick={() => setActiveView({ type: 'dm', name: friend })} className="flex items-center cursor-pointer flex-1">
                    <div className="w-16 h-16 rounded-full bg-green-500 mr-6 flex items-center justify-center text-xl font-bold text-white">
                      {friend[0]}
                    </div>
                    <div className="text-xl font-semibold text-main">{friend}</div>
                  </div>
                  <button onClick={() => handleDeleteFriend(friend)} className="text-muted hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all p-2">
                    <Trash2 className="w-6 h-6" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {(messages[activeView.name] || []).length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-muted">
                <Hash className="w-16 h-16 mb-4 opacity-20" />
                <p className="text-xl">Welcome to the beginning of {activeView.type === 'dm' ? '@' : '#'}{activeView.name}</p>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-8 space-y-8">
                {(messages[activeView.name] || []).map((msg) => (
                  <div key={msg.id} className="flex items-start space-x-5">
                    <div className={`w-14 h-14 rounded-full ${msg.color} flex-shrink-0 flex items-center justify-center text-lg font-bold text-white`}>
                      {msg.sender[0]}
                    </div>
                    <div>
                      <div className="flex items-baseline space-x-3">
                        <span className="font-semibold text-lg text-main">{msg.sender}</span>
                        <span className="text-sm text-muted">{msg.time}</span>
                      </div>
                      <p className="text-main/90 mt-2 text-lg leading-relaxed">{msg.text}</p>
                    </div>
                  </div>
                ))}
                <div ref={messagesEndRef} />
              </div>
            )}

            <div className="p-8 pt-2 flex-shrink-0">
              <div className="bg-input flex items-center px-5 py-4 rounded-xl border border-subtle focus-within:border-muted/50 transition-colors">
                <input 
                  type="text" 
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={`Message ${activeView.type === 'dm' ? '@' : '#'}${activeView.name}`}
                  className="flex-1 bg-transparent border-none outline-none text-lg text-main placeholder-muted"
                />
                <button onClick={handleSendMessage} className="text-muted hover:text-accent transition-colors ml-4">
                  <Send className="w-6 h-6" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* --- MODALS --- */}

      {/* Settings Modal (Ready for future) */}
      {isSettingsOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center backdrop-blur-sm">
          <div className="bg-sidebar w-[800px] h-[600px] rounded-xl border border-subtle shadow-2xl flex overflow-hidden">
            {/* Settings Sidebar */}
            <div className="w-64 bg-app p-6 flex flex-col border-r border-subtle">
              <h2 className="text-xl font-bold text-main mb-6">Settings</h2>
              <ul className="space-y-2 text-muted">
                <li className="bg-hover text-main px-3 py-2 rounded-md cursor-pointer">My Account</li>
                <li className="hover:bg-hover hover:text-main px-3 py-2 rounded-md cursor-pointer transition-colors">Voice & Video</li>
                <li className="hover:bg-hover hover:text-main px-3 py-2 rounded-md cursor-pointer transition-colors">Appearance</li>
              </ul>
              <button onClick={() => setIsSettingsOpen(false)} className="mt-auto text-sm text-red-400 hover:text-red-300">Close Settings</button>
            </div>
            {/* Settings Content */}
            <div className="flex-1 p-10">
              <h3 className="text-2xl font-semibold text-main mb-4">My Account</h3>
              <p className="text-muted">Account settings will go here once Supabase is connected.</p>
            </div>
          </div>
        </div>
      )}

      {/* Reusable Confirm Modal */}
      {confirmAction && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center backdrop-blur-sm">
          <div className="bg-sidebar w-[400px] rounded-xl border border-subtle shadow-2xl p-6">
            <div className="flex items-center text-red-400 mb-4">
              <AlertTriangle className="w-6 h-6 mr-3" />
              <h2 className="text-xl font-bold text-main">{confirmAction.title}</h2>
            </div>
            <p className="text-muted mb-8">{confirmAction.desc}</p>
            <div className="flex justify-end space-x-4">
              <button onClick={() => setConfirmAction(null)} className="px-5 py-2 rounded-md text-main hover:bg-hover transition-colors font-medium">
                Cancel
              </button>
              <button onClick={confirmAction.onConfirm} className="px-5 py-2 rounded-md bg-red-500 hover:bg-red-600 text-white transition-colors font-medium">
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

    </main>
  );
}