import React, { useState, useEffect, useRef } from 'react';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  RefreshCw,
  Snowflake,
  Sun,
  Thermometer,
  X,
} from 'lucide-react';

interface DayForecast {
  date: string;
  dayName: string;
  code: number;
  max: number;
  min: number;
}

type WeatherKind = 'sun' | 'partly' | 'cloud' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm' | 'unknown';

interface WmoInfo {
  kind: WeatherKind;
  label: string;
}

const WMO: Record<number, WmoInfo> = {
  0:  { kind: 'sun',     label: 'Ensolarado' },
  1:  { kind: 'partly',  label: 'Principalmente limpo' },
  2:  { kind: 'partly',  label: 'Parcialmente nublado' },
  3:  { kind: 'cloud',   label: 'Nublado' },
  45: { kind: 'fog',     label: 'Névoa' },
  48: { kind: 'fog',     label: 'Névoa gelada' },
  51: { kind: 'drizzle', label: 'Chuvisco leve' },
  53: { kind: 'drizzle', label: 'Chuvisco' },
  55: { kind: 'drizzle', label: 'Chuvisco intenso' },
  61: { kind: 'rain',    label: 'Chuva leve' },
  63: { kind: 'rain',    label: 'Chuva' },
  65: { kind: 'rain',    label: 'Chuva forte' },
  71: { kind: 'snow',    label: 'Neve leve' },
  73: { kind: 'snow',    label: 'Neve' },
  75: { kind: 'snow',    label: 'Neve forte' },
  80: { kind: 'drizzle', label: 'Pancadas leves' },
  81: { kind: 'rain',    label: 'Pancadas' },
  82: { kind: 'rain',    label: 'Pancadas fortes' },
  85: { kind: 'snow',    label: 'Neve em pancadas' },
  86: { kind: 'snow',    label: 'Neve forte em pancadas' },
  95: { kind: 'storm',   label: 'Trovoada' },
  96: { kind: 'storm',   label: 'Trovoada c/ granizo' },
  99: { kind: 'storm',   label: 'Trovoada c/ granizo' },
};

function getWmo(code: number): WmoInfo {
  if (WMO[code]) return WMO[code];
  const keys = Object.keys(WMO).map(Number).sort((a, b) => b - a);
  const match = keys.find((k) => k <= code);
  return match !== undefined ? WMO[match] : { kind: 'unknown', label: 'Clima local' };
}

function WeatherGlyph({ kind, size = 15, darkMode }: { kind: WeatherKind; size?: number; darkMode: boolean }) {
  switch (kind) {
    case 'sun':
      return <Sun size={size} className="text-amber-400 shrink-0" strokeWidth={2.1} />;
    case 'partly':
      return <CloudSun size={size} className="text-amber-400 shrink-0" strokeWidth={2} />;
    case 'cloud':
      return <Cloud size={size} className={darkMode ? 'text-slate-300 shrink-0' : 'text-slate-500 shrink-0'} strokeWidth={2} />;
    case 'fog':
      return <CloudFog size={size} className={darkMode ? 'text-slate-400 shrink-0' : 'text-slate-500 shrink-0'} strokeWidth={2} />;
    case 'drizzle':
      return <CloudDrizzle size={size} className="text-sky-400 shrink-0" strokeWidth={2} />;
    case 'rain':
      return <CloudRain size={size} className="text-[#0A84FF] shrink-0" strokeWidth={2} />;
    case 'snow':
      return <Snowflake size={size} className="text-cyan-300 shrink-0" strokeWidth={2} />;
    case 'storm':
      return <CloudLightning size={size} className="text-indigo-400 shrink-0" strokeWidth={2} />;
    default:
      return <Thermometer size={size} className={darkMode ? 'text-white/65 shrink-0' : 'text-[#6E6E73] shrink-0'} strokeWidth={2} />;
  }
}

const DAYS_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

interface WeatherWidgetProps {
  darkMode: boolean;
  textColor: string;
  fallbackTemp?: string;
}

export default function WeatherWidget({ darkMode, textColor, fallbackTemp }: WeatherWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [currentTemp, setCurrentTemp] = useState<string | null>(null);
  const [currentCode, setCurrentCode] = useState<number>(0);
  const [location, setLocation] = useState<string>('');
  const [forecast, setForecast] = useState<DayForecast[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const panelRef = useRef<HTMLDivElement>(null);
  const didLoad = useRef(false);

  const loadWeather = () => {
    setLoadState('loading');
    setErrorMsg('');
    if (!navigator.geolocation) {
      setErrorMsg('Geolocalização não suportada');
      setLoadState('error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const { latitude, longitude } = coords;
          const res = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${latitude.toFixed(4)}&longitude=${longitude.toFixed(4)}` +
              `&daily=weathercode,temperature_2m_max,temperature_2m_min&current_weather=true&timezone=auto&forecast_days=7`
          );
          if (!res.ok) throw new Error('API error');
          const json = await res.json();

          const tz: string = json.timezone || '';
          const city = tz.split('/').pop()?.replace(/_/g, ' ') || 'Minha localização';
          setLocation(city);
          setCurrentTemp(`${Math.round(json.current_weather.temperature)}°`);
          setCurrentCode(json.current_weather.weathercode);

          const days: DayForecast[] = (json.daily.time as string[]).map((date: string, i: number) => ({
            date,
            dayName: i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : DAYS_PT[new Date(date + 'T12:00:00').getDay()],
            code: json.daily.weathercode[i],
            max: Math.round(json.daily.temperature_2m_max[i]),
            min: Math.round(json.daily.temperature_2m_min[i]),
          }));
          setForecast(days);
          setLoadState('done');
        } catch {
          setErrorMsg('Não foi possível obter o clima');
          setLoadState('error');
        }
      },
      () => {
        setErrorMsg('Permissão de localização negada');
        setLoadState('error');
      },
      { timeout: 10000 }
    );
  };

  useEffect(() => {
    if (!didLoad.current) {
      didLoad.current = true;
      loadWeather();
    }
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const displayTemp = currentTemp || fallbackTemp || '--°';
  const wmo = getWmo(currentCode);

  const pillClass = `flex items-center gap-2 px-3.5 h-10 glass-control rounded-full text-xs font-medium tracking-[-0.01em] transition-all cursor-pointer select-none tabular-nums ${textColor}`;
  const subColor = darkMode ? 'text-white/50' : 'text-[#6E6E73]';
  const rowHover = darkMode ? 'hover:bg-white/[0.06]' : 'hover:bg-black/[0.035]';

  return (
    <div className="relative hidden md:block" ref={panelRef}>
      <button type="button" onClick={() => setIsOpen((v) => !v)} className={pillClass} aria-label="Previsão do tempo">
        <WeatherGlyph kind={loadState === 'done' ? wmo.kind : 'unknown'} size={15} darkMode={darkMode} />
        <span className="font-semibold">{displayTemp}</span>
        {location && <span className={`${subColor} font-normal`}>· {location}</span>}
      </button>

      {isOpen && (
        <div className="absolute top-12 right-0 w-[304px] glass-popover rounded-[24px] p-4 z-50 apple-modal-enter">
          <div className="flex items-start justify-between mb-3.5">
            <div>
              <h3 className={`text-[15px] font-semibold tracking-[-0.015em] ${textColor}`}>
                {location || 'Previsão do Tempo'}
              </h3>
              {loadState === 'done' && (
                <p className={`text-xs mt-0.5 ${subColor}`}>{wmo.label}</p>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={loadWeather}
                className={`w-7 h-7 rounded-full flex items-center justify-center ${
                  darkMode ? 'hover:bg-white/10 text-white/55 hover:text-white' : 'hover:bg-black/[0.06] text-black/45 hover:text-black'
                } transition-colors`}
                title="Atualizar"
                aria-label="Atualizar previsão"
              >
                <RefreshCw size={13} className={loadState === 'loading' ? 'animate-spin' : ''} />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className={`w-7 h-7 rounded-full flex items-center justify-center ${
                  darkMode ? 'hover:bg-white/10 text-white/55 hover:text-white' : 'hover:bg-black/[0.06] text-black/45 hover:text-black'
                } transition-colors`}
                aria-label="Fechar previsão"
              >
                <X size={13} />
              </button>
            </div>
          </div>

          {loadState === 'loading' && (
            <div className={`text-center py-8 text-xs ${subColor}`}>
              Obtendo localização e clima…
            </div>
          )}

          {loadState === 'error' && (
            <div className="text-center py-6">
              <p className={`text-xs ${subColor} mb-3`}>{errorMsg}</p>
              <button
                type="button"
                onClick={loadWeather}
                className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#0071E3] hover:bg-[#0077ED] text-white transition-colors"
              >
                Tentar novamente
              </button>
            </div>
          )}

          {loadState === 'done' && forecast.length > 0 && (
            <div className="space-y-0.5 tabular-nums">
              {forecast.map((day, i) => {
                const dWmo = getWmo(day.code);
                const isToday = i === 0;
                return (
                  <div
                    key={day.date}
                    className={`flex items-center justify-between py-2 px-3 rounded-xl transition-colors ${rowHover} ${
                      isToday ? (darkMode ? 'bg-white/[0.07]' : 'bg-black/[0.04]') : ''
                    }`}
                  >
                    <span className={`text-xs w-16 ${isToday ? `${textColor} font-semibold` : subColor}`}>
                      {day.dayName}
                    </span>
                    <WeatherGlyph kind={dWmo.kind} size={16} darkMode={darkMode} />
                    <div className="flex items-center gap-3 text-xs min-w-[54px] justify-end">
                      <span className={`font-semibold ${textColor}`}>{day.max}°</span>
                      <span className={subColor}>{day.min}°</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
