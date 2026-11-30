import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        charcoal: {
          950: '#0C0E10',
          900: '#13161A',
          800: '#1C2026',
          700: '#272C35',
        },
        ivory: {
          50: '#FDFCF9',
          100: '#FAF8F3',
          200: '#F1EDE4',
          300: '#E2DDD0',
        },
        emerald: {
          500: '#10B981',
          600: '#059669',
          700: '#047857',
        },
        teal: {
          500: '#14B8A6',
          600: '#0D9488',
          700: '#0F766E',
        },
        amber: {
          400: '#FBBF24',
          500: '#F59E0B',
          600: '#D97706',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
