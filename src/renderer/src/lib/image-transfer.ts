/** What a drop or paste offers to search by: image files, or else links that may be images. */
export interface ImageTransfer {
  files: File[];
  /** Most likely image first. */
  links: string[];
}

const IMAGE_LINK = /^(https?:|data:image\/)/i;

/** Must run inside the event: a DataTransfer is empty once its handler returns. */
export function imageTransfer(data: DataTransfer): ImageTransfer {
  const files = [...data.files].filter((file) => file.type.startsWith("image/"));
  // An image inside a link is dragged with the page it links to as its URL. The markup names
  // the image itself, so it goes first.
  const html = data.getData("text/html");
  const source = html
    ? new DOMParser().parseFromString(html, "text/html").querySelector("img")?.getAttribute("src")
    : null;
  const links = [source ?? "", ...data.getData("text/uri-list").split(/\r?\n/)];
  const text = data.getData("text/plain").trim();
  if (!/\s/.test(text)) links.push(text);
  return { files, links: [...new Set(links.filter((link) => IMAGE_LINK.test(link)))] };
}

/** A link that names an image file, as opposed to one that could be any page. */
export function namesImageFile(link: string): boolean {
  if (/^data:image\//i.test(link)) return true;
  return (
    URL.canParse(link) && /\.(jpe?g|jfif|png|gif|webp|bmp|avif)$/i.test(new URL(link).pathname)
  );
}
