import { m } from "../../../shared/paraglide/messages.js";

/** The formats the search server decodes. */
const SERVER_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp"];

/** Redraws formats only the browser can read, such as AVIF, as PNG. */
export async function searchableImage(file: File): Promise<Blob> {
  if (SERVER_TYPES.includes(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap.close();
    return await canvas.convertToBlob({ type: "image/png" });
  } catch (error) {
    throw new Error(m.visual_file_read_failed(), { cause: error });
  }
}

/** Native asynchronous encoding avoids constructing a large binary string on the UI thread. */
export function visualFileBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string" || !result.includes(",")) {
        reject(new Error(m.visual_file_read_failed()));
        return;
      }
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error(m.visual_file_read_failed()));
    reader.onabort = () => reject(new Error(m.visual_file_read_cancelled()));
    reader.readAsDataURL(file);
  });
}
