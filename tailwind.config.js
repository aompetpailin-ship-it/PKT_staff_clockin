/** @type {import('tailwindcss').Config} */
module.exports = {
  // P&L module scopes its light/dark theme with a `dark` class on its own shell wrapper
  darkMode: 'class',
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          red: '#dc2626',
          gold: '#d97706',
          cyan: '#0284c7',
        },
      },
    },
  },
  plugins: [],
};
