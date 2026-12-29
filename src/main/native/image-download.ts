import { net } from "electron";

import type { DownloadedImage } from "../../shared/backend";

import { m } from "../../shared/paraglide/messages.js";

const LIMIT_BYTES = 16 * 1024 * 1024;

/** Downloads an image link the user dropped or pasted, to use as a visual search example. */
export async function downloadImage(value: unknown): Promise<DownloadedImage> {
  if (typeof value !== "string" || !URL.canParse(value)) throw new TypeError("Expected a web link");
  const url = new URL(value);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
    throw new TypeError("Only web links without credentials can be downloaded");

  let response: Response;
  try {
    response = await net.fetch(url.href, {
      headers: { Accept: "image/webp,image/png,image/jpeg,image/*;q=0.8" },
      credentials: "omit",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new Error(m.image_link_failed(), { cause: error });
  }
  const mediaType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(m.image_link_failed());
  }
  if (!mediaType.startsWith("image/")) {
    await response.body.cancel();
    throw new Error(m.image_link_not_image());
  }

  // The declared length is optional and unverified, so the limit applies to the bytes received.
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      size += chunk.byteLength;
      if (size > LIMIT_BYTES) break;
      chunks.push(chunk);
    }
  } catch (error) {
    throw new Error(m.image_link_failed(), { cause: error });
  }
  if (size > LIMIT_BYTES) {
    await reader.cancel();
    throw new Error(m.common_visual_image_too_large());
  }
  return { displayName: fileName(url), mediaType, bytes: new Uint8Array(Buffer.concat(chunks)) };
}

function fileName(url: URL): string {
  const name = url.pathname.split("/").pop();
  if (!name) return url.hostname;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}
