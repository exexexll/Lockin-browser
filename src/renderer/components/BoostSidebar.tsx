import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { X, Globe, Link, ChevronDown, ChevronUp } from 'lucide-react';

// Debounce helper
function debounce<T extends (...args: any[]) => any>(fn: T, delay: number): T {
  let timeoutId: NodeJS.Timeout;
  return ((...args: Parameters<T>) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  }) as T;
}

interface BoostColors {
  background?: string;
  text?: string;
  links?: string;
  accent?: string;
}

interface Boost {
  id: string;
  name: string;
  urlPattern: string;
  enabled: boolean;
  colors: BoostColors;
  fonts: {
    family?: string;
    size?: number;
  };
}

interface BoostSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  currentUrl: string;
  currentTabId: string;
}

// Extended font families
const FONT_FAMILIES = [
  // Popular web fonts
  { name: 'System', value: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif' },
  { name: 'Inter', value: 'Inter, Helvetica, Arial, sans-serif' },
  { name: 'Roboto', value: 'Roboto, Arial, sans-serif' },
  { name: 'Open Sans', value: '"Open Sans", sans-serif' },
  // Serif fonts
  { name: 'Georgia', value: 'Georgia, serif' },
  { name: 'Palatino', value: 'Palatino, "Palatino Linotype", serif' },
  { name: 'Times', value: '"Times New Roman", Times, serif' },
  { name: 'Garamond', value: 'Garamond, serif' },
  // Modern fonts
  { name: 'Futura', value: 'Futura, "Century Gothic", sans-serif' },
  { name: 'Avenir', value: 'Avenir, "Avenir Next", sans-serif' },
  { name: 'Helvetica', value: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  // Monospace
  { name: 'SF Mono', value: 'SF Mono, Menlo, Monaco, monospace' },
  { name: 'Consolas', value: 'Consolas, "Courier New", monospace' },
  { name: 'JetBrains', value: '"JetBrains Mono", monospace' },
  // Display/Special
  { name: 'Comic Sans', value: '"Comic Sans MS", cursive' },
  { name: 'Impact', value: 'Impact, sans-serif' },
];

// Size options
const SIZE_OPTIONS = [
  { label: 'XS', value: 80 },
  { label: 'S', value: 90 },
  { label: 'M', value: 100 },
  { label: 'L', value: 115 },
  { label: 'XL', value: 130 },
];

// Convert HSL to Hex
function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// Parse hex to HSL (approximate)
function hexToHsl(hex: string): [number, number, number] {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!result) return [180, 25, 65];
  
  let r = parseInt(result[1], 16) / 255;
  let g = parseInt(result[2], 16) / 255;
  let b = parseInt(result[3], 16) / 255;
  
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}

export const BoostSidebar: React.FC<BoostSidebarProps> = ({
  isOpen,
  onClose,
  currentUrl,
  currentTabId,
}) => {
  const [boost, setBoost] = useState<Boost | null>(null);
  const [isGlobal, setIsGlobal] = useState(true); // Default to global
  const [isDragging, setIsDragging] = useState(false);
  const [fontsExpanded, setFontsExpanded] = useState(false);
  const [vibrancyMode, setVibrancyMode] = useState(false); // Sync with music
  
  const colorPickerRef = useRef<HTMLDivElement>(null);
  
  const hostname = currentUrl ? (() => {
    try {
      return new URL(currentUrl).hostname;
    } catch {
      return '';
    }
  })() : '';

  // Load boost data - check for global boost first
  const loadBoost = useCallback(async () => {
    if (!currentUrl || !currentUrl.startsWith('http')) return;
    try {
      // Get boost for current URL - this will find global (*://*) or site-specific
      const existingBoost = await window.lockin?.getBoostForUrl?.(currentUrl);
      console.log('[BoostSidebar] Loaded boost:', existingBoost?.id, 'pattern:', existingBoost?.urlPattern);
      
      if (existingBoost) {
        setBoost(existingBoost);
        setIsGlobal(existingBoost.urlPattern === '*://*');
      } else {
        setBoost(null);
        setIsGlobal(true); // Default to global for new boosts
      }
    } catch (e) {
      console.error('Failed to load boost:', e);
    }
  }, [currentUrl]);

  useEffect(() => {
    if (isOpen) {
      loadBoost();
      // Load vibrancy mode status
      window.lockin?.boostVibrancyStatus?.().then((status: boolean) => {
        setVibrancyMode(status || false);
      });
    }
  }, [isOpen, loadBoost]);

  // Listen for vibrancy color changes to update the UI
  useEffect(() => {
    const unsubscribe = window.lockin?.onBoostVibrancyColorChange?.((color: string) => {
      console.log('[BoostSidebar] Vibrancy color changed:', color);
      if (vibrancyMode && color) {
        // Reload boost to get updated color
        loadBoost();
      }
    });
    return () => unsubscribe?.();
  }, [vibrancyMode, loadBoost]);

  // Create or get boost - uses *://* for global (matches ALL URLs)
  const ensureBoost = useCallback(async (global: boolean = isGlobal): Promise<Boost | null> => {
    if (!hostname && !global) return null;
    
    // If we have a boost and it matches the global setting, use it
    if (boost) {
      const currentIsGlobal = boost.urlPattern === '*://*';
      if (currentIsGlobal === global) {
        return boost;
      }
    }
    
    try {
      // *://* matches ANY URL (global), *://hostname/* for site-specific
      const pattern = global ? '*://*' : `*://${hostname}/*`;
      console.log('[BoostSidebar] Creating/getting boost with pattern:', pattern);
      const newBoost = await window.lockin?.createBoost?.(pattern);
      if (newBoost) {
        console.log('[BoostSidebar] Got boost:', newBoost.id);
        setBoost(newBoost);
        setIsGlobal(global);
        return newBoost;
      }
    } catch (e) {
      console.error('Failed to create boost:', e);
    }
    return null;
  }, [hostname, boost, isGlobal]);

  // Debounced save and apply - MUST happen in sequence to ensure CSS has latest data
  const debouncedSaveAndApply = useMemo(
    () => debounce(async (boostId: string, updates: { colors?: BoostColors; fonts?: any; enabled?: boolean }, tabId: string) => {
      console.log('[BoostSidebar] Saving and applying:', { boostId, updates, tabId });
      // 1. Save to backend first
      const savedBoost = await window.lockin?.updateBoost?.(boostId, updates);
      console.log('[BoostSidebar] Saved boost:', savedBoost);
      // 2. Then apply the CSS (after save completes)
      await window.lockin?.applyBoostToTab?.(tabId, boostId);
      console.log('[BoostSidebar] Applied to tab');
    }, 80),
    []
  );

  // Update color - optimized for dragging
  const updateColor = useCallback(async (key: 'background' | 'text' | 'links', value: string | undefined) => {
    console.log(`[BoostSidebar] updateColor: ${key} = ${value}`);
    
    const b = await ensureBoost(isGlobal);
    if (!b) {
      console.log('[BoostSidebar] No boost found');
      return;
    }
    
    const newColors: BoostColors = { ...b.colors, [key]: value };
    if (value === undefined) delete newColors[key];
    
    console.log('[BoostSidebar] New colors:', JSON.stringify(newColors));
    
    // Update UI immediately
    setBoost(prev => prev ? { ...prev, colors: newColors, enabled: true } : null);
    
    // Save and apply in proper sequence
    debouncedSaveAndApply(b.id, { colors: newColors, enabled: true }, currentTabId);
  }, [ensureBoost, currentTabId, isGlobal, debouncedSaveAndApply]);

  // Update font
  const updateFont = useCallback(async (key: 'family' | 'size', value: string | number) => {
    const b = await ensureBoost(isGlobal);
    if (!b) return;
    
    const newFonts = { ...b.fonts, [key]: value };
    await window.lockin?.updateBoost?.(b.id, { fonts: newFonts, enabled: true });
    setBoost(prev => prev ? { ...prev, fonts: newFonts, enabled: true } : null);
    
    await window.lockin?.applyBoostToTab?.(currentTabId, b.id);
  }, [ensureBoost, currentTabId, isGlobal]);

  // Toggle enabled/disabled - FIXED: use functional update to get latest state
  const toggleEnabled = useCallback(async () => {
    console.log('[BoostSidebar] toggleEnabled called, current boost:', boost?.id, 'enabled:', boost?.enabled);
    
    if (!boost) {
      console.log('[BoostSidebar] No boost to toggle');
      return;
    }
    
    const newEnabled = !boost.enabled;
    console.log(`[BoostSidebar] Toggling to: ${newEnabled}`);
    
    // Update in backend first
    const result = await window.lockin?.updateBoost?.(boost.id, { enabled: newEnabled });
    console.log('[BoostSidebar] updateBoost result:', result);
    
    if (result) {
      // Update local state
      setBoost(result);
      
      // Apply to current tab
      await window.lockin?.applyBoostToTab?.(currentTabId, boost.id);
      console.log('[BoostSidebar] Applied to tab');
    }
  }, [boost, currentTabId]);

  // Toggle global/site-specific - preserves settings
  const toggleGlobal = useCallback(async (newGlobal: boolean) => {
    if (newGlobal === isGlobal) return;
    
    console.log(`[BoostSidebar] Switching to ${newGlobal ? 'global' : 'site-specific'}`);
    
    // Save current settings before deleting
    const savedColors = boost?.colors || {};
    const savedFonts = boost?.fonts || {};
    const savedEnabled = boost?.enabled ?? true;
    
    // Delete old boost if exists
    if (boost) {
      await window.lockin?.deleteBoost?.(boost.id);
    }
    
    // Create new boost with appropriate pattern
    const pattern = newGlobal ? '*://*' : `*://${hostname}/*`;
    const newBoost = await window.lockin?.createBoost?.(pattern);
    
    if (newBoost) {
      // Restore settings to new boost
      const updatedBoost = await window.lockin?.updateBoost?.(newBoost.id, {
        colors: savedColors,
        fonts: savedFonts,
        enabled: savedEnabled,
      });
      
      if (updatedBoost) {
        setBoost(updatedBoost);
        setIsGlobal(newGlobal);
        await window.lockin?.applyBoostToTab?.(currentTabId, updatedBoost.id);
      }
    }
  }, [isGlobal, boost, hostname, currentTabId]);

  // Color picker interaction - MILD COLORS ONLY
  // X = Hue (0-360), Y = Lightness
  // Saturation: 15-30% (very muted)
  // Lightness: 50-80% (mid to light, no dark or bright)
  const handleColorPickerInteraction = useCallback((e: React.MouseEvent<HTMLDivElement> | MouseEvent) => {
    // DISABLE color picker when vibrancy mode is ON - color comes from music
    if (vibrancyMode) {
      console.log('[BoostSidebar] Color picker disabled - vibrancy mode is ON');
      return;
    }
    
    if (!colorPickerRef.current) return;
    const rect = colorPickerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    
    // Hue from 0 to 360
    const hue = Math.round(x * 360);
    // Lightness from 45% (top) to 25% (bottom) - DARK for text contrast
    const lightness = Math.round(45 - y * 20);
    // Saturation: 15-25% for muted colors
    const saturation = Math.round(15 + y * 10);
    
    const color = hslToHex(hue, saturation, lightness);
    updateColor('background', color);
  }, [updateColor, vibrancyMode]);

  // Mouse drag handlers
  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    setIsDragging(true);
    handleColorPickerInteraction(e);
  }, [handleColorPickerInteraction]);

  useEffect(() => {
    if (!isDragging) return;
    
    const handleMouseMove = (e: MouseEvent) => {
      handleColorPickerInteraction(e);
    };
    
    const handleMouseUp = () => {
      setIsDragging(false);
    };
    
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, handleColorPickerInteraction]);

  // Calculate picker position from current color
  const getPickerPosition = useCallback(() => {
    if (!boost?.colors?.background) return { x: 50, y: 50 };
    const [h, , l] = hexToHsl(boost.colors.background);
    const x = (h / 360) * 100;
    // Map lightness 45->0%, 25->100% (dark range)
    const y = ((45 - Math.max(25, Math.min(45, l))) / 20) * 100;
    return { x: Math.max(0, Math.min(100, x)), y: Math.max(0, Math.min(100, y)) };
  }, [boost?.colors?.background]);

  if (!isOpen) return null;

  const isValidUrl = currentUrl && currentUrl.startsWith('http');
  const pickerPos = getPickerPosition();

  return (
    <div 
      className="h-full bg-[#1a1a1e] border-l border-white/10 flex flex-col"
      style={{ width: 280 }}
    >
      {/* Header */}
      <div className="flex items-center justify-between p-3 border-b border-white/10">
        <div className="flex items-center gap-2">
          <div 
            className={`w-2.5 h-2.5 rounded-full transition-colors ${boost?.enabled ? 'bg-green-500' : 'bg-gray-500'}`}
          />
          <span className="text-sm font-medium text-white">
            {boost ? (boost.enabled ? 'Boost Active' : 'Boost Off') : 'New Boost'}
          </span>
        </div>
        <button
          onClick={onClose}
          className="p-1 hover:bg-white/10 rounded transition-colors"
        >
          <X className="w-4 h-4 text-white/60" />
        </button>
      </div>

      {/* Scope Toggle - Global vs Site */}
      <div className="px-3 py-2 border-b border-white/5">
        <div className="flex gap-1">
          <button
            onClick={() => toggleGlobal(true)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs rounded transition-all ${
              isGlobal 
                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' 
                : 'bg-white/5 text-white/40 border border-transparent hover:bg-white/10'
            }`}
          >
            <Globe className="w-3 h-3" />
            All Sites
          </button>
          <button
            onClick={() => toggleGlobal(false)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs rounded transition-all ${
              !isGlobal 
                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' 
                : 'bg-white/5 text-white/40 border border-transparent hover:bg-white/10'
            }`}
          >
            <Link className="w-3 h-3" />
            {hostname ? hostname.slice(0, 12) : 'Site'}
          </button>
        </div>
      </div>

      {!isValidUrl ? (
        <div className="flex-1 flex items-center justify-center p-4">
          <p className="text-white/40 text-sm text-center">
            Navigate to a website to customize it
          </p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {/* ========== ENABLE/DISABLE TOGGLE - AT TOP ========== */}
          <button
            onClick={toggleEnabled}
            className={`w-full py-2.5 rounded-lg text-sm font-medium transition-all ${
              boost?.enabled
                ? 'bg-green-500/20 text-green-400 border border-green-500/30 hover:bg-green-500/30'
                : 'bg-white/10 text-white/50 border border-white/10 hover:bg-white/20'
            }`}
          >
            {boost?.enabled ? '● ON - Click to Turn Off' : '○ OFF - Click to Turn On'}
          </button>

          {/* ========== VIBRANCY MODE TOGGLE ========== */}
          <button
            onClick={async () => {
              const newState = !vibrancyMode;
              setVibrancyMode(newState);
              if (newState) {
                // Pass current tabId so the correct view gets vibrancy applied
                await window.lockin?.boostVibrancyEnable?.(currentTabId);
              } else {
                await window.lockin?.boostVibrancyDisable?.();
              }
            }}
            className={`w-full py-2 rounded-lg text-xs font-medium transition-all flex items-center justify-center gap-2 ${
              vibrancyMode
                ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30 hover:bg-purple-500/30'
                : 'bg-white/5 text-white/40 border border-white/10 hover:bg-white/10'
            }`}
          >
            <span className="text-base">🎵</span>
            {vibrancyMode ? 'Vibrancy Mode ON' : 'Sync with Music'}
          </button>

          {/* ========== COLOR PICKER SQUARE - MILD COLORS ONLY ========== */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-white/60 uppercase tracking-wide">Background</div>
            
            {/* Visual Color Picker - Mild colors only */}
            {/* Disabled when vibrancy mode is ON - color comes from music */}
            <div 
              ref={colorPickerRef}
              className={`h-32 rounded-lg relative overflow-hidden select-none border border-white/10 ${
                vibrancyMode ? 'opacity-50 cursor-not-allowed' : 'cursor-crosshair'
              }`}
              onMouseDown={vibrancyMode ? undefined : handleMouseDown}
            >
              {/* Color grid - DARK muted colors for better text contrast */}
              {/* Saturation: 15-25%, Lightness: 25-45% (dark like app theme) */}
              <div className="absolute inset-0 grid grid-cols-18 grid-rows-6" style={{ gridTemplateColumns: 'repeat(18, 1fr)' }}>
                {Array.from({ length: 108 }).map((_, i) => {
                  const col = i % 18;
                  const row = Math.floor(i / 18);
                  const hue = (col / 17) * 360;
                  const lightness = 45 - (row / 5) * 20; // 45% to 25% (dark)
                  const saturation = 15 + (row / 5) * 10; // 15% to 25% (muted)
                  return (
                    <div
                      key={i}
                      className="w-full h-full"
                      style={{ backgroundColor: `hsl(${hue}, ${saturation}%, ${lightness}%)` }}
                    />
                  );
                })}
              </div>
              
              {/* Picker indicator */}
              {boost?.colors?.background && (
                <div 
                  className="absolute w-4 h-4 border-2 border-white rounded-full shadow-lg transform -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10"
                  style={{
                    left: `${pickerPos.x}%`,
                    top: `${pickerPos.y}%`,
                    backgroundColor: boost.colors.background,
                    boxShadow: '0 0 0 1px rgba(0,0,0,0.5), 0 2px 4px rgba(0,0,0,0.4)',
                  }}
                />
              )}
            </div>
            
            {/* Current color preview */}
            <div className="flex items-center gap-2">
              <div 
                className="w-7 h-7 rounded border border-white/20 flex-shrink-0"
                style={{ backgroundColor: boost?.colors?.background || '#a0a0a0' }}
              />
              <span className="text-xs text-white/50 font-mono flex-1">
                {boost?.colors?.background || 'None'}
              </span>
              {boost?.colors?.background && (
                <button
                  onClick={() => updateColor('background', undefined)}
                  className="text-[10px] text-white/40 hover:text-white/60 px-2 py-0.5 bg-white/5 rounded"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* ========== TEXT COLOR ========== */}
          {/* Uses preference names - backend auto-inverts based on background */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-white/60 uppercase tracking-wide">
              Text <span className="text-white/30 normal-case">(auto-contrast)</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[
                { label: 'Auto', value: undefined },
                { label: 'Dark', value: 'dark' },
                { label: 'Gray', value: 'gray' },
                { label: 'Light', value: 'light' },
              ].map((opt) => {
                // Check if selected: Auto when no text or text is hex, otherwise match value
                const currentText = boost?.colors?.text;
                const isLegacyHex = currentText?.startsWith('#');
                const isSelected = opt.value === undefined 
                  ? (!currentText || isLegacyHex)  // Auto selected if no text or legacy hex
                  : currentText === opt.value;
                
                return (
                  <button
                    key={opt.label}
                    onClick={() => updateColor('text', opt.value)}
                    className={`py-1.5 text-[11px] rounded transition-all ${
                      isSelected
                        ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                        : 'bg-white/5 text-white/60 border border-transparent hover:bg-white/10'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* ========== TYPOGRAPHY - COLLAPSIBLE ========== */}
          <div className="space-y-2">
            <button 
              onClick={() => setFontsExpanded(!fontsExpanded)}
              className="w-full flex items-center justify-between text-xs font-medium text-white/60 uppercase tracking-wide hover:text-white/80 transition-colors"
            >
              <span>Typography</span>
              {fontsExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
            
            {fontsExpanded && (
              <div className="space-y-2 pt-1">
                {/* Font Family Grid - 16 options */}
                <div className="grid grid-cols-2 gap-1 max-h-48 overflow-y-auto">
                  {FONT_FAMILIES.map((font) => (
                    <button
                      key={font.name}
                      onClick={() => updateFont('family', font.value)}
                      className={`px-2 py-1.5 text-[10px] rounded transition-all text-left truncate ${
                        boost?.fonts?.family === font.value
                          ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                          : 'bg-white/5 text-white/60 border border-transparent hover:bg-white/10'
                      }`}
                      style={{ fontFamily: font.value }}
                    >
                      {font.name}
                    </button>
                  ))}
                </div>

                {/* Size Options */}
                <div className="flex gap-1 pt-1">
                  {SIZE_OPTIONS.map((size) => (
                    <button
                      key={size.value}
                      onClick={() => updateFont('size', size.value)}
                      className={`flex-1 py-1 text-[10px] rounded transition-all ${
                        (boost?.fonts?.size || 100) === size.value
                          ? 'bg-blue-500 text-white'
                          : 'bg-white/5 text-white/60 hover:bg-white/10'
                      }`}
                    >
                      {size.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            
            {/* Collapsed preview */}
            {!fontsExpanded && boost?.fonts?.family && (
              <div className="text-[10px] text-white/40 truncate" style={{ fontFamily: boost.fonts.family }}>
                {FONT_FAMILIES.find(f => f.value === boost.fonts?.family)?.name || 'Custom'}
                {boost.fonts.size && boost.fonts.size !== 100 && ` · ${boost.fonts.size}%`}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default BoostSidebar;
