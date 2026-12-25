import { kiriProvider } from "./kiriProvider";
import { proxyProvider } from "./proxyProvider";
import type { ReconstructionProvider } from "./types";

const providers: Record<string, ReconstructionProvider> = { [proxyProvider.id]: proxyProvider, [kiriProvider.id]: kiriProvider };

/**
 * The reconstruction seam. Connecting a real service — a hosted capture API or an
 * own GPU worker — means implementing ReconstructionProvider and registering it
 * here; nothing upstream of this file changes.
 *
 * A mesh-producing provider keeps the explorer intact. A gaussian-splat provider
 * would not: floor isolation and the cutaway both key off mesh names, which a
 * splat does not have.
 */
export function getReconstructionProvider(): ReconstructionProvider {
  const requested = process.env.NEXT_PUBLIC_RECONSTRUCTION_PROVIDER;
  return (requested && providers[requested]) || proxyProvider;
}

export * from "./types";
