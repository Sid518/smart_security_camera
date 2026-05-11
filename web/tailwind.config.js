/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#07090d",
        steel: "#12161d",
        panel: "#11151c",
        line: "rgba(154, 168, 192, 0.16)",
        mist: "#9da9bb",
        frost: "#e8edf6",
        signal: "#6fd6b5",
        accent: "#7e91ff",
        alert: "#ff7a72",
        motion: "#89a2ff"
      },
      fontFamily: {
        sans: ["Bahnschrift", "\"Segoe UI Variable Display\"", "\"IBM Plex Sans\"", "sans-serif"],
        mono: ["\"IBM Plex Mono\"", "\"Cascadia Code\"", "monospace"]
      },
      boxShadow: {
        panel: "0 18px 64px rgba(0, 0, 0, 0.38)",
        inset: "inset 0 1px 0 rgba(255,255,255,0.05)"
      },
      backgroundImage: {
        grid: "linear-gradient(rgba(148,163,184,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.08) 1px, transparent 1px)"
      },
      keyframes: {
        drift: {
          "0%, 100%": { transform: "translate3d(0, 0, 0)" },
          "50%": { transform: "translate3d(0, -8px, 0)" }
        },
        pulseLine: {
          "0%, 100%": { opacity: "0.35" },
          "50%": { opacity: "0.9" }
        },
        reveal: {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" }
        }
      },
      animation: {
        drift: "drift 8s ease-in-out infinite",
        pulseLine: "pulseLine 2.2s ease-in-out infinite",
        reveal: "reveal 500ms ease forwards"
      },
      borderRadius: {
        "4xl": "2rem"
      }
    }
  },
  plugins: [],
};
