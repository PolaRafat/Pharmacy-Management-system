import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#ecfdf5',
          100: '#d1fae5',
          200: '#a7f3d0',
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
          700: '#047857',
          800: '#065f46',
          900: '#064e3b',
        },
        leaf: {
          50: '#eefdf1',
          100: '#d6f9df',
          200: '#aef2bf',
          500: '#01ac2a',
          600: '#019a26',
          700: '#01801f',
          800: '#02611a',
        },
        forest: { 600: '#0a7a5f', 700: '#006953', 800: '#005a47', 900: '#00493a' },
        star: '#fa9200',
        ink: '#0f2f2a',
        page: '#f4f5f3',
        line: '#e5e7e3',
        muted: '#6b7280',
        danger: { 50: '#fef2f2', 100: '#fee2e2', 200: '#fecaca', 600: '#dc2626', 700: '#b91c1c', 800: '#991b1b' },
        warning: { 50: '#fffbeb', 100: '#fef3c7', 200: '#fde68a', 700: '#b45309', 800: '#92400e' },
        info: { 50: '#eff6ff', 100: '#dbeafe', 200: '#bfdbfe', 700: '#1d4ed8', 800: '#1e40af' },
      },
      fontFamily: {
        arabic: ['var(--font-cairo)', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(16, 24, 20, 0.04), 0 1px 3px rgba(16, 24, 20, 0.06)',
        pop: '0 12px 32px rgba(16, 24, 20, 0.12)',
      },
      borderRadius: {
        control: '0.625rem',
        card: '0.875rem',
      },
    },
  },
  plugins: [],
};

export default config;
