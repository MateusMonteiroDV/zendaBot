/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/**/*.{js,jsx,ts,tsx}"
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Bricolage Grotesque"', 'system-ui', 'sans-serif'],
        sans: ['"Public Sans"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        zb: {
          bg: '#FAFAF9',
          surface: '#FFFFFF',
          muted: '#F2F5F3',
          border: '#E2E8E5',
          pine: '#0B1F1A',
          'pine-soft': '#13312A',
          primary: '#0D7A5F',
          'primary-hover': '#095E49',
          accent: '#C2591A',
          ink: '#0D1F1B',
          'muted-ink': '#4C605A',
          danger: '#B91C1C',
        },
      },
    },
  },
  plugins: [],
};
