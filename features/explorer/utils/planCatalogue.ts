import type { PlanFinish, PlanItem, PlanPart } from "../types/housePlan";

/**
 * Furniture and fittings as small assemblies of boxes and cylinders.
 *
 * Every item is built in its own frame: centred on the origin, standing on y = 0,
 * facing +z with its back toward −z. The layout then turns and places it. Keep
 * these free of three.js so plans can be laid out anywhere, including on the server.
 */

export type CatalogueContext = {
  /** Clear height of the room, for things that hang from the ceiling. 0 outdoors. */
  ceiling: number;
  /** Height to the next storey's floor, for stairs. */
  rise: number;
};

type Vec3 = [number, number, number];

const box = (name: string, size: Vec3, position: Vec3, finish: PlanFinish, rotation?: Vec3): PlanPart => ({ name, shape: "box", size, position, finish, rotation });
const cylinder = (name: string, radius: number, height: number, position: Vec3, finish: PlanFinish): PlanPart => ({ name, shape: "cylinder", size: [radius * 2, height, radius * 2], position, finish });

/** Positions for `count` things spread `spacing` apart, centred on 0. */
const spread = (count: number, spacing: number) => Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * spacing);

const BED_LENGTH = 2.05;

function lamp(prefix: string, y: number, small = false): PlanPart[] {
  const base = small ? { r: .05, h: .26 } : { r: .07, h: .42 };
  const shade = small ? { r: .13, h: .18 } : { r: .19, h: .28 };
  return [
    cylinder(`${prefix}LampBase`, base.r, base.h, [0, y + base.h / 2, 0], "brass"),
    cylinder(`${prefix}LampShade`, shade.r, shade.h, [0, y + base.h + shade.h / 2, 0], "linen"),
  ];
}

function stair(width: number, run: number, steps: number, rail: "left" | "right" | "both", rise: number): PlanPart[] {
  const riser = rise / steps;
  const going = run / steps;
  const tread = .07;
  const parts: PlanPart[] = [];
  // Treads climb toward −z. The last one lands flush with the floor above, inside its hole.
  for (let i = 0; i < steps; i += 1) parts.push(box(`Tread${i + 1}`, [width, tread, going + .03], [0, (i + 1) * riser - tread / 2, run / 2 - (i + .5) * going], "timber"));

  const pitch = Math.atan2(rise, run);
  const length = Math.hypot(run, rise);
  const nosing = rise / 2 + riser / 2; // tread top at the middle of the run
  // A single stringer under the middle of the treads, inclined with the flight.
  parts.push(box("Stringer", [.14, .22, length], [0, nosing - tread - .11 / Math.cos(pitch), 0], "charcoal", [pitch, 0, 0]));

  const sides = rail === "both" ? [-1, 1] : [rail === "right" ? 1 : -1];
  for (const side of sides) {
    const x = side * (width / 2 + .03);
    const tag = side > 0 ? "R" : "L";
    parts.push(box(`Balustrade${tag}`, [.02, .9, length], [x, nosing + .5, 0], "glass", [pitch, 0, 0]));
    parts.push(box(`Handrail${tag}`, [.05, .05, length], [x, nosing + .5 + .47 / Math.cos(pitch), 0], "brass", [pitch, 0, 0]));
  }
  return parts;
}

/** The parts of one item, in its own frame. */
export function itemParts(item: PlanItem, context: CatalogueContext): PlanPart[] {
  switch (item.kind) {
    case "box":
      return [box("", item.size, [0, item.size[1] / 2, 0], item.finish)];
    case "cylinder":
      return [cylinder("", item.radius, item.height, [0, item.height / 2, 0], item.finish)];
    case "rug":
      return [box("Rug", [item.size[0], .02, item.size[1]], [0, .01, 0], item.finish ?? "linen")];

    case "sofa": {
      const w = item.width;
      return [
        box("Seat", [w - .36, .42, .78], [0, .21, .06], "fabric"),
        box("Back", [w, .78, .2], [0, .39, -.35], "fabric"),
        box("ArmL", [.18, .6, .9], [-(w / 2 - .09), .3, 0], "fabric"),
        box("ArmR", [.18, .6, .9], [w / 2 - .09, .3, 0], "fabric"),
        box("CushionL", [.5, .4, .14], [-(w / 2 - .55), .62, -.18], "linen"),
        box("CushionR", [.5, .4, .14], [w / 2 - .55, .62, -.18], "linen"),
      ];
    }

    case "table": {
      const [w, d] = item.size;
      const h = item.height;
      const finish = item.finish ?? "oak";
      const top = box("Top", [w, .05, d], [0, h - .025, 0], finish);
      // Low tables sit on a plinth; taller ones stand on legs.
      if (h < .6) return [top, box("Plinth", [Math.max(w - .2, .1), h - .05, Math.max(d - .2, .1)], [0, (h - .05) / 2, 0], "charcoal")];
      return [top, ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => cylinder(`Leg${i}`, .025, h - .05, [sx * (w / 2 - .1), (h - .05) / 2, sz * (d / 2 - .1)], "matteBlack"))];
    }

    case "lamp":
      return lamp("", 0);

    case "mediaWall": {
      const w = item.width;
      return [
        box("Unit", [w, .45, .4], [0, .225, 0], "charcoal"),
        box("Screen", [Math.min(1.7, w * .78), .96, .05], [0, 1.2, -.17], "matteBlack"),
        box("Shelf", [w * .86, .05, .28], [0, 1.95, -.06], "oak"),
        box("Books", [.5, .2, .2], [-w * .22, 2.075, -.08], "slate"),
      ];
    }

    case "kitchenRun": {
      const w = item.width;
      const counter = [
        box("Base", [w, .88, .62], [0, .44, 0], "charcoal"),
        box("Worktop", [w + .02, .04, .64], [0, .9, 0], "stone"),
        box("Hob", [.6, .01, .5], [w * .22, .925, .02], "matteBlack"),
      ];
      if (item.upper === false) return counter;
      return [
        ...counter,
        box("Splashback", [w, .48, .03], [0, 1.16, -.295], "stone"),
        box("Cabinets", [w, .72, .38], [0, 1.76, -.12], "oak"),
      ];
    }

    case "island": {
      const [w, d] = item.size;
      const parts = [
        box("Body", [w - .15, .9, d - .15], [0, .45, 0], "stone"),
        box("Top", [w, .06, d], [0, .93, 0], "cream"),
      ];
      if (item.sink) parts.push(box("Sink", [.62, .02, .44], [-w * .2, .965, 0], "matteBlack"), cylinder("Tap", .028, .38, [-w * .2, 1.15, -.22], "brass"));
      spread(item.stools ?? 0, .62).forEach((x, i) => parts.push(
        cylinder(`Stool${i}Seat`, .17, .06, [x, .68, d / 2 + .35], "oak"),
        cylinder(`Stool${i}Leg`, .035, .65, [x, .325, d / 2 + .35], "matteBlack"),
      ));
      return parts;
    }

    case "dining": {
      const [w, d] = item.size;
      const parts: PlanPart[] = [
        box("Top", [w, .06, d], [0, .74, 0], "timber"),
        ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => cylinder(`Leg${i}`, .03, .71, [sx * (w / 2 - .12), .355, sz * (d / 2 - .12)], "matteBlack")),
      ];
      // Chairs split between the two long sides, each facing the table.
      const chairs = item.chairs ?? 0;
      const perSide = [Math.ceil(chairs / 2), Math.floor(chairs / 2)];
      perSide.forEach((count, sideIndex) => {
        const side = sideIndex === 0 ? -1 : 1;
        spread(count, .65).forEach((x, i) => parts.push(
          box(`Chair${sideIndex}${i}Seat`, [.46, .45, .46], [x, .225, side * (d / 2 + .28)], "green"),
          box(`Chair${sideIndex}${i}Back`, [.46, .42, .06], [x, .66, side * (d / 2 + .48)], "green"),
        ));
      });
      return parts;
    }

    case "pendants": {
      // A metre below the ceiling on cords; outdoors there is nothing to hang them from.
      if (context.ceiling <= 0) return [];
      const shade = context.ceiling - 1;
      return spread(item.count, item.spacing ?? .6).flatMap((x, i) => [
        cylinder(`${i}Shade`, .13, .18, [x, shade, 0], "brass"),
        box(`${i}Cord`, [.014, context.ceiling - shade - .09, .014], [x, (context.ceiling + shade + .09) / 2, 0], "matteBlack"),
      ]);
    }

    case "bed": {
      const w = item.width;
      const back = -BED_LENGTH / 2;
      return [
        box("Headboard", [w + .1, 1.0, .08], [0, .5, back + .04], "green"),
        box("Base", [w, .3, BED_LENGTH - .08], [0, .15, .04], "charcoal"),
        box("Mattress", [w - .08, .22, BED_LENGTH - .16], [0, .41, .06], "cream"),
        box("PillowL", [w / 2 - .15, .12, .4], [-w / 4, .58, back + .38], "linen"),
        box("PillowR", [w / 2 - .15, .12, .4], [w / 4, .58, back + .38], "linen"),
        box("Throw", [w - .04, .04, .55], [0, .54, BED_LENGTH / 2 - .4], "slate"),
      ];
    }

    case "bedside":
      return [box("Table", [.44, .45, .4], [0, .225, 0], "timber"), ...lamp("", .45, true)];

    case "wardrobe": {
      const w = item.width;
      const doors = Math.max(1, Math.round(w / .5));
      const lines = spread(doors - 1, w / doors).map((x, i) => box(`Line${i}`, [.02, 1.96, .02], [x, 1.05, .3], "charcoal"));
      return [box("Body", [w, 2.1, .6], [0, 1.05, 0], "oak"), ...lines];
    }

    case "bench":
      return [box("Seat", [item.width, .42, .45], [0, .21, 0], "fabric")];

    case "desk": {
      const w = item.width;
      return [
        box("Top", [w, .04, .6], [0, .74, 0], "oak"),
        box("SideL", [.04, .72, .56], [-(w / 2 - .02), .36, 0], "oak"),
        box("SideR", [.04, .72, .56], [w / 2 - .02, .36, 0], "oak"),
        box("ChairSeat", [.44, .45, .44], [0, .225, .5], "slate"),
        box("ChairBack", [.44, .4, .05], [0, .65, .72], "slate"),
      ];
    }

    case "vanity": {
      const w = item.width;
      return [
        box("Cabinet", [w, .78, .48], [0, .39, 0], "stone"),
        box("Basin", [.5, .12, .34], [0, .84, .02], "cream"),
        cylinder("Tap", .02, .2, [0, .94, -.17], "brass"),
        box("MirrorFrame", [w * .85 + .04, .89, .01], [0, 1.5, -.255], "brass"),
        box("Mirror", [w * .85, .85, .02], [0, 1.5, -.24], "glass"),
      ];
    }

    case "toilet":
      return [
        box("Cistern", [.4, .75, .18], [0, .375, -.25], "cream"),
        cylinder("Bowl", .2, .42, [0, .21, .07], "cream"),
        cylinder("Seat", .21, .03, [0, .435, .07], "cream"),
      ];

    case "tub": {
      const l = item.length;
      return [
        box("Shell", [l, .58, .8], [0, .29, 0], "cream"),
        box("Water", [l - .16, .02, .64], [0, .5, 0], "water"),
        cylinder("Tap", .026, .3, [-(l / 2 - .08), .73, 0], "brass"),
      ];
    }

    case "showerScreen":
      return [box("Glass", [item.length, 1.95, .03], [0, .995, 0], "glass"), box("Bar", [item.length, .03, .03], [0, 1.985, 0], "brass")];

    case "towelRail": {
      const w = item.width;
      return [
        box("Bar", [w, .04, .04], [0, 0, 0], "brass"),
        box("StandoffL", [.03, .03, .08], [-(w / 2 - .03), 0, -.05], "brass"),
        box("StandoffR", [.03, .03, .08], [w / 2 - .03, 0, -.05], "brass"),
      ];
    }

    case "stair":
      return stair(item.width, item.run, item.steps, item.rail ?? "right", context.rise);

    case "tree": {
      const trunk = item.height - .25;
      if (item.form === "round") {
        // A canopy of overlapping mounds, its trunk running up into it.
        const c = item.canopy, top = item.height;
        const leaf = (name: string, size: Vec3, position: Vec3): PlanPart => ({ name, shape: "sphere", size, position, finish: "foliage" });
        return [
          cylinder("Trunk", .12, top - c * .9, [0, (top - c * .9) / 2, 0], "bark"),
          leaf("Canopy", [c * 2, c * 1.5, c * 2], [0, top - c * .55, 0]),
          leaf("CanopyL", [c * 1.4, c * 1.1, c * 1.4], [-c * .7, top - c * .85, c * .2]),
          leaf("CanopyR", [c * 1.4, c * 1.2, c * 1.4], [c * .65, top - c * .8, -c * .25]),
        ];
      }
      return [
        cylinder("Trunk", .1, trunk, [0, trunk / 2, 0], "timber"),
        cylinder("Canopy", item.canopy, .55, [0, item.height - .275, 0], "green"),
        cylinder("Crown", item.canopy * .65, .35, [0, item.height + .1, 0], "green"),
      ];
    }

    case "palm": {
      // A trunk in five tapering pieces that leans a little more toward the top.
      const h = item.height;
      const lean = h * .07;
      const parts: PlanPart[] = [];
      for (let i = 0; i < 5; i += 1) {
        const t0 = i / 5, t1 = (i + 1) / 5;
        const x0 = lean * t0 * t0, x1 = lean * t1 * t1;
        const length = Math.hypot(x1 - x0, h / 5);
        parts.push({ name: `Trunk${i}`, shape: "cylinder", size: [.3 - i * .03, length + .02, .3 - i * .03], position: [(x0 + x1) / 2, (t0 + t1) / 2 * h, 0], finish: "bark", rotation: [0, 0, -Math.atan2(x1 - x0, h / 5)] });
      }
      // Fronds in two pieces each: rising out of the crown, then drooping. They grow with the palm.
      const crown: Vec3 = [lean, h, 0];
      const scale = Math.min(1.3, Math.max(.55, h / 8));
      for (let i = 0; i < 9; i += 1) {
        const yaw = (i / 9) * Math.PI * 2 + (i % 2) * .2;
        let start = crown;
        for (const [piece, droop, baseLength, baseWidth] of [[0, -.15, 1.1, .42], [1, .75, 1.2, .32]] as const) {
          const length = baseLength * scale, width = baseWidth * scale;
          const dir: Vec3 = [Math.sin(yaw) * Math.cos(droop), -Math.sin(droop), Math.cos(yaw) * Math.cos(droop)];
          const centre: Vec3 = [start[0] + dir[0] * length / 2, start[1] + dir[1] * length / 2, start[2] + dir[2] * length / 2];
          parts.push({ name: `Frond${i}${piece}`, shape: "box", size: [width, .03, length], position: centre, finish: "foliage", rotation: [droop, yaw, 0] });
          start = [start[0] + dir[0] * length, start[1] + dir[1] * length, start[2] + dir[2] * length];
        }
      }
      return parts;
    }

    case "screen": {
      const { width: w, height: h } = item;
      const finish = item.finish ?? "screen";
      const depth = item.pattern === "fins" ? .14 : .12;
      if (item.pattern === "fins") {
        const count = Math.max(2, Math.round(w / .14));
        return [
          ...spread(count, (w - .05) / (count - 1)).map((x, i) => box(`Fin${i}`, [.05, h, depth], [x, h / 2, 0], finish)),
          box("RailTop", [w, .05, depth], [0, h - .025, 0], finish),
          box("RailBottom", [w, .05, depth], [0, .025, 0], finish),
        ];
      }
      // A breeze-block wall read as its lattice: a grid of joints about a block apart.
      const across = Math.max(2, Math.round(w / .3) + 1), up = Math.max(2, Math.round(h / .3) + 1);
      return [
        ...spread(across, (w - .06) / (across - 1)).map((x, i) => box(`Mullion${i}`, [.06, h, depth], [x, h / 2, 0], finish)),
        ...spread(up, (h - .06) / (up - 1)).map((y, i) => box(`Course${i}`, [w, .06, depth], [0, h / 2 + y, 0], finish)),
      ];
    }

    case "shrub": {
      // A rounded clump: one large mound with two smaller ones leaning out of it.
      const r = item.radius, h = item.height;
      const mound = (name: string, size: Vec3, position: Vec3): PlanPart => ({ name, shape: "sphere", size, position, finish: "foliage" });
      return [
        mound("", [r * 2, h * 1.05, r * 2], [0, h * .5, 0]),
        mound("Side", [r * 1.3, h * .75, r * 1.3], [r * .6, h * .36, r * .25]),
        mound("Back", [r * 1.2, h * .7, r * 1.2], [-r * .5, h * .34, -r * .35]),
      ];
    }

    case "planter": {
      const [w, h, d] = item.size;
      return [box("Box", [w, h, d], [0, h / 2, 0], "stone"), box("Bed", [w - .12, .06, d - .12], [0, h - .01, 0], "green")];
    }

    case "pool": {
      const [w, d] = item.size;
      const coping = .2;
      return [
        box("Water", [w, .06, d], [0, .02, 0], "water"),
        box("CopingFront", [w + coping * 2, .1, coping], [0, .05, d / 2 + coping / 2], "stone"),
        box("CopingBack", [w + coping * 2, .1, coping], [0, .05, -(d / 2 + coping / 2)], "stone"),
        box("CopingL", [coping, .1, d], [-(w / 2 + coping / 2), .05, 0], "stone"),
        box("CopingR", [coping, .1, d], [w / 2 + coping / 2, .05, 0], "stone"),
      ];
    }

    case "canopy":
      return [box("Slab", [item.size[0], .18, item.size[1]], [0, .09, 0], "charcoal")];

    case "fins":
      return spread(item.count, item.spacing).map((x, i) => box(`${i}`, [.09, item.height, .38], [x, item.height / 2, 0], "timber"));
  }
}
