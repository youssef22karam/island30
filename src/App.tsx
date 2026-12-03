import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createIslandEngine, IslandAudio } from "./engine/island.js";
import type { EngineState, IslandEngine } from "./engine/island.js";
import { MapPanel } from "./ui/MapPanel";
import { Hud, Loader, SEA_PRESETS, type Mode } from "./ui/Hud";
import { KIND_COLOUR, KIND_LABEL, createExplore, type DiveSpot, type Explore, type PlaceKind, type TeleportOpts, type Underwater } from "./ui/explore";
import { cameras } from "./lib/constants";
import "./styles/isle.css";

// The page over the island: isle23's interface. The island draws itself into #app; over it sit its own controls
// (ui/Hud.tsx: the menu button, the modes, the settings, the stick and the pads) and this overlay: a map, quick
// travel, full screen, and going under.
// (no backdrop blur on these: they are always over the moving canvas, and blurring it behind them cost the compositor every frame)
const chrome = "border border-[rgba(160,200,225,0.3)] bg-[rgba(8,18,28,0.56)] text-[#e8f2f8]";
const ABOVE: Underwater = { under: false, kind: "sea", name: "", depth: 0, bed: 0 };

const initialState: EngineState = {
  loading: true,
  progress: 0,
  label: "Starting",
  mode: "survey",
  island: "",
  place: "",
  fps: 0,
  hour: 16.4,
  depth: 0,
  speed: 0,
  heading: 0,
  hs: 3.8,
  water: "fresh",
  error: null,
  seed: 504,
};

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICON = {
  map: "M9 4 3 6.5v13.5L9 17.5l6 2.5 6-2.5V4L15 6.5 9 4Zm0 0v13.5m6-11V20",
  travel: "M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  dive: "M3 8c2 0 2-1.5 4.5-1.5S10 8 12 8s2-1.5 4.5-1.5S19 8 21 8M12 11v8m-3.5-3 3.5 3.5 3.5-3.5",
  surface: "M3 8c2 0 2-1.5 4.5-1.5S10 8 12 8s2-1.5 4.5-1.5S19 8 21 8M12 20v-8m-3.5 3 3.5-3.5 3.5 3.5",
  full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  window: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  rise: "m6 15 6-6 6 6",
  sink: "m6 9 6 6 6-6",
};
const PLACES: { kind: PlaceKind; label: string }[] = [
  { kind: "beach", label: "Beach" },
  { kind: "lake", label: "Lake" },
  { kind: "river", label: "River" },
  { kind: "swamp", label: "Wetlands" },
];

// Full screen: the standard call, and the prefixed one older Safari has. Where neither exists (iPhone Safari) the
// button is not shown at all.
type FsDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
const fullscreenOn = () => {
  const d = document as FsDocument;
  return !!(d.fullscreenElement ?? d.webkitFullscreenElement);
};
const fullscreenCan = () => {
  if (typeof document === "undefined") return false;
  const el = document.documentElement as FsElement;
  return !!(el.requestFullscreen || el.webkitRequestFullscreen);
};
const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
};

// A button that holds one of the swimmer's keys for as long as it is pressed: up and down, for hands without a keyboard.
function HoldKey({ ex, code, label, children }: { ex: Explore; code: string; label: string; children: ReactNode }) {
  const set = (on: boolean) => () => ex.hold(code, on);
  useEffect(() => set(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button
      aria-label={label}
      title={label}
      className={`pointer-events-auto flex h-12 w-12 touch-none select-none items-center justify-center rounded-full ${chrome} active:bg-[rgba(46,127,184,0.85)]`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        set(true)();
      }}
      onPointerUp={set(false)}
      onPointerCancel={set(false)}
      onLostPointerCapture={set(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}

export default function App() {
  const mount = useRef<HTMLDivElement>(null);
  const engine = useRef<IslandEngine | null>(null);
  const audio = useRef<IslandAudio | null>(null);
  const latest = useRef(initialState);
  const [state, setState] = useState(initialState);
  const [travelling, setTravelling] = useState(false);
  // the island's own controls
  const [hudOpen, setHudOpen] = useState(false);
  const [quality, setQuality] = useState(() => new URLSearchParams(window.location.search).get("q") || "low");
  const [hour, setHour] = useState(16.4);
  const [playing, setPlaying] = useState(false);
  const [storm, setStorm] = useState(SEA_PRESETS.Breezy.storm);
  const [wave, setWave] = useState(SEA_PRESETS.Breezy.wave);
  const [weather, setWeather] = useState(SEA_PRESETS.Breezy.weather);
  const [mist, setMist] = useState(SEA_PRESETS.Breezy.mist);
  const [preset, setPreset] = useState("Breezy");
  const [vegetation, setVegetation] = useState(true);
  const [muted, setMuted] = useState(true);
  const [cameraMode, setCameraMode] = useState(cameras[0]);
  const [boat, setBoat] = useState({ knots: 0, throttle: 0, capsized: false });
  // the overlay
  const [spot, setSpot] = useState<DiveSpot | null>(null);
  const [water, setWater] = useState<Underwater>(ABOVE);
  const [mapOpen, setMapOpen] = useState(false);
  const [travelOpen, setTravelOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; id: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState(false);
  const [full, setFull] = useState(false);
  const turn = useRef<Record<string, number>>({});
  const under = useRef(false);
  const hinted = useRef(false);
  const wasLoading = useRef(true);
  under.current = water.under;

  const explore = useMemo(() => createExplore({ engine: () => engine.current, state: () => latest.current, travelling: setTravelling }), []);
  const ready = !state.loading && !state.error;

  const say = useCallback((text: string) => {
    const id = Date.now();
    setToast({ text, id });
    window.setTimeout(() => setToast((t) => (t && t.id === id ? null : t)), 2600);
  }, []);

  // Start the island (it draws into #app), and hear from it.
  useEffect(() => {
    if (!mount.current) return;
    let alive = true;
    let active: IslandEngine | null = null;
    const start = window.setTimeout(() => {
      if (!alive || !mount.current) return;
      try {
        active = createIslandEngine(mount.current, (update) => {
          if (!alive) return;
          latest.current = { ...latest.current, ...update };
          setState(latest.current);
          audio.current?.update({ ...latest.current, storm: latest.current.storm ?? 0.12, waveHeight: latest.current.waveHeight ?? 1 });
        });
        engine.current = active;
        active.setAutoOrbit(false);
        active.setStorm(SEA_PRESETS.Breezy.storm);
        active.setWaveHeight(SEA_PRESETS.Breezy.wave);
        active.setHour(16.4);
        active.setMist(SEA_PRESETS.Breezy.mist);
        active.setUnderwaterWalk(true);
        active.setRun(false);
        active.regenerate(Number(new URLSearchParams(window.location.search).get("seed") || 504));
        (window as unknown as { islandEngine: IslandEngine }).islandEngine = active;
      } catch (error) {
        latest.current = { ...latest.current, loading: false, error: error instanceof Error ? error.message : String(error) };
        setState(latest.current);
      }
    }, 40);
    return () => {
      alive = false;
      window.clearTimeout(start);
      active?.dispose();
      engine.current = null;
      audio.current?.dispose();
      audio.current = null;
    };
  }, []);

  // Each time an island has risen: step ashore on a beach of the open sea, looking out over the water.
  useEffect(() => {
    if (state.loading) {
      wasLoading.current = true;
      return;
    }
    if (!wasLoading.current || state.error || !engine.current?.world) return;
    wasLoading.current = false;
    try {
      const beach = explore.places()?.beach[0];
      if (beach) void explore.teleport(beach.vx, beach.vz, { face: beach.face });
    } catch (error) {
      console.error(error);
    }
  }, [state.loading, state.error, explore]);

  // Non-fatal engine warnings (e.g. a shader that is not supported on this GPU).
  useEffect(() => {
    if (state.warning) say(state.warning);
  }, [state.warning, say]);

  // the gauge and the toast step down when the interface is open
  useEffect(() => {
    document.body.classList.toggle("hud-open", hudOpen);
    return () => document.body.classList.remove("hud-open");
  }, [hudOpen]);

  // Full screen: the whole page (canvas and controls together), so the browser's bars stop taking a fifth of a phone.
  useEffect(() => {
    const sync = () => setFull(fullscreenOn());
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    sync();
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
    };
  }, []);
  const toggleFull = useCallback(() => {
    const d = document as FsDocument;
    const el = document.documentElement as FsElement;
    const framed = window.self !== window.top;
    const failed = () => say(framed ? "Full screen is blocked by the page embedding this view — open it in its own tab" : "Full screen is not available here");
    try {
      if (fullscreenOn()) {
        const p = d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.();
        if (p) p.catch(() => {});
      } else {
        const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el.webkitRequestFullscreen?.();
        if (p) p.catch(failed);
      }
    } catch {
      failed();
    }
  }, [say]);

  // Where the eye is in the water, and whether there is water here to go under: asked a few times a second.
  useEffect(() => {
    if (!ready) return;
    const look = () => {
      const now = explore.underwater();
      setWater((was) => (was.under === now.under && was.kind === now.kind && was.name === now.name && Math.abs(was.depth - now.depth) < 0.05 && Math.abs(was.bed - now.bed) < 0.05 ? was : now));
      if (explore.busy || now.under) return;
      const next = explore.findDive();
      setSpot((was) => (was && next && was.kind === next.kind && Math.abs(was.depth - next.depth) < 0.5 ? was : next));
    };
    look();
    const t = window.setInterval(look, 300);
    return () => window.clearInterval(t);
  }, [ready, explore]);

  // The first time under: how to swim, shown for a few seconds.
  useEffect(() => {
    if (!water.under || hinted.current) return;
    hinted.current = true;
    setHint(true);
    const t = window.setTimeout(() => setHint(false), 9000);
    return () => window.clearTimeout(t);
  }, [water.under]);

  const goUnder = useCallback(() => {
    if (!explore.ready || explore.busy) return;
    const found = explore.dive();
    if (!found) return say("No lake, river or wetland deep enough to dive here");
    setMapOpen(false);
    setTravelOpen(false);
    say(explore.nameAt(found.vx, found.vz, found.kind) || KIND_LABEL[found.kind]);
  }, [explore, say]);
  const comeUp = useCallback(() => explore.surface(), [explore]);

  const travel = useCallback(
    async (vx: number, vz: number, opts: TeleportOpts, name: string) => {
      setBusy(true);
      setMapOpen(false);
      setTravelOpen(false);
      try {
        explore.surface();
        const went = await explore.teleport(vx, vz, opts);
        if (went && name) say(latest.current.mode === "boat" ? `${name} · at the helm` : name);
      } catch (error) {
        console.error(error);
        say("Could not travel there");
      } finally {
        setBusy(false);
      }
    },
    [explore, say],
  );
  // Beach / Lake / River / Wetlands: each press goes to the next one of its kind on this island.
  const visit = useCallback(
    (kind: PlaceKind) => {
      if (!explore.ready || explore.busy || busy) return;
      const places = explore.places();
      const list = places?.[kind] ?? [];
      if (!places || !list.length) return say(`No ${KIND_LABEL[kind].toLowerCase()} on this island`);
      const key = places.island.key + kind;
      const i = (turn.current[key] ?? 0) % list.length;
      turn.current[key] = i + 1;
      const p = list[i];
      void travel(p.vx, p.vz, kind === "beach" ? { yaw: p.yaw, face: p.face } : { bank: true }, p.name || KIND_LABEL[kind]);
    },
    [busy, explore, say, travel],
  );

  // Look, Walk, Boat. Walking starts where the view already is.
  const changeMode = useCallback(
    (mode: Mode) => {
      const eng = engine.current;
      if (!eng || !explore.ready) return;
      eng.setMove(0, 0);
      if (mode === "walk") {
        if (!eng.walkHere()) eng.setMode("walk");
      } else eng.setMode(mode);
    },
    [explore],
  );

  // The boat camera: V changes between the chase camera and the helm.
  const changeCamera = useCallback((name?: string) => {
    setCameraMode((was) => name ?? cameras[(cameras.indexOf(was) + 1) % cameras.length]);
  }, []);
  useEffect(() => {
    if (state.mode === "boat") engine.current?.setCameraMode(cameraMode);
  }, [cameraMode, state.mode]);

  // At the helm: speed, where the lever sits, and whether she has gone over.
  useEffect(() => {
    if (state.mode !== "boat") return;
    const t = window.setInterval(() => {
      const info = engine.current?.getBoatState();
      if (!info) return;
      const knots = Math.abs(info.speed) * 1.944;
      setBoat((was) => (Math.abs(was.knots - knots) > 0.04 || Math.abs(was.throttle - info.throttle) > 0.04 || was.capsized !== info.capsized ? { knots, throttle: info.throttle, capsized: info.capsized } : was));
    }, 160);
    return () => window.clearInterval(t);
  }, [state.mode]);

  // The settings column.
  const applyPreset = useCallback((name: string) => {
    const p = SEA_PRESETS[name];
    const eng = engine.current;
    if (!p) return;
    setPreset(name);
    setStorm(p.storm);
    setWave(p.wave);
    setWeather(p.weather);
    setMist(p.mist);
    eng?.setStorm(p.storm);
    eng?.setWaveHeight(p.wave);
    eng?.setWeather(p.weather);
    eng?.setMist(p.mist);
  }, []);
  const tune = (set: (v: number) => void, send: (eng: IslandEngine, v: number) => void) => (v: number) => {
    set(v);
    setPreset("");
    if (engine.current) send(engine.current, v);
  };
  const togglePlaying = useCallback((on: boolean) => {
    setPlaying(on);
    engine.current?.setPlaying(on);
  }, []);
  // while time runs, the slider follows the sun
  useEffect(() => {
    if (playing && Math.abs(state.hour - hour) > 0.02) setHour(state.hour);
  }, [playing, state.hour, hour]);
  const toggleSound = useCallback(async () => {
    try {
      if (!audio.current) audio.current = new IslandAudio();
      await audio.current.setMuted(!muted);
      setMuted(!muted);
    } catch {
      say("Sound is not available here");
    }
  }, [muted, say]);
  const changeQuality = useCallback((q: string) => {
    setQuality(q);
    setMapOpen(false);
    engine.current?.setQuality(q);
  }, []);
  const newIsland = useCallback(() => {
    setMapOpen(false);
    setTravelOpen(false);
    engine.current?.regenerate(Math.floor(Math.random() * 1e6) + 1);
  }, []);

  // Keys: 1 2 3 the modes, H the interface, V the boat camera, T time, M the map, F full screen,
  // X to go under and to come up again, R to come up (or to right the boat).
  useEffect(() => {
    if (!ready) return;
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
      const mode = latest.current.mode;
      if (e.code === "Digit1") changeMode("survey");
      else if (e.code === "Digit2") changeMode("walk");
      else if (e.code === "Digit3") changeMode("boat");
      else if (e.code === "KeyH") setHudOpen((o) => !o);
      else if (e.code === "KeyV" && mode === "boat") changeCamera();
      else if (e.code === "KeyT") togglePlaying(!playing);
      else if (e.code === "KeyM") setMapOpen((o) => !o);
      else if (e.code === "KeyF") toggleFull();
      else if (e.code === "KeyX") (under.current ? comeUp : goUnder)();
      else if (e.code === "KeyR") {
        if (under.current) comeUp();
        else if (mode === "boat") engine.current?.rightBoat();
      } else if (e.code === "Escape") {
        setMapOpen(false);
        setTravelOpen(false);
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [ready, playing, changeMode, changeCamera, togglePlaying, goUnder, comeUp, toggleFull]);
  useEffect(() => {
    if ((mapOpen || travelOpen) && document.pointerLockElement) document.exitPointerLock?.();
  }, [mapOpen, travelOpen]);

  const coarse = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  const round = `pointer-events-auto flex h-[42px] w-[42px] items-center justify-center rounded-full ${chrome} transition-colors hover:bg-[rgba(30,60,84,0.8)]`;
  const pill = `pointer-events-auto flex h-10 items-center gap-2 rounded-full pl-3 pr-3.5 text-[13px] font-semibold ${chrome} hover:bg-[rgba(30,60,84,0.85)]`;
  const canFull = fullscreenCan();
  const loaderText = travelling ? "Travelling…" : `${state.label || "Raising the island"}…`;

  return (
    <>
      <div id="app" ref={mount} />
      <Loader
        show={state.loading || travelling || !!state.error}
        veil={travelling && !state.loading}
        text={loaderText}
        progress={travelling ? undefined : state.progress}
        error={state.error}
        onRetry={() => {
          const u = new URL(window.location.href);
          u.searchParams.set("q", "lowest");
          window.location.href = u.toString();
        }}
      />
      {ready && (
        <Hud
          open={hudOpen}
          onToggle={() => setHudOpen((o) => !o)}
          fps={state.fps}
          mode={state.mode}
          onMode={changeMode}
          quality={quality}
          onQuality={changeQuality}
          island={state.island}
          hour={hour}
          onHour={(v) => {
            setHour(v);
            engine.current?.setHour(v);
          }}
          playing={playing}
          onPlaying={togglePlaying}
          storm={storm}
          onStorm={tune(setStorm, (eng, v) => eng.setStorm(v))}
          wave={wave}
          onWave={tune(setWave, (eng, v) => eng.setWaveHeight(v))}
          weather={weather}
          onWeather={tune(setWeather, (eng, v) => eng.setWeather(v))}
          mist={mist}
          onMist={tune(setMist, (eng, v) => eng.setMist(v))}
          preset={preset}
          onPreset={applyPreset}
          camera={cameraMode}
          cameras={cameras}
          onCamera={changeCamera}
          vegetation={vegetation}
          onVegetation={(on) => {
            setVegetation(on);
            engine.current?.setVegetation(on);
          }}
          muted={muted}
          onMuted={() => void toggleSound()}
          onNewIsland={newIsland}
          boat={boat}
          onRight={() => engine.current?.rightBoat()}
          onMove={(x, y) => engine.current?.setMove(x, y)}
          onRun={(on) => engine.current?.setRun(on)}
          onKey={(code, on) => engine.current?.setKey(code, on)}
          covered={mapOpen}
        />
      )}
      {ready && (
        <div className="isle-overlay">
          {/* the rail: three round buttons in the top-right corner, nothing else until asked
              (the max-height:500px variants: on a short screen, a phone on its side, the rail lies along the top edge) */}
          <div className="rail absolute flex flex-col items-end gap-2 [@media(max-height:500px)]:flex-row-reverse [@media(max-height:500px)]:items-start">
            <button className={round + (mapOpen ? " !bg-[#2e7fb8]" : "")} onClick={() => (setMapOpen(!mapOpen), setTravelOpen(false))} aria-label="Map" title="Map (M)">
              <Icon d={ICON.map} />
            </button>
            <div className="relative">
              <button className={round + (travelOpen ? " !bg-[#2e7fb8]" : "")} onClick={() => setTravelOpen(!travelOpen)} aria-label="Quick travel" aria-expanded={travelOpen} title="Quick travel">
                <Icon d={ICON.travel} />
              </button>
              {travelOpen && (
                <div className={`pointer-events-auto absolute right-[50px] top-0 flex w-[136px] flex-col gap-1 rounded-2xl p-1.5 ${chrome} !bg-[rgba(8,18,28,0.88)] [@media(max-height:500px)]:right-0 [@media(max-height:500px)]:top-[50px]`}>
                  {PLACES.map((p) => (
                    <button key={p.kind} disabled={busy} onClick={() => visit(p.kind)} className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium hover:bg-white/10 disabled:opacity-50">
                      <span className="h-2.5 w-2.5 rounded-full ring-1 ring-white/30" style={{ background: KIND_COLOUR[p.kind] }} />
                      {p.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {canFull && (
              <button className={round + (full ? " !bg-[#2e7fb8]" : "")} onClick={toggleFull} aria-label={full ? "Leave full screen" : "Full screen"} aria-pressed={full} title={full ? "Leave full screen (F)" : "Full screen (F)"}>
                <Icon d={full ? ICON.window : ICON.full} />
              </button>
            )}
          </div>
          {/* under water: which water this is, how far down the eye is and how deep the bed lies */}
          <div className={`pointer-events-none absolute left-1/2 top-3 max-w-[62vw] -translate-x-1/2 rounded-2xl px-3.5 py-2 shadow-lg transition-opacity duration-300 ${chrome} ${water.under && !mapOpen ? "opacity-100" : "opacity-0"}`}>
            <div className="flex items-center justify-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/30" style={{ background: KIND_COLOUR[water.kind] }} />
              <span className="truncate text-[13px] font-semibold tracking-wide">{water.name || KIND_LABEL[water.kind]}</span>
            </div>
            <div className="mt-0.5 whitespace-nowrap text-center font-mono text-[10.5px] tabular-nums text-white/60">
              {KIND_LABEL[water.kind].toUpperCase()} · {water.depth.toFixed(1)} m down · bed {water.bed.toFixed(1)} m
            </div>
          </div>
          {/* up and down, for hands without a keyboard */}
          {water.under && !mapOpen && (
            <div className="absolute right-3 top-1/2 flex -translate-y-1/2 flex-col gap-3 [@media(max-height:500px)]:top-[40%]">
              <HoldKey ex={explore} code="Space" label="Swim up (E)">
                <Icon d={ICON.rise} size={20} />
              </HoldKey>
              <HoldKey ex={explore} code="KeyC" label="Swim down (Q)">
                <Icon d={ICON.sink} size={20} />
              </HoldKey>
            </div>
          )}
          {/* going under and coming up: low in the middle, clear of the stick and the pads */}
          <div className={`absolute bottom-5 left-1/2 -translate-x-1/2 transition-all duration-300 ${(spot || water.under) && !mapOpen ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"}`}>
            {water.under ? (
              <button onClick={comeUp} title="Come up (X)" className={pill}>
                <Icon d={ICON.surface} size={19} />
                Surface
              </button>
            ) : (
              <button onClick={goUnder} title="Dive in (X)" className={pill} tabIndex={spot ? 0 : -1}>
                <Icon d={ICON.dive} size={19} />
                Dive
                {spot && <span className="ml-0.5 h-2.5 w-2.5 rounded-full ring-1 ring-white/30" style={{ background: KIND_COLOUR[spot.kind] }} title={KIND_LABEL[spot.kind]} />}
              </button>
            )}
          </div>
          <div className={`pointer-events-none absolute bottom-[76px] left-1/2 w-max max-w-[92vw] -translate-x-1/2 rounded-full px-3.5 py-1.5 text-center text-[11.5px] text-white/80 transition-opacity duration-700 ${chrome} ${hint && water.under && !mapOpen ? "opacity-100" : "opacity-0"}`}>
            {coarse ? "Stick swims the way you look · drag to look · ▲ ▼ rise and sink" : "W swims the way you look · E / Q rise and sink · X comes up"}
          </div>
          {toast && (
            <div key={toast.id} role="status" className={`isle-toast absolute left-1/2 top-[66px] max-w-[92vw] -translate-x-1/2 truncate rounded-full px-4 py-1.5 text-[13px] font-medium shadow-lg ${chrome}`}>
              {toast.text}
            </div>
          )}
          {mapOpen && <MapPanel ex={explore} busy={busy} onClose={() => setMapOpen(false)} onVisit={visit} onTeleport={(vx, vz, name) => void travel(vx, vz, {}, name)} />}
        </div>
      )}
    </>
  );
}
