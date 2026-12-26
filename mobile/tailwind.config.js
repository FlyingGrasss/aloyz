/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: [
    "./App.{js,jsx,ts,tsx}",
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        dashboard: {
          bg: "#F4F7FB",
          panel: "#FFFFFF",
          muted: "#F8FAFC",
          border: "#E2E8F0",
          text: "#0F172A",
          textMuted: "#64748B",
          primary: "#2563EB",
          primaryPressed: "#1D4ED8",
          primarySoft: "#EFF6FF",
          brand: "#5F86B6",
          sidebar: "#111827",
          success: "#15803D",
          successSoft: "#F0FDF4",
          warning: "#B45309",
          warningSoft: "#FFFBEB",
          danger: "#DC2626",
          dangerSoft: "#FEF2F2",
        },
      },
      borderRadius: {
        dashboard: "8px",
      },
      boxShadow: {
        dashboard: "0 1px 2px rgba(15, 23, 42, 0.05)",
      },
      fontFamily: {
        sans: ["Geist_400Regular"],
      },
    },
  },
  plugins: [],
};
