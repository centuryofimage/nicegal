<script lang="ts">
  import Ban from "@lucide/svelte/icons/ban";
  import CalendarDays from "@lucide/svelte/icons/calendar-days";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import FileType from "@lucide/svelte/icons/file-type";
  import FolderSearch from "@lucide/svelte/icons/folder-search";
  import Filter from "@lucide/svelte/icons/funnel";
  import Images from "@lucide/svelte/icons/images";
  import Info from "@lucide/svelte/icons/info";
  import TextSearch from "@lucide/svelte/icons/text-search";
  import X from "@lucide/svelte/icons/x";
  import { tick } from "svelte";

  import type { SearchHistory } from "../lib/search-history.svelte";

  import { m } from "../../../shared/paraglide/messages.js";
  import { useApplication } from "../lib/application.svelte";
  import { folderName } from "../lib/library-root";
  import { popoverDismiss } from "../lib/popover-dismiss";
  import { matchingRecent } from "../lib/search-history";
  import {
    ocrSyntaxNotes,
    parseQuery,
    textWithoutFolder,
    textWithoutScope,
    withFolder,
    withScope,
    type SearchScope,
  } from "../lib/search-query";
  import { searchScopeOptions, type ScopeOption } from "../lib/search-scopes";
  import { parseVisualTextTerms, type VisualReferenceTerm } from "../lib/visual-query";
  import VisualSearchComposer from "./VisualSearchComposer.svelte";
  const {
    services: { runtime, catalog, jobs },
  } = useApplication();

  // The match count used to sit at the right of the field; it lives in the status bar's items
  // segment now (see StatusBar.svelte), which has the width to spare and no duplicate denominator.
  let {
    value = $bindable(""),
    composerOpen = $bindable(false),
    message,
    querySyntaxError = false,
    setupNotice = "",
    limitNotice = "",
    semanticSuggestion = false,
    onsemanticsearch,
    onopenlibrarymanager,
    onopensearchsettings,
    visualReferences = [],
    onvisualreferenceschange,
    onchoosevisualfile,
    onaddlibraryvisual,
    selectedPhotoCount = 0,
    history,
  }: {
    value?: string;
    composerOpen?: boolean;
    message?: string | null;
    /** `message` is the backend rejecting the query's syntax; show syntax help under it. */
    querySyntaxError?: boolean;
    /** Search is not ready for this library; Library manager is where that is fixed. */
    setupNotice?: string;
    /** The results were capped. */
    limitNotice?: string;
    semanticSuggestion?: boolean;
    onsemanticsearch?: () => void;
    onopenlibrarymanager: () => void;
    onopensearchsettings?: () => void;
    visualReferences?: VisualReferenceTerm[];
    onvisualreferenceschange?: (references: VisualReferenceTerm[]) => void;
    onchoosevisualfile?: () => void;
    onaddlibraryvisual?: () => void;
    selectedPhotoCount?: number;
    /** Recent searches for the dropdown, and where Enter or leaving the field settles a search. */
    history?: SearchHistory;
  } = $props();

  const scopeOptions = searchScopeOptions();

  function localIsoDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  let exampleDate = $state(localIsoDate(new Date()));
  const filterExamples = $derived([
    {
      label: m.search_bar_filter_path(),
      token: 'path:"Trips"',
      prefix: 'path:"Trips"',
      icon: FolderSearch,
    },
    {
      label: m.search_bar_filter_extension(),
      token: "ext:jpg,png",
      prefix: "ext:jpg,png",
      icon: FileType,
    },
    { label: m.search_bar_filter_exclude(), token: "!ext:gif", prefix: "!ext:gif", icon: Ban },
    {
      label: m.search_bar_filter_before(),
      token: `before:${exampleDate}`,
      prefix: `before:${exampleDate}`,
      icon: CalendarDays,
    },
    {
      label: m.search_bar_filter_after(),
      token: `after:${exampleDate}`,
      prefix: `after:${exampleDate}`,
      icon: CalendarDays,
    },
    {
      label: m.search_bar_filter_during(),
      token: `during:${exampleDate}`,
      prefix: `during:${exampleDate}`,
      icon: CalendarDays,
    },
    { label: m.search_bar_filter_type(), token: "type:video", prefix: "type:video", icon: Images },
  ] as const);

  /** Wide enough that inline syntax notes read as separate items without a bullet between them.
   * Both places it lands are `white-space: pre`, so the run survives. */
  const SYNTAX_GAP = "     ";

  /** Tooltip: summary first, then one syntax note per line. */
  function scopeTitle(option: ScopeOption): string {
    const summary = scopeSummary(option);
    return [
      option.prefix ? `${summary} (${option.prefix})` : summary,
      ...(option.syntax ?? []),
    ].join("\n");
  }

  function scopeSummary(option: ScopeOption): string {
    if (!runtime.supportsImageTextQueries && option.scope === "like")
      return m.search_bar_like_no_image_title();
    if (!runtime.supportsImageTextQueries && option.scope === "all")
      return m.search_bar_all_image_only_title();
    return option.summary;
  }

  /**
   * The same copy as `scopeTitle`, laid out for one line inside the search box. Scopes with
   * syntax show only that: the summary restates the chip beside it, and the flattened whole runs
   * wider than the box at ordinary window sizes.
   */
  function scopeHintText(option: ScopeOption): string {
    if (!runtime.supportsImageTextQueries && option.scope === "like")
      return m.search_bar_like_image_only_hint();
    return option.syntax?.length ? option.syntax.join(SYNTAX_GAP) : option.summary;
  }

  let inputEl: HTMLInputElement;
  /** Focuses the field with its text selected, so typing replaces the query. Scope and folder
   * live outside the editable text and are kept. */
  export function focus(): void {
    inputEl?.focus();
    inputEl?.select();
  }
  let backdropEl: HTMLDivElement;
  let filtersOpen = $state(false);
  let searchBarEl: HTMLDivElement;
  const hintId = $props.id();

  const parsed = $derived(parseQuery(value));
  // Keep the scope in the serialized query, but outside the editable body. Typed scope
  // operators still override the picker; other operators remain part of the editable text.
  const inputValue = $derived.by(() => {
    const text = textWithoutScope(parseQuery(textWithoutFolder(parsed.tokens)).tokens);
    return parsed.scope === "all" ? text : text.replace(/^\s+/, "");
  });
  const clearable = $derived(
    Boolean(inputValue || visualReferences.length) || parsed.scope !== "all",
  );
  const inputTokens = $derived(parseQuery(inputValue).tokens);

  // The field's dropdown. An empty field offers the search types and recent searches, and typing
  // narrows the recent ones. The button at the start of the field offers the types at any time.
  const listId = `${hintId}-list`;
  let listOpen = $state<"field" | "scopes" | null>(null);
  /** The highlighted row, or -1 while the field itself is active. */
  let listActive = $state(-1);
  const scopeRows = $derived(
    listOpen === "scopes" || (listOpen === "field" && !inputValue) ? scopeOptions : [],
  );
  /** Recent searches shown under the search types; typing searches all of them. */
  const RECENT_WITH_SCOPES = 5;
  const recentRows = $derived.by(() => {
    if (!listOpen || !history || (listOpen === "scopes" && inputValue)) return [];
    const matches = matchingRecent(history.recent, inputValue);
    return scopeRows.length ? matches.slice(0, RECENT_WITH_SCOPES) : matches;
  });
  const rowCount = $derived(scopeRows.length + recentRows.length);
  const listVisible = $derived(rowCount > 0 && !filtersOpen && !composerOpen);

  function openList(from: "field" | "scopes"): void {
    filtersOpen = false;
    composerOpen = false;
    listOpen = from;
    listActive = -1;
  }

  function toggleScopes(): void {
    if (listVisible) closeList();
    else openList("scopes");
    inputEl?.focus();
  }

  function closeList(): void {
    listOpen = null;
    listActive = -1;
  }

  function runRecent(query: string): void {
    closeList();
    history?.run(query);
    void tick().then(() => {
      inputEl?.focus();
      const end = inputEl?.value.length ?? 0;
      inputEl?.setSelectionRange(end, end);
    });
  }

  function removeRecent(query: string): void {
    history?.remove(query);
    listActive = Math.min(listActive, rowCount - 1);
    inputEl?.focus();
  }

  function clearRecent(): void {
    history?.clearRecent();
    closeList();
    inputEl?.focus();
  }

  /** Keys the dropdown takes from the field; true when one was handled. */
  function listKeydown(event: KeyboardEvent): boolean {
    if (event.key === "ArrowDown" && !listVisible) {
      if (event.ctrlKey || event.metaKey) return false;
      openList("field");
      return true;
    }
    if (!listVisible) return false;
    const scope = scopeRows[listActive];
    const recent = recentRows[listActive - scopeRows.length];
    switch (event.key) {
      case "ArrowDown":
        listActive = Math.min(listActive + 1, rowCount - 1);
        return true;
      case "ArrowUp":
        listActive = Math.max(listActive - 1, -1);
        return true;
      case "Enter":
        if (scope) selectScope(scope.scope);
        else if (recent !== undefined) runRecent(recent);
        else return false;
        return true;
      case "Delete":
        if (recent === undefined) return false;
        removeRecent(recent);
        return true;
      case "Escape":
        closeList();
        return true;
      case "Tab":
        closeList();
        return false;
      default:
        return false;
    }
  }
  function setInputValue(text: string): void {
    const typed = parseQuery(text);
    const scoped =
      typed.scope !== "all" || parsed.scope === "all" ? text : `${parsed.scope}: ${text}`;
    value = typed.folder || !parsed.folder ? scoped : `in:"${parsed.folder}" ${scoped}`;
  }
  const preparingImages = $derived(
    catalog.selectedId !== null && jobs.scanState(catalog.selectedId) !== null,
  );
  const hasEligibleAssets = $derived(
    catalog.items.some((item) => !parsed.media || item.mediaKind === parsed.media),
  );
  const imageNotice = $derived(
    parsed.scope === "like" &&
      hasEligibleAssets &&
      (parsed.body.trim() || visualReferences.length) &&
      (catalog.selectedStatus?.imageCoverage?.indexed ?? 0) === 0
      ? preparingImages
        ? m.search_bar_preparing_visual()
        : m.search_bar_visual_not_ready()
      : "",
  );
  const exampleCount = $derived(parseVisualTextTerms(parsed.body).length + visualReferences.length);
  const selectedScope = $derived(
    scopeOptions.find((option) => option.scope === parsed.scope) ?? scopeOptions[0],
  );
  const noOcr = $derived(
    Boolean(
      catalog.selectedStatus &&
      !catalog.selectedStatus.loading &&
      !catalog.selectedStatus.error &&
      (catalog.selectedStatus.indexed === 0 ||
        (parsed.scope === "meaning" && catalog.selectedStatus.embedded === 0)),
    ),
  );
  const ocrNotice = $derived(
    hasEligibleAssets &&
      parsed.body.trim() &&
      noOcr &&
      (parsed.scope === "ocr" || parsed.scope === "meaning")
      ? m.search_bar_text_not_set_up()
      : "",
  );
  /** Coverage known before searching wins over what a finished search reported. */
  const setupText = $derived(imageNotice || ocrNotice || setupNotice);
  const ScopeIcon = $derived(selectedScope.icon);
  /**
   * Empty scoped fields show their syntax hints; filters are visible input, even when the
   * searchable body is empty. All uses the regular placeholder.
   */
  const scopeHint = $derived.by(() => {
    if (parsed.scope === "all" || inputValue.trim()) return "";
    const reference = visualReferences[0];
    const text =
      parsed.scope === "like" && reference
        ? visualReferences.length === 1
          ? reference.polarity === "less"
            ? m.search_bar_reference_hint_less({ name: reference.displayName })
            : m.search_bar_reference_hint_one({ name: reference.displayName })
          : m.search_bar_reference_hint_many({ count: visualReferences.length })
        : scopeHintText(selectedScope);
    return text;
  });
  /** Syntax reminder under a rejected query — the same line the empty box shows as ghost text,
   * repeated where the user actually is when they get it wrong. */
  const messageHint = $derived(
    message && querySyntaxError ? ocrSyntaxNotes().join(SYNTAX_GAP) : "",
  );
  // Scoped searches use the syntax hint instead.
  // An image-only model returns no visual results for typed words.
  const placeholder = $derived(
    runtime.supportsImageTextQueries
      ? m.search_bar_placeholder()
      : m.search_bar_placeholder_no_images(),
  );

  /** Switches the search type and keeps the typed text. */
  export function selectScope(scope: SearchScope): void {
    composerOpen = false;
    if (scope !== "like") onvisualreferenceschange?.([]);
    value = withScope(value, scope);
    filtersOpen = false;
    closeList();
    inputEl?.focus();
  }

  /** Ctrl+Up/Down steps through the scopes in dropdown order, wrapping at either end. */
  function stepScope(delta: -1 | 1): void {
    const index = scopeOptions.findIndex((option) => option.scope === parsed.scope);
    const next = (index + delta + scopeOptions.length) % scopeOptions.length;
    closeList();
    selectScope(scopeOptions[next].scope);
  }

  function insertFilter(token: string): void {
    value = `${value.trimEnd()}${value.trim() ? " " : ""}${token}`;
    filtersOpen = false;
    void tick().then(() => {
      inputEl?.focus();
      const end = inputValue.length;
      const quoted = token.includes(':"') && token.endsWith('"');
      inputEl?.setSelectionRange(
        end - token.length + token.indexOf(":") + 1 + (quoted ? 1 : 0),
        end - (quoted ? 1 : 0),
      );
    });
  }

  function toggleFilters(): void {
    composerOpen = false;
    closeList();
    if (!filtersOpen) exampleDate = localIsoDate(new Date());
    filtersOpen = !filtersOpen;
  }

  function toggleComposer(): void {
    filtersOpen = false;
    composerOpen = !composerOpen;
    if (composerOpen) {
      void tick().then(() => {
        const target =
          searchBarEl.querySelector<HTMLElement>(".visual-composer input") ??
          searchBarEl.querySelector<HTMLElement>(".visual-composer .add-menu > button");
        target?.focus();
      });
    }
  }

  function closeComposer(): void {
    composerOpen = false;
    inputEl?.focus();
  }

  function dismissPopovers(): void {
    filtersOpen = false;
    composerOpen = false;
    closeList();
  }

  function focusout(event: FocusEvent): void {
    if (event.relatedTarget instanceof Node && searchBarEl.contains(event.relatedTarget)) return;
    // Leaving the field settles the search as a Back step.
    history?.commit();
    if (event.relatedTarget instanceof Node) dismissPopovers();
  }

  function clear(): void {
    dismissPopovers();
    // The first clear empties the search; the next one returns to All.
    const blank = !inputValue && !visualReferences.length;
    onvisualreferenceschange?.([]);
    value = withScope("", blank ? "all" : parsed.scope);
    history?.commit();
    inputEl?.focus();
  }

  function activateSemanticSearch(event: MouseEvent): void {
    event.preventDefault();
    onsemanticsearch?.();
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.isComposing) {
      event.preventDefault();
      dismissPopovers();
      history?.commit();
      inputEl?.focus();
      return;
    }
    if (event.key !== "Escape") return;

    if (filtersOpen || composerOpen) {
      event.preventDefault();
      event.stopPropagation();
      dismissPopovers();
      inputEl?.focus();
      return;
    }

    if (event.target === inputEl && clearable) {
      event.preventDefault();
      event.stopPropagation();
      clear();
    }
  }

  function syncBackdrop(event: Event): void {
    backdropEl.scrollLeft = (event.currentTarget as HTMLInputElement).scrollLeft;
  }

  /** The composer owns only the visual expression. Filters retain their effect when a visual term changes. */
  function setVisualExpression(expression: string): void {
    const filters = parsed.tokens
      .filter(
        (token) =>
          token.kind === "date" ||
          token.kind === "media" ||
          token.kind === "path" ||
          token.kind === "ext" ||
          token.kind === "folder",
      )
      .map((token) => token.raw)
      .join(" ");
    value = `like:${expression ? ` ${expression}` : ""}${filters ? ` ${filters}` : ""}`;
  }
</script>

{#snippet queryText(query: string)}
  {#each parseQuery(query).tokens as token, index (index)}
    {#if token.kind === "scope"}
      <span class="recent-scope">{token.raw}</span>
    {:else if token.kind === "text"}
      {token.raw}
    {:else}
      <span class="token">{token.raw}</span>
    {/if}
  {/each}
{/snippet}

<!-- Keyboard events are delegated from the search controls and the nested composer. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class={["search-bar", { "suggestion-visible": semanticSuggestion }]}
  bind:this={searchBarEl}
  role="search"
  {onkeydown}
  onfocusout={focusout}
  data-photo-drop
  {@attach popoverDismiss(filtersOpen || composerOpen || listVisible, dismissPopovers)}
>
  <div class="search-field">
    <div class="scope-control">
      <button
        class="scope-button"
        type="button"
        aria-label={m.search_bar_scope_button_label({ scope: selectedScope.label })}
        title={m.search_bar_scope_button_title()}
        aria-haspopup="listbox"
        aria-expanded={listVisible}
        onclick={toggleScopes}
      >
        <ScopeIcon size={12} aria-hidden="true" />
        {#if parsed.scope !== "all"}<span>{selectedScope.label}</span>{/if}
        <ChevronDown size={11} aria-hidden="true" />
      </button>
      {#if semanticSuggestion}
        <div class="scope-popovers">
          <div class="semantic-suggestion" role="status">
            <TextSearch size={11} aria-hidden="true" />
            <span>{m.search_bar_semantic_prompt()}</span>
            <a href="#meaning-search" onclick={activateSemanticSearch}>
              {m.search_bar_semantic_action()}
            </a>
          </div>
        </div>
      {/if}
    </div>

    <div class="input-wrap">
      <!-- The hint rides a data attribute and a ::after rather than a trailing element: the
           backdrop is `white-space: pre`, so any markup added here prints its own indentation. -->
      <div class="input-backdrop" bind:this={backdropEl} data-hint={scopeHint} aria-hidden="true">
        {#each inputTokens as token (token)}
          {#if
            token.kind === "scope" ||
            token.kind === "date" ||
            token.kind === "media" ||
            token.kind === "folder" ||
            token.kind === "path" ||
            token.kind === "ext"
          }
            <span class:token-invalid={token.kind === "date" && !token.valid} class="token">
              {token.raw}
            </span>
          {:else}
            {token.raw}
          {/if}
        {/each}
      </div>
      <input
        bind:this={inputEl}
        bind:value={() => inputValue, setInputValue}
        readonly={parsed.scope === "like" && !runtime.supportsImageTextQueries}
        onclick={() => {
          if (parsed.scope === "like" && !runtime.supportsImageTextQueries && !composerOpen)
            toggleComposer();
          else if (!inputValue && !listOpen) openList("field");
        }}
        oninput={() => {
          if (listOpen) openList("field");
        }}
        onkeydown={(event) => {
          if (
            (event.key === "ArrowUp" || event.key === "ArrowDown") &&
            event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            !event.shiftKey &&
            !event.isComposing
          ) {
            event.preventDefault();
            event.stopPropagation();
            stepScope(event.key === "ArrowUp" ? -1 : 1);
            return;
          }
          if (!event.isComposing && listKeydown(event)) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          // The box is read-only here; typing opens the composer, which explains why.
          const typing =
            event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
          if (
            typing &&
            parsed.scope === "like" &&
            !runtime.supportsImageTextQueries &&
            !composerOpen
          )
            toggleComposer();
        }}
        onscroll={syncBackdrop}
        type="text"
        placeholder={parsed.scope === "all" ? placeholder : ""}
        spellcheck="false"
        autocomplete="off"
        aria-label={m.search_bar_input_label()}
        aria-describedby={scopeHint ? hintId : undefined}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={listVisible}
        aria-controls={listId}
        aria-activedescendant={
          listVisible && listActive >= 0 ? `${listId}-${listActive}` : undefined
        }
      />
      <span id={hintId} class="search-hint-accessible">{scopeHint.trim()}</span>
    </div>

    {#if parsed.folder}
      <button
        class="folder-focus-chip"
        type="button"
        title={parsed.folder}
        aria-label={m.search_bar_folder_chip_label({ folder: parsed.folder })}
        onclick={() => (value = withFolder(value, null))}
      >
        <FolderSearch size={12} aria-hidden="true" /><span>{folderName(parsed.folder)}</span><X
          size={11}
          aria-hidden="true"
        />
      </button>
    {/if}

    {#if parsed.scope === "like"}
      <button
        class={[
          "scope-button",
          "photo-reference-chip",
          { "has-references": visualReferences.length },
        ]}
        type="button"
        title={m.common_compose_visual_search()}
        aria-label={
          visualReferences.length
            ? m.search_bar_reference_chip_label({ count: visualReferences.length })
            : m.common_compose_visual_search()
        }
        aria-expanded={composerOpen}
        aria-haspopup="dialog"
        onclick={toggleComposer}
      >
        {#if visualReferences.length}<span>{visualReferences.length}</span>{/if}
        <Images size={12} aria-hidden="true" />
        <ChevronDown size={11} aria-hidden="true" />
      </button>
    {/if}

    <div class="filter-control">
      <button
        class="scope-button filter-button"
        type="button"
        title={m.search_bar_filters_heading()}
        aria-label={m.search_bar_filters_heading()}
        aria-haspopup="menu"
        aria-expanded={filtersOpen}
        onclick={toggleFilters}
      >
        <Filter size={12} aria-hidden="true" />
        <ChevronDown size={11} aria-hidden="true" />
      </button>
      {#if filtersOpen}
        <div
          class="scope-menu filter-menu viewport-popup"
          role="menu"
          aria-label={m.search_bar_filters_heading()}
        >
          {#each filterExamples as filter (filter.label)}
            <button type="button" role="menuitem" onclick={() => insertFilter(filter.token)}>
              <filter.icon class="scope-menu-icon" size={13} aria-hidden="true" />
              <span class="scope-menu-label">{filter.label}</span>
              <span class="scope-menu-prefix">{filter.prefix}</span>
            </button>
          {/each}
        </div>
      {/if}
    </div>

    {#if clearable}
      <button
        class="clear-button"
        type="button"
        onclick={clear}
        title={m.common_clear_search()}
        aria-label={m.common_clear_search()}
      >
        <X size={11} aria-hidden="true" />
      </button>
    {/if}

    {#if listVisible}
      <!-- Rows take the pointer but never focus, so the field keeps the caret and the keys.
           Keyboard access is the field's Up/Down/Enter/Delete via aria-activedescendant. -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="recent-popup" onpointerdown={(event) => event.preventDefault()}>
        <div id={listId} role="listbox" aria-label={m.search_bar_input_label()}>
          {#if scopeRows.length}
            <ul role="group" aria-label={m.search_bar_scope_menu_label()}>
              {#each scopeRows as option, index (option.scope)}
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <li
                  id="{listId}-{index}"
                  role="option"
                  aria-selected={index === listActive}
                  class={[
                    "scope-row",
                    { active: index === listActive, chosen: option.scope === parsed.scope },
                  ]}
                  title={scopeTitle(option)}
                  onpointerenter={() => (listActive = index)}
                  onclick={() => selectScope(option.scope)}
                >
                  <option.icon size={13} aria-hidden="true" />
                  <span class="scope-row-label">{option.label}</span>
                  <span class="scope-row-summary">{scopeSummary(option)}</span>
                </li>
              {/each}
            </ul>
          {/if}
          {#if recentRows.length}
            {#if scopeRows.length}
              <div class="recent-heading" aria-hidden="true">{m.search_bar_recent_label()}</div>
            {/if}
            <ul role="group" aria-label={m.search_bar_recent_label()}>
              {#each recentRows as query, position (query)}
                {@const index = scopeRows.length + position}
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <li
                  id="{listId}-{index}"
                  role="option"
                  aria-selected={index === listActive}
                  class={{ active: index === listActive }}
                  title={query}
                  onpointerenter={() => (listActive = index)}
                  onclick={() => runRecent(query)}
                >
                  <span class="recent-text">{@render queryText(query)}</span>
                  <button
                    class="recent-remove"
                    type="button"
                    tabindex="-1"
                    title={m.search_bar_recent_remove()}
                    aria-label={m.search_bar_recent_remove()}
                    onclick={(event) => {
                      event.stopPropagation();
                      removeRecent(query);
                    }}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
        {#if recentRows.length}
          <div class="recent-separator" role="separator"></div>
          <button class="recent-clear" type="button" tabindex="-1" onclick={clearRecent}>
            {m.search_bar_recent_clear()}
          </button>
        {/if}
      </div>
    {/if}
  </div>
  {#if parsed.scope === "like"}
    <div class="compose-chip-row">
      <button
        class="compose-chip"
        type="button"
        title={
          visualReferences.length
            ? m.search_bar_reference_chip_label({ count: visualReferences.length })
            : undefined
        }
        aria-expanded={composerOpen}
        aria-haspopup="dialog"
        onclick={toggleComposer}
      >
        {#if visualReferences.length}
          <span class="mobile-photo-indicator"><Images size={12} aria-hidden="true" /></span>
        {/if}
        <span>
          {m.common_compose_visual_search()}{#if exampleCount}
            {m.common_separator()}{m.visual_composer_example_count({ count: exampleCount })}
          {/if}
        </span>
        <ChevronDown size={11} aria-hidden="true" />
      </button>
    </div>
  {/if}
  {#if parsed.scope === "like" && composerOpen}
    <VisualSearchComposer
      supportsTextQueries={runtime.supportsImageTextQueries}
      modelName={runtime.imageModelName}
      onopensettings={() => {
        composerOpen = false;
        onopensearchsettings?.();
      }}
      expression={parsed.body}
      references={visualReferences}
      onexpressionchange={setVisualExpression}
      onreferenceschange={(references) => onvisualreferenceschange?.(references)}
      onchoosefile={() => onchoosevisualfile?.()}
      onaddlibrary={() => onaddlibraryvisual?.()}
      {selectedPhotoCount}
      onclose={closeComposer}
      onclear={clear}
    />
  {/if}
  {#if message && !filtersOpen && !composerOpen}
    <div class="search-message search-error" role="alert">
      <CircleAlert size={12} aria-hidden="true" />
      <div class="search-message-body">
        <span>{message}</span>
        {#if messageHint}<span class="search-message-hint">{messageHint}</span>{/if}
      </div>
    </div>
  {:else if setupText && !filtersOpen}
    <div class="search-message search-info" role="status">
      <Info size={12} aria-hidden="true" />
      <span>{setupText}</span>
      {#if !(imageNotice && preparingImages)}
        <button class="ui-button" type="button" onclick={onopenlibrarymanager}>
          {m.common_library_manager_ellipsis()}
        </button>
      {/if}
    </div>
  {:else if limitNotice && !filtersOpen}
    <div class="search-message search-info" role="status">
      <Info size={12} aria-hidden="true" />
      <span>{limitNotice}</span>
    </div>
  {/if}
</div>

<style>
  .search-bar {
    --suggestion-height: 23px;
    anchor-name: --search-field;
    anchor-scope: --search-field;
    position: relative;
    width: 100%;
    min-width: 0;
    color: var(--text-secondary);
  }

  /* The suggestion tab hangs below the field; reserve its row so it never covers what follows. */
  .search-bar.suggestion-visible {
    margin-bottom: var(--suggestion-height);
  }

  .search-field {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-4);
    /* The dedicated search row is deliberately roomier than --control-height. */
    height: var(--toolbar-control-height);
    min-width: 0;
    padding: 0 var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }

  .search-field:focus-within {
    border-color: var(--accent);
  }
  .folder-focus-chip {
    display: inline-flex;
    flex: none;
    max-width: 120px;
    height: 21px;
    align-items: center;
    gap: var(--space-3);
    padding: 0 var(--space-4);
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-1);
    color: var(--text-secondary);
    font: inherit;
  }
  .folder-focus-chip:hover {
    background: var(--surface-hover);
  }
  .folder-focus-chip span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .folder-focus-chip:focus-visible {
    outline: var(--focus-ring);
    outline-offset: var(--focus-ring-offset);
  }

  .search-message {
    display: flex;
    width: fit-content;
    max-width: 100%;
    min-height: 23px;
    box-sizing: border-box;
    align-items: center;
    gap: var(--space-4);
    margin-top: var(--space-3);
    padding: var(--space-3) var(--space-7);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-1);
    box-shadow: var(--shadow-overlay);
    color: var(--text-secondary);
    font-size: var(--font-size-sm);
    white-space: normal;
  }

  .semantic-suggestion {
    display: flex;
    width: max-content;
    min-height: var(--suggestion-height);
    box-sizing: border-box;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-3) var(--space-7);
    overflow: hidden;
    border: 1px solid var(--semantic-tab-border);
    border-top: 0;
    border-radius: 0 0 var(--radius-sm) var(--radius-sm);
    background: var(--semantic-tab-background);
    color: var(--semantic-tab-text);
    font-size: 10px;
    white-space: nowrap;
    animation: semantic-suggestion-slide-down var(--duration-fast) ease-out both;
  }

  .semantic-suggestion :global(svg) {
    flex: none;
    color: var(--semantic-tab-text);
  }

  .semantic-suggestion a {
    color: var(--semantic-tab-link);
    text-decoration: underline;
  }

  .semantic-suggestion a:hover {
    color: var(--semantic-tab-link-hover);
  }

  .semantic-suggestion a:focus-visible {
    outline: var(--focus-ring);
    outline-offset: var(--focus-ring-offset);
  }

  @keyframes semantic-suggestion-slide-down {
    from {
      opacity: 0;
      transform: translateY(calc(-1 * var(--space-4)));
    }

    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .search-error :global(svg) {
    flex: none;
    color: var(--danger);
  }

  .search-info :global(svg) {
    flex: none;
    color: var(--text-secondary);
  }

  .search-message span {
    overflow-wrap: anywhere;
  }

  /* Keep syntax help below the error, including when a narrow window wraps both lines. */
  .search-message-body {
    display: grid;
    flex: 1;
    min-width: 0;
    gap: var(--space-1);
  }

  .search-message-hint {
    color: var(--text-tertiary);
    font-size: var(--font-size-sm);
    /* Preserve the spacing between syntax notes while allowing a narrow window to wrap them. */
    white-space: pre-wrap;
  }

  .search-message :global(.ui-button) {
    flex: none;
  }

  .scope-control {
    position: relative;
    flex: none;
  }

  .filter-control {
    anchor-name: --search-filters;
    anchor-scope: --search-filters;
    position: relative;
    flex: none;
  }

  .scope-popovers {
    position: absolute;
    z-index: var(--z-popover);
    top: calc(100% + var(--space-1));
    left: calc(-1 * var(--space-4));
    display: grid;
    justify-items: start;
  }

  .scope-button,
  .clear-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    cursor: pointer;
  }

  .photo-reference-chip.has-references {
    border-color: var(--accent);
    background: var(--surface-hover);
    color: var(--text-primary);
  }

  .photo-reference-chip[aria-expanded="true"] {
    border-color: var(--accent-active);
    color: var(--text-primary);
  }

  /* Phones have no room for the composer button inside the field. */
  .compose-chip-row {
    display: none;
    align-items: end;
    padding-left: var(--space-5);
  }

  .compose-chip {
    z-index: var(--z-panel);
    display: inline-flex;
    height: 23px;
    align-items: center;
    gap: var(--space-3);
    padding: 0 var(--space-5);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-1);
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--font-size-sm);
    white-space: nowrap;
  }

  .compose-chip:hover,
  .compose-chip[aria-expanded="true"] {
    border-color: var(--accent);
    color: var(--text-primary);
  }

  .scope-button {
    gap: var(--space-3);
    height: 24px;
    padding: 0 var(--space-5);
    font: inherit;
    font-size: 12px;
  }

  .scope-button:hover,
  .scope-button[aria-expanded="true"],
  .clear-button:hover {
    border-color: var(--border);
    color: var(--text-primary);
  }

  /* A Win32 popup menu: flat white field, hairline border, single-line rows, and the typed text in
     the accelerator column on the right. */
  .scope-menu {
    --popup-width: 240px;
    display: grid;
    overflow: auto;
    padding: var(--space-2);
    border: 1px solid var(--border);
    background: var(--surface-0);
    box-shadow: var(--shadow-overlay);
  }

  .filter-menu {
    --popup-anchor: --search-filters;
    position: absolute;
    z-index: var(--z-popover);
    top: calc(100% + var(--space-1));
    right: 0;
  }

  .scope-menu button {
    display: flex;
    height: 22px;
    align-items: center;
    gap: var(--space-6);
    width: 100%;
    padding: 0 var(--space-6) 0 var(--space-4);
    border: 1px solid transparent;
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    font-size: 12px;
    text-align: left;
    /* Menus keep the arrow cursor on Windows — the hand is a web convention. */
    cursor: default;
  }

  .scope-menu :global(.scope-menu-icon) {
    flex: none;
    color: var(--text-secondary);
  }

  .scope-menu button:disabled :global(.scope-menu-icon) {
    color: var(--text-tertiary);
  }

  .scope-menu-label {
    flex: 1;
    white-space: nowrap;
  }

  .scope-menu-prefix {
    flex: none;
    color: var(--text-tertiary);
    font-size: var(--font-size-sm);
  }

  .scope-menu button:hover:not(:disabled) {
    border-color: var(--btn-border-hover);
    background: var(--surface-hover);
  }

  .scope-menu button:disabled {
    color: var(--text-tertiary);
  }

  /* A Win32 drop-down list under the whole field: flat field, hairline border, hot-tracked rows. */
  .recent-popup {
    position: absolute;
    z-index: var(--z-popover);
    top: calc(100% + var(--space-1));
    right: -1px;
    left: -1px;
    padding: var(--space-2);
    border: 1px solid var(--border);
    background: var(--surface-0);
    box-shadow: var(--shadow-overlay);
    font-size: 12px;
  }

  .recent-popup [role="listbox"] {
    max-height: calc(16 * 22px);
    overflow-y: auto;
  }

  .recent-popup ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .recent-popup li,
  .recent-clear {
    display: flex;
    box-sizing: border-box;
    width: 100%;
    height: 22px;
    align-items: center;
    gap: var(--space-6);
    padding: 0 var(--space-2) 0 var(--space-4);
    border: 1px solid transparent;
    color: var(--text-primary);
    /* Lists keep the arrow cursor on Windows. */
    cursor: default;
  }

  .recent-popup li.active,
  .recent-clear:hover {
    border-color: var(--btn-border-hover);
    background: var(--surface-hover);
  }

  .scope-row :global(svg) {
    flex: none;
    color: var(--text-secondary);
  }

  .scope-row-label {
    flex: none;
    min-width: 76px;
    white-space: nowrap;
  }

  .scope-row.chosen .scope-row-label {
    font-weight: 600;
  }

  .scope-row-summary {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .recent-heading {
    margin-top: var(--space-2);
    padding: var(--space-3) var(--space-4) var(--space-1);
    border-top: 1px solid var(--border-subtle);
    color: var(--text-tertiary);
    font-size: var(--font-size-sm);
  }

  .recent-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: pre;
  }

  .recent-scope {
    color: var(--text-tertiary);
  }

  .recent-remove {
    display: inline-flex;
    flex: none;
    width: 18px;
    height: 18px;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-secondary);
    visibility: hidden;
  }

  .recent-popup li.active .recent-remove {
    visibility: visible;
  }

  .recent-remove:hover {
    border-color: var(--border);
    color: var(--text-primary);
  }

  .recent-separator {
    height: 1px;
    margin: var(--space-1) 0;
    background: var(--border-subtle);
  }

  .recent-clear {
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    text-align: left;
  }

  .input-wrap {
    flex: 1;
    min-width: 0;
    height: 30px;
    position: relative;
  }

  .search-hint-accessible {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .input-wrap > .input-backdrop,
  .input-wrap > input {
    box-sizing: border-box;
    width: 100%;
    height: 30px;
    padding: 0;
    border-width: 0;
    font: inherit;
    font-size: 13px;
    letter-spacing: normal;
    line-height: 30px;
  }

  .input-backdrop {
    position: absolute;
    inset: 0;
    overflow: hidden;
    color: var(--text-primary);
    white-space: pre;
    pointer-events: none;
  }

  .input-backdrop::after {
    content: attr(data-hint);
    color: var(--text-tertiary);
  }

  input {
    position: relative;
    border: none;
    outline: none;
    background: transparent;
    color: transparent;
    caret-color: var(--text-primary);
  }

  input::placeholder {
    color: var(--text-tertiary);
  }

  .token {
    border-radius: var(--radius-sm);
    background: var(--surface-hover);
    color: var(--accent-active);
  }

  .token-invalid {
    background: color-mix(in srgb, var(--danger) 12%, transparent);
    color: var(--danger);
  }

  .clear-button {
    flex: none;
    width: 18px;
    height: 18px;
    padding: 0;
  }

  .mobile-photo-indicator {
    display: none;
  }

  @media (max-width: 600px) {
    .search-field {
      flex-wrap: wrap;
      height: auto;
      min-height: var(--toolbar-control-height);
    }
    .input-wrap {
      order: 1;
      min-width: 160px;
      height: 34px;
    }
    .input-wrap > .input-backdrop,
    .input-wrap > input {
      height: 34px;
      line-height: 34px;
    }
    .filter-control {
      order: 2;
    }
    .clear-button {
      order: 2;
      width: 28px;
      height: 30px;
    }
    .folder-focus-chip {
      order: 3;
      height: 30px;
      margin-bottom: var(--space-3);
    }
    .scope-button {
      height: 30px;
    }
    .photo-reference-chip {
      display: none;
    }
    .recent-popup li.scope-row {
      height: auto;
      min-height: 30px;
      padding-block: var(--space-3);
    }
    .scope-row-summary {
      white-space: normal;
    }
    .mobile-photo-indicator {
      display: inline-flex;
      align-items: center;
    }
    .compose-chip-row {
      display: flex;
      height: 34px;
    }
    .compose-chip {
      height: 30px;
      max-width: 100%;
    }
    .compose-chip > span:not(.mobile-photo-indicator) {
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }

  .scope-button:focus-visible,
  .compose-chip:focus-visible,
  .scope-menu button:focus-visible,
  .clear-button:focus-visible {
    outline: var(--focus-ring);
    outline-offset: var(--focus-ring-offset);
  }
</style>
