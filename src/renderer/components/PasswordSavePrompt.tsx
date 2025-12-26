import React, { useState, useEffect, memo } from 'react';
import { Key, X, Check, Eye, EyeOff } from 'lucide-react';

interface PasswordPromptData {
  url: string;
  username: string;
  password: string;
}

interface PasswordSavePromptProps {
  data: PasswordPromptData | null;
  onSave: (data: PasswordPromptData) => void;
  onDismiss: () => void;
}

const PasswordSavePrompt: React.FC<PasswordSavePromptProps> = ({
  data,
  onSave,
  onDismiss,
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (data) {
      requestAnimationFrame(() => setIsVisible(true));
      // Auto-dismiss after 30 seconds
      const timer = setTimeout(() => {
        handleDismiss();
      }, 30000);
      return () => clearTimeout(timer);
    }
  }, [data, onDismiss]);

  const handleDismiss = () => {
    setIsVisible(false);
    setTimeout(onDismiss, 150);
  };

  const getDomain = (url: string): string => {
    try {
      return new URL(url).hostname.replace('www.', '');
    } catch {
      return url;
    }
  };

  if (!data) return null;

  return (
    <div
      className="w-full overflow-hidden transition-all duration-150"
        style={{
          background: 'linear-gradient(90deg, rgba(99, 102, 241, 0.15) 0%, rgba(139, 92, 246, 0.1) 100%)',
          borderBottom: '1px solid rgba(99, 102, 241, 0.3)',
        opacity: isVisible ? 1 : 0,
        maxHeight: isVisible ? '60px' : '0',
        }}
      >
        <div className="px-4 py-2 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-indigo-500/20 flex items-center justify-center flex-shrink-0">
            <Key className="w-4 h-4 text-indigo-400" />
          </div>
          
          <div className="flex-1 flex items-center gap-3 min-w-0">
            <span className="text-sm text-white font-medium whitespace-nowrap">Save Password?</span>
            <span className="text-xs text-white/50 truncate">{getDomain(data.url)}</span>
            
            {expanded && (
            <div className="flex items-center gap-2 transition-all duration-150">
                <span className="text-xs text-white/60 bg-black/20 px-2 py-1 rounded">
                  {data.username}
                </span>
                <span className="text-xs text-white/60 bg-black/20 px-2 py-1 rounded font-mono flex items-center gap-1">
                  {showPassword ? data.password : '••••••••'}
                  <button
                    onClick={(e) => { e.stopPropagation(); setShowPassword(!showPassword); }}
                    className="hover:text-white/80"
                  >
                    {showPassword ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                </span>
            </div>
            )}
          </div>
          
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              onClick={() => setExpanded(!expanded)}
              className="text-xs text-white/50 hover:text-white/70 transition-colors"
            >
              {expanded ? 'Less' : 'Details'}
            </button>
            <button
            onClick={handleDismiss}
              className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white/60 text-xs font-medium transition-colors"
            >
              Never
            </button>
            <button
              onClick={() => onSave(data)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-500/80 hover:bg-indigo-500 text-white text-xs font-medium transition-colors"
            >
              <Check className="w-3 h-3" />
              Save
            </button>
            <button
            onClick={handleDismiss}
              className="p-1 rounded hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4 text-white/40" />
            </button>
          </div>
        </div>
    </div>
  );
};

export default memo(PasswordSavePrompt);
