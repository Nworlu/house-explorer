import { BoxGeometry, Box3, Group, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { exportGlb } from "../utils/exportGlb";
import type { CameraConfig, Floor, Room, Vector3Tuple } from "@/features/explorer/types/property";
import { parseScan, type ScanModel, type SimpleRoom, type Surface } from "./parseScan";

const STORY_PREFIX = ["Ground", "Upper", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth"];
const STORY_GAP = 3.2;

export type DollhouseBuild = {
  blob: Blob;
  floors: Floor[];
  rooms: Room[];
  camera: CameraConfig;
  area: number;
  needsReview: string[];
};

function storyPrefix(story: number) {
  return STORY_PREFIX[story] ?? "Upper";
}

function floorName(story: number) {
  if (story === 0) return "Ground floor";
  if (story === 1) return "Upper floor";
  return `Floor ${story + 1}`;
}

function meshToken(name: string) {
  const token = name.replace(/[^a-zA-Z0-9]+/g, " ").trim().split(/\s+/).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
  return token || "Room";
}

function roomId(name: string, index: number) {
  const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  return `${slug || "room"}-${index + 1}`;
}

function floorRecord(story: number, order: number): Floor {
  return { id: `story-${story}`, name: floorName(story), order, meshNames: [storyPrefix(story)] };
}

const wallMaterial = () => new MeshStandardMaterial({ color: "#f4f0e8", roughness: 0.92 });
const floorMaterial = () => new MeshStandardMaterial({ color: "#c8b79a", roughness: 0.84 });
const doorMaterial = () => new MeshStandardMaterial({ color: "#8d6b4a", roughness: 0.72 });
const windowMaterial = () => new MeshStandardMaterial({ color: "#b7d4d8", roughness: 0.15, transparent: true, opacity: 0.55 });

function addBox(group: Group, name: string, width: number, height: number, depth: number, x: number, y: number, z: number, material: MeshStandardMaterial) {
  const mesh = new Mesh(new BoxGeometry(Math.max(width, 0.02), Math.max(height, 0.02), Math.max(depth, 0.02)), material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}

function placeSurface(group: Group, name: string, surface: Surface, material: MeshStandardMaterial) {
  const mesh = new Mesh(new BoxGeometry(surface.width, surface.height, surface.depth), material);
  mesh.name = name;
  mesh.matrix.fromArray(surface.transform);
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
}

function frameOf(group: Group): CameraConfig {
  const box = new Box3().setFromObject(group);
  const center = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  const span = Math.max(size.x, size.y, size.z, 1);
  return {
    position: [center.x + span * 0.9, center.y + span * 0.55, center.z + span * 1.05],
    target: [center.x, center.y, center.z],
  };
}

function buildSimple(rooms: SimpleRoom[]) {
  const group = new Group();
  group.name = "Dollhouse";
  const walls = wallMaterial();
  const floors = floorMaterial();
  const stories = [...new Set(rooms.map((room) => room.story))].sort((a, b) => a - b);
  const floorRecords = stories.map((story, order) => floorRecord(story, order));
  const builtRooms: Room[] = rooms.map((room, index) => {
    const prefix = storyPrefix(room.story);
    const token = meshToken(room.name);
    const base = `${prefix}${token}`;
    const lift = room.story * STORY_GAP;
    const thickness = 0.12;
    addBox(group, `${base}Floor`, room.width, 0.06, room.depth, room.x, lift + 0.03, room.z, floors);
    const wallY = lift + room.height / 2;
    addBox(group, `${base}WallNorth`, room.width, room.height, thickness, room.x, wallY, room.z - room.depth / 2, walls);
    addBox(group, `${base}WallEast`, thickness, room.height, room.depth, room.x + room.width / 2, wallY, room.z, walls);
    addBox(group, `${base}WallWest`, thickness, room.height, room.depth, room.x - room.width / 2, wallY, room.z, walls);
    const doorWidth = Math.min(0.9, room.width * 0.45);
    const doorHeight = Math.min(2.1, room.height - 0.25);
    if (room.width > doorWidth + 0.5 && doorHeight > 1.4) {
      const side = (room.width - doorWidth) / 2;
      const southZ = room.z + room.depth / 2;
      addBox(group, `${base}WallSouthLeft`, side, room.height, thickness, room.x - (doorWidth + side) / 2, wallY, southZ, walls);
      addBox(group, `${base}WallSouthRight`, side, room.height, thickness, room.x + (doorWidth + side) / 2, wallY, southZ, walls);
      const lintel = room.height - doorHeight;
      addBox(group, `${base}WallSouthLintel`, doorWidth, lintel, thickness, room.x, lift + doorHeight + lintel / 2, southZ, walls);
    } else {
      addBox(group, `${base}WallSouth`, room.width, room.height, thickness, room.x, wallY, room.z + room.depth / 2, walls);
    }
    const eye = lift + Math.min(1.6, room.height * 0.55);
    return {
      id: roomId(room.name, index),
      name: room.name,
      floorId: `story-${room.story}`,
      area: Math.round(room.width * room.depth),
      camera: {
        position: [room.x, eye, room.z + room.depth * 0.22] as Vector3Tuple,
        target: [room.x, eye - 0.15, room.z - room.depth * 0.2] as Vector3Tuple,
      },
    };
  });
  return {
    group,
    floors: floorRecords,
    rooms: builtRooms,
    area: Math.round(rooms.reduce((sum, room) => sum + room.width * room.depth, 0)),
    needsReview: [
      "Each room is a schematic volume with one doorway, generated from the measurements you supplied.",
      "Floors are already assigned. Reframe a camera if a view feels wrong, and rename any room before publishing.",
    ],
  };
}

function translation(transform: number[]): Vector3Tuple {
  return [transform[12] ?? 0, transform[13] ?? 0, transform[14] ?? 0];
}

function buildRoomPlan(model: Extract<ScanModel, { kind: "roomplan" }>) {
  const group = new Group();
  group.name = "Dollhouse";
  const walls = wallMaterial();
  const floorsMat = floorMaterial();
  const doors = doorMaterial();
  const windows = windowMaterial();
  const stories = [...new Set([...model.walls, ...model.floors, ...model.sections].map((item) => item.story))].sort((a, b) => a - b);
  model.walls.forEach((surface, index) => placeSurface(group, `${storyPrefix(surface.story)}Wall${index}`, surface, walls));
  model.floors.forEach((surface, index) => placeSurface(group, `${storyPrefix(surface.story)}Floor${index}`, surface, floorsMat));
  model.doors.forEach((surface, index) => placeSurface(group, `${storyPrefix(surface.story)}Door${index}`, surface, doors));
  model.windows.forEach((surface, index) => placeSurface(group, `${storyPrefix(surface.story)}Window${index}`, surface, windows));

  const sections = model.sections.length ? model.sections : stories.map((story) => {
    const points = model.floors.filter((item) => item.story === story);
    const source = points.length ? points : model.walls.filter((item) => item.story === story);
    const center = source.reduce((sum, surface) => {
      const point = translation(surface.transform);
      return [sum[0] + point[0], sum[1] + point[1], sum[2] + point[2]] as Vector3Tuple;
    }, [0, 0, 0] as Vector3Tuple).map((value) => value / Math.max(source.length, 1)) as Vector3Tuple;
    return { name: stories.length === 1 ? "Scanned space" : floorName(story), story, center };
  });

  const rooms: Room[] = sections.map((section, index) => ({
    id: roomId(section.name, index),
    name: section.name,
    floorId: `story-${section.story}`,
    camera: {
      position: [section.center[0] + 1.6, section.center[1] + 1.55, section.center[2] + 1.6],
      target: [section.center[0], section.center[1] + 1.2, section.center[2]],
    },
  }));

  const area = Math.round(model.floors.reduce((sum, surface) => {
    const dims = [surface.width, surface.height, surface.depth].sort((a, b) => b - a);
    return sum + dims[0] * dims[1];
  }, 0));

  const needsReview = model.sections.length
    ? [
        "Walls come from the LiDAR scan. Door and window markers sit on the walls; they are not cut openings.",
        "Room names come from the scan labels. Reframe any camera that landed outside its room.",
      ]
    : [
        "The scan had no room labels, so each floor is one space.",
        "Split that space into rooms in the structure editor and frame a camera for each.",
        "Door and window markers sit on the walls; they are not cut openings.",
      ];

  return { group, floors: stories.map((story, order) => floorRecord(story, order)), rooms, area, needsReview };
}

/**
 * Builds a schematic, open-top house the explorer can isolate by floor and enter by room.
 * Takes the raw JSON and always parses it: a user's file can carry a `kind` key of
 * its own, so the shape is never trusted on sight.
 */
export async function buildDollhouse(data: unknown): Promise<DollhouseBuild> {
  const scan: ScanModel = parseScan(data);
  const built = scan.kind === "rooms" ? buildSimple(scan.rooms) : buildRoomPlan(scan);
  const camera = frameOf(built.group);
  const blob = await exportGlb(built.group);
  return { blob, floors: built.floors, rooms: built.rooms, camera, area: built.area, needsReview: built.needsReview };
}

/** A plain pad so a walk-only property still has a model tab to land on. */
export async function buildStage(): Promise<DollhouseBuild> {
  const group = new Group();
  group.name = "Stage";
  addBox(group, "GroundPad", 6, 0.08, 6, 0, 0.04, 0, floorMaterial());
  return {
    blob: await exportGlb(group),
    floors: [],
    rooms: [],
    camera: { position: [8, 5, 8], target: [0, 0, 0] },
    area: 0,
    needsReview: [
      "This property has a photoreal walk capture and no architectural model.",
      "The model tab is an empty stage. Upload a GLB or a room scan if buyers should isolate floors and enter rooms.",
    ],
  };
}
