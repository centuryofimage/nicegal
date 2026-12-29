<!--
  @component
  Searches visually by images dropped anywhere in the window or pasted: files, or links to images
  as browsers give them. In the Like scope the images join the current examples; in any other
  scope they start a new visual search.

  Photos dragged out of the gallery come back as ordinary file drags. Those are accepted only on
  an element marked `data-photo-drop`, and are used as the library items they are.
-->
<script lang="ts">
  import type { LibraryViewController } from "../lib/library-view.svelte";

  import { m } from "../../../shared/paraglide/messages.js";
  import { useApplication } from "../lib/application.svelte";
  import { imageTransfer, namesImageFile, type ImageTransfer } from "../lib/image-transfer";
  import { parseQuery } from "../lib/search-query";
  import { addVisualFiles, addVisualLinks } from "../lib/visual-search-input";

  let { view }: { view: LibraryViewController } = $props();
  const {
    services: { ocrSearch },
  } = useApplication();

  let hovering = $state(false);
  const adding = $derived(parseQuery(ocrSearch.query).scope === "like");

  /** Claims a file or link drag, so the window never opens what is dropped. Null for other drags. */
  function claimImages(event: DragEvent): DataTransfer | null {
    const data = event.dataTransfer;
    if (!data?.types.some((type) => type === "Files" || type === "text/uri-list")) return null;
    event.preventDefault();
    return data;
  }

  function accepts(event: DragEvent): boolean {
    if (document.querySelector("dialog:modal")) return false;
    if (!view.draggedItems) return true;
    return event.target instanceof Element && event.target.closest("[data-photo-drop]") !== null;
  }

  function dragover(event: DragEvent): void {
    const data = claimImages(event);
    if (!data) return;
    const accepted = accepts(event);
    // A link drag may allow only linking; an effect the source disallows refuses the drop.
    const effect = /copy|all|uninitialized/i.test(data.effectAllowed) ? "copy" : "link";
    data.dropEffect = accepted ? effect : "none";
    hovering = accepted && !view.draggedItems;
  }

  function dragleave(event: DragEvent): void {
    // Moving between elements names the one entered; leaving or cancelling names none.
    if (event.relatedTarget === null) hovering = false;
  }

  function drop(event: DragEvent): void {
    const data = claimImages(event);
    if (!data) return;
    hovering = false;
    const dragged = view.draggedItems;
    const accepted = accepts(event);
    view.endFileDrag();
    if (!accepted) return;
    view.showActionNotice("");
    if (dragged) {
      if (view.detailItem) view.closeDetail();
      ocrSearch.addLibraryReferences(dragged, !adding);
    } else search(imageTransfer(data));
  }

  function paste(event: ClipboardEvent): void {
    const data = event.clipboardData;
    if (event.defaultPrevented || !data || document.querySelector("dialog:modal")) return;
    const images = imageTransfer(data);
    const target = event.target;
    const field = target instanceof Element && target.closest("input, textarea, [contenteditable]");
    const text = data.getData("text/plain").trim();
    // A field keeps text as text, other links included: a photo's own text can hold a web address.
    if (field && text && !namesImageFile(text)) return;
    // Copied page text can include pictures; only a link on its own is meant as one.
    if (!images.files.length && (text ? !images.links.includes(text) : !images.links.length))
      return;
    event.preventDefault();
    search(images);
  }

  function search({ files, links }: ImageTransfer): void {
    if (view.detailItem) view.closeDetail();
    const options = { replace: !adding, report: view.showActionNotice };
    if (files.length) void addVisualFiles(ocrSearch, files, options);
    else if (links.length) void addVisualLinks(ocrSearch, links, options);
    else view.showActionNotice(m.file_drop_images_only());
  }

  /** The pointer is free again, so no drag is in progress. */
  function endDrag(): void {
    hovering = false;
    view.endFileDrag();
  }
</script>

<!-- A drag from another program starts after this window loses focus or sees a free pointer. -->
<svelte:window
  ondragenter={dragover}
  ondragover={dragover}
  ondragleave={dragleave}
  ondrop={drop}
  onpaste={paste}
  onblur={endDrag}
  onpointerdowncapture={endDrag}
  onpointermovecapture={(event) => event.buttons === 0 && endDrag()}
  onkeydowncapture={(event) => {
    if (event.key === "Escape") hovering = false;
  }}
/>

{#if hovering}
  <div class="file-drop">
    <span>{adding ? m.file_drop_add_to_search() : m.file_drop_find_similar()}</span>
  </div>
{/if}

<style>
  .file-drop {
    position: fixed;
    z-index: calc(var(--z-popover) + 1);
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 2px dashed var(--accent);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    pointer-events: none;
  }

  span {
    max-width: calc(100% - 2 * var(--space-16));
    padding: var(--space-8) var(--space-16);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface-1);
    box-shadow: var(--shadow-overlay);
    color: var(--text-primary);
    font-size: var(--font-size-md);
    text-align: center;
  }
</style>
