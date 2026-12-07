import React from 'react';

interface LogoProps {
  variant?: 'dark' | 'light' | 'onYellow';
  showWordmark?: boolean;
  className?: string;
}

export const OrvixLogo: React.FC<LogoProps> = ({
  variant = 'dark',
  showWordmark = true,
  className = '',
}) => {
  const strokeColor = variant === 'light' ? '#FAFAF7' : '#171717';
  const wordmarkColor = variant === 'light' ? '#FAFAF7' : '#171717';
  const primaryCapsule = variant === 'onYellow' ? '#171717' : '#FFF21A';
  const secondaryCapsule = '#A66BFF';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <svg
        width="32"
        height="32"
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect
          x="8"
          y="16"
          width="32"
          height="18"
          rx="9"
          fill={primaryCapsule}
          stroke={strokeColor}
          strokeWidth="3"
        />
        <rect
          x="24"
          y="30"
          width="32"
          height="18"
          rx="9"
          fill={secondaryCapsule}
          stroke={strokeColor}
          strokeWidth="3"
        />
        <circle cx="20" cy="25" r="3.5" fill={variant === 'onYellow' ? '#FFF21A' : '#171717'} />
        <circle cx="44" cy="39" r="3.5" fill="#171717" />
      </svg>
      {showWordmark && (
        <span
          className="font-display text-lg tracking-tight uppercase"
          style={{ color: wordmarkColor }}
        >
          ORVIX
        </span>
      )}
    </span>
  );
};
