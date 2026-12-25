import type { Config } from "tailwindcss";
export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: { extend: { colors: { ink: "#080b12", panel: "#101622", line: "#202b3b", mint: "#72f0c0" }, boxShadow: { glow: "0 0 60px rgba(83,230,177,.12)" } } },
  plugins: []
} satisfies Config;
