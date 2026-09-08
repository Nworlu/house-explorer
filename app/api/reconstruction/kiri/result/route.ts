import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { NextResponse } from "next/server";

const KIRI_BASE = "https://api.kiriengine.app/api/v1/open";

/**
 * Fetches the finished model and copies it into the app so the explorer can load
 * it by a stable path.
 *
 * KIRI's download link expires after 60 minutes, so this route resolves that link
 * and pulls the file down immediately rather than returning the link itself.
 *
 * KNOWN LIMITATION: it writes into public/models/generated/, which is durable on
 * a local `npm run dev` but is NOT durable on Vercel — the filesystem there is
 * ephemeral per deployment and read-only outside /tmp. This route works for
 * testing against the free tier locally. Before this runs in production, the
 * write below needs to target Cloud Storage (or equivalent) instead of disk —
 * the same Firebase Storage step already deferred elsewhere in this project.
 */
export async function GET(request: Request) {
  const apiKey = process.env.KIRI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "KIRI_API_KEY is not configured on the server." }, { status: 500 });

  const jobId = new URL(request.url).searchParams.get("jobId");
  if (!jobId) return NextResponse.json({ error: "jobId is required" }, { status: 400 });

  const linkResponse = await fetch(`${KIRI_BASE}/model/getModelZip?serialize=${encodeURIComponent(jobId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!linkResponse.ok) return NextResponse.json({ error: `KIRI export link request failed (${linkResponse.status}).` }, { status: 502 });

  const linkData = await linkResponse.json();
  const zipUrl: string | undefined = linkData?.data?.modelUrl ?? linkData?.modelUrl;
  if (!zipUrl) return NextResponse.json({ error: "KIRI did not return a model URL.", detail: linkData }, { status: 502 });

  const zipResponse = await fetch(zipUrl);
  if (!zipResponse.ok) return NextResponse.json({ error: `Could not download the export (${zipResponse.status}). The 60-minute link may have expired — retry the export.` }, { status: 502 });

  const zip = await JSZip.loadAsync(await zipResponse.arrayBuffer());
  const glbEntry = Object.values(zip.files).find((file) => !file.dir && file.name.toLowerCase().endsWith(".glb"));
  if (!glbEntry) return NextResponse.json({ error: "The export did not contain a .glb file." }, { status: 502 });

  const dir = path.join(process.cwd(), "public", "models", "generated");
  await mkdir(dir, { recursive: true });
  const fileName = `${jobId}.glb`;
  await writeFile(path.join(dir, fileName), await glbEntry.async("nodebuffer"));

  return NextResponse.json({ modelUrl: `/models/generated/${fileName}` });
}
