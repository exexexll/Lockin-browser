import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronDown,
  ChevronRight,
  X,
  MoreHorizontal,
  Edit2,
  Trash2,
  FolderPlus,
  ExternalLink,
} from 'lucide-react';

export interface TabGroup {
  id: string;
  name: string;
  color: string;
  collapsed: boolean;
  tabIds: string[];
}

interface TabGroupHeaderProps {
  group: TabGroup;
  tabCount: number;
  isExpanded: boolean;
  onToggle: () => void;
  onRename: (newName: string) => void;
  onChangeColor: (color: string) => void;
  onUngroup: () => void;
  onCloseAll: () => void;
  onMoveAllToNewWindow: () => void;
}

// Predefined colors for tab groups
export const TAB_GROUP_COLORS = [
  { name: 'grey', hex: '#6B7280' },
  { name: 'blue', hex: '#3B82F6' },
  { name: 'red', hex: '#EF4444' },
  { name: 'yellow', hex: '#F59E0B' },
  { name: 'green', hex: '#22C55E' },
  { name: 'pink', hex: '#EC4899' },
  { name: 'purple', hex: '#8B5CF6' },
  { name: 'cyan', hex: '#06B6D4' },
  { name: 'orange', hex: '#F97316' },
];

export const TabGroupHeader: React.FC<TabGroupHeaderProps> = ({
  group,
  tabCount,
  isExpanded,
  onToggle,
  onRename,
  onChangeColor,
  onUngroup,
  onCloseAll,
  onMoveAllToNewWindow,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(group.name);
  const [showMenu, setShowMenu] = useState(false);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
        setShowColorPicker(false);
      }
    };

    if (showMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showMenu]);

  const handleSubmit = () => {
    if (editValue.trim() && editValue !== group.name) {
      onRename(editValue.trim());
    } else {
      setEditValue(group.name);
    }
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSubmit();
    } else if (e.key === 'Escape') {
      setEditValue(group.name);
      setIsEditing(false);
    }
  };

  return (
    <div className="relative flex items-center group">
      {/* Color indicator and expand toggle */}
      <button
        onClick={onToggle}
        className="flex items-center gap-1 px-2 py-1 rounded-l-lg hover:bg-white/10 transition-colors"
        style={{ backgroundColor: `${group.color}20` }}
      >
        <div
          className="w-2.5 h-2.5 rounded-full flex-shrink-0"
          style={{ backgroundColor: group.color }}
        />
        {isExpanded ? (
          <ChevronDown className="w-3 h-3 text-white/60" />
        ) : (
          <ChevronRight className="w-3 h-3 text-white/60" />
        )}
      </button>

      {/* Group name */}
      {isEditing ? (
        <input
          ref={inputRef}
          type="text"
          value={editValue}
          onChange={e => setEditValue(e.target.value)}
          onBlur={handleSubmit}
          onKeyDown={handleKeyDown}
          className="px-2 py-0.5 text-xs bg-white/10 border border-white/20 rounded text-white outline-none focus:border-white/40 min-w-[60px] max-w-[120px]"
          style={{ borderColor: group.color }}
        />
      ) : (
        <button
          onClick={() => setIsEditing(true)}
          onDoubleClick={() => setIsEditing(true)}
          className="px-2 py-1 text-xs font-medium text-white/80 hover:text-white truncate max-w-[100px] transition-colors"
          title={group.name}
        >
          {group.name}
        </button>
      )}

      {/* Tab count badge */}
      <span className="px-1.5 py-0.5 text-[10px] text-white/50 bg-white/5 rounded">
        {tabCount}
      </span>

      {/* Menu button */}
      <button
        onClick={() => setShowMenu(!showMenu)}
        className="p-1 rounded hover:bg-white/10 opacity-0 group-hover:opacity-100 transition-all ml-1"
      >
        <MoreHorizontal className="w-3 h-3 text-white/50" />
      </button>

      {/* Dropdown Menu */}
      <AnimatePresence>
        {showMenu && (
          <motion.div
            ref={menuRef}
            initial={{ opacity: 0, scale: 0.95, y: -5 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -5 }}
            className="absolute top-full left-0 mt-1 w-48 bg-[#1a1a24] rounded-lg shadow-xl border border-white/10 overflow-hidden z-50"
          >
            {/* Color picker */}
            <div className="p-2 border-b border-white/5">
              <p className="text-[10px] text-white/40 uppercase tracking-wider mb-2 px-1">
                Color
              </p>
              <div className="flex flex-wrap gap-1.5">
                {TAB_GROUP_COLORS.map(color => (
                  <button
                    key={color.name}
                    onClick={() => {
                      onChangeColor(color.hex);
                      setShowMenu(false);
                    }}
                    className={`w-5 h-5 rounded-full transition-transform hover:scale-110 ${
                      group.color === color.hex ? 'ring-2 ring-white ring-offset-1 ring-offset-[#1a1a24]' : ''
                    }`}
                    style={{ backgroundColor: color.hex }}
                    title={color.name}
                  />
                ))}
              </div>
            </div>

            {/* Actions */}
            <div className="p-1">
              <button
                onClick={() => {
                  setIsEditing(true);
                  setShowMenu(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-white/70 hover:bg-white/5 rounded transition-colors"
              >
                <Edit2 className="w-3.5 h-3.5" />
                Rename group
              </button>
              <button
                onClick={() => {
                  onMoveAllToNewWindow();
                  setShowMenu(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-white/70 hover:bg-white/5 rounded transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Move to new window
              </button>
              <button
                onClick={() => {
                  onUngroup();
                  setShowMenu(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-white/70 hover:bg-white/5 rounded transition-colors"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Ungroup tabs
              </button>
              <div className="my-1 border-t border-white/5" />
              <button
                onClick={() => {
                  onCloseAll();
                  setShowMenu(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-red-400 hover:bg-red-500/10 rounded transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Close all tabs
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

// Tab Group Container - wraps tabs in a group
export const TabGroupContainer: React.FC<{
  group: TabGroup;
  children: React.ReactNode;
  onToggle: () => void;
  onRename: (name: string) => void;
  onChangeColor: (color: string) => void;
  onUngroup: () => void;
  onCloseAll: () => void;
  onMoveAllToNewWindow: () => void;
}> = ({
  group,
  children,
  onToggle,
  onRename,
  onChangeColor,
  onUngroup,
  onCloseAll,
  onMoveAllToNewWindow,
}) => {
  return (
    <div
      className="flex items-center rounded-lg transition-all"
      style={{
        borderLeft: `2px solid ${group.color}`,
        backgroundColor: `${group.color}08`,
      }}
    >
      <TabGroupHeader
        group={group}
        tabCount={group.tabIds.length}
        isExpanded={!group.collapsed}
        onToggle={onToggle}
        onRename={onRename}
        onChangeColor={onChangeColor}
        onUngroup={onUngroup}
        onCloseAll={onCloseAll}
        onMoveAllToNewWindow={onMoveAllToNewWindow}
      />
      
      <AnimatePresence>
        {!group.collapsed && (
          <motion.div
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 'auto', opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="flex items-center overflow-hidden"
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default TabGroupHeader;

