import React, { useEffect, useRef, useState } from 'react';
import { Renderer, Program, Mesh, Color, Triangle } from 'ogl';

const NOISE_GLSL = `
vec3 permute(vec3 x) {
  return mod(((x * 34.0) + 1.0) * x, 289.0);
}

float snoise(vec2 v){
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m; m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0*a0 + h*h);
  vec3 g;
  g.x  = a0.x  * x0.x  + h.x  * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
`;

const FRAG_BODY = `
  vec2 uv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
  vec3 rampColor = uv.x < 0.5
    ? mix(uColorStops[0], uColorStops[1], uv.x * 2.0)
    : mix(uColorStops[1], uColorStops[2], (uv.x - 0.5) * 2.0);

  float n = snoise(vec2(uv.x * 2.0 + uTime * 0.1, uTime * 0.25)) * 0.5 * uAmplitude;
  float height = exp(n);
  height = (uv.y * 2.0 - height + 0.25);
  float intensity = 0.7 * height;

  float midPoint = 0.20;
  float auroraAlpha = smoothstep(midPoint - uBlend * 0.5, midPoint + uBlend * 0.5, intensity);
  auroraAlpha = clamp(auroraAlpha, 0.0, 1.0);

  vec3 baseTone = mix(vec3(1.0), vec3(0.0), uDarkMode);
  float colorMix = clamp(intensity, 0.0, 1.0);
  vec3 auroraColor = mix(baseTone, rampColor, colorMix);
`;

const VERT_GL2 = `#version 300 es
in vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const FRAG_GL2 = `#version 300 es
precision highp float;

uniform float uTime;
uniform float uAmplitude;
uniform vec3 uColorStops[3];
uniform vec2 uResolution;
uniform float uBlend;
uniform float uDarkMode;

out vec4 fragColor;
${NOISE_GLSL}
void main() {
${FRAG_BODY}
  fragColor = vec4(auroraColor * auroraAlpha, auroraAlpha);
}
`;

const VERT_GL1 = `
attribute vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const FRAG_GL1 = `
precision mediump float;

uniform float uTime;
uniform float uAmplitude;
uniform vec3 uColorStops[3];
uniform vec2 uResolution;
uniform float uBlend;
uniform float uDarkMode;
${NOISE_GLSL}
void main() {
${FRAG_BODY}
  gl_FragColor = vec4(auroraColor * auroraAlpha, auroraAlpha);
}
`;

interface AuroraProps {
  colorStops?: string[];
  amplitude?: number;
  blend?: number;
  time?: number;
  speed?: number;
  darkMode?: boolean;
  paused?: boolean;
}

const DEFAULT_COLOR_STOPS = ['#4285F4', '#34A853', '#EA4335'];
const TARGET_FRAME_MS = 1000 / 30; // Smooth 30 FPS ambient wave cuts GPU/compositor load in half

function parseColorStops(stops: string[]): number[][] {
  const normalized = [
    stops[0] || DEFAULT_COLOR_STOPS[0],
    stops[1] || DEFAULT_COLOR_STOPS[1],
    stops[2] || DEFAULT_COLOR_STOPS[2],
  ];
  return normalized.map((hex) => {
    try {
      const c = new Color(hex);
      return [c.r, c.g, c.b];
    } catch {
      return [0.26, 0.52, 0.96];
    }
  });
}

const Aurora = React.memo(function Aurora(props: AuroraProps) {
  const {
    colorStops = DEFAULT_COLOR_STOPS,
    amplitude = 1.0,
    blend = 0.5,
    speed = 1.0,
    darkMode = false,
    paused = false,
  } = props;

  const ctnDom = useRef<HTMLDivElement>(null);
  const resumeLoopRef = useRef<(() => void) | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  // Store mutable animation targets in a ref so React state/prop updates
  // never trigger WebGL context recreation or per-frame heap allocations.
  const stateRef = useRef({
    amplitude,
    blend,
    speed,
    time: props.time,
    darkMode: darkMode ? 1.0 : 0.0,
    paused,
    colorStopsKey: colorStops.join(','),
    parsedStops: parseColorStops(colorStops),
    stopsDirty: false,
  });

  // Update ref targets synchronously on prop change without re-running WebGL effect
  const nextStopsKey = colorStops.join(',');
  if (stateRef.current.colorStopsKey !== nextStopsKey) {
    stateRef.current.colorStopsKey = nextStopsKey;
    stateRef.current.parsedStops = parseColorStops(colorStops);
    stateRef.current.stopsDirty = true;
  }
  stateRef.current.amplitude = amplitude;
  stateRef.current.blend = blend;
  stateRef.current.speed = speed;
  stateRef.current.time = props.time;
  stateRef.current.darkMode = darkMode ? 1.0 : 0.0;
  stateRef.current.paused = paused;

  useEffect(() => {
    resumeLoopRef.current?.();
  }, [paused, darkMode, amplitude, blend, speed, nextStopsKey]);

  useEffect(() => {
    const ctn = ctnDom.current;
    if (!ctn) return;

    let renderer: Renderer | null = null;
    let gl: Renderer['gl'] | null = null;
    let program: Program | null = null;
    let mesh: Mesh | null = null;
    let contextLost = false;
    let disposed = false;

    const failGracefully = () => {
      if (disposed) return;
      disposed = true;
      resumeLoopRef.current = null;
      if (gl && gl.canvas && gl.canvas.parentNode === ctn) {
        try {
          ctn.removeChild(gl.canvas);
        } catch {
          // Ignore DOM cleanup errors
        }
      }
      setWebglFailed(true);
    };

    try {
      renderer = new Renderer({
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        dpr: 1,
        powerPreference: 'low-power',
      });
      gl = renderer.gl;
      if (!gl || (typeof gl.isContextLost === 'function' && gl.isContextLost())) {
        failGracefully();
        return;
      }

      gl.clearColor(0, 0, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.canvas.style.backgroundColor = 'transparent';
      gl.canvas.style.width = '100%';
      gl.canvas.style.height = '100%';
      gl.canvas.style.display = 'block';

      const geometry = new Triangle(gl);
      if (geometry.attributes.uv) delete geometry.attributes.uv;

      const resolutionBuffer = new Float32Array([ctn.offsetWidth || 1, ctn.offsetHeight || 1]);
      const useWebgl2 = Boolean((renderer as unknown as { isWebgl2?: boolean }).isWebgl2);

      program = new Program(gl, {
        vertex: useWebgl2 ? VERT_GL2 : VERT_GL1,
        fragment: useWebgl2 ? FRAG_GL2 : FRAG_GL1,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uAmplitude: { value: stateRef.current.amplitude },
          uColorStops: { value: stateRef.current.parsedStops },
          uResolution: { value: resolutionBuffer },
          uBlend: { value: stateRef.current.blend },
          uDarkMode: { value: stateRef.current.darkMode },
        },
      });

      if (!program.program || !gl.getProgramParameter(program.program, gl.LINK_STATUS)) {
        failGracefully();
        return;
      }

      mesh = new Mesh(gl, { geometry, program });
      ctn.appendChild(gl.canvas);

      let lastWidth = 0;
      let lastHeight = 0;
      const resize = () => {
        if (!ctn || !renderer || !gl || contextLost || disposed) return;
        if (typeof gl.isContextLost === 'function' && gl.isContextLost()) return;
        const width = ctn.offsetWidth;
        const height = ctn.offsetHeight;
        if (width === 0 || height === 0 || (width === lastWidth && height === lastHeight)) return;
        lastWidth = width;
        lastHeight = height;
        try {
          renderer.setSize(width, height);
          resolutionBuffer[0] = width;
          resolutionBuffer[1] = height;
        } catch {
          failGracefully();
        }
      };

      const resizeObserver = typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(resize)
        : null;
      if (resizeObserver) {
        resizeObserver.observe(ctn);
      } else {
        window.addEventListener('resize', resize, { passive: true });
      }
      resize();

      let animateId = 0;
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      let isRunning = false;
      let currentDark = stateRef.current.darkMode;
      let currentAmplitude = stateRef.current.amplitude;
      let currentBlend = stateRef.current.blend;
      let accumulatedTime = 0;
      let lastFrameTime = performance.now();
      let lastRenderTime = 0;

      const renderSingleFrame = (now: number, dt: number) => {
        if (disposed || contextLost || !renderer || !gl || !program || !mesh) return;
        if (typeof gl.isContextLost === 'function' && gl.isContextLost()) {
          contextLost = true;
          return;
        }

        const s = stateRef.current;

        // Smooth exponential interpolation for theme, amplitude, and blend
        const smoothFactor = prefersReducedMotion ? 1.0 : 1.0 - Math.exp(-dt * 8.0);
        currentDark += (s.darkMode - currentDark) * smoothFactor;
        if (Math.abs(s.darkMode - currentDark) < 0.0005) currentDark = s.darkMode;

        currentAmplitude += (s.amplitude - currentAmplitude) * smoothFactor;
        currentBlend += (s.blend - currentBlend) * smoothFactor;

        if (s.time !== undefined) {
          accumulatedTime = s.time * s.speed * 0.1;
        } else if (!prefersReducedMotion) {
          accumulatedTime += dt * s.speed;
        }

        program.uniforms.uTime.value = accumulatedTime;
        program.uniforms.uAmplitude.value = currentAmplitude;
        program.uniforms.uBlend.value = currentBlend;
        program.uniforms.uDarkMode.value = currentDark;

        if (s.stopsDirty) {
          program.uniforms.uColorStops.value = s.parsedStops;
          s.stopsDirty = false;
        }

        lastRenderTime = now;
        try {
          renderer.render({ scene: mesh });
        } catch {
          isRunning = false;
          cancelAnimationFrame(animateId);
          animateId = 0;
          failGracefully();
        }
      };

      const update = (now: number) => {
        if (!isRunning || disposed || contextLost) return;
        if (document.hidden || stateRef.current.paused || prefersReducedMotion) {
          isRunning = false;
          animateId = 0;
          return;
        }
        animateId = requestAnimationFrame(update);
        if (now - lastRenderTime < TARGET_FRAME_MS) return;

        const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) * 0.001));
        lastFrameTime = now;
        renderSingleFrame(now, dt);
      };

      const syncLoopState = () => {
        if (disposed || contextLost) return;
        const shouldRun = !document.hidden && !stateRef.current.paused && !prefersReducedMotion;
        if (!shouldRun) {
          if (isRunning) {
            isRunning = false;
            cancelAnimationFrame(animateId);
            animateId = 0;
          }
          // Still paint one crisp frame if reduced motion changed theme/colors while visible
          if (prefersReducedMotion && !document.hidden && !stateRef.current.paused) {
            renderSingleFrame(performance.now(), 0.016);
          }
          return;
        }
        if (!isRunning) {
          isRunning = true;
          lastFrameTime = performance.now();
          lastRenderTime = 0;
          animateId = requestAnimationFrame(update);
        }
      };

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        contextLost = true;
        isRunning = false;
        cancelAnimationFrame(animateId);
        animateId = 0;
      };

      const handleContextRestored = () => {
        contextLost = false;
        if (!disposed) {
          resize();
          renderSingleFrame(performance.now(), 0.016);
          syncLoopState();
        }
      };

      gl.canvas.addEventListener('webglcontextlost', handleContextLost, false);
      gl.canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

      resumeLoopRef.current = syncLoopState;
      renderSingleFrame(performance.now(), 0.016);
      syncLoopState();

      document.addEventListener('visibilitychange', syncLoopState);

      return () => {
        disposed = true;
        resumeLoopRef.current = null;
        isRunning = false;
        cancelAnimationFrame(animateId);
        document.removeEventListener('visibilitychange', syncLoopState);
        if (gl?.canvas) {
          gl.canvas.removeEventListener('webglcontextlost', handleContextLost, false);
          gl.canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
        }
        if (resizeObserver) {
          resizeObserver.disconnect();
        } else {
          window.removeEventListener('resize', resize);
        }
        if (ctn && gl?.canvas && gl.canvas.parentNode === ctn) {
          ctn.removeChild(gl.canvas);
        }
        try {
          if (gl && !(typeof gl.isContextLost === 'function' && gl.isContextLost())) {
            const ext = gl.getExtension('WEBGL_lose_context');
            if (ext) ext.loseContext();
          }
        } catch {
          // Ignore WebGL cleanup errors on teardown
        }
      };
    } catch {
      failGracefully();
      return;
    }
  }, []);

  if (webglFailed) {
    const c0 = colorStops[0] || DEFAULT_COLOR_STOPS[0];
    const c1 = colorStops[1] || DEFAULT_COLOR_STOPS[1];
    const c2 = colorStops[2] || DEFAULT_COLOR_STOPS[2];
    const bgStyle: React.CSSProperties = {
      background: darkMode
        ? `radial-gradient(ellipse 80% 60% at 20% 25%, ${c0}44, transparent 70%), radial-gradient(ellipse 75% 55% at 50% 15%, ${c1}38, transparent 70%), radial-gradient(ellipse 80% 60% at 80% 25%, ${c2}40, transparent 70%)`
        : `radial-gradient(ellipse 80% 60% at 20% 20%, ${c0}33, transparent 70%), radial-gradient(ellipse 75% 55% at 50% 15%, ${c1}2b, transparent 70%), radial-gradient(ellipse 80% 60% at 80% 20%, ${c2}30, transparent 70%)`,
    };
    return <div className="w-full h-full transition-opacity duration-500" style={bgStyle} />;
  }

  return <div ref={ctnDom} className="w-full h-full will-change-transform" />;
});

export default Aurora;