<!--
  @component
  Gallery workspace status segments. AppShell owns the window's one physical status bar and lays
  these out left to right, divided by hairlines the way an Explorer status bar is:

      [catcopy] [84 / 103 items, 95% scanned] [provider] … [transient message]

  The item count lives here rather than inside the search field: search-bar width is scarce and
  the status bar can give it room when available. One segment carries both readings — the library
  size at rest, matched-of-total during a search — so there is no duplicated denominator. While
  image-search coverage is incomplete the same segment appends a scanned percent; exact counts
  are in its tooltip.
-->
<script lang="ts">
  import RefreshCw from "@lucide/svelte/icons/refresh-cw";
  import X from "@lucide/svelte/icons/x";

  import type { JobSnapshot } from "../../../shared/backend";
  import type { LibraryRowStatus } from "../lib/catalog.svelte";
  import type { RuntimeController } from "../lib/runtime.svelte";

  import { m } from "../../../shared/paraglide/messages.js";
  import { jobRateText } from "../lib/job-format";
  import { searchIssue, type SearchIssue } from "../lib/search-issue";
  import ActivitySpinner from "./ActivitySpinner.svelte";
  import ModelPicker from "./ModelPicker.svelte";

  let {
    libraryName,
    libraryTitle,
    hasLibrary,
    matchedCount,
    totalCount,
    filtering,
    searching,
    mappingPatches,
    selectedCount,
    status,
    checking,
    oncheck,
    message,
    backendReady,
    backendError,
    runtime,
    modelSwitchDisabled,
    job = null,
    onsearchproblem,
    dismissedSetupErrorKey,
    ondismisssetup,
  }: {
    libraryName: string;
    /** Tooltip for the library name: its included folders. */
    libraryTitle: string;
    /** No library selected means no counts to show; the layout switch disables rather than hides. */
    hasLibrary: boolean;
    matchedCount: number;
    totalCount: number;
    /** Whether a search is narrowing the gallery, which is what flips the items segment's meaning. */
    filtering: boolean;
    searching: boolean;
    mappingPatches: boolean;
    selectedCount: number;
    status: LibraryRowStatus | undefined;
    /** A scan of this library is running or queued. */
    checking: boolean;
    /** Quickly checks the library for new, changed and removed files. */
    oncheck: () => void;
    message: string | undefined;
    backendReady: boolean;
    backendError: string | null;
    runtime: RuntimeController;
    /** The image model picker is unavailable while the backend is busy or switching. */
    modelSwitchDisabled: boolean;
    job?: JobSnapshot | null;
    /** Opens the search problem dialog for the warning shown. */
    onsearchproblem: (issue: SearchIssue) => void;
    dismissedSetupErrorKey: string | null;
    ondismisssetup: (key: string) => void;
  } = $props();

  const providerLabels: Record<string, string> = {
    cpu: "CPU",
    directml: "DirectML",
    cuda: "CUDA",
    openvino: "OpenVINO",
    webgpu: "WebGPU",
    coreml: "CoreML",
  };

  const providerText = $derived(
    runtime.activeProvider
      ? (providerLabels[runtime.activeProvider] ?? runtime.activeProvider) +
          (runtime.status?.restartRequired ? " ⟳" : "")
      : "",
  );
  const setupIssue = $derived(searchIssue(runtime));
  // Loaded indexing models share one provider. Before they load, show the launch choice.
  const providerTitle = $derived.by(() => {
    const active = runtime.activeProvider;
    if (!active) return undefined;
    const launched = runtime.status;
    if (launched?.restartRequired) {
      return m.status_bar_provider_restart_title({
        provider: active,
        configured: launched.configuredExecutionProvider,
      });
    }
    if (
      launched &&
      launched.loadedExecutionProvider &&
      launched.loadedExecutionProvider !== launched.activeExecutionProvider
    ) {
      return m.status_bar_provider_fallback_title({
        provider: active,
        failed: launched.activeExecutionProvider,
      });
    }
    return m.status_bar_provider_title({ provider: active });
  });

  const itemsText = $derived(
    filtering && matchedCount !== totalCount
      ? m.status_bar_items_filtered({ matched: matchedCount, total: totalCount })
      : m.status_bar_items({ total: totalCount }),
  );
  const itemsTitle = $derived(
    filtering && matchedCount !== totalCount
      ? m.status_bar_items_filtered_title({ matched: matchedCount, total: totalCount })
      : undefined,
  );

  const coverage = $derived(status?.imageCoverage);
  const indexIncomplete = $derived(
    coverage !== undefined &&
      coverage !== null &&
      coverage.total > 0 &&
      coverage.indexed < coverage.total,
  );
  // Floored so an almost-finished scan never reads 100%.
  const indexText = $derived(
    indexIncomplete && coverage
      ? m.status_bar_index_percent({
          percent: Math.floor((coverage.indexed / coverage.total) * 100),
        })
      : "",
  );
  const indexTitle = $derived(
    coverage && coverage.total > 0
      ? m.status_bar_index_title({
          indexed: coverage.indexed.toLocaleString(),
          total: coverage.total.toLocaleString(),
        })
      : undefined,
  );
  const countTitle = $derived(
    [itemsTitle, indexTitle].filter((part) => part !== undefined).join("\n") || undefined,
  );
  const rateText = $derived(job ? jobRateText(job) : "");
</script>

<span class="status-segment library" title={libraryTitle || undefined}>{libraryName}</span>
{#if hasLibrary}
  <span class="status-segment count item-count">
    <span role="status" title={countTitle}>
      {itemsText}{#if indexText}<span class="index-status">, {indexText}</span>{/if}
    </span><button
      class={["check-button", { checking }]}
      title={m.status_bar_check_button_title()}
      aria-label={m.status_bar_check_button_aria()}
      disabled={!backendReady}
      onclick={oncheck}
    >
      <RefreshCw size={11} aria-hidden="true" />
    </button>
  </span>
  {#if selectedCount > 0}
    <span class="status-segment count selected-count" role="status">
      {m.status_bar_selected_count({ count: selectedCount.toLocaleString() })}
    </span>
  {/if}
{/if}
{#if !backendReady && backendError}
  <span class="status-segment backend-crashed" role="status" title={backendError}>
    {m.status_bar_service_unavailable()}
  </span>
{:else if runtime.activeProvider}
  <span class="status-segment provider" title={providerTitle}>{providerText}</span>
  {#if hasLibrary && runtime.imageModelName}
    <span class="status-segment image-model">
      <ModelPicker {runtime} disabled={modelSwitchDisabled} compact={true} />
    </span>
  {/if}
{/if}
{#if setupIssue && setupIssue.key !== dismissedSetupErrorKey}
  <span class="status-segment setup-issue">
    <button class="status-action" onclick={() => onsearchproblem(setupIssue)}>
      {setupIssue.label}
    </button>
    <button
      class="dismiss-setup"
      onclick={() => ondismisssetup(setupIssue.key)}
      title={m.status_bar_dismiss_warning_title()}
      aria-label={m.status_bar_dismiss_warning_title()}
    >
      <X size={11} aria-hidden="true" />
    </button>
  </span>
{/if}
{#if searching || mappingPatches || message}
  <span class="status-segment message" role="status">
    {#if searching}
      {m.common_searching()}
    {:else if mappingPatches}
      <ActivitySpinner /> {m.common_mapping()}
    {:else}
      {message}
    {/if}
  </span>
{/if}
{#if rateText}
  <span class="status-segment count job-rate" title={m.status_bar_job_rate_title()}>
    {rateText}
  </span>
{/if}

<style>
  .library {
    max-width: 40%;
  }

  .count {
    flex: none;
    font-variant-numeric: tabular-nums;
  }

  .item-count {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }

  .check-button {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text-secondary);
  }
  .check-button:hover:not(:disabled) {
    color: var(--text-primary);
  }
  .check-button:disabled {
    color: var(--text-tertiary);
  }
  .check-button:focus-visible {
    outline: var(--focus-ring);
    outline-offset: var(--focus-ring-offset);
  }
  .check-button.checking :global(svg) {
    animation: check-spin 1.2s linear infinite;
  }
  @media (prefers-reduced-motion: reduce) {
    .check-button.checking :global(svg) {
      animation: none;
    }
  }
  @keyframes check-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .provider,
  .image-model {
    flex: none;
  }

  .backend-crashed {
    flex: 0 1 auto;
    min-width: 0;
    color: var(--danger);
  }
  .status-action {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    border: 0;
    background: transparent;
    color: var(--danger);
    font: inherit;
    text-decoration: underline;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }

  .setup-issue {
    display: inline-flex;
    flex: 0 1 auto;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
  }

  .dismiss-setup {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text-secondary);
    cursor: pointer;
  }

  .status-action:focus-visible,
  .dismiss-setup:focus-visible {
    outline: var(--focus-ring);
    outline-offset: var(--focus-ring-offset);
  }

  .message {
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
    flex: 1;
    min-width: 0;
    color: var(--text-secondary);
  }

  /* The details area shrinks before the pane buttons and size slider. Drop optional readings
     in order while keeping scan throughput and warning actions available. */
  @container (max-width: 550px) {
    .library {
      display: none;
    }
  }

  @container (max-width: 480px) {
    .selected-count {
      display: none;
    }
  }

  @container (max-width: 410px) {
    .provider,
    .image-model {
      display: none;
    }
  }

  @container (max-width: 330px) {
    .index-status,
    .message {
      display: none;
    }
  }

  @container (max-width: 220px) {
    .item-count {
      display: none;
    }
  }
</style>
