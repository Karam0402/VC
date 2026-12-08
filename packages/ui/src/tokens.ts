/**
 * Design tokens: one source for the Tailwind theme (web) and the React Native
 * theme (mobile). Palette follows the brief: warm orange primary, cream
 * secondary, chocolate brown accent, white background.
 */
export const colors = {
  primary: {
    50: "#FFF4EC",
    100: "#FFE4CF",
    200: "#FFC79E",
    300: "#FFA567",
    400: "#FB8A3C",
    500: "#F26F1D", // brand warm orange
    600: "#D95A0E",
    700: "#B4470D",
    800: "#8F3A12",
    900: "#743213",
  },
  cream: {
    50: "#FFFDF8",
    100: "#FFF8EB",
    200: "#FDEFD3", // secondary surface
    300: "#F8E1B5",
    400: "#F0CD8C",
  },
  chocolate: {
    300: "#B08468",
    400: "#93654A",
    500: "#7B4B2A", // accent
    600: "#643A20",
    700: "#4E2C18",
    800: "#3A2012",
  },
  neutral: {
    0: "#FFFFFF",
    50: "#FAFAF9",
    100: "#F5F5F4",
    200: "#E7E5E4",
    300: "#D6D3D1",
    400: "#A8A29E",
    500: "#78716C",
    600: "#57534E",
    700: "#44403C",
    800: "#292524",
    900: "#1C1917",
  },
  success: { 50: "#ECFDF3", 500: "#16A34A", 700: "#15803D" },
  warning: { 50: "#FFFBEB", 500: "#D97706", 700: "#B45309" },
  error: { 50: "#FEF2F2", 500: "#DC2626", 700: "#B91C1C" },
  info: { 50: "#EFF6FF", 500: "#2563EB", 700: "#1D4ED8" },
  // diet markers required on Indian food packaging/menus
  veg: "#15803D",
  nonVeg: "#B91C1C",
  egg: "#CA8A04",
} as const;

export const semantic = {
  background: colors.neutral[0],
  surface: colors.cream[50],
  surfaceMuted: colors.cream[100],
  border: colors.neutral[200],
  textPrimary: colors.neutral[900],
  textSecondary: colors.neutral[600],
  textOnPrimary: colors.neutral[0],
  brand: colors.primary[500],
  brandHover: colors.primary[600],
  accent: colors.chocolate[500],
  focusRing: colors.primary[300],
} as const;

export const radius = { sm: 6, md: 10, lg: 14, xl: 20, full: 9999 } as const;

export const spacing = { 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 } as const;

export const typography = {
  fontFamily: {
    sans: "Inter, 'Noto Sans', system-ui, sans-serif",
    display: "'Playfair Display', Georgia, serif", // headings on storefront
    mono: "'JetBrains Mono', ui-monospace, monospace", // POS receipts, SKUs
  },
  size: { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, "2xl": 24, "3xl": 30, "4xl": 36 },
} as const;

/** Order status -> badge colour, shared by admin tables, KDS and the customer tracker. */
export const orderStatusColor = {
  PENDING_PAYMENT: colors.neutral[400],
  PLACED: colors.info[500],
  CONFIRMED: colors.info[700],
  ACCEPTED: colors.primary[400],
  PREPARING: colors.primary[500],
  READY_FOR_PICKUP: colors.chocolate[500],
  OUT_FOR_DELIVERY: colors.warning[500],
  DELIVERED: colors.success[500],
  CANCELLED: colors.error[500],
} as const;
