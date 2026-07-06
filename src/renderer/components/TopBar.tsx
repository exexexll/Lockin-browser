import React, { useState, useRef, useEffect, KeyboardEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RotateCw,
  X,
  Search,
  Shield,
  Lock,
  Loader2,
  Minus,
  Square,
  Maximize2,
  Minimize2,
  Star,
  Download,
  ZoomIn,
  ZoomOut,
  MoreVertical,
  User,
  Sparkles,
  Plus,
  Check,
  LogOut,
  Palette,
} from 'lucide-react';
import { SEARCH_ENGINES, getSelectedSearchEngine } from './WelcomeScreen';

interface GoogleAccount {
  email: string;
  name: string;
  picture?: string;
  isActive: boolean;
}

interface TopBarProps {
  url: string;
  title: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  hasSession: boolean;
  zoomLevel: number;
  isBookmarked?: boolean;
  accounts?: GoogleAccount[];
  activeAccount?: GoogleAccount | null;
  onNavigate: (url: string) => void;
  onBack: () => void;
  onForward: () => void;
  onRefresh: () => void;
  onStop: () => void;
  onAddBookmark: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onOpenDownloads: () => void;
  onSwitchAccount?: (email: string) => void;
  onAddAccount?: () => void;
  onSignOut?: (email: string) => void;
  onAccountMenuToggle?: (isOpen: boolean) => void;
  onMenuToggle?: (isOpen: boolean) => void;
  onStartResearch?: (query: string) => void;
  onOpenBoost?: () => void;
  isBoostActive?: boolean;
  // Cleanse feature
  onStartCleanse?: () => void;
  onToggleCleanse?: (showCleansed: boolean) => void;
  isCleanseProcessing?: boolean;
  hasCleanseDocument?: boolean;
  showCleanseView?: boolean;
  canCleanse?: boolean; // Whether cleanse is allowed on current page
}

const TopBar: React.FC<TopBarProps> = ({
  url,
  title,
  isLoading,
  canGoBack,
  canGoForward,
  hasSession,
  zoomLevel,
  isBookmarked = false,
  accounts = [],
  activeAccount,
  onNavigate,
  onBack,
  onForward,
  onRefresh,
  onStop,
  onAddBookmark,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onOpenDownloads,
  onSwitchAccount,
  onAddAccount,
  onSignOut,
  onAccountMenuToggle,
  onMenuToggle,
  onStartResearch,
  onOpenBoost,
  isBoostActive = false,
  onStartCleanse,
  onToggleCleanse,
  isCleanseProcessing = false,
  hasCleanseDocument = false,
  showCleanseView = false,
  canCleanse = true,
}) => {
  const [inputValue, setInputValue] = useState('');
  const [isResearchMode, setIsResearchMode] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  
  const inputRef = useRef<HTMLInputElement>(null);

  // Track fullscreen state
  useEffect(() => {
    // Get initial fullscreen state
    window.lockin.isFullscreen?.().then(setIsFullscreen);
    
    // Listen for fullscreen changes
    const unsubscribe = window.lockin.onFullscreenChange?.((fullscreen: boolean) => {
      setIsFullscreen(fullscreen);
    });
    
    return () => unsubscribe?.();
  }, []);

  // Notify parent when account menu state changes
  useEffect(() => {
    onAccountMenuToggle?.(showAccountMenu);
  }, [showAccountMenu, onAccountMenuToggle]);

  // Notify parent when menu state changes
  useEffect(() => {
    onMenuToggle?.(showMenu || showAccountMenu);
  }, [showMenu, showAccountMenu, onMenuToggle]);

  // Handle /sid command
  // If on default page (no viewport), navigate to default search engine first, then show popup
  const handleSidCommand = async (message: string) => {
    const isDefaultPage = !url || url === '' || url.startsWith('lockin://');
    const msg = message || 'hello';
    
    // Get the user's selected search engine
    const selectedEngine = getSelectedSearchEngine();
    const engineConfig = SEARCH_ENGINES[selectedEngine];
    const searchHomeUrl = engineConfig.url.replace(/search\?q=$|\/search\?q=$|\?q=$|\/\?q=$|results\?search_query=$/i, '').replace(/\/$/, '');
    
    // If on default page, navigate to the selected search engine first
    if (isDefaultPage) {
      // Navigate to the search engine's home page, then send message after a delay
      onNavigate(searchHomeUrl || 'https://www.google.com');
      // Wait for page to load, then send Sid message
      setTimeout(async () => {
        try {
          await window.lockin?.sidEnable?.();
          await window.lockin?.sidSendMessage?.(msg);
        } catch (e) {
          console.error('[TopBar] Sid error:', e);
        }
      }, 1500);
      return;
    }
    
    // On web pages, popup will be injected into BrowserView
    try {
      await window.lockin?.sidEnable?.();
      await window.lockin?.sidSendMessage?.(msg);
    } catch (e) {
      // Popup will show error if needed
    }
  };

  // Listen for focus URL bar shortcut
  useEffect(() => {
    const unsub = window.lockin.onFocusUrlBar(() => {
      inputRef.current?.focus();
    });
    return unsub;
  }, []);

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      // Check for /sid command - talk to Sid AI companion
      // Keep "/sid " in the input so user can continue chatting
      if (inputValue.toLowerCase().startsWith('/sid ') || inputValue.toLowerCase() === '/sid') {
        const message = inputValue.slice(4).trim(); // Remove "/sid"
        if (message) {
          handleSidCommand(message);
          // Keep "/sid " in input for continued conversation
          setInputValue('/sid ');
        } else {
          // Just "/sid" with no message - enable Sid
          handleSidCommand('');
          setInputValue('/sid ');
        }
        // Keep focus so user can keep typing
        return;
      }
      // Check for AI research command (any other / command)
      if (inputValue.startsWith('/') && onStartResearch) {
        const query = inputValue.slice(1).trim();
        if (query) {
          onStartResearch(query);
          setInputValue('');
        }
      } else if (inputValue.startsWith('lockin://')) {
        // NEVER navigate internal URLs - just ignore
        console.log('[TopBar] Blocked navigation to internal URL:', inputValue);
        inputRef.current?.blur();
      } else {
        // Check if this is a search query (not a URL)
        const isUrl = inputValue.startsWith('http://') || 
                      inputValue.startsWith('https://') || 
                      inputValue.startsWith('file://') ||
                      (inputValue.includes('.') && !inputValue.includes(' '));
        
        if (isUrl) {
          // It's a URL - navigate directly
          const finalUrl = inputValue.startsWith('http') ? inputValue : `https://${inputValue}`;
          onNavigate(finalUrl);
        } else {
          // It's a search query - use the selected search engine
          const selectedEngine = getSelectedSearchEngine();
          const engineConfig = SEARCH_ENGINES[selectedEngine];
          const searchUrl = `${engineConfig.url}${encodeURIComponent(inputValue)}`;
          onNavigate(searchUrl);
        }
      }
      inputRef.current?.blur();
    } else if (e.key === 'Escape') {
      setInputValue(url);
      inputRef.current?.blur();
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setInputValue(value);
    setIsResearchMode(value.startsWith('/'));
  };

  const handleFocus = () => {
    setIsFocused(true);
    setInputValue(url);
    setTimeout(() => inputRef.current?.select(), 0);
  };

  const handleBlur = () => {
    setIsFocused(false);
  };

  const isSecure = url.startsWith('https://');

  const getDomain = (urlString: string): string => {
    try {
      const urlObj = new URL(urlString);
      return urlObj.hostname;
    } catch {
      return urlString;
    }
  };

  const getDisplayUrl = (): string => {
    if (isFocused) return inputValue;
    if (!url) return '';
    return getDomain(url);
  };

  const zoomPercentage = Math.round(zoomLevel * 100);

  return (
    <div className="h-[52px] flex items-center gap-2 px-3 glass-heavy border-b border-white/5 drag-region">
      {/* Navigation buttons */}
      <div className="flex items-center gap-0.5 no-drag">
        <button
          onClick={onBack}
          disabled={!canGoBack}
          className="p-2 rounded-lg hover:bg-white/5 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          title="Back (Alt+←)"
        >
          <ChevronLeft className="w-4 h-4 text-white/60" />
        </button>
        <button
          onClick={onForward}
          disabled={!canGoForward}
          className="p-2 rounded-lg hover:bg-white/5 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          title="Forward (Alt+→)"
        >
          <ChevronRight className="w-4 h-4 text-white/60" />
        </button>
        <button
          onClick={isLoading ? onStop : onRefresh}
          className="p-2 rounded-lg hover:bg-white/5 transition-colors"
          title={isLoading ? 'Stop (Esc)' : 'Reload (Ctrl+R)'}
        >
          {isLoading ? (
            <X className="w-4 h-4 text-white/60" />
          ) : (
            <RotateCw className="w-4 h-4 text-white/60" />
          )}
        </button>
      </div>

      {/* URL Bar */}
      <div className="flex-1 max-w-3xl no-drag">
        <div
          className={`relative flex items-center h-9 rounded-full border overflow-hidden transition-all duration-100 ${
            isResearchMode 
              ? 'bg-purple-500/10 border-purple-500/30' 
              : 'bg-white/5 border-white/10'
          }`}
          style={{
            boxShadow: isFocused
              ? isResearchMode 
                ? '0 0 0 2px rgba(139, 92, 246, 0.5)'
                : '0 0 0 2px rgba(99, 102, 241, 0.5)'
              : 'none',
          }}
        >
          {/* Security indicator / Research mode indicator */}
          <div className="flex items-center pl-3 pr-2">
            {isResearchMode ? (
              <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            ) : url ? (
              isSecure ? (
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Shield className="w-3.5 h-3.5 text-amber-400" />
              )
            ) : (
              <Search className="w-3.5 h-3.5 text-white/40" />
            )}
          </div>

          {/* Input */}
          <input
            ref={inputRef}
            type="text"
            value={getDisplayUrl()}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            onFocus={handleFocus}
            onBlur={handleBlur}
            placeholder={isResearchMode ? "What would you like to research?" : "Search or type / for AI research..."}
            className="flex-1 h-full bg-transparent text-sm text-white/90 placeholder-white/30 outline-none pr-3"
          />

          {/* Loading indicator */}
          {isLoading && (
            <div className="pr-3">
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--lockin-accent)' }} />
            </div>
          )}

          {/* Session indicator - AI Protection Active */}
          {hasSession && !isLoading && (
            <div className="pr-3 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30">
              <Shield className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-xs text-emerald-400 font-semibold">AI Protected</span>
              <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            </div>
          )}
        </div>
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-0.5 no-drag">
        {/* Bookmark */}
        <button
          onClick={onAddBookmark}
          className="p-2 rounded-lg hover:bg-white/5 transition-colors"
          title="Bookmark this page (Ctrl+D)"
        >
          {isBookmarked ? (
            <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
          ) : (
            <Star className="w-4 h-4 text-white/60" />
          )}
        </button>

        {/* Boost - Website Customization */}
        {onOpenBoost && (
          <button
            onClick={onOpenBoost}
            className={`p-2 rounded-lg transition-colors ${
              isBoostActive 
                ? 'bg-indigo-500/20 text-indigo-400' 
                : 'hover:bg-white/5 text-white/60'
            }`}
            title="Boost - Customize colors & fonts"
          >
            <Palette className="w-4 h-4" />
          </button>
        )}

        {/* Cleanse - AI Page Extraction */}
        {(onStartCleanse || hasCleanseDocument) && canCleanse && (
          <>
            {/* Show toggle when document exists AND on a cleanseable page */}
            {hasCleanseDocument && onToggleCleanse ? (
              <div className="cleanse-toggle no-drag">
                <button
                  onClick={() => onToggleCleanse(false)}
                  className={`cleanse-toggle-btn ${!showCleanseView ? 'active' : ''}`}
                >
                  Original
                </button>
                <button
                  onClick={() => onToggleCleanse(true)}
                  className={`cleanse-toggle-btn ${showCleanseView ? 'active' : ''}`}
                >
                  <Sparkles className="w-3 h-3 inline mr-1" />
                  Cleansed
                </button>
              </div>
            ) : (
              /* Show button when no document yet */
              <button
                onClick={onStartCleanse}
                disabled={isCleanseProcessing || !canCleanse}
                className={`p-2 rounded-lg transition-colors relative no-drag ${
                  isCleanseProcessing
                    ? 'bg-purple-500/20 text-purple-400' 
                    : !canCleanse
                    ? 'text-white/20 cursor-not-allowed'
                    : 'hover:bg-white/5 text-white/60'
                }`}
                title={
                  !canCleanse 
                    ? 'Cannot cleanse search pages' 
                    : isCleanseProcessing 
                    ? 'Cleansing page...' 
                    : 'Cleanse - Extract clean content'
                }
              >
                {isCleanseProcessing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
              </button>
            )}
          </>
        )}

        {/* Downloads */}
        <button
          onClick={onOpenDownloads}
          className="p-2 rounded-lg hover:bg-white/5 transition-colors"
          title="Downloads (Ctrl+J)"
        >
          <Download className="w-4 h-4" style={{ color: 'var(--lockin-accent)' }} />
        </button>

        {/* Zoom */}
        {zoomPercentage !== 100 && (
          <button
            onClick={onZoomReset}
            className="px-2 py-1 rounded-lg hover:bg-white/5 transition-colors text-xs text-white/60"
            title="Reset zoom (Ctrl+0)"
          >
            {zoomPercentage}%
          </button>
        )}

        {/* More menu */}
        <div className="relative z-[9999]">
          <button
            onClick={() => setShowMenu(!showMenu)}
            className="p-2 rounded-lg hover:bg-white/5 transition-colors"
          >
            <MoreVertical className="w-4 h-4 text-white/60" />
          </button>

          {showMenu && (
            <>
              <div 
                className="fixed inset-0 z-[9998]" 
                onClick={() => setShowMenu(false)}
              />
              <div
                className="absolute right-0 top-full mt-1 w-56 rounded-xl py-2 z-[9999] animate-fade-in-scale"
                style={{
                  background: 'rgba(26, 26, 46, 0.98)',
                  backdropFilter: 'blur(10px)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)',
                }}
              >
                <div className="px-3 py-2 border-b border-white/5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-white/60">Zoom</span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => { onZoomOut(); }}
                        className="p-1 rounded hover:bg-white/10"
                      >
                        <ZoomOut className="w-4 h-4 text-white/60" />
                      </button>
                      <span className="text-sm text-white w-12 text-center">{zoomPercentage}%</span>
                      <button
                        onClick={() => { onZoomIn(); }}
                        className="p-1 rounded hover:bg-white/10"
                      >
                        <ZoomIn className="w-4 h-4 text-white/60" />
                      </button>
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => {
                    window.lockin.printPage();
                    setShowMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left text-sm text-white/80 hover:bg-white/5"
                >
                  Print...
                </button>
                <button
                  onClick={() => {
                    window.lockin.savePage();
                    setShowMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left text-sm text-white/80 hover:bg-white/5"
                >
                  Save page as...
                </button>
                <button
                  onClick={() => {
                    window.lockin.captureScreenshot();
                    setShowMenu(false);
                  }}
                  className="w-full px-3 py-2 text-left text-sm text-white/80 hover:bg-white/5"
                >
                  Take screenshot
                </button>
              </div>
            </>
          )}
        </div>

        {/* Account Switcher - Show up to 3 accounts horizontally */}
        <div className="relative flex items-center gap-1">
          {/* Show first 3 accounts as avatars */}
          {accounts.slice(0, 3).map((account, index) => (
            <button
              key={account.email}
              onClick={() => {
                if (account.isActive) {
                  setShowAccountMenu(!showAccountMenu);
                } else {
                  onSwitchAccount?.(account.email);
                }
              }}
              className={`p-0.5 rounded-full transition-all ${
                account.isActive 
                  ? 'ring-2 ring-offset-1 ring-offset-[#1a1a2e]' 
                  : 'hover:ring-2 hover:ring-white/20 hover:ring-offset-1 hover:ring-offset-[#1a1a2e]'
              }`}
              style={{ 
                zIndex: 3 - index,
                ...(account.isActive ? { ['--tw-ring-color' as any]: 'var(--lockin-accent)' } : {})
              }}
              title={account.email}
            >
              {account.picture ? (
                <img 
                  src={account.picture} 
                  alt={account.name}
                  className="w-6 h-6 rounded-full"
                />
              ) : (
                <div 
                className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium"
                style={account.isActive ? { background: 'var(--lockin-accent)', color: 'white' } : { background: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.6)' }}
              >
                  {account.name.charAt(0).toUpperCase()}
                </div>
              )}
            </button>
          ))}
          
          {/* If no accounts, show default user icon */}
          {accounts.length === 0 && (
            <button
              onClick={() => setShowAccountMenu(!showAccountMenu)}
              className="p-1.5 rounded-lg hover:bg-white/5 transition-colors"
              title="Account"
            >
              <div 
                className="w-6 h-6 rounded-full flex items-center justify-center"
                style={{ background: 'rgba(var(--lockin-accent-rgb), 0.3)', border: '1px solid rgba(var(--lockin-accent-rgb), 0.5)' }}
              >
                <User className="w-3.5 h-3.5" style={{ color: 'var(--lockin-accent)' }} />
              </div>
            </button>
          )}

          {/* Expand button if more than 3 accounts */}
          {accounts.length > 3 && (
            <button
              onClick={() => setShowAccountMenu(!showAccountMenu)}
              className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-xs text-white/60 hover:bg-white/20 transition-colors"
              title={`+${accounts.length - 3} more accounts`}
            >
              +{accounts.length - 3}
            </button>
          )}

            {showAccountMenu && (
              <>
                <div 
                  className="fixed inset-0 z-[9998]" 
                  onClick={() => setShowAccountMenu(false)}
                />
                <div
                  className="absolute right-0 top-full mt-1 w-72 rounded-xl py-2 z-[9999] overflow-hidden animate-fade-in-scale"
                  style={{
                    background: 'rgba(26, 26, 46, 0.98)',
                    backdropFilter: 'blur(10px)',
                    border: '1px solid rgba(255, 255, 255, 0.1)',
                    boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)',
                  }}
                >
                  {/* Current account */}
                  {activeAccount && (
                    <div className="px-4 py-3 border-b border-white/5">
                      <div className="flex items-center gap-3">
                        {activeAccount.picture ? (
                          <img 
                            src={activeAccount.picture} 
                            alt={activeAccount.name}
                            className="w-10 h-10 rounded-full"
                          />
                        ) : (
                          <div 
                            className="w-10 h-10 rounded-full flex items-center justify-center text-white font-medium"
                            style={{ background: 'var(--lockin-accent)' }}
                          >
                            {activeAccount.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-white truncate">{activeAccount.name}</p>
                          <p className="text-xs text-white/50 truncate">{activeAccount.email}</p>
                        </div>
                        <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                      </div>
                    </div>
                  )}

                  {/* Other accounts */}
                  {accounts.filter(a => a.email !== activeAccount?.email).length > 0 && (
                    <div className="py-1 max-h-48 overflow-y-auto">
                      <p className="px-4 py-1 text-xs text-white/40 uppercase tracking-wider">Switch account</p>
                      {accounts.filter(a => a.email !== activeAccount?.email).map((account) => (
                        <button
                          key={account.email}
                          onClick={() => {
                            onSwitchAccount?.(account.email);
                            setShowAccountMenu(false);
                          }}
                          className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-white/5 transition-colors"
                        >
                          {account.picture ? (
                            <img 
                              src={account.picture} 
                              alt={account.name}
                              className="w-8 h-8 rounded-full"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-sm text-white/60">
                              {account.name.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="flex-1 min-w-0 text-left">
                            <p className="text-sm text-white/80 truncate">{account.name}</p>
                            <p className="text-xs text-white/40 truncate">{account.email}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Add account */}
                  <div className="border-t border-white/5 py-1">
                    <button
                      onClick={() => {
                        onAddAccount?.();
                        setShowAccountMenu(false);
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-white/5 transition-colors"
                    >
                      <div className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center">
                        <Plus className="w-4 h-4 text-white/60" />
                      </div>
                      <span className="text-sm text-white/70">Add another account</span>
                    </button>
                  </div>

                  {/* Sign out */}
                  {activeAccount && (
                    <div className="border-t border-white/5 py-1">
                      <button
                        onClick={() => {
                          onSignOut?.(activeAccount.email);
                          setShowAccountMenu(false);
                        }}
                        className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-white/5 transition-colors text-red-400"
                      >
                        <div className="w-8 h-8 rounded-full bg-red-500/10 flex items-center justify-center">
                          <LogOut className="w-4 h-4" />
                        </div>
                        <span className="text-sm">Sign out</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
        </div>
      </div>

      {/* Window controls */}
      <div className="flex items-center gap-0.5 ml-2 no-drag">
        <button
          onClick={() => window.lockin.minimize()}
          className="p-2.5 rounded hover:bg-white/5 transition-colors"
          title="Minimize"
        >
          <Minus className="w-3.5 h-3.5 text-white/60" />
        </button>
        <button
          onClick={() => window.lockin.maximize()}
          className="p-2.5 rounded hover:bg-white/5 transition-colors"
          title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
        >
          {isFullscreen ? (
            <Minimize2 className="w-3.5 h-3.5 text-white/60" />
          ) : (
          <Maximize2 className="w-3.5 h-3.5 text-white/60" />
          )}
        </button>
        <button
          onClick={() => window.lockin.close()}
          className="p-2.5 rounded hover:bg-red-500/20 transition-colors group"
          title="Close"
        >
          <X className="w-3.5 h-3.5 text-white/60 group-hover:text-red-400" />
        </button>
      </div>

    </div>
  );
};

export default TopBar;
