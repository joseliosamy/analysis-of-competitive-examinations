import * as React from 'react';

const NOISE_SVG_DATA_URI =
  "data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E";

/**
 * Wallpaper prismatico ultraleve em CSS puro acelerado por GPU.
 * Anima exclusivamente transform e opacity (zero WebGL, zero video, zero animacao de filter).
 * Respeita prefers-reduced-motion via motion-safe:.
 */
export function PrismBackground() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-gradient-to-br from-[#f5f7fb] via-[#f0f4fa] to-[#eef2f9] dark:from-[#05060a] dark:via-[#080b14] dark:to-[#0b0e17]"
    >
      {/* Feixe 1: Dispersao diagonal ciano + azul-cobalto */}
      <div
        className="absolute -top-1/4 -left-1/4 h-[85vh] w-[95vw] rounded-full opacity-75 blur-3xl will-change-transform motion-safe:animate-[prism-beam-1_22s_ease-in-out_infinite_alternate] dark:opacity-85 dark:mix-blend-screen"
        style={{
          background:
            'linear-gradient(125deg, rgba(6, 182, 212, 0.42) 0%, rgba(37, 99, 235, 0.38) 42%, rgba(99, 102, 241, 0.28) 72%, transparent 100%)',
        }}
      />

      {/* Feixe 2: Refração conica cromatica (ciano -> violeta -> toque quente avermelhado -> ambar) */}
      <div
        className="absolute top-[-18%] right-[-18%] h-[88vh] w-[88vh] rounded-full opacity-65 blur-3xl will-change-transform motion-safe:animate-[prism-beam-2_28s_ease-in-out_infinite_alternate] dark:opacity-75 dark:mix-blend-screen"
        style={{
          background:
            'conic-gradient(from 190deg at 50% 50%, rgba(56, 189, 248, 0.38) 0deg, rgba(139, 92, 246, 0.4) 95deg, rgba(244, 63, 94, 0.3) 185deg, rgba(245, 158, 11, 0.32) 250deg, rgba(56, 189, 248, 0.34) 360deg)',
        }}
      />

      {/* Feixe 3: Refração quente ambar/dourado + toque avermelhado na base */}
      <div
        className="absolute -right-1/5 -bottom-1/4 h-[70vh] w-[85vw] rounded-full opacity-65 blur-3xl will-change-transform motion-safe:animate-[prism-beam-3_20s_ease-in-out_infinite_alternate] dark:opacity-70 dark:mix-blend-screen"
        style={{
          background:
            'linear-gradient(145deg, transparent 10%, rgba(245, 158, 11, 0.34) 45%, rgba(239, 68, 68, 0.28) 72%, rgba(168, 85, 247, 0.26) 100%)',
        }}
      />

      {/* Feixe 4: Contraluz cobalto + violeta na diagonal oposta */}
      <div
        className="absolute -bottom-1/4 -left-1/5 h-[72vh] w-[75vw] rounded-full opacity-65 blur-3xl will-change-transform motion-safe:animate-[prism-beam-4_25s_ease-in-out_infinite_alternate] dark:opacity-75 dark:mix-blend-screen"
        style={{
          background:
            'linear-gradient(50deg, rgba(29, 78, 216, 0.38) 0%, rgba(124, 58, 237, 0.34) 50%, rgba(34, 211, 238, 0.28) 85%, transparent 100%)',
        }}
      />

      {/* Acabamento optico: facetas especulares sutis de vidro */}
      <div
        className="absolute inset-0 opacity-[0.07] dark:opacity-[0.06]"
        style={{
          backgroundImage:
            'repeating-linear-gradient(118deg, rgba(255,255,255,0.9) 0px, rgba(255,255,255,0.9) 1px, transparent 1px, transparent 128px)',
        }}
      />

      {/* Vinheta optica suave para foco central */}
      <div
        className="absolute inset-0 opacity-30 dark:opacity-85"
        style={{
          background:
            'radial-gradient(ellipse 75% 70% at 50% 48%, transparent 35%, rgba(5, 6, 10, 0.24) 100%)',
        }}
      />

      {/* Overlay de ruido SVG inline (anti-banding) */}
      <div
        className="absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage: `url("${NOISE_SVG_DATA_URI}")`,
          backgroundRepeat: 'repeat',
          backgroundSize: '180px 180px',
        }}
      />
    </div>
  );
}
