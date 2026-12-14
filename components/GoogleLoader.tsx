import React from 'react';

const LOADER_APPS = [
  'Gmail',
  'Agenda',
  'Planilhas',
  'Documentos',
  'Drive',
  'Meet',
  'Gmail',
];

export default function GoogleLoader({
  darkMode = false,
  targetLabel,
}: {
  darkMode?: boolean;
  targetLabel?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Carregando Google OS"
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center overflow-hidden select-none transition-colors duration-300 ${
        darkMode ? 'bg-[#0B0C10] text-white' : 'bg-[#F5F5F7] text-[#1D1D1F]'
      }`}
    >
      {/* Subtle ambient depth glow */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute w-[420px] h-[420px] rounded-full blur-[110px] opacity-45 ${
          darkMode
            ? 'bg-gradient-to-tr from-[#0A84FF]/25 via-[#5E5CE6]/20 to-[#30D158]/15'
            : 'bg-gradient-to-tr from-[#0071E3]/16 via-[#60A5FA]/14 to-[#34C759]/12'
        }`}
      />

      {/* Frosted Apple Squircle Emblem + Orbital Hairline Ring */}
      <div className="relative flex items-center justify-center w-24 h-24">
        <svg
          aria-hidden="true"
          viewBox="0 0 96 96"
          className="absolute inset-0 w-24 h-24 apple-loader-orbit"
        >
          <defs>
            <linearGradient id="apple-loader-ring" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={darkMode ? '#0A84FF' : '#0071E3'} stopOpacity="0.95" />
              <stop offset="55%" stopColor="#34A853" stopOpacity="0.45" />
              <stop offset="100%" stopColor={darkMode ? '#0A84FF' : '#0071E3'} stopOpacity="0" />
            </linearGradient>
          </defs>
          <circle
            cx="48"
            cy="48"
            r="44"
            fill="none"
            stroke={darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)'}
            strokeWidth="1.5"
          />
          <circle
            cx="48"
            cy="48"
            r="44"
            fill="none"
            stroke="url(#apple-loader-ring)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray="115 170"
          />
        </svg>

        <div
          className={`relative flex items-center justify-center w-[68px] h-[68px] rounded-[20px] border backdrop-blur-2xl ${
            darkMode
              ? 'bg-[#181A22]/90 border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_18px_36px_-10px_rgba(0,0,0,0.65)]'
              : 'bg-white/95 border-white shadow-[inset_0_1px_0_rgba(255,255,255,1),0_0_0_0.5px_rgba(15,23,42,0.07),0_16px_32px_-10px_rgba(15,23,42,0.14)]'
          }`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="w-8 h-8"
          >
            <path
              fill="#4285F4"
              d="M21.64 10.182h-9.418v3.868h5.382a4.6 4.6 0 0 1-1.996 3.018l3.232 2.51a9.75 9.75 0 0 0 2.982-7.35q0-1.032-.182-2.046"
            />
            <path
              fill="#34A853"
              d="M12.221 22a9.55 9.55 0 0 0 6.618-2.423l-3.231-2.509A6.033 6.033 0 0 1 6.626 13.9l-3.34 2.59A10 10 0 0 0 12.221 22"
            />
            <path
              fill="#FBBC05"
              d="M6.626 13.9a5.9 5.9 0 0 1 0-3.8l-3.341-2.59a10.01 10.01 0 0 0 0 8.98z"
            />
            <path
              fill="#EA4335"
              d="M12.222 5.977a5.4 5.4 0 0 1 3.823 1.496l2.868-2.868A9.6 9.6 0 0 0 12.222 2a10 10 0 0 0-8.937 5.51l3.341 2.59a5.96 5.96 0 0 1 5.596-4.123"
            />
          </svg>
        </div>
      </div>

      {/* Serene Apple Progress Track */}
      <div
        className={`relative mt-7 w-40 h-[3px] rounded-full overflow-hidden ${
          darkMode ? 'bg-white/10' : 'bg-black/[0.08]'
        }`}
      >
        <div
          className={`absolute inset-y-0 w-1/2 rounded-full apple-loader-bar ${
            darkMode
              ? 'bg-gradient-to-r from-transparent via-[#0A84FF] to-transparent'
              : 'bg-gradient-to-r from-transparent via-[#0071E3] to-transparent'
          }`}
        />
      </div>

      {/* Clean Quiet Status Ticker (theme-safe CSS mask, zero hardcoded dark overlays) */}
      <div className="mt-4 flex items-center justify-center gap-1.5 text-[13px] font-medium tracking-[-0.01em]">
        <span className={darkMode ? 'text-white/50' : 'text-[#6E6E73]'}>Preparando</span>
        {targetLabel ? (
          <span className={`h-5 leading-5 font-semibold ${darkMode ? 'text-white/90' : 'text-[#1D1D1F]'}`}>
            {targetLabel}
          </span>
        ) : (
          <div className="h-5 overflow-hidden apple-loader-words">
            <div className="flex flex-col">
              {LOADER_APPS.map((label, idx) => (
                <span
                  key={`${label}-${idx}`}
                  className={`h-5 leading-5 font-semibold apple-loader-word ${
                    darkMode ? 'text-white/90' : 'text-[#1D1D1F]'
                  }`}
                >
                  {label}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}