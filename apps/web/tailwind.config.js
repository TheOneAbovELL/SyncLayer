/** Design tokens live in CSS variables (src/styles.css); Tailwind maps them so light/dark switch by class. */
const v = (n) => `rgb(var(--${n}) / <alpha-value>)`;
const out = 'cubic-bezier(.16,1,.3,1)'; // fast start, soft landing: used by every entrance
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: { bg: v('bg'), surface: v('surface'), subtle: v('subtle'), border: v('border'), fg: v('fg'), muted: v('muted'), accent: v('accent'), 'accent-2': v('accent-2'), 'accent-fg': v('accent-fg'), danger: v('danger'), success: v('success'), warn: v('warn') },
      borderRadius: { DEFAULT: '10px', lg: '14px', xl: '18px', '2xl': '24px' },
      fontFamily: { sans: ['"Inter Variable"', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'sans-serif'], mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'] },
      boxShadow: {
        card: '0 1px 2px rgb(var(--shadow) / .05), 0 1px 3px rgb(var(--shadow) / .04)',
        lift: '0 2px 4px rgb(var(--shadow) / .05), 0 12px 28px -8px rgb(var(--shadow) / .16)',
        pop: '0 4px 10px rgb(var(--shadow) / .08), 0 24px 56px -12px rgb(var(--shadow) / .28)',
        glow: '0 1px 0 rgb(255 255 255 / .18) inset, 0 6px 18px -6px rgb(var(--accent) / .55)',
      },
      transitionTimingFunction: { out },
      keyframes: {
        fade: { from: { opacity: 0, transform: 'translateY(6px)' }, to: { opacity: 1, transform: 'none' } },
        pop: { from: { opacity: 0, transform: 'translateY(8px) scale(.96)' }, to: { opacity: 1, transform: 'none' } },
        popOut: { to: { opacity: 0, transform: 'translateY(6px) scale(.97)' } },
        slideIn: { from: { transform: 'translateX(100%)' }, to: { transform: 'none' } },
        slideOut: { to: { transform: 'translateX(100%)' } },
        fadeOut: { to: { opacity: 0 } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        drawer: { from: { transform: 'translateX(-100%)' }, to: { transform: 'none' } },
        backdrop: { from: { opacity: 0 }, to: { opacity: 1 } },
        toast: { from: { opacity: 0, transform: 'translateY(14px) scale(.96)' }, to: { opacity: 1, transform: 'none' } },
        progress: { '0%': { transform: 'translateX(-100%) scaleX(.3)' }, '50%': { transform: 'translateX(30%) scaleX(.6)' }, '100%': { transform: 'translateX(100%) scaleX(.3)' } },
        pulseDot: { '0%,100%': { opacity: 1 }, '50%': { opacity: 0.35 } },
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-8px)' } },
        drift: { '0%,100%': { transform: 'translate3d(0,0,0) scale(1)' }, '50%': { transform: 'translate3d(3%,-4%,0) scale(1.08)' } },
        check: { from: { strokeDashoffset: 24 }, to: { strokeDashoffset: 0 } },
      },
      animation: {
        fade: `fade .36s ${out}`,
        pop: `pop .26s ${out}`,
        'pop-out': 'popOut .15s ease-in forwards',
        'slide-in': `slideIn .34s ${out}`,
        'slide-out': 'slideOut .18s ease-in forwards',
        'fade-out': 'fadeOut .18s ease-in forwards',
        drawer: `drawer .3s ${out}`,
        backdrop: 'backdrop .22s ease-out',
        toast: `toast .34s ${out}`,
        progress: 'progress 1.1s ease-in-out infinite',
        'pulse-dot': 'pulseDot 1.4s ease-in-out infinite',
        float: 'float 7s ease-in-out infinite',
        drift: 'drift 18s ease-in-out infinite',
      },
    },
  },
};
