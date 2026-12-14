"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Input } from "@/components/ui/input";
import { NO_CENTER_LABEL } from "@/lib/member-labels";
import { detectQuery, MAX_QUERY_LENGTH, searchBoxLabel } from "@/lib/search";
import { cn } from "@/lib/utils";

interface Result {
  id: string;
  fullName: string;
  partyCode: string | null;
  center: string | null;
  hasPhoto: boolean;
  status: "ACTIVE" | "INACTIVE";
}

const DEBOUNCE_MS = 250;
const HINT: Record<string, string> = {
  nationalId: "رقم قومي",
  phone: "رقم موبايل",
  partyCode: "كود حزب",
  partyCodePrefix: "بداية كود حزب",
  name: "اسم",
};

/**
 * Top-bar quick search (SPEC §7): debounced GET /api/search/quick, max 8 results, keyboard navigation
 * (↑ ↓ Enter Esc), ARIA combobox. Enter or click opens the member file; the last row opens the full list.
 */
export function QuickSearch({ canPhone, canNationalId }: { canPhone: boolean; canNationalId: boolean }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  /** The text `results` belong to: while it differs from q, the list on screen is the previous one. */
  const [resultsFor, setResultsFor] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  /** Why a national ID search was refused. */
  const [notice, setNotice] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const detected = detectQuery(q);

  useEffect(() => {
    if (detected.kind === "empty") {
      setResults([]);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search/quick?q=${encodeURIComponent(q)}`, { signal: ctrl.signal, cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { results: Result[]; notice: string | null };
        setResults(data.results);
        setNotice(data.notice);
        setResultsFor(q);
        setFailed(false);
        setActive(-1);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setResults([]);
          setNotice(null);
          setFailed(true);
        }
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `detected` is derived from q
  }, [q]);

  // Close when clicking outside.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const allHref = `/members?q=${encodeURIComponent(q.trim())}`;
  const go = (href: string) => {
    setOpen(false);
    setQ("");
    router.push(href);
  };

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) setOpen(true);
    const count = results.length + 1; // + "عرض كل النتائج"
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (a + 1) % count);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a <= 0 ? count - 1 : a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (detected.kind === "empty") return;
      if (active >= 0 && active < results.length) go(`/members/${results[active]!.id}`);
      // Enter before the new results arrived: never open the first person of the previous search.
      else if (active === results.length || results.length === 0 || resultsFor !== q) go(allHref);
      else go(`/members/${results[0]!.id}`);
    }
  }

  const showPanel = open && detected.kind !== "empty";
  const optionId = (i: number) => `${listId}-opt-${i}`;

  return (
    <div ref={boxRef} className="relative max-w-md flex-1">
      <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        type="search"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showPanel && active >= 0 ? optionId(active) : undefined}
        aria-label="بحث سريع عن عضو"
        placeholder={`بحث سريع: ${searchBoxLabel(canPhone, canNationalId)}`}
        value={q}
        maxLength={MAX_QUERY_LENGTH}
        autoComplete="off"
        onChange={(e) => {
          setQ(e.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className="ps-9 pe-9"
        data-quick-search
      />
      {loading && <Loader2 className="absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden />}

      {showPanel && (
        <div className="absolute inset-x-0 top-full z-40 mt-1 overflow-hidden rounded-lg border bg-card shadow-lg">
          <ul id={listId} role="listbox" aria-label="نتائج البحث السريع">
            {results.map((r, i) => (
              <li key={r.id} id={optionId(i)} role="option" aria-selected={active === i}>
                <Link
                  href={`/members/${r.id}`}
                  onClick={() => {
                    setOpen(false);
                    setQ("");
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={cn("flex items-center gap-3 px-3 py-2 text-sm", active === i && "bg-muted")}
                  data-quick-result
                >
                  <MemberAvatar memberId={r.id} name={r.fullName} hasPhoto={r.hasPhoto} size="thumb" className="h-9 w-9 shrink-0 text-xs [&_span]:text-xs" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.fullName}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {r.partyCode ? (
                        <span dir="ltr" className="font-mono">
                          {r.partyCode}
                        </span>
                      ) : (
                        "بدون كود"
                      )}
                      {" · "}
                      {r.center ?? NO_CENTER_LABEL}
                      {r.status === "INACTIVE" ? " · غير نشط" : ""}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
            <li id={optionId(results.length)} role="option" aria-selected={active === results.length}>
              <Link
                href={allHref}
                onClick={() => {
                  setOpen(false);
                  setQ("");
                }}
                onMouseEnter={() => setActive(results.length)}
                className={cn("flex items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground", active === results.length && "bg-muted")}
              >
                <span>
                  {loading && results.length === 0
                    ? "جارٍ البحث…"
                    : failed
                      ? "تعذر البحث، حاول مرة أخرى"
                      : results.length === 0
                        ? (notice ?? "لا توجد نتائج")
                        : "عرض كل النتائج في قائمة الأعضاء"}
                </span>
                {HINT[detected.kind] && <span className="rounded bg-muted px-1.5 py-0.5">بحث حسب: {HINT[detected.kind]}</span>}
              </Link>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
