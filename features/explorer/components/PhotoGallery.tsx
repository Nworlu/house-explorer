"use client";

import Image from "next/image";
import { useState } from "react";
import type { GalleryPhoto } from "../types/property";

/** Phones have no free corner: the property panel spans the bottom, so the gallery starts folded. */
const FOLDED_BELOW = "(max-width: 640px)";

export function PhotoGallery({ photos }: { photos: GalleryPhoto[] }) {
  const [activeId, setActiveId] = useState(photos[0]?.id);
  // Read once on mount. The explorer renders client-side after the property loads, so there is no server pass to disagree with.
  const [open, setOpen] = useState(() => typeof window === "undefined" || !window.matchMedia(FOLDED_BELOW).matches);
  const active = photos.find((photo) => photo.id === activeId) ?? photos[0];
  if (!active) return null;
  return (
    <div className={`photo-gallery${open ? "" : " is-folded"}`}>
      <button type="button" className="photo-gallery-toggle" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        <span>Photographs</span>
        <small>{photos.length}</small>
        <i aria-hidden="true">{open ? "−" : "+"}</i>
      </button>
      {open && (
        <>
          <div className="photo-gallery-frame"><Image src={active.url} alt={active.caption ?? "Property photograph"} fill unoptimized sizes="260px" /></div>
          {photos.length > 1 && (
            <div className="photo-gallery-strip">
              {photos.map((photo) => (
                <button type="button" key={photo.id} aria-pressed={photo.id === active.id} aria-label={photo.caption ?? "Property photograph"} onClick={() => setActiveId(photo.id)}>
                  <Image src={photo.url} alt="" fill unoptimized sizes="46px" />
                </button>
              ))}
            </div>
          )}
          {active.caption && <small className="photo-gallery-caption">{active.caption}</small>}
        </>
      )}
    </div>
  );
}
