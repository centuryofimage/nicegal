<script lang="ts">
  import PanelLeft from "@lucide/svelte/icons/panel-left";
  import PanelRight from "@lucide/svelte/icons/panel-right";
  import { onDestroy, tick, untrack } from "svelte";

  import { m } from "../../shared/paraglide/messages.js";
  import AppMessage from "./components/AppMessage.svelte";
  import AppShell from "./components/AppShell.svelte";
  import BackendFailureMessage from "./components/BackendFailureMessage.svelte";
  import DetailView from "./components/DetailView.svelte";
  import FileDropTarget from "./components/FileDropTarget.svelte";
  import GalleryDialogs from "./components/GalleryDialogs.svelte";
  import GallerySizeSlider from "./components/GallerySizeSlider.svelte";
  import GalleryToolbar from "./components/GalleryToolbar.svelte";
  import LibrariesPane from "./components/LibrariesPane.svelte";
  import MetadataPanel from "./components/MetadataPanel.svelte";
  import ReconnectingStatus from "./components/ReconnectingStatus.svelte";
  import RemoteIndicator from "./components/RemoteIndicator.svelte";
  import StatusBar from "./components/StatusBar.svelte";
  import TimelineScrollbar from "./components/TimelineScrollbar.svelte";
  import VirtualGallery from "./components/VirtualGallery.svelte";
  import { useApplication } from "./lib/application.svelte";
  import { createGalleryShortcutHandler } from "./lib/gallery-shortcuts";
  import { GalleryPinchZoom } from "./lib/gallery/pinch-zoom.svelte";
  import { originalUrlOf } from "./lib/gallery/types";
  import { createGalleryWheelZoom } from "./lib/gallery/wheel-zoom";
  import { jobBlocksRuntimeSwitch } from "./lib/job-state";
  import { offlineFolders } from "./lib/library-status";
  import { createLibraryViewController } from "./lib/library-view.svelte";
  import { isRemote } from "./lib/platform";
  import { hasOpenPopover } from "./lib/popover-dismiss";
  import { parseQuery, withScope } from "./lib/search-query";
  import { galleryLayoutState, settings } from "./lib/settings.svelte";
  import { phoneWidth } from "./lib/viewport";

  const application = useApplication();
  const commands = application.commands;
  const { catalog, runtime, ocrSearch, jobs } = application.services;
  // Offline folders would leave blank tiles, so the whole gallery explains them instead.
  const offline = $derived(offlineFolders(catalog.selectedLibrary));
  /** Kept across images and viewer sessions; the viewer is recreated for each item. */
  let showMatchAreas = $state(false);
  let mappingPatches = $state(false);
  let infoOpen = $state(false);
  let infoButton: HTMLButtonElement;
  function toggleInfo(): void {
    if (infoOpen) closeInfo();
    else {
      if (view.librariesPaneOpen && phoneWidth.current) {
        view.toggleLibrariesPane();
      }
      infoOpen = true;
    }
  }
  function toggleLibraries(): void {
    if (!view.librariesPaneOpen && phoneWidth.current) {
      infoOpen = false;
    }
    view.toggleLibrariesPane();
  }
  function closeInfo(): void {
    infoOpen = false;
    infoButton?.focus();
  }
  let gallery = $state<VirtualGallery>();
  let detailHost = $state<HTMLElement>();
  let initialVideoPlayback = $state<{ id: string; currentTime: number; muted: boolean } | null>(
    null,
  );
  let toolbarControls = $state<GalleryToolbar>();
  const thumbnailFailures = $derived(gallery?.getThumbnailFailures(catalog.items) ?? []);
  const visualReferenceIds = $derived(
    new Set(
      ocrSearch.visualReferences.flatMap((reference) =>
        reference.source === "library" && reference.assetId ? [reference.assetId] : [],
      ),
    ),
  );
  // Keep a dismissed warning hidden while moving between the gallery and viewer. A different
  // failure gets a different key and is shown again.
  let dismissedSetupErrorKey = $state<string | null>(null);
  const view = createLibraryViewController(application, (y) => gallery?.scrollTo(y));
  const modelSwitchDisabled = $derived(
    !catalog.backendStatus.ready ||
      runtime.saving ||
      runtime.imageModelSaving ||
      jobBlocksRuntimeSwitch(jobs),
  );
  const inspectedAsset = $derived(
    view.detailItem ??
      (view.gallerySelection.count === 1
        ? (catalog.items.find((item) => view.gallerySelection.ids.has(item.id)) ?? null)
        : null),
  );

  function observeGallery(element: HTMLDivElement): () => void {
    const observer = new ResizeObserver(([entry]) => {
      view.galleryScroll.height = entry.contentRect.height;
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }
  const galleryWheelZoom = createGalleryWheelZoom(() =>
    Boolean(view.detailItem || view.activeDialog),
  );
  const pinchZoom = new GalleryPinchZoom(() => Boolean(view.detailItem || view.activeDialog));
  const galleryLayoutOptions = $derived(
    pinchZoom.override
      ? { ...view.galleryLayoutOptions, ...pinchZoom.override }
      : view.galleryLayoutOptions,
  );
  const handleKeydown = createGalleryShortcutHandler({
    focusSearch: () => toolbarControls?.focusSearch(),
    focusGallery: () => {
      if (view.detailItem || view.activeDialog) return false;
      gallery?.focusCurrent();
      return true;
    },
    toggleInfo,
    closeInfo,
    dismissView: view.dismissSelectionOrDetail,
    clearSearch: view.clearSearch,
    popoverOpen: hasOpenPopover,
    // A browser already maps these keys and mouse buttons to Back and Forward.
    navigateHistory: isRemote() ? undefined : view.navigateHistory,
    checkForChanges: () => commands.checkForChanges("manual"),
  });
  /** Mouse Back and Forward buttons, which the desktop window does not map on its own. */
  function onMouseUp(event: MouseEvent): void {
    if (isRemote() || (event.button !== 3 && event.button !== 4)) return;
    event.preventDefault();
    view.navigateHistory(event.button === 3 ? -1 : 1);
  }
  function openDetail(index: number): void {
    const item = view.filteredItems[index];
    // Visual-search results open from the beginning even if a hover preview was playing.
    const playback =
      item?.mediaKind === "video" && !ocrSearch.matchingFrameTimes.has(item.id)
        ? gallery?.captureVideoPlayback(item.id)
        : null;
    initialVideoPlayback = item && playback ? { id: item.id, ...playback } : null;
    view.openDetail(index);
  }
  // The gallery stays laid out behind the viewer. Keep the viewed item in view so closing the
  // viewer, by any route, returns to where stepping through ended. The viewer hides the
  // libraries pane, so the gallery relays out on close; revealIndex anchors for that.
  $effect(() => {
    const index = view.detailIndex;
    if (index !== null) untrack(() => gallery?.revealIndex(index));
  });
  // Closing the viewer removes the focused element; the arrow keys continue from the item viewed.
  $effect(() => {
    const index = view.detailIndex;
    if (index === null) return;
    return () => {
      void tick().then(() => {
        if (!view.detailItem && document.activeElement === document.body)
          void gallery?.focusIndex(index);
      });
    };
  });
  const noResults = $derived(
    view.searchView.filtering &&
      view.searchView.matchTotal === 0 &&
      !ocrSearch.pending &&
      !catalog.loading &&
      !ocrSearch.setupMessage &&
      !ocrSearch.error &&
      !ocrSearch.queryHint,
  );
  const searchScope = $derived(parseQuery(ocrSearch.query).scope);
  onDestroy(() => view.dispose());
</script>

<!-- Returning to the gallery checks for new files; a window hidden in the tray never focuses. -->
<svelte:window
  onkeydown={handleKeydown}
  onmouseup={onMouseUp}
  onfocus={() => commands.checkForChanges("automatic")}
/>
<svelte:document
  onvisibilitychange={() =>
    document.visibilityState === "visible" && commands.checkForChanges("automatic")
  }
/>

{#snippet toolbar()}
  <GalleryToolbar
    bind:this={toolbarControls}
    {view}
    start={phoneWidth.current ? paneToggles : undefined}
  />
{/snippet}

{#snippet paneToggles()}
  <div class="app-toolbar-group" role="group" aria-label={m.gallery_panes_group_label()}>
    {@render librariesToggle()}
    {@render infoToggle()}
  </div>
{/snippet}

<!-- Pane toggles sit in the status bar, or in the toolbar at phone width. -->
{#snippet librariesToggle()}
  <button
    class={
      phoneWidth.current
        ? ["app-toolbar-button", "app-toolbar-text-button", { active: view.librariesPaneOpen }]
        : "status-pane-toggle status-pane-toggle-start"
    }
    aria-controls="libraries-pane"
    aria-pressed={view.librariesPaneOpen}
    disabled={Boolean(view.detailItem)}
    title={m.gallery_libraries_toggle_tooltip()}
    onclick={toggleLibraries}
  >
    <PanelLeft size={13} aria-hidden="true" /><span>{m.common_libraries()}</span>
  </button>
{/snippet}

{#snippet infoToggle()}
  <button
    bind:this={infoButton}
    class={
      phoneWidth.current
        ? ["app-toolbar-button", "app-toolbar-text-button", { active: infoOpen }]
        : "status-pane-toggle"
    }
    aria-controls="metadata-panel"
    aria-pressed={infoOpen}
    title={m.gallery_info_toggle_tooltip()}
    onclick={toggleInfo}
  >
    <PanelRight size={13} aria-hidden="true" /><span>{m.gallery_info_toggle_label()}</span>
  </button>
{/snippet}

{#snippet workspace()}
  <div class="workspace-row">
    {#if view.librariesPaneOpen}
      <!-- Hidden, not unmounted, while viewing: the viewer then spans the window like the search
           toolbar does, and the tree keeps its filter, expansion and scroll for the return. -->
      <LibrariesPane
        hidden={Boolean(view.detailItem)}
        onselect={view.selectLibrary}
        onmanage={view.openManageLibraries}
        onscan={() => catalog.selectedId !== null && commands.scanLibrary(catalog.selectedId)}
      />
    {/if}
    <div class="content-row" {@attach observeGallery}>
      <div
        class="gallery-workspace"
        inert={Boolean(view.detailItem)}
        {@attach galleryWheelZoom}
        {@attach pinchZoom.attach}
      >
        <VirtualGallery
          bind:this={gallery}
          items={view.filteredItems}
          sections={view.searchView.sections}
          ontogglesection={view.toggleSection}
          viewKey={ocrSearch.sortMode}
          oninteractionchange={(active) => ocrSearch.setInteracting(active)}
          layoutOptions={galleryLayoutOptions}
          imagePoolSize={galleryLayoutState.imagePoolSize}
          playAnimatedPreviews={$settings.playAnimatedPreviews}
          previewSuspended={Boolean(view.detailItem)}
          snippets={ocrSearch.displaySnippets}
          matchTimes={ocrSearch.matchingFrameTimes}
          matchScores={$settings.matchScores ? ocrSearch.vectorMatches : null}
          matchAreas={
            $settings.matchAreas && runtime.imageModelVisualizes && catalog.backendStatus.ready
              ? ocrSearch.visualImageQuery
              : null
          }
          matchAreaModel={runtime.imageModel?.activeModel ?? ""}
          matchAreaScores={ocrSearch.vectorMatches}
          onmappingchange={(active) => (mappingPatches = active)}
          snippetQuery={ocrSearch.query}
          searchQuery={ocrSearch.query}
          selectedIds={view.gallerySelection.ids}
          referenceIds={visualReferenceIds}
          hideNativeScrollbar
          onScroll={view.handleGalleryScroll}
          onselect={view.selectGalleryItem}
          onmarqueestart={view.beginGalleryMarquee}
          onmarqueechange={view.updateGalleryMarquee}
          onmarqueeend={view.endGalleryMarquee}
          onopen={openDetail}
          onfilemenu={view.openFileMenu}
          onfiledrag={view.startFileDrag}
          onclear={() => view.gallerySelection.clear()}
        /><TimelineScrollbar
          items={view.filteredItems}
          layout={view.galleryScroll.layout}
          scrollTop={view.galleryScroll.scrollTop}
          viewportHeight={view.galleryScroll.height}
          showTicks={!view.rankedView}
          onSeek={view.handleSeek}
        />
      </div>
      {#if application.problem}
        <AppMessage
          title={application.problem.title}
          guidance={application.problem.guidance}
          message={application.problem.message}
          placement="overlay"
          actionLabel={application.problem.retry ? m.common_try_again() : m.common_dismiss()}
          onaction={application.problem.retry ? commands.retryStartup : commands.dismissProblem}
        />
      {:else if !catalog.backendStatus.ready && !catalog.backendStatus.error}
        <AppMessage
          title={m.gallery_starting_title()}
          message={m.gallery_starting_message()}
          placement="overlay"
          tone="neutral"
        />
      {:else if !catalog.backendStatus.ready && catalog.backendStatus.error}
        <BackendFailureMessage error={catalog.backendStatus.error} />
      {:else if catalog.loadError}
        <AppMessage
          title={m.gallery_load_error_title()}
          guidance={m.gallery_load_error_guidance()}
          actionLabel={m.common_try_again()}
          onaction={() => catalog.refresh()}
          message={catalog.loadError}
          placement="overlay"
        />
      {:else if offline.length}
        <AppMessage
          title={m.gallery_folders_offline_title({ count: offline.length })}
          message={offline.map((folder) => folder.hostPath ?? folder.path).join(", ")}
          guidance={m.gallery_folders_offline_guidance()}
          actionLabel={m.common_try_again()}
          onaction={() =>
            catalog.selectedId !== null &&
            commands.scanLibrary(catalog.selectedId, { pendingOnly: true })
          }
          placement="overlay"
        />
      {:else if catalog.librariesLoaded && catalog.selectedId === null}
        <AppMessage
          title={m.gallery_no_library_title()}
          message={
            isRemote() ? m.gallery_no_library_remote_message() : m.gallery_no_library_message()
          }
          placement="overlay"
          tone="neutral"
          actionLabel={isRemote() ? undefined : m.gallery_choose_media_folder_button()}
          onaction={view.addLibrary}
        />
      {:else if !catalog.loading && catalog.items.length === 0 && catalog.selectedLibrary}
        <AppMessage
          title={m.gallery_empty_library_title()}
          message={
            jobs.scanState(catalog.selectedLibrary.id)
              ? m.gallery_empty_library_scanning()
              : m.gallery_empty_library_message()
          }
          placement="overlay"
          tone="neutral"
          actionLabel={m.gallery_edit_library_button()}
          onaction={() => view.editLibrary(catalog.selectedLibrary!.id)}
        />
      {:else if noResults}
        <AppMessage
          title={m.gallery_no_results_title()}
          message={
            searchScope === "all"
              ? m.gallery_no_results_message()
              : m.gallery_no_results_scope_message()
          }
          placement="overlay"
          tone="neutral"
          actionLabel={
            searchScope === "all"
              ? m.common_clear_search()
              : m.gallery_no_results_search_all_button()
          }
          onaction={() =>
            searchScope === "all"
              ? view.clearSearch()
              : (ocrSearch.query = withScope(ocrSearch.query, "all"))
          }
        />
      {/if}
      {#if
        jobs.failure && catalog.backendStatus.ready && !catalog.loadError && !application.problem
      }
        <AppMessage
          title={jobs.failure.title}
          guidance={jobs.failure.guidance}
          message={jobs.failure.message}
          placement="overlay"
          actionLabel={m.common_dismiss()}
          onaction={() => jobs.dismiss()}
        />
      {:else if jobs.connectionError && catalog.backendStatus.ready}
        <AppMessage
          title={m.gallery_progress_interrupted_title()}
          message={jobs.connectionError}
          guidance={m.gallery_progress_interrupted_guidance()}
          placement="overlay"
        />
      {/if}
      {#if view.detailItem}
        <!-- Fullscreen belongs to this host, which outlives the per-item viewer below, so
             stepping between items stays fullscreen. -->
        <div class="detail-host" bind:this={detailHost}>
          {#key originalUrlOf(view.detailItem)}
            <DetailView
              item={view.detailItem}
              initialPlayback={
                initialVideoPlayback?.id === view.detailItem.id ? initialVideoPlayback : null
              }
              hasPrev={view.detailIndex !== null && view.detailIndex > 0}
              hasNext={
                view.detailIndex !== null && view.detailIndex < view.filteredItems.length - 1
              }
              onclose={() => {
                initialVideoPlayback = null;
                view.closeDetail();
              }}
              onprev={() => {
                initialVideoPlayback = null;
                view.showPrevDetail();
              }}
              onnext={() => {
                initialVideoPlayback = null;
                view.showNextDetail();
              }}
              onstatuschange={(status) => (view.detailStatus = status)}
              onfilemenu={() => view.detailIndex !== null && view.openFileMenu(view.detailIndex)}
              imageQuery={ocrSearch.visualImageQuery}
              imageQueryLabel={ocrSearch.visualQueryLabel}
              imageModelName={runtime.imageModelName}
              imageModelVisualizes={runtime.imageModelVisualizes}
              backendReady={catalog.backendStatus.ready}
              toolbarEnd={phoneWidth.current ? infoToggle : undefined}
              fullscreenTarget={detailHost}
              bind:showMatchAreas
            />
          {/key}
        </div>
      {/if}
    </div>
    {#if infoOpen}
      <MetadataPanel
        asset={inspectedAsset}
        vectorMatch={
          inspectedAsset ? (ocrSearch.vectorMatches.get(inspectedAsset.id) ?? null) : null
        }
        selectedCount={view.gallerySelection.count}
        ready={catalog.backendStatus.ready}
        onclose={closeInfo}
      />
    {/if}
  </div>
{/snippet}

{#snippet status()}
  {#if !phoneWidth.current}{@render librariesToggle()}{/if}
  <div class="status-details">
    {#if isRemote()}<ReconnectingStatus />{/if}
    {#if !view.detailItem}
      <StatusBar
        libraryName={view.libraryName}
        libraryTitle={
          catalog.selectedLibrary?.include
            .map((folder) => folder.hostPath ?? folder.path)
            .join("\n") ?? ""
        }
        hasLibrary={catalog.selectedId !== null}
        matchedCount={view.searchView.matchTotal}
        totalCount={catalog.items.length}
        filtering={view.searchView.filtering}
        searching={ocrSearch.pending}
        {mappingPatches}
        selectedCount={view.gallerySelection.count}
        status={catalog.selectedStatus}
        checking={catalog.selectedId !== null && Boolean(jobs.scanState(catalog.selectedId))}
        oncheck={() => commands.checkForChanges("manual")}
        job={jobs.active}
        message={view.statusMessage}
        backendReady={catalog.backendStatus.ready}
        backendError={catalog.backendStatus.error}
        {runtime}
        {modelSwitchDisabled}
        {dismissedSetupErrorKey}
        ondismisssetup={(key) => (dismissedSetupErrorKey = key)}
        onsearchproblem={view.openSearchProblem}
      />
    {:else}
      <span class="status-segment viewer-name" title={view.detailItem.displayName}>
        {view.detailStatus?.filename ?? view.detailItem.displayName}
      </span>
      {#if view.detailStatus?.width && view.detailStatus.height}
        <span class="status-segment viewer-meta">
          {view.detailStatus.width}×{view.detailStatus.height}
        </span>
      {/if}
      {#if view.detailStatus?.loading}
        <span class="status-segment viewer-meta" role="status">{m.common_loading()}</span>
      {:else if view.detailStatus?.failed}
        <span class="status-segment viewer-error" role="status">
          {m.gallery_viewer_load_failed_status()}
        </span>
      {:else if view.detailStatus?.zoom}
        <span class="status-segment viewer-meta" aria-live="polite">{view.detailStatus.zoom}</span>
      {/if}
    {/if}
  </div>
  {#if !isRemote()}<RemoteIndicator onopen={() => view.openSettingsDialog("remote")} />{/if}
  {#if !view.detailItem && !phoneWidth.current}<GallerySizeSlider />{/if}
  {#if !phoneWidth.current}{@render infoToggle()}{/if}
{/snippet}

{#snippet modals()}
  <FileDropTarget {view} />
  <GalleryDialogs
    {view}
    {thumbnailFailures}
    onretrythumbnails={() =>
      gallery?.retryThumbnails(thumbnailFailures.map((failure) => failure.assetId))
    }
  />
{/snippet}

<AppShell theme={$settings.theme} {toolbar} {workspace} {status} {modals} />

<style>
  .status-details {
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
    overflow: hidden;
    container-type: inline-size;
  }
  .workspace-row {
    display: flex;
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
  }
  .content-row {
    min-width: 0;
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .gallery-workspace {
    display: flex;
    min-width: 0;
    flex: 1;
    /* Pinching resizes tiles (GalleryPinchZoom). The browser must never treat it as page
       zoom, even when the fingers change direction mid-gesture; scrolling stays native. */
    touch-action: pan-x pan-y;
  }
  .content-row :global(.gallery-viewport) {
    flex: 1;
    min-width: 0;
  }
  .detail-host {
    position: absolute;
    z-index: var(--z-raised);
    inset: 0;
  }
  .detail-host:fullscreen {
    background: var(--surface-2);
  }
</style>
