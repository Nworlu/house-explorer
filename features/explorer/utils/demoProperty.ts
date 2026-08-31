import type { Property } from "../types/property";
import { courtyardFloors, courtyardModelUrl } from "./courtyardModel";

export const demoHouse: Property = {
  id: "demo-house", slug: "demo-house", name: "Courtyard House", location: "Lekki, Lagos",
  description: "A fictional four-bedroom courtyard residence with a complete exterior and room-by-room cutaway views.",
  modelUrl: courtyardModelUrl, area: 286, bedrooms: 4,
  floors: courtyardFloors,
  rooms: [
    { id: "living-room", name: "Living room", floorId: "ground-floor", area: 42, camera: { position: [-3.8, 1.8, 7.1], target: [-3.8, 1.15, 0.6] } },
    { id: "kitchen", name: "Kitchen & dining", floorId: "ground-floor", area: 31, camera: { position: [4.0, 1.85, 7.0], target: [3.8, 1.1, -0.4] } },
    { id: "guest-bedroom", name: "Guest bedroom", floorId: "ground-floor", area: 18, camera: { position: [-4.0, 2.3, -1.65], target: [-4.0, .85, -2.85] } },
    { id: "ground-bathroom", name: "Ground bathroom", floorId: "ground-floor", area: 7, camera: { position: [3.0, 2.3, -2.0], target: [3.0, .8, -3.45] } },
    { id: "primary-suite", name: "Primary suite", floorId: "upper-floor", area: 31, camera: { position: [-3.8, 4.85, 7.0], target: [-3.8, 4.0, -.2] } },
    { id: "bedroom-two", name: "Bedroom two", floorId: "upper-floor", area: 17, camera: { position: [0, 5.35, -1.7], target: [0, 3.9, -2.9] } },
    { id: "bedroom-three", name: "Bedroom three", floorId: "upper-floor", area: 18, camera: { position: [3.8, 4.85, 7.0], target: [3.8, 4.0, .2] } },
    { id: "upper-bathroom", name: "Upper bathroom", floorId: "upper-floor", area: 11, camera: { position: [4.0, 5.4, -1.7], target: [3.5, 3.9, -3.35] } },
  ],
  hotspots: [
    { id: "kitchen-island", label: "Kitchen island", type: "feature", roomId: "kitchen", position: [3.8, 1.55, -0.8], description: "Two-and-a-half metre stone island with seating on the courtyard side." },
    { id: "dining-table", label: "Dining table", type: "feature", roomId: "kitchen", position: [3.8, 1.35, 1.9], description: "Seats six, set against the full-height glazing." },
    { id: "living-media", label: "Media wall", type: "feature", roomId: "living-room", position: [-3.85, 1.75, -1.15], description: "Recessed unit facing the sofa, wired for a wall-mounted screen." },
    { id: "courtyard-tree", label: "Courtyard", type: "information", position: [-0.55, 2.55, 0.05], description: "Open to the sky, drawing daylight into both floors." },
    { id: "entrance-canopy", label: "Entrance", type: "information", position: [0, 3.45, 4.4], description: "Sheltered approach off the front step." },
    { id: "primary-bed", label: "Primary suite", type: "feature", roomId: "primary-suite", position: [-3.85, 4.45, -0.4], description: "Double aspect, opening toward the courtyard void." },
    { id: "upper-tub", label: "Freestanding tub", type: "material", roomId: "upper-bathroom", position: [4.55, 4.1, -3.25], description: "Stone-topped vanity and a freestanding tub under the rear window." },
  ],
  cameraPresets: [{ id: "exterior-front", name: "Exterior overview", camera: { position: [15, 8.8, 17], target: [0, 2.7, .4] } }],
};
