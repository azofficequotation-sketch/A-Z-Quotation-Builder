import React, { useState, useRef, useEffect, useMemo } from "react";
import { Search, X, RefreshCw, UserCheck, ChevronDown, AlertCircle, Sparkles } from "lucide-react";
import { rankCustomers } from "../lib/customerMatch.js";

export default function CustomerPicker({
  colors: C,
  customers = [],
  dbConfigured = true,
  selectedCustomer = null,
  onSelectCustomer,
  onClearCustomer,
  onRematch,
  matching = false,
  matchSummary = null,
  autoDetectNote = "",
  initialSearchClue = "",
  onOpenPurchaseHistory,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(initialSearchClue || "");
  const [activeIdx, setActiveIdx] = useState(0);
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  // When auto-detect hits multiple ambiguous branches, pre-fill the search clue.
  useEffect(() => {
    if (!selectedCustomer && initialSearchClue) {
      setQuery(initialSearchClue);
    }
  }, [initialSearchClue, selectedCustomer]);

  // Close dropdown on outside click.
  useEffect(() => {
    const onDocClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const filtered = useMemo(() => rankCustomers(customers, query), [customers, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  const handleChoose = (cust) => {
    setOpen(false);
    setQuery("");
    if (onSelectCustomer) onSelectCustomer(cust);
  };

  const handleOpenChange = () => {
    setOpen(true);
    setQuery("");
    setTimeout(() => inputRef.current && inputRef.current.focus(), 0);
  };

  const handleKeyDown = (e) => {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((prev) => Math.min(prev + 1, Math.max(0, filtered.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((prev) => Math.max(prev - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[activeIdx]) handleChoose(filtered[activeIdx]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  if (!dbConfigured) {
    return (
      <div
        className="mb-4 px-4 py-3 rounded flex flex-wrap items-center justify-between gap-3"
        style={{ backgroundColor: C.paper, border: `1px solid ${C.border}` }}
      >
        <div className="flex items-center gap-2 text-xs" style={{ color: C.muted }}>
          <AlertCircle size={14} style={{ color: C.gold }} />
          <span>
            Purchase History matching isn&apos;t connected yet (add <code>DATABASE_URL</code> when ready).
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenPurchaseHistory}
          className="text-xs px-2.5 py-1 rounded"
          style={{ border: `1px solid ${C.border}`, color: C.ink, backgroundColor: "#fff", fontWeight: 600 }}
        >
          Setup guide
        </button>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="mb-4 p-4 rounded"
      style={{ backgroundColor: C.paper, border: `1px solid ${selectedCustomer ? C.gold : C.border}` }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 text-sm" style={{ fontWeight: 600, color: C.inkDark }}>
          <Sparkles size={15} style={{ color: C.gold }} />
          <span>Customer Purchase History Match</span>
        </div>
        {customers.length === 0 && (
          <button
            type="button"
            onClick={onOpenPurchaseHistory}
            className="text-xs underline"
            style={{ color: C.ink }}
          >
            Import purchase history first
          </button>
        )}
      </div>

      {selectedCustomer && !open ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <UserCheck size={16} style={{ color: C.good, marginTop: 2, flexShrink: 0 }} />
            <div className="min-w-0">
              <div className="text-sm truncate" style={{ fontWeight: 700, color: C.inkDark }}>
                {selectedCustomer.name}
              </div>
              <div className="text-xs" style={{ color: C.muted }}>
                {[
                  selectedCustomer.productCount != null ? `${selectedCustomer.productCount} saved products` : null,
                  selectedCustomer.mobile || null,
                  selectedCustomer.email || null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              {autoDetectNote && (
                <div className="text-xs mt-0.5" style={{ color: C.good }}>
                  {autoDetectNote}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRematch}
              disabled={matching}
              className="px-2.5 py-1.5 rounded text-xs flex items-center gap-1"
              style={{
                backgroundColor: C.ink,
                color: "#fff",
                fontWeight: 600,
                opacity: matching ? 0.7 : 1,
              }}
              aria-label="Re-match products with selected customer"
            >
              <RefreshCw size={12} className={matching ? "animate-spin" : ""} />
              {matching ? "Matching…" : "Re-match"}
            </button>
            <button
              type="button"
              onClick={handleOpenChange}
              disabled={matching}
              className="px-2.5 py-1.5 rounded text-xs"
              style={{ backgroundColor: "#fff", color: C.ink, border: `1px solid ${C.border}`, fontWeight: 600 }}
            >
              Change
            </button>
            <button
              type="button"
              onClick={onClearCustomer}
              disabled={matching}
              className="px-2.5 py-1.5 rounded text-xs flex items-center gap-1"
              style={{ backgroundColor: "#fff", color: C.muted, border: `1px solid ${C.border}` }}
              aria-label="Clear selected customer"
            >
              <X size={12} /> Clear
            </button>
          </div>
        </div>
      ) : (
        <div className="relative">
          {!selectedCustomer && autoDetectNote && (
            <div className="text-xs mb-2" style={{ color: C.gold, fontWeight: 600 }}>
              {autoDetectNote}
            </div>
          )}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                size={14}
                style={{ color: C.muted, position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }}
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onFocus={() => setOpen(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setOpen(true);
                }}
                onKeyDown={handleKeyDown}
                placeholder={
                  customers.length > 0
                    ? "Search customer by name, mobile, or email…"
                    : "No saved customers yet"
                }
                disabled={customers.length === 0 || matching}
                aria-label="Search saved customer"
                aria-expanded={open}
                aria-autocomplete="list"
                className="w-full pl-8 pr-8 py-2 rounded text-sm"
                style={{ border: `1px solid ${C.border}`, backgroundColor: "#fff", color: C.text }}
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    inputRef.current && inputRef.current.focus();
                  }}
                  aria-label="Clear customer search"
                  style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", color: C.muted }}
                >
                  <X size={14} />
                </button>
              ) : (
                <ChevronDown
                  size={14}
                  style={{ color: C.muted, position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}
                />
              )}
            </div>
            {selectedCustomer && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setQuery("");
                }}
                className="px-2.5 py-2 rounded text-xs"
                style={{ border: `1px solid ${C.border}`, color: C.muted, backgroundColor: "#fff" }}
              >
                Cancel
              </button>
            )}
          </div>

          {open && customers.length > 0 && (
            <ul
              role="listbox"
              aria-label="Matching customers"
              className="absolute left-0 right-0 mt-1 rounded shadow-lg overflow-y-auto z-30"
              style={{
                backgroundColor: "#fff",
                border: `1px solid ${C.border}`,
                maxHeight: 240,
              }}
            >
              {filtered.length === 0 ? (
                <li className="px-3 py-3 text-xs" style={{ color: C.muted }}>
                  No customers match &ldquo;{query}&rdquo;.
                </li>
              ) : (
                filtered.map((cust, idx) => {
                  const active = idx === activeIdx;
                  return (
                    <li
                      key={cust.id}
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleChoose(cust);
                      }}
                      className="px-3 py-2 cursor-pointer text-sm flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: active ? C.goldSoft : "#fff",
                        borderBottom: idx < filtered.length - 1 ? `1px solid ${C.paperDark}` : "none",
                      }}
                    >
                      <div className="min-w-0">
                        <div className="truncate" style={{ fontWeight: 600, color: C.inkDark }}>
                          {cust.name}
                        </div>
                        {(cust.mobile || cust.email) && (
                          <div className="text-xs truncate" style={{ color: C.muted }}>
                            {[cust.mobile, cust.email].filter(Boolean).join(" · ")}
                          </div>
                        )}
                      </div>
                      <span className="text-xs shrink-0" style={{ color: C.muted }}>
                        {cust.productCount} item{cust.productCount === 1 ? "" : "s"}
                      </span>
                    </li>
                  );
                })
              )}
            </ul>
          )}
        </div>
      )}

      {matchSummary && (
        <div className="mt-2 text-xs" style={{ color: matchSummary.isError ? C.danger : C.muted }}>
          {matchSummary.text}
        </div>
      )}
    </div>
  );
}
