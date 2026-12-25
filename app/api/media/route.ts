import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

const MAX_BYTES = 250 * 1024 * 1024;
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}$/;
const ALLOWED = new Set([".glb", ".gltf", ".splat", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".heic", ".heif"]);

/**
 * Stores a studio upload where the explorer can fetch it by a normal URL.
 *
 * Same limit as the Kiri result route: `public/models/generated/` survives
 * `npm run dev` on this machine and is not durable on a host with an ephemeral disk.
 */
export async function POST(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  const name = form.get("name");
  if (!(file instanceof File) || typeof name !== "string") return NextResponse.json({ error: "A file and a name are required." }, { status: 400 });
  if (!NAME.test(name)) return NextResponse.json({ error: "That file name cannot be stored." }, { status: 400 });
  const extension = path.extname(name).toLowerCase();
  if (!ALLOWED.has(extension)) return NextResponse.json({ error: `A ${extension || "file"} cannot be stored.` }, { status: 400 });
  if (file.size <= 0) return NextResponse.json({ error: "The file is empty." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "This file is over 250 MB." }, { status: 400 });

  const dir = path.join(process.cwd(), "public", "models", "generated");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), Buffer.from(await file.arrayBuffer()));
  return NextResponse.json({ url: `/models/generated/${name}` });
}
