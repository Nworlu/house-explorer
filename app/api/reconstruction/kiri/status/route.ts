import { NextResponse } from "next/server";

const KIRI_BASE = "https://api.kiriengine.app/api/v1/open";

/**
 * KIRI's status enum: -1 Uploading, 0 Processing, 1 Failed, 2 Successful,
 * 3 Queuing, 4 Exported. "Successful" means reconstruction finished but the
 * export artifact isn't ready yet — the job isn't collectable until "Exported".
 */
function normalize(kiriStatus: number): { status: "queued" | "reconstructing" | "optimizing" | "succeeded" | "failed"; progress: number } {
  switch (kiriStatus) {
    case -1: return { status: "queued", progress: 5 };
    case 3: return { status: "queued", progress: 10 };
    case 0: return { status: "reconstructing", progress: 55 };
    case 2: return { status: "optimizing", progress: 85 };
    case 4: return { status: "succeeded", progress: 100 };
    case 1: return { status: "failed", progress: 0 };
    default: return { status: "reconstructing", progress: 50 };
  }
}

export async function GET(request: Request) {
  const apiKey = process.env.KIRI_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "KIRI_API_KEY is not configured on the server." }, { status: 500 });

  const jobId = new URL(request.url).searchParams.get("jobId");
  if (!jobId) return NextResponse.json({ error: "jobId is required" }, { status: 400 });

  const response = await fetch(`${KIRI_BASE}/model/getStatus?serialize=${encodeURIComponent(jobId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) return NextResponse.json({ error: `KIRI status check failed (${response.status}).` }, { status: 502 });

  const data = await response.json();
  const rawStatus: number | undefined = data?.data?.status ?? data?.status;
  if (rawStatus === undefined) return NextResponse.json({ error: "KIRI did not return a status.", detail: data }, { status: 502 });

  return NextResponse.json(normalize(rawStatus));
}
