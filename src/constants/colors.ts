export const Colors = {
  background: '#090A0D',
  /** Header and bottom navigation chrome. */
  chrome: '#111216',
  surface: '#16181D',
  /** Inputs and raised rows sitting on top of a card. */
  surfaceElevated: '#1C1E23',
  border: '#292C33',

  accent: '#7C6CFF',
  accentPressed: '#6657E8',
  /** Text drawn on top of the accent fill. */
  accentText: '#FFFFFF',
  /** 12%-alpha accent, for the fill of a selected card. */
  accentSoft: 'rgba(124,108,255,0.14)',

  success: '#35D07F',
  warning: '#FFB84D',
  danger: '#FF5C6C',

  text: '#F5F5F7',
  textSecondary: '#9A9DA6',
  /** Lightest grey that still clears 4.5:1 on `surface`. */
  textMuted: '#868A93',
  disabled: '#343740',
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const Radius = {
  sm: 10,
  md: 14,
  lg: 18,
  pill: 999,
} as const;

/** Minimum height for primary calls to action, per the design spec. */
export const ButtonHeight = 46;
