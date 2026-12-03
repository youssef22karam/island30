import type { IslandWorld } from "./island.js";
export const SEA_FLOOR: number;
export function seakelpFloorRaw(x: number, z: number): number;
export function seakelpSeaFloor(x: number, z: number): number;
export function shapeCoast(h: number, seaDist: number, swamp: number, fresh: number, wet: boolean): number;
export function seaDistance(world: IslandWorld): Float32Array;
export function seaFloorAt(vx: number, vz: number, edge?: number): number;
export function fillSunkenPockets(world: IslandWorld): number;
export function applyCoastProfile(world: IslandWorld, spec?: { cx: number; cz: number }, pockets?: boolean): IslandWorld;
