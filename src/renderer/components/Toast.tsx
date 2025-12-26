import React, { useEffect, useState, memo } from 'react';
import { Check, X, Loader2, AlertCircle } from 'lucide-react';

export interface ToastData {
  id: string;
  type: 'success' | 'error' | 'loading' | 'info';
  message: string;
  albumName?: string;
}

interface ToastProps {
  toasts: ToastData[];
  onDismiss: (id: string) => void;
}

const Toast: React.FC<ToastProps> = ({ toasts, onDismiss }) => {
  return (
    <div className="fixed bottom-4 right-4 z-[9999] flex flex-col gap-2">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
};

const ToastItem: React.FC<{ toast: ToastData; onDismiss: (id: string) => void }> = memo(({ toast, onDismiss }) => {
  const [isVisible, setIsVisible] = useState(false);
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    // Trigger enter animation
    requestAnimationFrame(() => setIsVisible(true));
    
    if (toast.type !== 'loading') {
      const timer = setTimeout(() => {
        setIsExiting(true);
        setTimeout(() => onDismiss(toast.id), 200);
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [toast.id, toast.type, onDismiss]);

  const getIcon = () => {
    switch (toast.type) {
      case 'success':
        return <Check className="w-4 h-4 text-emerald-400" />;
      case 'error':
        return <AlertCircle className="w-4 h-4 text-red-400" />;
      case 'loading':
        return <Loader2 className="w-4 h-4 text-indigo-400 animate-spin" />;
      case 'info':
        return <AlertCircle className="w-4 h-4 text-indigo-400" />;
    }
  };

  const getBgColor = () => {
    switch (toast.type) {
      case 'success':
        return 'bg-emerald-500/10 border-emerald-500/30';
      case 'error':
        return 'bg-red-500/10 border-red-500/30';
      case 'loading':
      case 'info':
        return 'bg-indigo-500/10 border-indigo-500/30';
    }
  };

  return (
    <div
      className={`flex items-center gap-3 px-4 py-3 rounded-xl border backdrop-blur-xl transition-all duration-200 ${getBgColor()}`}
      style={{
        background: 'rgba(26, 26, 46, 0.95)',
        minWidth: '280px',
        opacity: isVisible && !isExiting ? 1 : 0,
        transform: isVisible && !isExiting ? 'translateY(0) scale(1)' : 'translateY(20px) scale(0.9)',
      }}
    >
      <div className="flex-shrink-0">{getIcon()}</div>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-white">{toast.message}</p>
        {toast.albumName && (
          <p className="text-xs text-white/50 mt-0.5">Added to {toast.albumName}</p>
        )}
      </div>
      {toast.type !== 'loading' && (
        <button
          onClick={() => {
            setIsExiting(true);
            setTimeout(() => onDismiss(toast.id), 200);
          }}
          className="p-1 hover:bg-white/10 rounded transition-colors flex-shrink-0"
        >
          <X className="w-3.5 h-3.5 text-white/40" />
        </button>
      )}
    </div>
  );
});

export default memo(Toast);
