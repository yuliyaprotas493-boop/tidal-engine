/* tslint:disable */
/* eslint-disable */

export function active_biome_json(): string;

export function backend_name(): string;

export function clear_replay_track(): void;

export function cycle_weather(): string;

export function ecology_radar_json(): string;

export function flight_telemetry_json(): string;

export function flock_disturb(): void;

export function flock_lifecycle_json(): string;

export function flock_next_phase(): string;

/**
 * Counts actual surface present calls, excluding offscreen renders and failed acquisitions.
 * Not a GPU-completion or display scanout measurement. Resets on engine replacement.
 */
export function get_presented_frames(): number;

/**
 * m24 lanes 7-12 load report (JSON): placements, per-lane triangles, fetched models, errors.
 */
export function lanes_report(): string;

export function martini_benchmark_json(): string;

export function metrics_json(): string;

/**
 * m25: M01-M10 load / LOD report (JSON): per-item placements, triangles, active
 * LOD counts at the current camera, load errors, and the M02 static-pose note.
 */
export function models_report(): string;

export function replay_snapshot_json(): string;

export function reset_view(): void;

export function seek_replay_time(utc_ms: number): void;

export function set_biome(index: number): void;

export function set_biome_blend(a: number, b: number, t: number): void;

export function set_biome_by_name(name: string): boolean;

/**
 * Debug/evidence helper: teleport the walk camera to world (x, z) at eye height.
 */
export function set_camera(x: number, z: number): void;

export function set_fly_vertical(v: number): void;

export function set_flyway_cruise(on: boolean): void;

/**
 * Continuously morph terrain, water, sky, grass, atmosphere, and ecological props
 * along the Afro-Palearctic flyway latitude (`70.0°N → 15.0°N`).
 */
export function set_flyway_latitude(lat_deg: number): string;

export function set_input(forward: number, strafe: number, turn: number): void;

/**
 * Debug/evidence helper: set walk camera yaw & pitch in radians.
 */
export function set_look(yaw: number, pitch: number): void;

export function set_mist(on: boolean): void;

export function set_night(on: boolean): void;

/**
 * G key: toggle sun shadows + ground-contact occlusion together.
 */
export function set_occlusion(on: boolean): void;

/**
 * Switch playable role: 0 = Observer (ground), 1 = White-Fronted Goose, 2 = Rough-Legged Hawk.
 */
export function set_player_role(role: number): void;

/**
 * Low-preset degrade switch (visual switches, not quality claims):
 * low=true freezes grass wind sway and lake ripple advection; low=false restores.
 */
export function set_quality(low: boolean): void;

/**
 * Optional engine-only 60x playback; web timeline remains the sole clock
 * when calling set_replay_time or seek_replay_time.
 */
export function set_replay_auto(on: boolean): void;

export function set_replay_direction(reverse: boolean): void;

export function set_replay_follow(on: boolean): void;

/**
 * A/B gate: false keeps the previous rigid bind-pose bird on the same camera.
 */
export function set_replay_motion_enabled(enabled: boolean): void;

/**
 * Visual animation uses the active rendered wall clock, never the GPS rate.
 */
export function set_replay_motion_playing(playing: boolean): void;

/**
 * Wall-clock progression only; use seek_replay_time for user scrubs.
 */
export function set_replay_time(utc_ms: number): void;

/**
 * Load from a browser-local file only. No network, cache, log or disk export.
 */
export function set_replay_track_json(payload: string): void;

export function set_resolution(width: number, height: number): void;

export function set_scope(on: boolean): void;

/**
 * Enable real NOAA solar position & lighting driven by UTC milliseconds + current latitude/longitude.
 */
export function set_sky_utc_ms(utc_ms: number): void;

export function set_soaring_mode(on: boolean): void;

export function set_sun_phase(phase: number): void;

/**
 * Acceptance snapshot: render the current scene offscreen (same size/format
 * as the surface) and return tightly packed RGBA8 bytes, row-major top-down.
 * Headless WebGPU canvas capture returns blank, so evidence screenshots use
 * this readback instead. Does not alter the presented frame.
 */
export function snapshot_rgba(): Promise<Uint8Array>;

export function start(canvas: HTMLCanvasElement): Promise<void>;

/**
 * Acceptance start: same scene/camera, but never acquires or presents the
 * surface. Headless SwiftShader destroys the device on first swapchain
 * present (shared-image backing failure); offscreen snapshot_rgba() is the
 * evidence path there. Normal pages use start().
 */
export function start_snapshot(canvas: HTMLCanvasElement): Promise<void>;

export function weather_json(): string;

/**
 * Single-writer V1 WorldState JSON snapshot (unknown values stay null, never fabricated).
 */
export function world_state_json(): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly active_biome_json: (a: number) => void;
    readonly backend_name: (a: number) => void;
    readonly clear_replay_track: () => void;
    readonly cycle_weather: (a: number) => void;
    readonly ecology_radar_json: (a: number) => void;
    readonly flight_telemetry_json: (a: number) => void;
    readonly flock_disturb: () => void;
    readonly flock_lifecycle_json: (a: number) => void;
    readonly flock_next_phase: (a: number) => void;
    readonly get_presented_frames: () => number;
    readonly lanes_report: (a: number) => void;
    readonly martini_benchmark_json: (a: number) => void;
    readonly metrics_json: (a: number) => void;
    readonly models_report: (a: number) => void;
    readonly replay_snapshot_json: (a: number) => void;
    readonly reset_view: () => void;
    readonly seek_replay_time: (a: number) => void;
    readonly set_biome: (a: number) => void;
    readonly set_biome_blend: (a: number, b: number, c: number) => void;
    readonly set_biome_by_name: (a: number, b: number) => number;
    readonly set_camera: (a: number, b: number) => void;
    readonly set_fly_vertical: (a: number) => void;
    readonly set_flyway_cruise: (a: number) => void;
    readonly set_flyway_latitude: (a: number, b: number) => void;
    readonly set_input: (a: number, b: number, c: number) => void;
    readonly set_look: (a: number, b: number) => void;
    readonly set_mist: (a: number) => void;
    readonly set_night: (a: number) => void;
    readonly set_occlusion: (a: number) => void;
    readonly set_player_role: (a: number) => void;
    readonly set_quality: (a: number) => void;
    readonly set_replay_auto: (a: number) => void;
    readonly set_replay_direction: (a: number) => void;
    readonly set_replay_follow: (a: number) => void;
    readonly set_replay_motion_enabled: (a: number) => void;
    readonly set_replay_motion_playing: (a: number) => void;
    readonly set_replay_time: (a: number) => void;
    readonly set_replay_track_json: (a: number, b: number, c: number) => void;
    readonly set_resolution: (a: number, b: number) => void;
    readonly set_scope: (a: number) => void;
    readonly set_sky_utc_ms: (a: number) => void;
    readonly set_soaring_mode: (a: number) => void;
    readonly set_sun_phase: (a: number) => void;
    readonly snapshot_rgba: () => any;
    readonly start: (a: any) => any;
    readonly start_snapshot: (a: any) => any;
    readonly weather_json: (a: number) => void;
    readonly world_state_json: (a: number) => void;
    readonly __wasm_bindgen_func_elem_900: (a: number, b: number, c: number) => void;
    readonly __wasm_bindgen_func_elem_1601: (a: number, b: number, c: number, d: any) => void;
    readonly __wasm_bindgen_func_elem_1601_54: (a: number, b: number, c: number, d: any) => void;
    readonly __wasm_bindgen_func_elem_1601_55: (a: number, b: number, c: number, d: any) => void;
    readonly __wasm_bindgen_func_elem_3605: (a: number, b: number, c: number, d: any) => void;
    readonly __wasm_bindgen_func_elem_3607: (a: number, b: number, c: any, d: any) => void;
    readonly __wasm_bindgen_func_elem_1602: (a: number, b: number, c: any) => void;
    readonly __wasm_bindgen_func_elem_1602_53: (a: number, b: number, c: any) => void;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export3: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export4: (a: number) => void;
    readonly __wbindgen_export5: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_export6: (a: number, b: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export7: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
