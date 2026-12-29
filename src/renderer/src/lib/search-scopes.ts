import FileText from "@lucide/svelte/icons/file-text";
import ScanEye from "@lucide/svelte/icons/scan-eye";
import ScanText from "@lucide/svelte/icons/scan-text";
import Search from "@lucide/svelte/icons/search";
import TextSearch from "@lucide/svelte/icons/text-search";

import { m } from "../../../shared/paraglide/messages.js";
import { ocrSyntaxNotes, type SearchScope } from "./search-query";

export type ScopeOption = {
  scope: SearchScope;
  label: string;
  /** Prefix that types this scope into the box. */
  prefix: string;
  /** One plain line saying what the scope matches, shown beside its name in the dropdown. */
  summary: string;
  /** Syntax notes for scopes whose body is interpreted rather than taken literally. */
  syntax?: string[];
  icon: typeof Search;
};

/** The search types in display order, for the search field's dropdown and the results tabs. */
export function searchScopeOptions(): ScopeOption[] {
  return [
    {
      scope: "all",
      label: m.search_bar_scope_all(),
      prefix: "",
      summary: m.search_bar_scope_all_summary(),
      icon: Search,
    },
    {
      scope: "like",
      label: m.search_bar_mobile_scope_label(),
      prefix: "like:",
      summary: m.search_bar_scope_like_summary(),
      icon: ScanEye,
    },
    {
      scope: "ocr",
      label: m.search_bar_scope_ocr(),
      prefix: "ocr:",
      summary: m.search_bar_scope_ocr_summary(),
      syntax: ocrSyntaxNotes(),
      icon: ScanText,
    },
    {
      scope: "meaning",
      label: m.search_bar_scope_meaning(),
      prefix: "meaning:",
      summary: m.search_bar_scope_meaning_summary(),
      icon: TextSearch,
    },
    {
      scope: "name",
      label: m.search_bar_scope_name(),
      prefix: "name:",
      summary: m.search_bar_scope_name_summary(),
      syntax: [m.search_bar_scope_name_syntax_starts(), m.search_bar_scope_name_syntax_ends()],
      icon: FileText,
    },
  ];
}
