/**
 * BoostPanel - Arc-style website customization panel
 * Floating draggable window with visual color picker
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Palette, 
  Type, 
  Sparkles, 
  X, 
  RotateCcw,
  Eye,
  EyeOff,
  Trash2,
  Wand2,
  GripHorizontal
} from 'lucide-react';

// ==================== TYPES ====================

interface BoostColors {
  background?: string;
  text?: string;
  links?: string;
  accent?: string;
}

interface BoostFonts {
  family?: string;
  size?: number;
}

interface Boost {
  id: string;
  name: string;
  urlPattern: string;
  enabled: boolean;
  colors: BoostColors;
  fonts: BoostFonts;
  customCSS?: string;
  createdAt: number;
  updatedAt: number;
}

interface BoostPreset {
  id: string;
  name: string;
  colors: BoostColors;
  fonts: BoostFonts;
}

interface BoostPanelProps {
  isOpen: boolean;
  onClose: () => void;
  currentUrl: string;
  currentTabId: string;
}

// ==================== HSL COLOR PICKER ====================

const hslToHex = (h: number, s: number, l: number): string => {
  s /= 100;
  l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};

const hexToHsl = (hex: string): { h: number; s: number; l: number } => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!result) return { h: 0, s: 0, l: 50 };
  
  let r = parseInt(result[1], 16) / 255;
  let g = parseInt(result[2], 16) / 255;
  let b = parseInt(result[3], 16) / 255;
  
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0, l = (max + min) / 2;
  
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
};

const ColorPicker: React.FC<{
  label: string;
  value: string | undefined;
  onChange: (color: string | undefined) => void;
  description?: string;
}> = ({ label, value, onChange, description }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [hsl, setHsl] = useState(() => value ? hexToHsl(value) : { h: 220, s: 70, l: 50 });
  const satLightRef = useRef<HTMLDivElement>(null);
  const hueRef = useRef<HTMLDivElement>(null);
  const [isDraggingSL, setIsDraggingSL] = useState(false);
  const [isDraggingHue, setIsDraggingHue] = useState(false);

  useEffect(() => {
    if (value) {
      setHsl(hexToHsl(value));
    }
  }, [value]);

  const updateColor = useCallback((newHsl: { h: number; s: number; l: number }) => {
    setHsl(newHsl);
    onChange(hslToHex(newHsl.h, newHsl.s, newHsl.l));
  }, [onChange]);

  const handleSatLightMove = useCallback((e: MouseEvent | React.MouseEvent) => {
    if (!satLightRef.current) return;
    const rect = satLightRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    updateColor({ ...hsl, s: Math.round(x * 100), l: Math.round((1 - y) * 100) });
  }, [hsl, updateColor]);

  const handleHueMove = useCallback((e: MouseEvent | React.MouseEvent) => {
    if (!hueRef.current) return;
    const rect = hueRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    updateColor({ ...hsl, h: Math.round(x * 360) });
  }, [hsl, updateColor]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingSL) handleSatLightMove(e);
      if (isDraggingHue) handleHueMove(e);
    };
    const handleMouseUp = () => {
      setIsDraggingSL(false);
      setIsDraggingHue(false);
    };
    if (isDraggingSL || isDraggingHue) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingSL, isDraggingHue, handleSatLightMove, handleHueMove]);

  const quickColors = [
    '#1a1a1a', '#2d2d2d', '#404040', '#666666', '#999999',
    '#f5f5f5', '#ffffff', '#ef4444', '#f97316', '#eab308',
    '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899',
  ];

  return (
    <div className="relative">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-xs text-white/60 font-medium">{label}</span>
        {value && (
          <button 
            onClick={() => onChange(undefined)}
            className="text-xs text-white/40 hover:text-white/60 transition-colors"
          >
            Clear
          </button>
        )}
      </div>
      
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition-all"
      >
        <div 
          className="w-8 h-8 rounded-lg border-2 border-white/20 shadow-inner"
          style={{ backgroundColor: value || 'transparent' }}
        />
        <div className="flex-1 text-left">
          <span className="text-sm text-white/80 font-mono">
            {value || 'Not set'}
          </span>
          {description && (
            <p className="text-xs text-white/40">{description}</p>
          )}
        </div>
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -10 }}
            transition={{ duration: 0.15 }}
            className="absolute z-50 mt-2 p-4 bg-[#1a1a24] rounded-2xl border border-white/10 shadow-2xl w-full"
          >
            {/* Saturation/Lightness Square */}
            <div 
              ref={satLightRef}
              className="relative w-full h-40 rounded-xl cursor-crosshair mb-3 overflow-hidden"
              style={{
                background: `linear-gradient(to bottom, white, transparent, black), 
                             linear-gradient(to right, gray, hsl(${hsl.h}, 100%, 50%))`,
                backgroundBlendMode: 'multiply'
              }}
              onMouseDown={(e) => { setIsDraggingSL(true); handleSatLightMove(e); }}
            >
              <div 
                className="absolute w-4 h-4 rounded-full border-2 border-white shadow-lg transform -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                style={{ 
                  left: `${hsl.s}%`, 
                  top: `${100 - hsl.l}%`,
                  backgroundColor: value || hslToHex(hsl.h, hsl.s, hsl.l)
                }}
              />
            </div>

            {/* Hue Slider */}
            <div 
              ref={hueRef}
              className="relative w-full h-4 rounded-full cursor-pointer mb-4"
              style={{
                background: 'linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)'
              }}
              onMouseDown={(e) => { setIsDraggingHue(true); handleHueMove(e); }}
            >
              <div 
                className="absolute w-4 h-4 rounded-full border-2 border-white shadow-lg transform -translate-x-1/2 pointer-events-none"
                style={{ 
                  left: `${(hsl.h / 360) * 100}%`,
                  top: 0,
                  backgroundColor: `hsl(${hsl.h}, 100%, 50%)`
                }}
              />
            </div>

            {/* Quick colors */}
            <div className="grid grid-cols-5 gap-2 mb-3">
              {quickColors.map((color) => (
                <button
                  key={color}
                  onClick={() => { onChange(color); setIsOpen(false); }}
                  className={`w-8 h-8 rounded-lg border-2 transition-all hover:scale-110 ${
                    value === color ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>

            {/* Hex input */}
            <div className="flex gap-2">
              <input
                type="text"
                value={value || ''}
                onChange={(e) => {
                  const v = e.target.value;
                  if (/^#[0-9A-Fa-f]{6}$/.test(v)) {
                    onChange(v);
                  } else if (v === '' || v === '#') {
                    onChange(undefined);
                  }
                }}
                placeholder="#000000"
                className="flex-1 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm text-white font-mono placeholder:text-white/30 focus:outline-none focus:border-indigo-500"
              />
              <button
                onClick={() => setIsOpen(false)}
                className="px-4 py-2 rounded-lg bg-indigo-500 text-white text-sm font-medium hover:bg-indigo-600 transition-colors"
              >
                Done
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

// ==================== FONT PICKER ====================

const FontPicker: React.FC<{
  value: string | undefined;
  onChange: (font: string | undefined) => void;
  options: { label: string; value: string }[];
}> = ({ value, onChange, options }) => {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-xs text-white/60 font-medium">Font Family</span>
        {value && (
          <button 
            onClick={() => onChange(undefined)}
            className="text-xs text-white/40 hover:text-white/60 transition-colors"
          >
            Clear
          </button>
        )}
      </div>
      <select
        value={value || ''}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="w-full px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
        style={{ fontFamily: value || 'inherit' }}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} style={{ fontFamily: opt.value || 'inherit', background: '#1a1a24' }}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
};

// ==================== SIZE SLIDER ====================

const SizeSlider: React.FC<{
  value: number;
  onChange: (size: number) => void;
}> = ({ value, onChange }) => {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-xs text-white/60 font-medium">Font Size</span>
        <span className="text-xs text-indigo-400 font-mono">{value}%</span>
      </div>
      <div className="relative">
        <input
          type="range"
          min={50}
          max={200}
          value={value}
          onChange={(e) => onChange(parseInt(e.target.value))}
          className="w-full h-2 rounded-full appearance-none cursor-pointer bg-white/10"
          style={{
            background: `linear-gradient(to right, #6366f1 0%, #6366f1 ${(value - 50) / 1.5}%, rgba(255,255,255,0.1) ${(value - 50) / 1.5}%, rgba(255,255,255,0.1) 100%)`
          }}
        />
      </div>
      <div className="flex justify-between text-xs text-white/30 mt-1">
        <span>50%</span>
        <span>100%</span>
        <span>200%</span>
      </div>
    </div>
  );
};

// ==================== PRESET CARD ====================

const PresetCard: React.FC<{
  preset: BoostPreset;
  onClick: () => void;
  isActive?: boolean;
}> = ({ preset, onClick, isActive }) => {
  return (
    <button
      onClick={onClick}
      className={`p-3 rounded-xl border transition-all text-left hover:scale-[1.02] ${
        isActive 
          ? 'border-indigo-500 bg-indigo-500/20 shadow-lg shadow-indigo-500/20' 
          : 'border-white/10 bg-white/5 hover:bg-white/10 hover:border-white/20'
      }`}
    >
      {/* Color preview */}
      <div className="flex gap-1 mb-2">
        {[preset.colors.background, preset.colors.text, preset.colors.links, preset.colors.accent]
          .filter(Boolean)
          .map((color, i) => (
            <div key={i} className="w-5 h-5 rounded-md shadow-inner" style={{ backgroundColor: color }} />
          ))}
      </div>
      <span className="text-xs text-white/80 font-medium">{preset.name}</span>
    </button>
  );
};

// ==================== MAIN COMPONENT ====================

export const BoostPanel: React.FC<BoostPanelProps> = ({
  isOpen,
  onClose,
  currentUrl,
  currentTabId,
}) => {
  const [boost, setBoost] = useState<Boost | null>(null);
  const [presets, setPresets] = useState<BoostPreset[]>([]);
  const [fontOptions, setFontOptions] = useState<{ label: string; value: string }[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [activeTab, setActiveTab] = useState<'colors' | 'fonts' | 'presets'>('presets');
  
  // Draggable state
  const [position, setPosition] = useState({ x: window.innerWidth - 360, y: 80 });
  const [isDragging, setIsDragging] = useState(false);
  const dragOffset = useRef({ x: 0, y: 0 });
  const panelRef = useRef<HTMLDivElement>(null);

  // Load data when panel opens
  useEffect(() => {
    if (isOpen) {
      loadData();
      // Center the panel on open
      setPosition({ x: window.innerWidth - 360, y: 80 });
    }
  }, [isOpen, currentUrl]);

  const loadData = async () => {
    try {
      // Get presets and font options
      const [presetsData, fontsData] = await Promise.all([
        window.lockin?.boostGetPresets?.() || [],
        window.lockin?.boostGetFonts?.() || [],
      ]);
      setPresets(presetsData);
      setFontOptions(fontsData);

      // Check if there's an existing boost for this URL
      const existingBoost = await window.lockin?.boostGetForUrl?.(currentUrl);
      setBoost(existingBoost || null);
    } catch (e) {
      console.error('[BoostPanel] Failed to load data:', e);
    }
  };

  // Drag handlers
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.no-drag')) return;
    setIsDragging(true);
    dragOffset.current = {
      x: e.clientX - position.x,
      y: e.clientY - position.y
    };
  }, [position]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const newX = Math.max(0, Math.min(window.innerWidth - 340, e.clientX - dragOffset.current.x));
      const newY = Math.max(0, Math.min(window.innerHeight - 400, e.clientY - dragOffset.current.y));
      setPosition({ x: newX, y: newY });
    };
    const handleMouseUp = () => setIsDragging(false);
    
    if (isDragging) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  // Create or get boost for current site
  const ensureBoost = useCallback(async () => {
    if (boost) return boost;

    setIsCreating(true);
    try {
      // Extract domain pattern from URL
      const url = new URL(currentUrl);
      const pattern = `*://${url.hostname}/*`;
      const newBoost = await window.lockin?.boostCreate?.(pattern);
      setBoost(newBoost);
      return newBoost;
    } catch (e) {
      console.error('[BoostPanel] Failed to create boost:', e);
      return null;
    } finally {
      setIsCreating(false);
    }
  }, [boost, currentUrl]);

  // Update boost colors
  const updateColors = useCallback(async (colorKey: keyof BoostColors, value: string | undefined) => {
    const b = boost || await ensureBoost();
    if (!b) return;

    const newColors = { ...b.colors, [colorKey]: value };
    if (!value) delete newColors[colorKey];

    const updated = await window.lockin?.boostUpdate?.(b.id, { colors: newColors });
    if (updated) {
      setBoost(updated);
      // Apply immediately to current tab
      await window.lockin?.boostApplyToTab?.(currentTabId);
    }
  }, [boost, ensureBoost, currentTabId]);

  // Update boost fonts
  const updateFonts = useCallback(async (fontKey: keyof BoostFonts, value: string | number | undefined) => {
    const b = boost || await ensureBoost();
    if (!b) return;

    const newFonts = { ...b.fonts, [fontKey]: value };
    if (value === undefined || value === '') delete newFonts[fontKey];

    const updated = await window.lockin?.boostUpdate?.(b.id, { fonts: newFonts });
    if (updated) {
      setBoost(updated);
      await window.lockin?.boostApplyToTab?.(currentTabId);
    }
  }, [boost, ensureBoost, currentTabId]);

  // Apply preset
  const applyPreset = useCallback(async (preset: BoostPreset) => {
    const b = boost || await ensureBoost();
    if (!b) return;

    const updated = await window.lockin?.boostApplyPreset?.(b.id, preset.id);
    if (updated) {
      setBoost(updated);
      await window.lockin?.boostApplyToTab?.(currentTabId);
    }
  }, [boost, ensureBoost, currentTabId]);

  // Toggle boost enabled
  const toggleEnabled = useCallback(async () => {
    if (!boost) return;
    
    const updated = await window.lockin?.boostUpdate?.(boost.id, { enabled: !boost.enabled });
    if (updated) {
      setBoost(updated);
      await window.lockin?.boostApplyToTab?.(currentTabId);
    }
  }, [boost, currentTabId]);

  // Delete boost
  const deleteBoost = useCallback(async () => {
    if (!boost) return;
    
    await window.lockin?.boostDelete?.(boost.id);
    setBoost(null);
    // Reload page to remove injected CSS
    window.lockin?.refresh?.();
  }, [boost]);

  // Reset all
  const resetAll = useCallback(async () => {
    if (!boost) return;
    
    const updated = await window.lockin?.boostUpdate?.(boost.id, { 
      colors: {}, 
      fonts: {},
      customCSS: undefined 
    });
    if (updated) {
      setBoost(updated);
      window.lockin?.refresh?.();
    }
  }, [boost]);

  // Get hostname for display
  const getHostname = () => {
    try {
      return new URL(currentUrl).hostname;
    } catch {
      return 'this site';
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        ref={panelRef}
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.9 }}
        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
        className="fixed z-[9999] w-[320px] bg-[#16161e]/95 backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden"
        style={{ 
          left: position.x, 
          top: position.y,
          maxHeight: 'calc(100vh - 100px)',
          cursor: isDragging ? 'grabbing' : 'default'
        }}
      >
        {/* Drag Handle Header */}
        <div 
          className="p-3 border-b border-white/10 cursor-grab active:cursor-grabbing select-none"
          onMouseDown={handleMouseDown}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-indigo-500/20">
                <Sparkles className="w-4 h-4 text-indigo-400" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-white">Boost</h2>
                <p className="text-xs text-white/40 truncate max-w-[180px]">{getHostname()}</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <GripHorizontal className="w-4 h-4 text-white/20" />
              <button
                onClick={onClose}
                className="no-drag p-1.5 rounded-lg hover:bg-white/10 text-white/40 hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/10 no-drag">
          {[
            { id: 'presets', label: 'Presets', icon: Wand2 },
            { id: 'colors', label: 'Colors', icon: Palette },
            { id: 'fonts', label: 'Fonts', icon: Type },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as 'colors' | 'fonts' | 'presets')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs transition-colors ${
                activeTab === tab.id
                  ? 'text-indigo-400 border-b-2 border-indigo-400 bg-indigo-500/5'
                  : 'text-white/40 hover:text-white/70'
              }`}
            >
              <tab.icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3 no-drag" style={{ maxHeight: '350px' }}>
          {/* Presets Tab */}
          {activeTab === 'presets' && (
            <div className="grid grid-cols-2 gap-2">
              {presets.map((preset) => (
                <PresetCard
                  key={preset.id}
                  preset={preset}
                  onClick={() => applyPreset(preset)}
                  isActive={boost?.colors.background === preset.colors.background && 
                           boost?.colors.text === preset.colors.text}
                />
              ))}
            </div>
          )}

          {/* Colors Tab */}
          {activeTab === 'colors' && (
            <div className="space-y-3">
              <ColorPicker
                label="Background"
                value={boost?.colors.background}
                onChange={(v) => updateColors('background', v)}
                description="Page background"
              />
              <ColorPicker
                label="Text"
                value={boost?.colors.text}
                onChange={(v) => updateColors('text', v)}
                description="Body text"
              />
              <ColorPicker
                label="Links"
                value={boost?.colors.links}
                onChange={(v) => updateColors('links', v)}
                description="Hyperlinks"
              />
              <ColorPicker
                label="Accent"
                value={boost?.colors.accent}
                onChange={(v) => updateColors('accent', v)}
                description="Buttons & focus"
              />
            </div>
          )}

          {/* Fonts Tab */}
          {activeTab === 'fonts' && (
            <div className="space-y-4">
              <FontPicker
                value={boost?.fonts.family}
                onChange={(v) => updateFonts('family', v)}
                options={fontOptions}
              />
              <SizeSlider
                value={boost?.fonts.size || 100}
                onChange={(v) => updateFonts('size', v)}
              />
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-3 border-t border-white/10 space-y-2 no-drag">
          {boost && (
            <>
              {/* Toggle enabled */}
              <button
                onClick={toggleEnabled}
                className={`w-full flex items-center justify-center gap-2 py-2 rounded-xl transition-all text-sm font-medium ${
                  boost.enabled
                    ? 'bg-indigo-500 text-white hover:bg-indigo-600'
                    : 'bg-white/10 text-white/60 hover:bg-white/20'
                }`}
              >
                {boost.enabled ? (
                  <>
                    <Eye className="w-4 h-4" />
                    Boost Active
                  </>
                ) : (
                  <>
                    <EyeOff className="w-4 h-4" />
                    Boost Disabled
                  </>
                )}
              </button>

              {/* Secondary actions */}
              <div className="flex gap-2">
                <button
                  onClick={resetAll}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/5 text-white/60 hover:bg-white/10 hover:text-white transition-colors text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
                <button
                  onClick={deleteBoost}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors text-xs"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>
            </>
          )}

          {!boost && (
            <button
              onClick={ensureBoost}
              disabled={isCreating}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-indigo-500 text-white hover:bg-indigo-600 disabled:opacity-50 transition-all text-sm font-medium"
            >
              <Sparkles className="w-4 h-4" />
              {isCreating ? 'Creating...' : 'Create Boost'}
            </button>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
};

export default BoostPanel;
