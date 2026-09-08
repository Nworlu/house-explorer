import { NextResponse } from "next/server";

const KIRI_BASE = "https://api.kiriengine.app/api/v1/open";

/**
 * Proxies a Photo Scan job creation to KIRI Engine. The API key is a server-only
 * secret — it never reaches the browser bundle, only this route holds it.
 *
 * KIRI requires 20–300 images per job; the client is expected to have already
 * checked that against CapturePolicy.minimumTotalCaptures before calling this.
 */
export async function POST(request: Request) {
  const apiKey = process.env.KIRI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "KIRI_API_KEY is not configured on the server." }, { status: 500 });
  }

  const incoming = await request.formData();
  const images = incoming.getAll("imagesFiles");
  if (images.length < 20) {
    return NextResponse.json({ error: `KIRI requires at least 20 photos; received ${images.length}.` }, { status: 400 });
  }
  if (images.length > 300) {
    return NextResponse.json({ error: `KIRI accepts at most 300 photos; received ${images.length}.` }, { status: 400 });
  }

  const outgoing = new FormData();
  for (const image of images) outgoing.append("imagesFiles", image);
  outgoing.append("modelQuality", "0");
  outgoing.append("textureQuality", "0");
  outgoing.append("fileFormat", "GLB");
  outgoing.append("isMask", "0");
  outgoing.append("textureSmoothing", "0");

  const response = await fetch(`${KIRI_BASE}/photo/image`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: outgoing,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    return NextResponse.json({ error: `KIRI rejected the upload (${response.status}).`, detail }, { status: 502 });
  }

  const data = await response.json();
  const jobId: string | undefined = data?.data?.serialize ?? data?.serialize;
  if (!jobId) return NextResponse.json({ error: "KIRI did not return a job id.", detail: data }, { status: 502 });

  return NextResponse.json({ jobId });
}
