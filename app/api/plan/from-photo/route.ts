import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { photoPlanFrom } from "@/features/property-creation/photoPlan/layoutToPlan";
import { photoLayoutSchema } from "@/features/property-creation/photoPlan/photoLayout";

/**
 * Reads a photograph of a house (and its floor plan, when there is one) with
 * Claude, and returns a HousePlan the explorer builds into a walkable model.
 *
 * Claude returns only a compact room layout and the look of the outside, as
 * structured output; layoutToPlan works out the walls, doors, windows, stair
 * and furniture. Credentials come from the server's environment: an
 * ANTHROPIC_API_KEY, or an `ant auth login` profile on a development machine.
 */

const MODEL = "claude-opus-5-6";
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
/** The API's limit for one image. The studio sends downscaled JPEGs far below it. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PDF_BYTES = 20 * 1024 * 1024;

const SYSTEM = `You turn a listing photograph of a house into a simple architectural layout. Software builds the layout into a 3D model that buyers walk through room by room, so it should be a believable plan of this particular house.

Read the photograph for what it shows: how wide the house is, how many storeys, the roof form, the wall material and colour, the window sizes and their rhythm, and where the front door is. Estimate sizes from things of known size: a storey is about 3 m floor to floor, a front door about 1 m wide and 2.1 m tall, a window about 1.2 to 1.5 m tall, a car about 4.5 m long. A house usually runs back from the street at least as far as it is wide, unless the photo shows otherwise.

If a floor plan is attached, take the rooms from it: their names, types, sizes and positions. Without one, lay the rooms out the way a house of this size and style in this location is usually planned, consistent with the windows on the front: big windows usually light living rooms, small high windows usually light bathrooms. Say in notes which parts you guessed.

Coordinates are metres as seen standing in the street facing the house. A room's left is measured from the left end of the front façade, fromFront from the front façade into the house; width runs left to right and depth front to back. Every room lies inside the building's width and depth, rooms on one storey do not overlap, and together they cover the floor. Space you leave uncovered becomes hallway.

Each storey above the ground needs a stair arriving from below: give every storey a hall or landing (type circulation) at least 1.3 m wide and 4.5 m long, with those on consecutive storeys stacked over each other. Every room needs a wall at least 1 m long shared with a hall, a living room or a kitchen, so it can have a door.

Aim for the number of bedrooms and floors the agent gives. If the photo shows otherwise, follow the photo and say so in notes.

Copy the front of the house as the photo shows it, because buyers compare the model with the photo. List every window and glazed door on the front in frontOpenings with its real position, width, sill and head, and mark the ones with shutters. Give the front door's width and centre. Count the front steps for groundRaise. Give each corner of the outline its radius: 0 where walls meet square, a few metres where the walls curve round a corner, as a floor plan's rounded ends show. Give the roof edge's visible thickness and how far the roof projects, any columns or posts holding it up, and any breeze-block walls or timber fin screens on the front, with their extent.

Then the setting: the main ground surface, the driveway or front path, and the palms, trees and large shrubs you can see, placed where they stand. Plants seen above or beyond the roof stand behind the house: give them an out further back than the house's depth.

Colours are hex values taken from the photo: the main wall colour, the roof, the window frames, painted details such as shutters, and screens. For a flat or parapet roof use shape flat.

Notes are shown to the agent in the studio's review list: short plain sentences about what is uncertain, never more than five.`;

type Details = { title: string; location: string; description: string; bedrooms: number; floors: number };

function readDetails(value: FormDataEntryValue | null): Details {
  let data: Record<string, unknown> = {};
  try { data = typeof value === "string" ? (JSON.parse(value) as Record<string, unknown>) : {}; } catch { data = {}; }
  const text = (field: unknown, max: number) => (typeof field === "string" ? field.trim().slice(0, max) : "");
  const count = (field: unknown) => (typeof field === "number" && Number.isFinite(field) ? Math.min(20, Math.max(0, Math.round(field))) : 0);
  return { title: text(data.title, 120), location: text(data.location, 120), description: text(data.description, 1200), bedrooms: count(data.bedrooms), floors: count(data.floors) };
}

const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

export async function POST(request: Request) {
  const form = await request.formData();
  const photo = form.get("photo");
  const floorplan = form.get("floorplan");
  const details = readDetails(form.get("details"));

  if (!(photo instanceof File)) return fail(400, "A photo of the house is required.");
  if (!IMAGE_TYPES.has(photo.type)) return fail(400, "The photo must be a JPG, PNG, WEBP or GIF.");
  if (photo.size === 0 || photo.size > MAX_IMAGE_BYTES) return fail(400, "The photo must be under 5 MB.");

  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    { type: "image", source: { type: "base64", media_type: photo.type as "image/jpeg", data: Buffer.from(await photo.arrayBuffer()).toString("base64") } },
  ];
  if (floorplan instanceof File && floorplan.size > 0) {
    if (floorplan.type === "application/pdf") {
      if (floorplan.size > MAX_PDF_BYTES) return fail(400, "The floor plan PDF must be under 20 MB.");
      content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(await floorplan.arrayBuffer()).toString("base64") } });
    } else if (IMAGE_TYPES.has(floorplan.type) && floorplan.size <= MAX_IMAGE_BYTES) {
      content.push({ type: "image", source: { type: "base64", media_type: floorplan.type as "image/jpeg", data: Buffer.from(await floorplan.arrayBuffer()).toString("base64") } });
    } else {
      return fail(400, "The floor plan must be a JPG, PNG, WEBP or GIF under 5 MB, or a PDF.");
    }
  }
  const facts = [
    details.title && `Name: ${details.title}`,
    details.location && `Location: ${details.location}`,
    details.bedrooms && `Bedrooms: ${details.bedrooms}`,
    details.floors && `Floors: ${details.floors}`,
    details.description && `Description: ${details.description}`,
  ].filter(Boolean).join("\n");
  content.push({ type: "text", text: `${content.length > 1 ? "The first image is the photograph of the house; the second attachment is its floor plan." : "The image is the photograph of the house. There is no floor plan."}\n\nThe agent's details:\n${facts || "None given."}` });

  const client = new Anthropic();
  try {
    let response: Anthropic.Beta.BetaMessage | null = null;
    // A response that never matched the schema is discarded; one resend usually succeeds.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        // Thinking is always on for this model; effort sets how hard it works on the layout.
        output_config: { effort: "medium", format: { type: "json_schema", schema: photoLayoutSchema as unknown as Record<string, unknown> } },
        // On a declined request, the API retries on the model Anthropic recommends.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: SYSTEM,
        messages: [{ role: "user", content }],
      });
      if (response.stop_reason !== "schema_enforcement_failed") break;
    }
    if (!response) return fail(502, "Claude did not answer.");
    if (response.stop_reason === "refusal") return fail(422, "Claude would not read this photo. Try a different photo of the house.");
    if (response.stop_reason === "schema_enforcement_failed") return fail(502, "Claude could not lay out this house. Try again, or add a floor plan.");
    if (response.stop_reason === "max_tokens") return fail(502, "The layout was cut off before it finished. Try again.");

    const text = response.content.filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text").at(-1)?.text;
    if (!text) return fail(502, "Claude returned no layout. Try again.");
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return fail(502, "Claude's layout could not be read. Try again."); }

    try {
      return NextResponse.json(photoPlanFrom(raw, { bedrooms: details.bedrooms || undefined, floors: details.floors || undefined }));
    } catch (error) {
      return fail(422, error instanceof Error ? error.message : "No rooms could be read from this photo.");
    }
  } catch (error) {
    if (error instanceof Anthropic.CredentialsError) return fail(500, "Claude is not connected on this server. Set ANTHROPIC_API_KEY, or run `ant auth login` on this machine, then restart the dev server.");
    if (error instanceof Anthropic.AuthenticationError) return fail(500, "The server's Anthropic API key was rejected.");
    if (error instanceof Anthropic.RateLimitError) return fail(429, "Too many requests to Claude right now. Try again in a minute.");
    if (error instanceof Anthropic.BadRequestError) return fail(502, `Claude rejected the request: ${error.message}`);
    if (error instanceof Anthropic.APIConnectionError) return fail(502, "Could not reach Claude. Check the server's connection and try again.");
    if (error instanceof Anthropic.APIError) return fail(502, `Claude returned an error (${error.status ?? "unknown"}). Try again.`);
    throw error;
  }
}
