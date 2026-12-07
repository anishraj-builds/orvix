import React from 'react';

export interface AvatarConfig {
  presetId: number;
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  expression: 'calm' | 'focused' | 'alert' | 'curious';
  accessory: 'none' | 'visor' | 'antenna' | 'halo' | 'node';
}

export const AVATAR_PRESETS: AvatarConfig[] = Array.from({ length: 24 }, (_, idx) => {
  const primaries = ['#FFF21A', '#A66BFF', '#FAFAF7', '#7C3AED'];
  const accents = ['#A66BFF', '#FFF21A', '#171717', '#D8B4FE'];
  const bgs = ['#171717', '#252525', '#2D2244', '#1F1F1F'];
  const expressions: AvatarConfig['expression'][] = ['calm', 'focused', 'alert', 'curious'];
  const accessories: AvatarConfig['accessory'][] = ['visor', 'antenna', 'halo', 'node', 'none'];
  return {
    presetId: idx + 1,
    primaryColor: primaries[idx % primaries.length],
    accentColor: accents[(idx + 1) % accents.length],
    bgColor: bgs[idx % bgs.length],
    expression: expressions[idx % expressions.length],
    accessory: accessories[idx % accessories.length],
  };
});

export function parseAvatarConfig(raw?: string | null): AvatarConfig {
  if (!raw) return AVATAR_PRESETS[0];
  try {
    const parsed = JSON.parse(raw) as Partial<AvatarConfig>;
    return {
      presetId: Number(parsed.presetId) || 1,
      primaryColor: parsed.primaryColor || '#FFF21A',
      accentColor: parsed.accentColor || '#A66BFF',
      bgColor: parsed.bgColor || '#171717',
      expression: parsed.expression || 'calm',
      accessory: parsed.accessory || 'visor',
    };
  } catch {
    return AVATAR_PRESETS[0];
  }
}

interface AvatarSvgProps {
  config?: AvatarConfig | string | null;
  size?: number;
  className?: string;
}

export const AvatarSvg: React.FC<AvatarSvgProps> = ({
  config,
  size = 40,
  className = '',
}) => {
  const c = typeof config === 'string' || !config ? parseAvatarConfig(config) : config;
  const shapeVariant = c.presetId % 4;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 rounded-lg ${className}`}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="12" fill={c.bgColor} />

      {/* Subtle geometric backplate */}
      <circle cx="32" cy="34" r="22" stroke={c.accentColor} strokeOpacity="0.25" strokeWidth="1.5" />

      {/* Accessory behind/top */}
      {c.accessory === 'antenna' && (
        <g>
          <line x1="32" y1="7" x2="32" y2="16" stroke={c.accentColor} strokeWidth="3" strokeLinecap="round" />
          <circle cx="32" cy="7" r="3.5" fill={c.primaryColor} />
        </g>
      )}
      {c.accessory === 'halo' && (
        <ellipse cx="32" cy="11" rx="14" ry="4" stroke={c.primaryColor} strokeWidth="2.5" />
      )}
      {c.accessory === 'node' && (
        <g>
          <circle cx="13" cy="34" r="4" fill={c.accentColor} />
          <circle cx="51" cy="34" r="4" fill={c.accentColor} />
        </g>
      )}

      {/* Friendly robotic / abstract head silhouette */}
      {shapeVariant === 0 && (
        <rect x="16" y="16" width="32" height="32" rx="14" fill={c.primaryColor} stroke="#171717" strokeWidth="2.5" />
      )}
      {shapeVariant === 1 && (
        <rect x="15" y="18" width="34" height="28" rx="9" fill={c.primaryColor} stroke="#171717" strokeWidth="2.5" />
      )}
      {shapeVariant === 2 && (
        <polygon points="32,14 48,26 44,46 20,46 16,26" fill={c.primaryColor} stroke="#171717" strokeWidth="2.5" />
      )}
      {shapeVariant === 3 && (
        <circle cx="32" cy="33" r="16" fill={c.primaryColor} stroke="#171717" strokeWidth="2.5" />
      )}

      {/* Visor band */}
      {c.accessory === 'visor' ? (
        <rect x="20" y="26" width="24" height="10" rx="5" fill="#171717" />
      ) : (
        <rect x="21" y="27" width="22" height="8" rx="4" fill="#171717" fillOpacity="0.88" />
      )}

      {/* Eyes / Expression */}
      {c.expression === 'calm' && (
        <g>
          <circle cx="27" cy="31" r="2.2" fill={c.accessory === 'visor' ? c.accentColor : '#FAFAF7'} />
          <circle cx="37" cy="31" r="2.2" fill={c.accessory === 'visor' ? c.accentColor : '#FAFAF7'} />
        </g>
      )}
      {c.expression === 'focused' && (
        <g>
          <rect x="24" y="30" width="6" height="2.4" rx="1" fill={c.accentColor} />
          <rect x="34" y="30" width="6" height="2.4" rx="1" fill={c.accentColor} />
        </g>
      )}
      {c.expression === 'alert' && (
        <g>
          <circle cx="27" cy="31" r="2.8" fill="#FFF21A" />
          <circle cx="37" cy="31" r="2.8" fill="#FFF21A" />
        </g>
      )}
      {c.expression === 'curious' && (
        <g>
          <circle cx="27" cy="31" r="2.8" fill="#FAFAF7" />
          <circle cx="37" cy="31" r="1.8" fill={c.accentColor} />
        </g>
      )}

      {/* Lower mouth / continuity bar */}
      <rect x="27" y="40" width="10" height="2.5" rx="1.25" fill="#171717" />

      {/* Shoulder capsule */}
      <path d="M18 55C18 50.5 24.3 48 32 48C39.7 48 46 50.5 46 55" stroke={c.accentColor} strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
};
