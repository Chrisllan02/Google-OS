import React, { useId } from 'react';

interface IconProps extends React.SVGProps<SVGSVGElement> {
  className?: string;
  stroke?: string;
  size?: number | string;
  glass?: boolean;
}

const useSafeId = (prefix: string) => {
  const raw = useId();
  return `${prefix}-${raw.replace(/[^a-zA-Z0-9]/g, '')}`;
};

export const GeminiLogo = ({ className = '', glass: _glass, ...props }: IconProps) => {
  const id = useSafeId('gemini');
  return (
    <svg viewBox="0.5 0.5 23 23" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} {...props}>
      <defs>
        <linearGradient id={`${id}-main`} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4285F4" />
          <stop offset="38%" stopColor="#7B61FF" />
          <stop offset="72%" stopColor="#EA4335" />
          <stop offset="100%" stopColor="#FBBC05" />
        </linearGradient>
      </defs>
      <path
        d="M12 1.5C12.3 6.9 17.1 11.7 22.5 12C17.1 12.3 12.3 17.1 12 22.5C11.7 17.1 6.9 12.3 1.5 12C6.9 11.7 11.7 6.9 12 1.5Z"
        fill={`url(#${id}-main)`}
      />
    </svg>
  );
};

export const GoogleIcons = {
  // 2025 Gradient Gmail
  Gmail: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('gmail');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="48 31 96 88" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="1.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path fill="rgba(255, 255, 255, 0.70)" d="M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6"/>
            <path fill="rgba(255, 255, 255, 0.70)" d="M120 108h14c3.32 0 6-2.69 6-6V59l-20 15"/>
            <path fill="rgba(255, 255, 255, 0.85)" d="M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2"/>
            <path fill="rgba(255, 255, 255, 0.40)" d="M72 74V48l24 18 24-18v26L96 92"/>
            <path fill="rgba(255, 255, 255, 0.55)" d="M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2"/>
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-left`} x1="52" y1="52" x2="72" y2="108" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="45%" stopColor="#4285F4" />
                <stop offset="100%" stopColor="#1D4ED8" />
              </linearGradient>
              <linearGradient id={`${id}-right`} x1="130" y1="55" x2="130" y2="108" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#A3E635" />
                <stop offset="40%" stopColor="#34A853" />
                <stop offset="100%" stopColor="#059669" />
              </linearGradient>
              <linearGradient id={`${id}-top-right`} x1="120" y1="44" x2="140" y2="74" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#F97316" />
                <stop offset="45%" stopColor="#FBBC04" />
                <stop offset="100%" stopColor="#84CC16" />
              </linearGradient>
              <linearGradient id={`${id}-center`} x1="52" y1="48" x2="128" y2="86" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#B91C1C" />
                <stop offset="30%" stopColor="#EA4335" />
                <stop offset="75%" stopColor="#F97316" />
                <stop offset="100%" stopColor="#FBBC04" />
              </linearGradient>
              <linearGradient id={`${id}-top-left`} x1="52" y1="44" x2="72" y2="74" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#991B1B" />
                <stop offset="100%" stopColor="#EA4335" />
              </linearGradient>
            </defs>
            <path fill={`url(#${id}-left)`} d="M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6"/>
            <path fill={`url(#${id}-right)`} d="M120 108h14c3.32 0 6-2.69 6-6V59l-20 15"/>
            <path fill={`url(#${id}-center)`} d="M72 74V48l24 18 24-18v26L96 92"/>
            <path fill={`url(#${id}-top-right)`} d="M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2"/>
            <path fill={`url(#${id}-top-left)`} d="M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2"/>
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Google Drive
  Drive: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('drive');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-4.35 -9 96 96" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="1.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="rgba(255, 255, 255, 0.55)"/>
            <path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z" fill="rgba(255, 255, 255, 0.75)"/>
            <path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" fill="rgba(255, 255, 255, 0.40)"/>
            <path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="rgba(255, 255, 255, 0.85)"/>
            <path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="rgba(255, 255, 255, 0.65)"/>
            <path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="rgba(255, 255, 255, 0.45)"/>
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-green`} x1="43" y1="0" x2="4" y2="62" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#10B981" />
                <stop offset="55%" stopColor="#34A853" />
                <stop offset="100%" stopColor="#0284C7" />
              </linearGradient>
              <linearGradient id={`${id}-blue`} x1="8" y1="68" x2="80" y2="68" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#1D4ED8" />
                <stop offset="55%" stopColor="#4285F4" />
                <stop offset="100%" stopColor="#EC4899" />
              </linearGradient>
              <linearGradient id={`${id}-yellow`} x1="42" y1="2" x2="82" y2="66" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#84CC16" />
                <stop offset="35%" stopColor="#FACC15" />
                <stop offset="75%" stopColor="#F97316" />
                <stop offset="100%" stopColor="#EA4335" />
              </linearGradient>
            </defs>
            <path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z" fill={`url(#${id}-green)`}/>
            <path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#0D9488"/>
            <path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill={`url(#${id}-blue)`}/>
            <path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#1D4ED8"/>
            <path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill={`url(#${id}-yellow)`}/>
            <path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" fill="#EA4335"/>
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Google Calendar
  Calendar: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('cal');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -20 233 233" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path fill="rgba(255, 255, 255, 0.20)" stroke="rgba(255, 255, 255, 0.55)" strokeWidth="3" d="M148.9 43.6l-47.4-5.3-57.9 5.3-5.2 52.6 5.2 52.6 52.6 6.6 52.6-6.6 5.3-53.9-5.2-51.3z"/>
            <path fill="rgba(255, 255, 255, 0.95)" d="M65.2 125.3c-3.9-2.7-6.7-6.5-8.1-11.7l9.1-3.8c.8 3.2 2.3 5.6 4.3 7.3 2.1 1.7 4.6 2.6 7.5 2.6 3 0 5.6-.9 7.7-2.7 2.1-1.8 3.2-4.1 3.2-6.9 0-2.9-1.1-5.2-3.4-7s-5.1-2.7-8.5-2.7H72v-9h4.5c2.9 0 5.4-.8 7.4-2.4 2-1.6 3-3.7 3-6.5 0-2.4-.9-4.4-2.7-5.9s-4.1-2.2-6.8-2.2c-2.7 0-4.8.7-6.4 2.1-1.6 1.4-2.7 3.2-3.4 5.3l-9-3.8c1.2-3.4 3.4-6.4 6.6-9 3.2-2.6 7.3-3.9 12.3-3.9 3.7 0 7 .7 10 2.1 2.9 1.4 5.3 3.4 6.9 5.9 1.7 2.5 2.5 5.4 2.5 8.5 0 3.2-.8 5.9-2.3 8.2-1.6 2.2-3.5 3.9-5.7 5.1v.5c3 1.3 5.4 3.2 7.3 5.7s2.9 5.6 2.9 9.2c0 3.6-.9 6.8-2.7 9.6-1.8 2.8-4.3 5-7.5 6.6-3.2 1.6-6.8 2.4-10.8 2.4-4.8.1-9-1.2-12.9-3.9z"/>
            <path fill="rgba(255, 255, 255, 0.95)" d="M121.3 80l-10 7.2-5-7.6 18-13h6.9v61.2h-9.9V80z"/>
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-border`} x1="0" y1="0" x2="195" y2="195" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="32%" stopColor="#2563EB" />
                <stop offset="65%" stopColor="#10B981" />
                <stop offset="100%" stopColor="#F59E0B" />
              </linearGradient>
              <linearGradient id={`${id}-right`} x1="170" y1="10" x2="170" y2="195" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#3B82F6" />
                <stop offset="45%" stopColor="#FBBF24" />
                <stop offset="100%" stopColor="#EF4444" />
              </linearGradient>
              <linearGradient id={`${id}-bottom`} x1="0" y1="175" x2="190" y2="175" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#059669" />
                <stop offset="55%" stopColor="#34A853" />
                <stop offset="100%" stopColor="#EA4335" />
              </linearGradient>
              <linearGradient id={`${id}-num`} x1="55" y1="60" x2="140" y2="130" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#2563EB" />
                <stop offset="100%" stopColor="#1D4ED8" />
              </linearGradient>
            </defs>
            <path fill="#FFFFFF" d="M148.9 43.6l-47.4-5.3-57.9 5.3-5.2 52.6 5.2 52.6 52.6 6.6 52.6-6.6 5.3-53.9-5.2-51.3z"/>
            <path fill={`url(#${id}-border)`} d="M12-3.8C3.3-3.8-3.8 3.3-3.8 12v136.8l23.7 10.5 23.7-10.5V43.6h105.3l10.5-23.7L148.9-3.8H12z"/>
            <path fill={`url(#${id}-bottom)`} d="M-3.8 148.9v31.6c0 8.7 7.1 15.8 15.8 15.8h136.9v-47.4H-3.8z"/>
            <path fill={`url(#${id}-right)`} d="M196.2 43.6V12c0-8.7-7.1-15.8-15.8-15.8h-31.5v152.7h47.3V43.6z"/>
            <path fill="#EA4335" d="M148.9 196.2l47.4-47.4h-47.4v47.4z"/>
            <path fill={`url(#${id}-num)`} d="M65.2 125.3c-3.9-2.7-6.7-6.5-8.1-11.7l9.1-3.8c.8 3.2 2.3 5.6 4.3 7.3 2.1 1.7 4.6 2.6 7.5 2.6 3 0 5.6-.9 7.7-2.7 2.1-1.8 3.2-4.1 3.2-6.9 0-2.9-1.1-5.2-3.4-7s-5.1-2.7-8.5-2.7H72v-9h4.5c2.9 0 5.4-.8 7.4-2.4 2-1.6 3-3.7 3-6.5 0-2.4-.9-4.4-2.7-5.9s-4.1-2.2-6.8-2.2c-2.7 0-4.8.7-6.4 2.1-1.6 1.4-2.7 3.2-3.4 5.3l-9-3.8c1.2-3.4 3.4-6.4 6.6-9 3.2-2.6 7.3-3.9 12.3-3.9 3.7 0 7 .7 10 2.1 2.9 1.4 5.3 3.4 6.9 5.9 1.7 2.5 2.5 5.4 2.5 8.5 0 3.2-.8 5.9-2.3 8.2-1.6 2.2-3.5 3.9-5.7 5.1v.5c3 1.3 5.4 3.2 7.3 5.7s2.9 5.6 2.9 9.2c0 3.6-.9 6.8-2.7 9.6-1.8 2.8-4.3 5-7.5 6.6-3.2 1.6-6.8 2.4-10.8 2.4-4.8.1-9-1.2-12.9-3.9z"/>
            <path fill={`url(#${id}-num)`} d="M121.3 80l-10 7.2-5-7.6 18-13h6.9v61.2h-9.9V80z"/>
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Google Meet
  Meet: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('meet');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="-4.25 -12 96 96" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="1.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path fill="rgba(255, 255, 255, 0.65)" d="M49.5 36l8.53 9.75 11.47 7.33 2-17.02-2-16.64-11.69 6.44z"/>
            <path fill="rgba(255, 255, 255, 0.40)" d="M0 51.5V66c0 3.315 2.685 6 6 6h14.5l3-10.96-3-9.54-9.95-3z"/>
            <path fill="rgba(255, 255, 255, 0.80)" d="M20.5 0L0 20.5l10.55 3 9.95-3 2.95-9.41z"/>
            <path fill="rgba(255, 255, 255, 0.30)" d="M20.5 20.5H0v31h20.5z"/>
            <path fill="rgba(255, 255, 255, 0.50)" d="M82.6 8.68L69.5 19.42v33.66l13.16 10.79c1.97 1.54 4.85.135 4.85-2.37V11c0-2.535-2.945-3.925-4.91-2.32zM49.5 36v15.5h-29V72h43c3.315 0 6-2.685 6-6V53.08z"/>
            <path fill="rgba(255, 255, 255, 0.85)" d="M63.5 0h-43v20.5h29V36l20-16.57V6c0-3.315-2.685-6-6-6z"/>
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-top`} x1="4" y1="4" x2="68" y2="24" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#EA4335" />
                <stop offset="45%" stopColor="#F97316" />
                <stop offset="100%" stopColor="#FACC15" />
              </linearGradient>
              <linearGradient id={`${id}-left`} x1="10" y1="18" x2="10" y2="72" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="50%" stopColor="#2563EB" />
                <stop offset="100%" stopColor="#1D4ED8" />
              </linearGradient>
              <linearGradient id={`${id}-body`} x1="20" y1="60" x2="86" y2="18" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#0284C7" />
                <stop offset="45%" stopColor="#10B981" />
                <stop offset="100%" stopColor="#22C55E" />
              </linearGradient>
              <linearGradient id={`${id}-lens`} x1="50" y1="20" x2="72" y2="52" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#15803D" />
                <stop offset="100%" stopColor="#047857" />
              </linearGradient>
            </defs>
            <path fill={`url(#${id}-left)`} d="M0 20.5V66c0 3.315 2.685 6 6 6h14.5V20.5H0z"/>
            <path fill={`url(#${id}-body)`} d="M82.6 8.68L69.5 19.42v33.66l13.16 10.79c1.97 1.54 4.85.135 4.85-2.37V11c0-2.535-2.945-3.925-4.91-2.32zM49.5 36v15.5h-29V72h43c3.315 0 6-2.685 6-6V53.08z"/>
            <path fill={`url(#${id}-top)`} d="M63.5 0h-43L0 20.5h49.5V36l20-16.57V6c0-3.315-2.685-6-6-6z"/>
            <path fill={`url(#${id}-lens)`} d="M49.5 36l20 17.08V19.42L49.5 36z"/>
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Google Docs
  Docs: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('docs');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 -4 96 96" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="1.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path d="M 42,0 64,22 H 42 Z" fill="rgba(255, 255, 255, 0.85)" />
            <path d="M 42,22 V 0 H 6 C 2.685,0 0,2.685 0,6 v 76 c 0,3.315 2.685,6 6,6 h 52 c 3.315,0 6,-2.685 6,-6 V 22 Z" fill="rgba(255, 255, 255, 0.35)" />
            <path d="M 16,39 h 32 v 5 H 16 Z M 16,49 h 32 v 5 H 16 Z M 16,59 h 20 v 5 H 16 Z" fill="rgba(255, 255, 255, 0.95)" stroke="none" />
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="64" y2="88" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="50%" stopColor="#3B82F6" />
                <stop offset="100%" stopColor="#1D4ED8" />
              </linearGradient>
              <linearGradient id={`${id}-fold`} x1="42" y1="0" x2="64" y2="22" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#1E40AF" />
                <stop offset="100%" stopColor="#172554" />
              </linearGradient>
            </defs>
            <path d="M 42,22 V 0 H 8 C 3.58,0 0,3.58 0,8 v 72 c 0,4.42 3.58,8 8,8 h 48 c 4.42,0 8,-3.58 8,-8 V 22 Z" fill={`url(#${id}-bg)`} />
            <path d="M 42,0 64,22 H 48 C 44.69,22 42,19.31 42,16 Z" fill={`url(#${id}-fold)`} />
            <path d="M 16,39 h 32 a 2.5,2.5 0 0 1 0,5 H 16 a 2.5,2.5 0 0 1 0,-5 Z M 16,49 h 32 a 2.5,2.5 0 0 1 0,5 H 16 a 2.5,2.5 0 0 1 0,-5 Z M 16,59 h 20 a 2.5,2.5 0 0 1 0,5 H 16 a 2.5,2.5 0 0 1 0,-5 Z" fill="#fff" />
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Google Sheets
  Sheets: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('sheets');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 -4 96 96" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="1.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path d="M 42,0 64,22 H 42 Z" fill="rgba(255, 255, 255, 0.85)" />
            <path d="M 42,22 V 0 H 6 C 2.685,0 0,2.685 0,6 v 76 c 0,3.315 2.685,6 6,6 h 52 c 3.315,0 6,-2.685 6,-6 V 22 Z" fill="rgba(255, 255, 255, 0.35)" />
            <path d="M 12,34 V 63 H 52 V 34 Z M 29.5,58 H 17 v -7 h 12.5 z m 0,-12 H 17 V 39 H 29.5 Z M 47,58 H 34.5 V 51 H 47 Z M 47,46 H 34.5 V 39 H 47 Z" fill="rgba(255, 255, 255, 0.95)" stroke="none" />
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="64" y2="88" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#4ADE80" />
                <stop offset="50%" stopColor="#22C55E" />
                <stop offset="100%" stopColor="#0D9488" />
              </linearGradient>
              <linearGradient id={`${id}-fold`} x1="42" y1="0" x2="64" y2="22" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#15803D" />
                <stop offset="100%" stopColor="#064E3B" />
              </linearGradient>
            </defs>
            <path d="M 42,22 V 0 H 8 C 3.58,0 0,3.58 0,8 v 72 c 0,4.42 3.58,8 8,8 h 48 c 4.42,0 8,-3.58 8,-8 V 22 Z" fill={`url(#${id}-bg)`} />
            <path d="M 42,0 64,22 H 48 C 44.69,22 42,19.31 42,16 Z" fill={`url(#${id}-fold)`} />
            <path d="M 14,34 h 36 a 2,2 0 0 1 2,2 v 25 a 2,2 0 0 1 -2,2 H 14 a 2,2 0 0 1 -2,-2 V 36 a 2,2 0 0 1 2,-2 Z M 29.5,58 H 17 v -7 h 12.5 z m 0,-12 H 17 V 39 H 29.5 Z M 47,58 H 34.5 V 51 H 47 Z M 47,46 H 34.5 V 39 H 47 Z" fill="#fff" />
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Google Slides
  Slides: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('slides');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 -4 96 96" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="1.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path d="M 42,0 64,22 H 42 Z" fill="rgba(255, 255, 255, 0.85)" />
            <path d="M 42,22 V 0 H 6 C 2.685,0 0,2.685 0,6 v 76 c 0,3.315 2.685,6 6,6 h 52 c 3.315,0 6,-2.685 6,-6 V 22 Z" fill="rgba(255, 255, 255, 0.35)" />
            <rect x="14" y="35" width="36" height="24" rx="2" fill="rgba(255, 255, 255, 0.95)" stroke="none" />
            <rect x="17" y="38" width="30" height="18" rx="1" fill="rgba(255, 255, 255, 0.45)" stroke="none" />
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="64" y2="88" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FDE047" />
                <stop offset="50%" stopColor="#FBBC04" />
                <stop offset="100%" stopColor="#F97316" />
              </linearGradient>
              <linearGradient id={`${id}-fold`} x1="42" y1="0" x2="64" y2="22" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#EA580C" />
                <stop offset="100%" stopColor="#9A3412" />
              </linearGradient>
            </defs>
            <path d="M 42,22 V 0 H 8 C 3.58,0 0,3.58 0,8 v 72 c 0,4.42 3.58,8 8,8 h 48 c 4.42,0 8,-3.58 8,-8 V 22 Z" fill={`url(#${id}-bg)`} />
            <path d="M 42,0 64,22 H 48 C 44.69,22 42,19.31 42,16 Z" fill={`url(#${id}-fold)`} />
            <rect x="13" y="35" width="38" height="25" rx="3.5" fill="#fff" />
            <rect x="17.5" y="39.5" width="29" height="16" rx="1.5" fill={`url(#${id}-bg)`} />
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Google Forms
  Forms: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('forms');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 -4 96 96" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="1.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path d="M 42,0 64,22 H 42 Z" fill="rgba(255, 255, 255, 0.85)" />
            <path d="M 42,22 V 0 H 6 C 2.685,0 0,2.685 0,6 v 76 c 0,3.315 2.685,6 6,6 h 52 c 3.315,0 6,-2.685 6,-6 V 22 Z" fill="rgba(255, 255, 255, 0.35)" />
            <circle cx="19" cy="41" r="3" fill="rgba(255, 255, 255, 0.95)" stroke="none" />
            <rect x="26" y="38.5" width="22" height="5" rx="2.5" fill="rgba(255, 255, 255, 0.95)" stroke="none" />
            <circle cx="19" cy="54" r="3" fill="rgba(255, 255, 255, 0.95)" stroke="none" />
            <rect x="26" y="51.5" width="22" height="5" rx="2.5" fill="rgba(255, 255, 255, 0.95)" stroke="none" />
            <circle cx="19" cy="67" r="3" fill="rgba(255, 255, 255, 0.95)" stroke="none" />
            <rect x="26" y="64.5" width="16" height="5" rx="2.5" fill="rgba(255, 255, 255, 0.95)" stroke="none" />
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="64" y2="88" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#A855F7" />
                <stop offset="50%" stopColor="#7248B9" />
                <stop offset="100%" stopColor="#581C87" />
              </linearGradient>
              <linearGradient id={`${id}-fold`} x1="42" y1="0" x2="64" y2="22" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#5B21B6" />
                <stop offset="100%" stopColor="#3B0764" />
              </linearGradient>
            </defs>
            <path d="M 42,22 V 0 H 8 C 3.58,0 0,3.58 0,8 v 72 c 0,4.42 3.58,8 8,8 h 48 c 4.42,0 8,-3.58 8,-8 V 22 Z" fill={`url(#${id}-bg)`} />
            <path d="M 42,0 64,22 H 48 C 44.69,22 42,19.31 42,16 Z" fill={`url(#${id}-fold)`} />
            <circle cx="19" cy="41" r="3.2" fill="#fff" />
            <rect x="26" y="38.5" width="22" height="5" rx="2.5" fill="#fff" />
            <circle cx="19" cy="54" r="3.2" fill="#fff" />
            <rect x="26" y="51.5" width="22" height="5" rx="2.5" fill="#fff" />
            <circle cx="19" cy="67" r="3.2" fill="#fff" />
            <rect x="26" y="64.5" width="16" height="5" rx="2.5" fill="#fff" />
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Google Keep
  Keep: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('keep');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 -4 96 96" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="1.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path d="M 42,0 64,22 H 42 Z" fill="rgba(255, 255, 255, 0.85)" />
            <path d="M 42,22 V 0 H 6 C 2.685,0 0,2.685 0,6 v 76 c 0,3.315 2.685,6 6,6 h 52 c 3.315,0 6,-2.685 6,-6 V 22 Z" fill="rgba(255, 255, 255, 0.35)" />
            <path d="M 39,64 H 25 V 59 H 39 Z M 38.92501,54 H 25.075 C 21.425,51.7 19,47.635 19,43 c 0,-7.18 5.82,-13 13,-13 7.18,0 13,5.82 13,13 0,4.635 -2.425,8.7 -6.075,11 z" fill="rgba(255, 255, 255, 0.95)" stroke="none" />
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="64" y2="88" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FEF08A" />
                <stop offset="45%" stopColor="#FACC15" />
                <stop offset="100%" stopColor="#F59E0B" />
              </linearGradient>
              <linearGradient id={`${id}-fold`} x1="42" y1="0" x2="64" y2="22" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#D97706" />
                <stop offset="100%" stopColor="#92400E" />
              </linearGradient>
            </defs>
            <path d="M 42,22 V 0 H 8 C 3.58,0 0,3.58 0,8 v 72 c 0,4.42 3.58,8 8,8 h 48 c 4.42,0 8,-3.58 8,-8 V 22 Z" fill={`url(#${id}-bg)`} />
            <path d="M 42,0 64,22 H 48 C 44.69,22 42,19.31 42,16 Z" fill={`url(#${id}-fold)`} />
            <path d="M 39,64 H 25 V 59 H 39 Z M 38.92501,54 H 25.075 C 21.425,51.7 19,47.635 19,43 c 0,-7.18 5.82,-13 13,-13 7.18,0 13,5.82 13,13 0,4.635 -2.425,8.7 -6.075,11 z" fill="#fff" />
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Google Tasks
  Tasks: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('tasks');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-22.5 -40 580 580" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="8" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <polygon fill="rgba(255, 255, 255, 0.90)" points="410.4,58.3 368.8,81.2 348.2,120.6 368.8,168.8 407.8,211 450,187.5 475.9,142.8 450,87.5" />
            <path fill="rgba(255, 255, 255, 0.55)" d="M249.3,219.4l98.9-98.9c29.1,22.1,50.5,53.8,59.6,90.4L272.1,346.7c-12.2,12.2-32,12.2-44.2,0l-91.5-91.5 c-9.8-9.8-9.8-25.6,0-35.3l39-39c9.8-9.8,25.6-9.8,35.3,0L249.3,219.4z M519.8,63.6l-39.7-39.7c-9.7-9.7-25.6-9.7-35.3,0 l-34.4,34.4c27.5,23,49.9,51.8,65.5,84.5l43.9-43.9C529.6,89.2,529.6,73.3,519.8,63.6z M412.5,250c0,89.8-72.8,162.5-162.5,162.5 S87.5,339.8,87.5,250S160.2,87.5,250,87.5c36.9,0,70.9,12.3,98.2,33.1l62.2-62.2C367,21.9,311.1,0,250,0C111.9,0,0,111.9,0,250 s111.9,250,250,250s250-111.9,250-250c0-38.3-8.7-74.7-24.1-107.2L407.8,211C410.8,223.5,412.5,236.6,412.5,250z" />
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-ring`} x1="0" y1="0" x2="500" y2="500" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#38BDF8" />
                <stop offset="50%" stopColor="#3B82F6" />
                <stop offset="100%" stopColor="#1D4ED8" />
              </linearGradient>
              <linearGradient id={`${id}-check`} x1="348" y1="58" x2="475" y2="211" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#1D4ED8" />
                <stop offset="100%" stopColor="#1E3A8A" />
              </linearGradient>
            </defs>
            <polygon fill={`url(#${id}-check)`} points="410.4,58.3 368.8,81.2 348.2,120.6 368.8,168.8 407.8,211 450,187.5 475.9,142.8 450,87.5" />
            <path fill={`url(#${id}-ring)`} d="M249.3,219.4l98.9-98.9c29.1,22.1,50.5,53.8,59.6,90.4L272.1,346.7c-12.2,12.2-32,12.2-44.2,0l-91.5-91.5 c-9.8-9.8-9.8-25.6,0-35.3l39-39c9.8-9.8,25.6-9.8,35.3,0L249.3,219.4z M519.8,63.6l-39.7-39.7c-9.7-9.7-25.6-9.7-35.3,0 l-34.4,34.4c27.5,23,49.9,51.8,65.5,84.5l43.9-43.9C529.6,89.2,529.6,73.3,519.8,63.6z M412.5,250c0,89.8-72.8,162.5-162.5,162.5 S87.5,339.8,87.5,250S160.2,87.5,250,87.5c36.9,0,70.9,12.3,98.2,33.1l62.2-62.2C367,21.9,311.1,0,250,0C111.9,0,0,111.9,0,250 s111.9,250,250,250s250-111.9,250-250c0-38.3-8.7-74.7-24.1-107.2L407.8,211C410.8,223.5,412.5,236.6,412.5,250z" />
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Google "G"
  Search: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('gsearch');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 28 28" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="0.4" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path fill="rgba(255, 255, 255, 0.85)" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"/>
            <path fill="rgba(255, 255, 255, 0.45)" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.34 24 12 24z"/>
            <path fill="rgba(255, 255, 255, 0.60)" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.14-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.15z"/>
            <path fill="rgba(255, 255, 255, 0.75)" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"/>
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-top`} x1="1" y1="8" x2="18" y2="2" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FBBC05" />
                <stop offset="35%" stopColor="#EA4335" />
                <stop offset="100%" stopColor="#EF4444" />
              </linearGradient>
              <linearGradient id={`${id}-left`} x1="2" y1="6" x2="6" y2="20" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#EA4335" />
                <stop offset="50%" stopColor="#FBBC05" />
                <stop offset="100%" stopColor="#34A853" />
              </linearGradient>
              <linearGradient id={`${id}-bottom`} x1="2" y1="18" x2="20" y2="22" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FACC15" />
                <stop offset="45%" stopColor="#34A853" />
                <stop offset="100%" stopColor="#2563EB" />
              </linearGradient>
              <linearGradient id={`${id}-right`} x1="12" y1="10" x2="23" y2="21" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="55%" stopColor="#4285F4" />
                <stop offset="100%" stopColor="#1D4ED8" />
              </linearGradient>
            </defs>
            <path fill={`url(#${id}-right)`} d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"/>
            <path fill={`url(#${id}-bottom)`} d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.34 24 12 24z"/>
            <path fill={`url(#${id}-left)`} d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.14-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.15z"/>
            <path fill={`url(#${id}-top)`} d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"/>
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Security Shield
  Security: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('sec');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 26 26" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="0.4" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path fill="rgba(255, 255, 255, 0.50)" d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/>
            <path fill="rgba(255, 255, 255, 0.70)" d="M12 1v22c5.16-1.26 9-6.45 9-12V5l-9-4z"/>
            <path fill="rgba(255, 255, 255, 0.95)" stroke="none" d="M12 6a3 3 0 0 0-3 3v2H8v6h8v-6h-1V9a3 3 0 0 0-3-3zm0 2a1 1 0 0 1 1 1v2h-2V9a1 1 0 0 1 1-1z"/>
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-l`} x1="3" y1="1" x2="15" y2="23" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="100%" stopColor="#1D4ED8" />
              </linearGradient>
              <linearGradient id={`${id}-r`} x1="12" y1="1" x2="21" y2="23" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#3B82F6" />
                <stop offset="100%" stopColor="#1E40AF" />
              </linearGradient>
            </defs>
            <path fill={`url(#${id}-l)`} d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/>
            <path fill={`url(#${id}-r)`} d="M12 1v22c5.16-1.26 9-6.45 9-12V5l-9-4z"/>
            <path fill="#FFFFFF" d="M12 6a3 3 0 0 0-3 3v2H8v6h8v-6h-1V9a3 3 0 0 0-3-3zm0 2a1 1 0 0 1 1 1v2h-2V9a1 1 0 0 1 1-1z"/>
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Google Contacts
  Contacts: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('contacts');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-40 -40 580 580" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.75)" strokeWidth="6" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path fill="rgba(255, 255, 255, 0.50)" d="M199 244c-89 0-161 71-161 160v67c0 16 13 29 29 29h77l77-256z"/>
            <path fill="rgba(255, 255, 255, 0.40)" d="M462 349c0-58-48-105-106-105h-77v256h77c58 0 106-47 106-106"/>
            <path fill="rgba(255, 255, 255, 0.70)" d="M115 349c0-58 48-105 106-105h58c58 0 106 47 106 105v45c0 59-48 106-106 106H144c-16 0-29-13-29-29z"/>
            <circle cx="250" cy="99.4" r="99.4" fill="rgba(255, 255, 255, 0.90)"/>
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-main`} x1="115" y1="0" x2="385" y2="500" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="50%" stopColor="#2563EB" />
                <stop offset="100%" stopColor="#1E3A8A" />
              </linearGradient>
            </defs>
            <path fill="#93C5FD" d="M199 244c-89 0-161 71-161 160v67c0 16 13 29 29 29h77l77-256z"/>
            <path fill="#60A5FA" d="M462 349c0-58-48-105-106-105h-77v256h77c58 0 106-47 106-106"/>
            <path fill={`url(#${id}-main)`} d="M115 349c0-58 48-105 106-105h58c58 0 106 47 106 105v45c0 59-48 106-106 106H144c-16 0-29-13-29-29z"/>
            <circle cx="250" cy="99.4" r="99.4" fill={`url(#${id}-main)`}/>
          </>
        )}
      </svg>
    );
  },

  // 2025 Gradient Settings
  Settings: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('settings');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 26 26" className={className} {...props}>
        {isGlass ? (
          <path fill="rgba(255, 255, 255, 0.75)" stroke="rgba(255, 255, 255, 0.85)" strokeWidth="0.4" strokeLinejoin="round" vectorEffect="non-scaling-stroke" d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-g`} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="100%" stopColor="#2563EB" />
              </linearGradient>
            </defs>
            <path fill={`url(#${id}-g)`} d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>
          </>
        )}
      </svg>
    );
  },

  // Google 9-dots App Launcher (Waffle)
  AppsGrid: ({ className = '', glass = false, ...props }: IconProps) => {
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className={className} fill="currentColor" {...props}>
        <g className={isGlass ? "glass-dots" : ""} fill={isGlass ? "rgba(255, 255, 255, 0.85)" : "currentColor"} stroke={isGlass ? "rgba(255, 255, 255, 0.9)" : "none"} strokeWidth={isGlass ? 0.3 : 0} vectorEffect="non-scaling-stroke">
          <circle cx="6" cy="6" r="2"/>
          <circle cx="12" cy="6" r="2"/>
          <circle cx="18" cy="6" r="2"/>
          <circle cx="6" cy="12" r="2"/>
          <circle cx="12" cy="12" r="2"/>
          <circle cx="18" cy="12" r="2"/>
          <circle cx="6" cy="18" r="2"/>
          <circle cx="12" cy="18" r="2"/>
          <circle cx="18" cy="18" r="2"/>
        </g>
      </svg>
    );
  },

  // 2025 Gradient Google Chat
  Chat: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('chat');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 104 104" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.78)" strokeWidth="1.4" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <path fill="rgba(255, 255, 255, 0.45)" d="M18 12h44c6.6 0 12 5.4 12 12v28c0 6.6-5.4 12-12 12H30L12 80V24c0-6.6 5.4-12 12-12z" />
            <path fill="rgba(255, 255, 255, 0.75)" d="M34 30h44c6.6 0 12 5.4 12 12v28c0 6.6-5.4 12-12 12H46l-18 12V42c0-6.6 5.4-12 12-12z" />
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-back`} x1="10" y1="10" x2="72" y2="72" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#34D399" />
                <stop offset="100%" stopColor="#059669" />
              </linearGradient>
              <linearGradient id={`${id}-front`} x1="28" y1="28" x2="90" y2="90" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#10B981" />
                <stop offset="60%" stopColor="#00AC47" />
                <stop offset="100%" stopColor="#047857" />
              </linearGradient>
            </defs>
            <path fill={`url(#${id}-back)`} d="M20 10h44c6.6 0 12 5.4 12 12v24c0 6.6-5.4 12-12 12H32L14 72V22c0-6.6 5.4-12 12-12z" />
            <path fill="#00832D" d="M28 30h40c4.4 0 8 3.6 8 8v20H32l-4 3V30z" opacity="0.55" />
            <path fill={`url(#${id}-front)`} d="M34 28h44c6.6 0 12 5.4 12 12v26c0 6.6-5.4 12-12 12H46L28 90V40c0-6.6 5.4-12 12-12z" />
            <rect x="44" y="45" width="32" height="5.5" rx="2.75" fill="#FFFFFF" opacity="0.95" />
            <rect x="44" y="56.5" width="22" height="5.5" rx="2.75" fill="#FFFFFF" opacity="0.88" />
          </>
        )}
      </svg>
    );
  },

  // Unified Multi-Account Hub (Mail + Calendar + Chat)
  UnifiedHub: ({ className = '', glass = false, ...props }: IconProps) => {
    const id = useSafeId('hub');
    const isGlass = Boolean(glass);
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" className={className} {...props}>
        {isGlass ? (
          <g className="glass-paths" stroke="rgba(255, 255, 255, 0.8)" strokeWidth="1.4" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
            <rect x="10" y="10" width="34" height="34" rx="10" fill="rgba(255,255,255,0.72)" />
            <rect x="52" y="10" width="34" height="34" rx="10" fill="rgba(255,255,255,0.52)" />
            <rect x="10" y="52" width="34" height="34" rx="10" fill="rgba(255,255,255,0.52)" />
            <rect x="52" y="52" width="34" height="34" rx="10" fill="rgba(255,255,255,0.82)" />
          </g>
        ) : (
          <>
            <defs>
              <linearGradient id={`${id}-tl`} x1="10" y1="10" x2="44" y2="44" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="100%" stopColor="#2563EB" />
              </linearGradient>
              <linearGradient id={`${id}-tr`} x1="52" y1="10" x2="86" y2="44" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#F87171" />
                <stop offset="100%" stopColor="#EA4335" />
              </linearGradient>
              <linearGradient id={`${id}-bl`} x1="10" y1="52" x2="44" y2="86" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FBBF24" />
                <stop offset="100%" stopColor="#F59E0B" />
              </linearGradient>
              <linearGradient id={`${id}-br`} x1="52" y1="52" x2="86" y2="86" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#34D399" />
                <stop offset="100%" stopColor="#059669" />
              </linearGradient>
            </defs>
            <rect x="10" y="10" width="34" height="34" rx="10" fill={`url(#${id}-tl)`} />
            <rect x="52" y="10" width="34" height="34" rx="10" fill={`url(#${id}-tr)`} />
            <rect x="10" y="52" width="34" height="34" rx="10" fill={`url(#${id}-bl)`} />
            <rect x="52" y="52" width="34" height="34" rx="10" fill={`url(#${id}-br)`} />
            <circle cx="48" cy="48" r="11" fill="#FFFFFF" />
            <circle cx="48" cy="48" r="5.5" fill="#2563EB" />
          </>
        )}
      </svg>
    );
  },

  GmailGlass: (props: IconProps) => <GoogleIcons.Gmail {...props} />,
  DriveGlass: (props: IconProps) => <GoogleIcons.Drive {...props} />,
  DocsGlass: (props: IconProps) => <GoogleIcons.Docs {...props} />,
  SheetsGlass: (props: IconProps) => <GoogleIcons.Sheets {...props} />,
  SlidesGlass: (props: IconProps) => <GoogleIcons.Slides {...props} />,
  FormsGlass: (props: IconProps) => <GoogleIcons.Forms {...props} />,
  MeetGlass: (props: IconProps) => <GoogleIcons.Meet {...props} />,
  ChatGlass: (props: IconProps) => <GoogleIcons.Chat {...props} />,
};