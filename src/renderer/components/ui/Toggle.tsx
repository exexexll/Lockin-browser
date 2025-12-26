import React, { memo } from 'react';

interface ToggleProps {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
  activeColor?: string;
}

/**
 * Pure CSS toggle switch - no framer-motion for better performance
 */
const Toggle: React.FC<ToggleProps> = memo(({
  enabled,
  onChange,
  disabled = false,
  size = 'md',
  activeColor = '#6366f1',
}) => {
  const sizes = {
    sm: { width: 36, height: 20, dot: 16 },
    md: { width: 48, height: 24, dot: 20 },
  };
  
  const { width, height, dot } = sizes[size];
  const translateX = width - dot - 4; // 4px for padding (2px each side)
  
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      disabled={disabled}
      onClick={() => !disabled && onChange(!enabled)}
      className={`relative rounded-full transition-colors duration-150 ease-out ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      }`}
      style={{
        width,
        height,
        backgroundColor: enabled ? activeColor : 'rgba(255, 255, 255, 0.2)',
      }}
    >
      <span
        className="absolute top-[2px] left-[2px] rounded-full bg-white shadow transition-transform duration-150"
        style={{
          width: dot,
          height: dot,
          transform: `translateX(${enabled ? translateX : 0}px)`,
          transitionTimingFunction: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
        }}
      />
    </button>
  );
});

Toggle.displayName = 'Toggle';

export default Toggle;

