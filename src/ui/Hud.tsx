import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
// The island's own controls, laid out as isle23's HUD is (its Hud.js): a small round menu button top-left that
// shows and hides the interface (hidden by default), the mode buttons, the settings column, and the play
// controls, which never hide: the stick and the run button on foot, the hold pads at the helm.

export type Mode = "survey" | "walk" | "boat" | "dive";

// Quality tiers, lightest first: [engine name, label, what it is].
export const QUALITIES: [string, string, string][] = [
  ["lower", "Light", "Lightest: for phones"],
  ["low", "Balanced", "Balanced"],
  ["medium", "High", "High detail"],
  ["high", "Ultra", "Everything on"],
];
// Sea states, calmest first: storm (0..1), wave height (x), rain and cloud (0..1), mist (0..1).
export const SEA_PRESETS: Record<string, { storm: number; wave: number; weather: number; mist: number }> = {
  Calm: { storm: 0.02, wave: 0.6, weather: 0.05, mist: 0.12 },
  Breezy: { storm: 0.12, wave: 1, weather: 0.2, mist: 0.22 },
  Choppy: { storm: 0.45, wave: 1.5, weather: 0.5, mist: 0.34 },
  Storm: { storm: 0.9, wave: 2.2, weather: 0.9, mist: 0.55 },
};
export const SEA_PRESET_ORDER = ["Calm", "Breezy", "Choppy", "Storm"];

export function formatTimeOfDay(h: number) {
  const t = ((h % 24) + 24) % 24;
  let hh = Math.floor(t), mm = Math.round((t - hh) * 60);
  if (mm === 60) { mm = 0; hh = (hh + 1) % 24; }
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}
const percent = (v: number) => `${Math.round(v * 100)}%`;

// A button that holds something for as long as it is pressed.
function Hold({ id, label, className, onHold, children, k }: { id?: string; label: string; className?: string; onHold: (on: boolean) => void; children: ReactNode; k?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const held = useRef(false);
  const set = (on: boolean) => {
    if (held.current === on) return;
    held.current = on;
    ref.current?.classList.toggle("held", on);
    onHold(on);
  };
  useEffect(() => () => { if (held.current) onHold(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button
      ref={ref}
      id={id}
      data-k={k}
      aria-label={label}
      title={label}
      className={className}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        set(true);
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onLostPointerCapture={() => set(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}

// The analog stick: x right, y forward, each -1..1; speed follows the push.
function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const pointer = useRef<number | null>(null);
  const place = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = base.current!.getBoundingClientRect();
    const reach = r.width * 0.36;
    let dx = (e.clientX - (r.left + r.width / 2)) / reach;
    let dy = (e.clientY - (r.top + r.height / 2)) / reach;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    if (knob.current) knob.current.style.transform = `translate(calc(-50% + ${dx * reach}px), calc(-50% + ${dy * reach}px))`;
    const dead = Math.min(1, m) < 0.16;
    onMove(dead ? 0 : dx, dead ? 0 : -dy);
  };
  const release = () => {
    if (pointer.current === null) return;
    pointer.current = null;
    if (knob.current) knob.current.style.transform = "translate(-50%, -50%)";
    onMove(0, 0);
  };
  useEffect(() => () => onMove(0, 0), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div
      id="joystick"
      ref={base}
      role="application"
      aria-label="Move"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        pointer.current = e.pointerId;
        place(e);
      }}
      onPointerMove={(e) => { if (pointer.current === e.pointerId) place(e); }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="joy-knob" ref={knob} />
    </div>
  );
}

function Slider({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  return (
    <div className="hud-slider">
      <label>
        <span>{label}</span>
        <span className="hud-val">{show}</span>
      </label>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export type HudProps = {
  open: boolean;
  onToggle: () => void;
  fps: number;
  mode: Mode | string;
  onMode: (mode: Mode) => void;
  quality: string;
  onQuality: (q: string) => void;
  island: string;
  hour: number;
  onHour: (h: number) => void;
  playing: boolean;
  onPlaying: (on: boolean) => void;
  storm: number;
  onStorm: (v: number) => void;
  wave: number;
  onWave: (v: number) => void;
  weather: number;
  onWeather: (v: number) => void;
  mist: number;
  onMist: (v: number) => void;
  preset: string;
  onPreset: (name: string) => void;
  camera: string;
  cameras: string[];
  onCamera: (name?: string) => void;
  vegetation: boolean;
  onVegetation: (on: boolean) => void;
  muted: boolean;
  onMuted: () => void;
  onNewIsland: () => void;
  boat: { knots: number; throttle: number; capsized: boolean };
  onRight: () => void;
  onMove: (x: number, y: number) => void;
  onRun: (on: boolean) => void;
  onKey: (code: string, on: boolean) => void;
  // the map (or another sheet) is up: the play controls stand back
  covered: boolean;
};

export function Hud(p: HudProps) {
  const fpsClass = p.fps < 28 ? "low" : p.fps < 45 ? "warn" : "";
  // the lever: ahead fills to the right of the centre mark, astern to the left
  const thr = p.boat.throttle;
  const bar = thr >= 0 ? { left: "50%", width: `${Math.min(1, thr / 8) * 50}%` } : { left: `${50 - Math.min(1, -thr / 3) * 50}%`, width: `${Math.min(1, -thr / 3) * 50}%` };
  const afoot = p.mode === "walk" || p.mode === "dive";
  return (
    <>
      {/* round menu button, top-left — always visible */}
      <button id="menu-btn" aria-label="Show or hide the interface" aria-expanded={p.open} onClick={p.onToggle}>
        {p.open ? "✕" : "☰"}
      </button>
      {/* always-visible live FPS counter next to the menu button */}
      <div id="fps-counter" className={fpsClass} aria-label="Frames per second">
        <span className="fps-dot" />
        <span className="fps-text">{p.fps > 0 ? Math.round(p.fps) : "--"} FPS</span>
      </div>

      {p.open && (
        <div id="hud">
          <div className="hud-top">
            <div className="hud-modes">
              <button data-mode="look" className={p.mode === "survey" ? "on" : ""} onClick={() => p.onMode("survey")}>Look</button>
              <button data-mode="walk" className={afoot ? "on" : ""} onClick={() => p.onMode("walk")}>Walk</button>
              <button data-mode="boat" className={p.mode === "boat" ? "on" : ""} onClick={() => p.onMode("boat")}>Boat</button>
            </div>
          </div>
          <div className="hud-side">
            <div className="hud-group-label">Quality</div>
            <div className="hud-quality">
              {QUALITIES.map(([q, label, title]) => (
                <button key={q} data-q={q} title={title} className={p.quality === q ? "on" : ""} onClick={() => p.onQuality(q)}>{label}</button>
              ))}
            </div>
            <div className="hud-note">{p.island}</div>

            <div className="hud-group-label">Sun &amp; time</div>
            <Slider label="Time of day" value={p.hour} min={0} max={24} step={0.05} show={formatTimeOfDay(p.hour)} onChange={p.onHour} />
            <button className={"hud-wide-btn" + (p.playing ? " on" : "")} onClick={() => p.onPlaying(!p.playing)}>{p.playing ? "Time is running · pause" : "Time is paused · run"}</button>

            <div className="hud-group-label">Weather</div>
            <div className="hud-presets">
              {SEA_PRESET_ORDER.map((name) => (
                <button key={name} className={p.preset === name ? "on" : ""} onClick={() => p.onPreset(name)}>{name}</button>
              ))}
            </div>
            <Slider label="Wind & storm" value={p.storm} min={0} max={1} step={0.01} show={percent(p.storm)} onChange={p.onStorm} />
            <Slider label="Wave height" value={p.wave} min={0.2} max={2.5} step={0.01} show={`${p.wave.toFixed(2)} ×`} onChange={p.onWave} />
            <Slider label="Rain & cloud" value={p.weather} min={0} max={1} step={0.01} show={percent(p.weather)} onChange={p.onWeather} />
            <Slider label="Mist" value={p.mist} min={0} max={1} step={0.01} show={percent(p.mist)} onChange={p.onMist} />

            <div className="hud-group-label">Boat camera</div>
            <div className="hud-presets">
              {p.cameras.map((name) => (
                <button key={name} className={p.camera === name ? "on" : ""} onClick={() => p.onCamera(name)}>{name}</button>
              ))}
            </div>

            <div className="hud-group-label">World</div>
            <button className={"hud-wide-btn" + (p.vegetation ? " on" : "")} onClick={() => p.onVegetation(!p.vegetation)}>{p.vegetation ? "Plants · on" : "Plants · off"}</button>
            <button className={"hud-wide-btn" + (!p.muted ? " on" : "")} onClick={p.onMuted}>{p.muted ? "Sound · off" : "Sound · on"}</button>
            <button className="hud-wide-btn" onClick={p.onNewIsland}>Raise another island</button>

            <div className="hud-hint">
              WASD move · mouse look · Space jump · Shift run · under water E / Q rise and sink
              <br />1 Look · 2 Walk · 3 Boat · H interface · V boat camera · T run/pause time · X dive · M map · F full screen
            </div>
          </div>
        </div>
      )}

      {/* at the helm: the speed and the lever, and a chip for the camera (or to right a capsized boat) */}
      {p.mode === "boat" && (
        <div id="hud-gauge" aria-label="Speed">
          <strong>{p.boat.knots.toFixed(1)}</strong>
          <small>kn</small>
          <span className="hud-thr"><i style={bar} /></span>
        </div>
      )}
      {p.mode === "boat" && !p.covered && (
        p.boat.capsized ? (
          <button id="hud-prompt" className="alert" onClick={p.onRight}>R&nbsp;&nbsp;Right the boat</button>
        ) : (
          <button id="hud-prompt" onClick={() => p.onCamera()} title="Change the boat camera (V)">V&nbsp;&nbsp;camera · {p.camera}</button>
        )
      )}

      {/* play controls — never hidden with the HUD */}
      {afoot && !p.covered && <Joystick onMove={p.onMove} />}
      {p.mode === "walk" && !p.covered && (
        <Hold id="btn-run" label="Hold to run" onHold={p.onRun}>»</Hold>
      )}
      {p.mode === "boat" && !p.covered && (
        <div id="boat-pads">
          <div className="pad-left">
            <Hold k="ArrowLeft" label="Steer left" onHold={(on) => p.onKey("ArrowLeft", on)}>◀</Hold>
            <Hold k="ArrowRight" label="Steer right" onHold={(on) => p.onKey("ArrowRight", on)}>▶</Hold>
          </div>
          <div className="pad-right">
            <Hold k="ArrowUp" label="Throttle ahead" onHold={(on) => p.onKey("ArrowUp", on)}>▲</Hold>
            <Hold k="ArrowDown" label="Throttle astern" onHold={(on) => p.onKey("ArrowDown", on)}>▼</Hold>
          </div>
        </div>
      )}
    </>
  );
}

export function Loader({ show, veil, text, progress, error, onRetry }: { show: boolean; veil?: boolean; text: string; progress?: number; error?: string | null; onRetry?: () => void }) {
  return (
    <div id="loader" className={(show ? "" : "gone") + (veil ? " veil" : "")} aria-hidden={!show} role="status">
      <div className="brand">ISLAND</div>
      <div className="tag">ISLANDS · LAKES · RIVERS · WETLANDS</div>
      {error ? (
        <div className="err">
          The island could not be drawn here: {error}
          <br />
          {onRetry && <button onClick={onRetry}>Try the lightest quality</button>}
        </div>
      ) : (
        <>
          <div id="loader-text">{text}</div>
          {progress !== undefined && (
            <div className="bar" aria-hidden="true"><i style={{ width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` }} /></div>
          )}
        </>
      )}
    </div>
  );
}
