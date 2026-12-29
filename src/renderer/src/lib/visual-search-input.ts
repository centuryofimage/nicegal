import type { ExternalVisualReference } from "../../../shared/backend";
import type { OcrSearchController } from "./ocr-search.svelte";

import { m } from "../../../shared/paraglide/messages.js";
import { errorMessage } from "./errors";
import { searchableImage, visualFileBase64 } from "./visual-file";

const MEBIBYTE = 1024 * 1024;
const VISUAL_FILE_LIMIT_BYTES = 16 * MEBIBYTE;

interface VisualInputOptions {
  /** Start a new visual search from these images instead of adding to the current one. */
  replace: boolean;
  /** Shows a message, or clears it when empty. */
  report: (message: string) => void;
}

/** Image imports belong to the visual-search session that requested them.
 * Clearing or changing scope while a picker/read is pending discards the late result. */
export async function addVisualFiles(
  ocrSearch: OcrSearchController,
  files: File[],
  { replace, report }: VisualInputOptions,
): Promise<void> {
  const session = ocrSearch.visualSessionRevision;
  const accepted: ExternalVisualReference[] = [];
  for (const file of files.slice(0, 16)) {
    let image: Blob;
    let bytesBase64: string;
    try {
      image = await searchableImage(file);
      bytesBase64 = image.size > VISUAL_FILE_LIMIT_BYTES ? "" : await visualFileBase64(image);
    } catch (error: unknown) {
      if (session === ocrSearch.visualSessionRevision) report(errorMessage(error));
      return;
    }
    if (session !== ocrSearch.visualSessionRevision) return;
    if (image.size > VISUAL_FILE_LIMIT_BYTES) {
      report(
        m.visual_search_file_too_large({
          name: file.name,
          limit: VISUAL_FILE_LIMIT_BYTES / MEBIBYTE,
        }),
      );
      continue;
    }
    accepted.push({ displayName: file.name, bytesBase64 });
  }
  if (accepted.length && session === ocrSearch.visualSessionRevision)
    ocrSearch.addExternalReferences(accepted, replace);
}

/** Searches by the first link that turns out to be an image. */
export async function addVisualLinks(
  ocrSearch: OcrSearchController,
  links: string[],
  options: VisualInputOptions,
): Promise<void> {
  const session = ocrSearch.visualSessionRevision;
  options.report(m.image_link_loading());
  let failure = "";
  for (const link of links) {
    let file: File | null = null;
    try {
      file = await linkedImage(link);
    } catch (error: unknown) {
      failure ||= errorMessage(error);
    }
    if (session !== ocrSearch.visualSessionRevision) return options.report("");
    if (file) {
      options.report("");
      return addVisualFiles(ocrSearch, [file], options);
    }
  }
  options.report(failure);
}

async function linkedImage(link: string): Promise<File> {
  const inline = /^data:(image\/[\w.+-]+);base64,(.+)$/is.exec(link);
  if (inline) {
    const bytes = Uint8Array.from(atob(inline[2]), (character) => character.charCodeAt(0));
    return new File([bytes], m.image_link_inline_name(), { type: inline[1].toLowerCase() });
  }
  const image = await window.nicegal.native.downloadImage(link);
  return new File([image.bytes], image.displayName, { type: image.mediaType });
}

export async function chooseVisualFile(ocrSearch: OcrSearchController): Promise<void> {
  const session = ocrSearch.visualSessionRevision;
  try {
    const reference = await window.nicegal.native.chooseVisualSearchImage();
    if (reference && session === ocrSearch.visualSessionRevision) {
      ocrSearch.addExternalReferences([reference]);
    }
  } catch (error: unknown) {
    if (session === ocrSearch.visualSessionRevision) {
      ocrSearch.error = error instanceof Error ? error.message : String(error);
    }
  }
}
