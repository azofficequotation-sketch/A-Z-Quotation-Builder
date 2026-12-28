import React, { useState, useRef, useMemo, useEffect, useCallback } from "react";
import {
  X,
  Upload,
  Database,
  Trash2,
  Search,
  ChevronRight,
  ChevronLeft,
  Check,
  AlertTriangle,
  FileSpreadsheet,
  Percent,
} from "lucide-react";
import { parsePurchaseHistoryFile } from "../lib/purchaseHistoryParser.js";
import { parseGstCatalogFile } from "../lib/gstCatalogParser.js";
import { formatCurrency } from "../lib/numbers.js";

const IMPORT_BATCH_SIZE = 500;

export default function PurchaseHistoryModal({
  colors: C,
  serif: SERIF,
  open,
  onClose,
  dbConfigured,
  customers,
  onCustomersChanged,
  onGstCatalogChanged,
}) {
  const [tab, setTab] = useState("import"); // "import" | "customers" | "gst"
  const [parseMode, setParseMode] = useState("auto"); // "auto" | "flat" | "grouped"
  const [salesOnly, setSalesOnly] = useState(true);
  const [skipCashSales, setSkipCashSales] = useState(true);
  const [parsed, setParsed] = useState(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState("");
  const [importResult, setImportResult] = useState(null);

  const [customerSearch, setCustomerSearch] = useState("");
  const [viewingCustomer, setViewingCustomer] = useState(null);
  const [customerProducts, setCustomerProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const inputRef = useRef(null);

  // GST Catalog state
  const gstInputRef = useRef(null);
  const [gstDragOver, setGstDragOver] = useState(false);
  const [gstFileName, setGstFileName] = useState("");
  const [gstParsed, setGstParsed] = useState(null);
  const [gstSkipNotInUse, setGstSkipNotInUse] = useState(true);
  const [gstSkipObPrefix, setGstSkipObPrefix] = useState(true);
  const [gstImporting, setGstImporting] = useState(false);
  const [gstProgress, setGstProgress] = useState("");
  const [gstImportResult, setGstImportResult] = useState(null);
  const [gstError, setGstError] = useState("");
  const [gstSummary, setGstSummary] = useState({ totalCount: 0, breakdown: [], items: [] });
  const [gstSearch, setGstSearch] = useState("");
  const [gstLoadingList, setGstLoadingList] = useState(false);
  const [confirmClearGst, setConfirmClearGst] = useState(false);
  const [clearingGst, setClearingGst] = useState(false);

  const loadGstCatalog = useCallback(async (searchText = "") => {
    if (!dbConfigured) return;
    setGstLoadingList(true);
    try {
      const qs = searchText.trim()
        ? `?search=${encodeURIComponent(searchText.trim())}`
        : "";
      const resp = await fetch(`/api/gst-catalog${qs}`);
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data) return;
      setGstSummary({
        totalCount: Number(data.totalCount) || 0,
        breakdown: Array.isArray(data.breakdown) ? data.breakdown : [],
        items: Array.isArray(data.items) ? data.items : [],
      });
    } finally {
      setGstLoadingList(false);
    }
  }, [dbConfigured]);

  useEffect(() => {
    if (open && tab === "gst" && dbConfigured) {
      loadGstCatalog(gstSearch);
    }
  }, [open, tab, dbConfigured, gstSearch, loadGstCatalog]);

  const reparseGst = (buf, nextSkipNotInUse, nextSkipOb) => {
    try {
      const next = parseGstCatalogFile(buf, {
        skipNotInUse: nextSkipNotInUse,
        skipObPrefix: nextSkipOb,
        keepHigherOnConflict: true,
      });
      setGstParsed({ ...next, buffer: buf });
      setGstError(next.rows.length === 0 ? "No valid GST rows found with the selected filters." : "");
    } catch (err) {
      setGstError(err?.message || "Failed to re-parse GST file.");
    }
  };

  const handleGstFile = async (file) => {
    if (!file) return;
    setGstError("");
    setGstImportResult(null);
    setGstFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const result = parseGstCatalogFile(buf, {
        skipNotInUse: gstSkipNotInUse,
        skipObPrefix: gstSkipObPrefix,
        keepHigherOnConflict: true,
      });
      setGstParsed({ ...result, buffer: buf });
      if (result.rows.length === 0) {
        setGstError("No valid GST rows found. Make sure the sheet has GST % and Product columns.");
      }
    } catch (err) {
      setGstParsed(null);
      setGstError(`Couldn't parse this GST file (${err?.message || "unknown error"}).`);
    }
  };

  const runGstImport = async () => {
    if (!gstParsed || gstParsed.rows.length === 0) return;
    setGstError("");
    setGstImporting(true);
    setGstImportResult(null);
    try {
      const rows = gstParsed.rows;
      const totalBatches = Math.ceil(rows.length / IMPORT_BATCH_SIZE);
      let imported = 0;

      for (let b = 0; b < totalBatches; b++) {
        setGstProgress(`Uploading GST batch ${b + 1} of ${totalBatches}…`);
        const chunk = rows.slice(b * IMPORT_BATCH_SIZE, (b + 1) * IMPORT_BATCH_SIZE);
        const resp = await fetch("/api/gst-catalog", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rows: chunk }),
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok || !data) {
          throw new Error(data?.error?.message || `GST import failed (status ${resp.status}).`);
        }
        imported += Number(data.importedCount) || 0;
      }

      setGstImportResult(imported);
      setGstParsed(null);
      setGstFileName("");
      await loadGstCatalog(gstSearch);
      if (onGstCatalogChanged) await onGstCatalogChanged();
    } catch (err) {
      setGstError(err?.message || "GST import failed.");
    } finally {
      setGstImporting(false);
      setGstProgress("");
    }
  };

  const handleDeleteGstItem = async (id) => {
    setGstError("");
    try {
      const resp = await fetch(`/api/gst-catalog?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(data?.error?.message || "Delete failed.");
      await loadGstCatalog(gstSearch);
      if (onGstCatalogChanged) await onGstCatalogChanged();
    } catch (err) {
      setGstError(err?.message || "Delete failed.");
    }
  };

  const handleClearGstAll = async () => {
    setClearingGst(true);
    setGstError("");
    try {
      const resp = await fetch("/api/gst-catalog?all=true", { method: "DELETE" });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) throw new Error(data?.error?.message || "Failed to clear GST catalog.");
      setConfirmClearGst(false);
      await loadGstCatalog("");
      setGstSearch("");
      if (onGstCatalogChanged) await onGstCatalogChanged();
    } catch (err) {
      setGstError(err?.message || "Failed to clear GST catalog.");
    } finally {
      setClearingGst(false);
    }
  };

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        (c.name || "").toLowerCase().includes(q) ||
        (c.mobile || "").toLowerCase().includes(q) ||
        (c.email || "").toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  if (!open) return null;

  const reparse = (buf, nextMode, nextSalesOnly, nextSkipCash) => {
    try {
      const next = parsePurchaseHistoryFile(buf, nextMode, {
        salesOnly: nextSalesOnly,
        skipCashSales: nextSkipCash,
      });
      setParsed({ ...next, buffer: buf });
      setError(next.rows.length === 0 ? "No rows found with the selected filters/layout mode." : "");
    } catch (err) {
      setError(err?.message || "Failed to re-parse with selected options.");
    }
  };

  const handleFile = async (
    file,
    overrideMode = parseMode,
    overrideSalesOnly = salesOnly,
    overrideSkipCash = skipCashSales
  ) => {
    if (!file) return;
    setError("");
    setImportResult(null);
    setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const result = parsePurchaseHistoryFile(buf, overrideMode, {
        salesOnly: overrideSalesOnly,
        skipCashSales: overrideSkipCash,
      });
      if (result.rows.length === 0) {
        setParsed({ ...result, buffer: buf });
        setError(
          "No valid customer/product rows were found. Try switching layout mode (Flat vs Grouped ERP/Tally) or filter options."
        );
        return;
      }
      setParsed({ ...result, buffer: buf });
    } catch (err) {
      setParsed(null);
      setError(`Couldn't parse this file (${err?.message || "unknown error"}).`);
    }
  };

  const handleModeSwitch = (nextMode) => {
    setParseMode(nextMode);
    if (parsed?.buffer) {
      reparse(parsed.buffer, nextMode, salesOnly, skipCashSales);
    }
  };

  const handleSalesOnlyToggle = (checked) => {
    setSalesOnly(checked);
    if (parsed?.buffer) {
      reparse(parsed.buffer, parseMode, checked, skipCashSales);
    }
  };

  const handleSkipCashToggle = (checked) => {
    setSkipCashSales(checked);
    if (parsed?.buffer) {
      reparse(parsed.buffer, parseMode, salesOnly, checked);
    }
  };

  const runImport = async () => {
    if (!parsed || parsed.rows.length === 0) return;
    setError("");
    setImporting(true);
    setImportResult(null);

    try {
      const rows = parsed.rows;
      const totalBatches = Math.ceil(rows.length / IMPORT_BATCH_SIZE);
      let totalProducts = 0;

      for (let b = 0; b < totalBatches; b++) {
        setImportProgress(`Importing batch ${b + 1} of ${totalBatches}…`);
        const chunk = rows.slice(b * IMPORT_BATCH_SIZE, (b + 1) * IMPORT_BATCH_SIZE);
        const resp = await fetch("/api/import-purchases", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rows: chunk }),
        });
        let data;
        try {
          data = await resp.json();
        } catch {
          throw new Error(`Server returned unreadable response (status ${resp.status}).`);
        }
        if (!resp.ok) {
          throw new Error(data?.error?.message || `Import failed (status ${resp.status}).`);
        }
        totalProducts += Number(data.importedProducts) || 0;
      }

      setImportResult({
        rows: totalProducts,
        customers: parsed.uniqueCustomerCount,
      });
      setParsed(null);
      setFileName("");
      if (onCustomersChanged) await onCustomersChanged();
    } catch (err) {
      setError(err?.message || "Import failed.");
    } finally {
      setImporting(false);
      setImportProgress("");
    }
  };

  const openCustomerProducts = async (cust) => {
    setViewingCustomer(cust);
    setLoadingProducts(true);
    setError("");
    try {
      const resp = await fetch(`/api/customers?id=${encodeURIComponent(cust.id)}`);
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error?.message || "Failed to load customer products.");
      setCustomerProducts(data.products || []);
    } catch (err) {
      setError(err?.message || "Could not load products for this customer.");
      setCustomerProducts([]);
    } finally {
      setLoadingProducts(false);
    }
  };

  const handleDeleteCustomer = async (cust) => {
    setDeletingId(cust.id);
    setError("");
    try {
      const resp = await fetch(`/api/customers?id=${encodeURIComponent(cust.id)}`, {
        method: "DELETE",
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error?.message || "Failed to delete customer.");
      setConfirmDeleteId(null);
      if (viewingCustomer?.id === cust.id) {
        setViewingCustomer(null);
        setCustomerProducts([]);
      }
      if (onCustomersChanged) await onCustomersChanged();
    } catch (err) {
      setError(err?.message || "Delete failed.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(21, 42, 69, 0.55)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Purchase History"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-3xl rounded-lg shadow-xl flex flex-col overflow-hidden"
        style={{ backgroundColor: C.card, border: `1px solid ${C.border}`, maxHeight: "88vh" }}
      >
        {/* Header */}
        <div
          className="px-6 py-4 flex items-center justify-between"
          style={{ backgroundColor: C.paper, borderBottom: `1px solid ${C.border}` }}
        >
          <div className="flex items-center gap-2">
            <Database size={18} style={{ color: C.gold }} />
            <h2 className="text-lg" style={{ fontFamily: SERIF, color: C.inkDark }}>
              Customer Purchase History
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Purchase History modal"
            className="p-1 rounded"
            style={{ color: C.muted }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {!dbConfigured ? (
            <div
              className="p-5 rounded"
              style={{ backgroundColor: C.goldSoft, border: `1px solid ${C.gold}` }}
            >
              <div className="flex items-start gap-3">
                <AlertTriangle size={20} style={{ color: C.gold, marginTop: 2, flexShrink: 0 }} />
                <div>
                  <div className="text-sm mb-1" style={{ fontWeight: 700, color: C.inkDark }}>
                    Neon Postgres is not connected yet
                  </div>
                  <p className="text-sm mb-3" style={{ color: C.text }}>
                    The Quotation Builder still works normally for Excel, PDF, and image uploads.
                    To enable saved Customer Purchase History and AI product matching for{" "}
                    <strong>A-Z Office Suppliers</strong>, connect A-Z&apos;s own separate Neon database:
                  </p>
                  <ol className="text-xs list-decimal pl-5 space-y-1.5" style={{ color: C.text }}>
                    <li>
                      Create a new Neon Postgres project (e.g. <code>az-quotation-builder</code>) at{" "}
                      <code>console.neon.tech</code>.
                    </li>
                    <li>
                      Copy its pooled connection string and add it in Vercel under{" "}
                      <strong>Project Settings → Environment Variables</strong> as{" "}
                      <code>DATABASE_URL</code>.
                    </li>
                    <li>
                      Add <code>GEMINI_API_KEY_2</code> for AI fuzzy product matching (optional — exact
                      matches still work without it).
                    </li>
                    <li>
                      Redeploy. The tables (<code>customers</code> and{" "}
                      <code>customer_purchases</code>) are created automatically on first use. See{" "}
                      <code>NEON_SETUP.md</code> in the repository for full steps.
                    </li>
                  </ol>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Tabs */}
              <div className="flex gap-2 mb-5" style={{ borderBottom: `1px solid ${C.border}` }}>
                <button
                  type="button"
                  onClick={() => {
                    setTab("import");
                    setViewingCustomer(null);
                  }}
                  className="px-4 py-2 text-sm"
                  style={{
                    fontWeight: tab === "import" ? 700 : 500,
                    color: tab === "import" ? C.inkDark : C.muted,
                    borderBottom: tab === "import" ? `2px solid ${C.gold}` : "2px solid transparent",
                  }}
                >
                  Import Report
                </button>
                <button
                  type="button"
                  onClick={() => setTab("customers")}
                  className="px-4 py-2 text-sm"
                  style={{
                    fontWeight: tab === "customers" ? 700 : 500,
                    color: tab === "customers" ? C.inkDark : C.muted,
                    borderBottom: tab === "customers" ? `2px solid ${C.gold}` : "2px solid transparent",
                  }}
                >
                  Saved Customers ({customers.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab("gst");
                    setViewingCustomer(null);
                  }}
                  className="px-4 py-2 text-sm flex items-center gap-1.5"
                  style={{
                    fontWeight: tab === "gst" ? 700 : 500,
                    color: tab === "gst" ? C.inkDark : C.muted,
                    borderBottom: tab === "gst" ? `2px solid ${C.gold}` : "2px solid transparent",
                  }}
                >
                  <Percent size={13} />
                  <span>GST Catalog{gstSummary.totalCount > 0 ? ` (${gstSummary.totalCount})` : ""}</span>
                </button>
              </div>

              {error && (
                <div
                  className="mb-4 px-4 py-3 rounded flex items-start gap-2 text-sm"
                  style={{ backgroundColor: C.dangerSoft, border: `1px solid ${C.danger}`, color: C.danger }}
                >
                  <AlertTriangle size={16} style={{ marginTop: 2, flexShrink: 0 }} />
                  <span>{error}</span>
                </div>
              )}

              {importResult && (
                <div
                  className="mb-4 px-4 py-3 rounded flex items-center gap-2 text-sm"
                  style={{ backgroundColor: C.goodSoft, border: `1px solid ${C.good}`, color: C.good }}
                >
                  <Check size={16} />
                  <span>
                    Imported <strong>{importResult.rows}</strong> product entries across{" "}
                    <strong>{importResult.customers}</strong> customer
                    {importResult.customers === 1 ? "" : "s"}.
                  </span>
                </div>
              )}

              {tab === "import" && (
                <div>
                  <p className="text-xs mb-3" style={{ color: C.muted }}>
                    Supports flat customer/product tables and grouped ERP/Tally Partywise/Itemwise reports.
                    Dates are saved safely (older invoices never overwrite newer rates, and regular invoices
                    always take priority over Credit Notes like <code>CN/...</code>).
                  </p>

                  <div className="flex flex-wrap items-center gap-2 mb-4">
                    <span className="text-xs" style={{ color: C.muted, fontWeight: 600 }}>
                      Report layout:
                    </span>
                    {[
                      { id: "auto", label: "Auto-detect" },
                      { id: "flat", label: "Flat table" },
                      { id: "grouped", label: "Grouped ERP/Tally" },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleModeSwitch(opt.id)}
                        className="px-2.5 py-1 rounded text-xs"
                        style={{
                          border: `1px solid ${parseMode === opt.id ? C.gold : C.border}`,
                          backgroundColor: parseMode === opt.id ? C.goldSoft : "#fff",
                          color: C.inkDark,
                          fontWeight: parseMode === opt.id ? 600 : 400,
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div
                    className="rounded-lg p-7 text-center transition-colors"
                    style={{
                      backgroundColor: dragOver ? C.goldSoft : C.paper,
                      border: `2px dashed ${dragOver ? C.gold : C.border}`,
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOver(false);
                      const f = e.dataTransfer.files && e.dataTransfer.files[0];
                      if (f) handleFile(f);
                    }}
                  >
                    <Upload size={24} style={{ color: C.gold, margin: "0 auto 8px" }} />
                    <div className="text-sm mb-1" style={{ fontWeight: 600, color: C.inkDark }}>
                      Upload Sales / Purchase History (.xlsx, .xls, .csv)
                    </div>
                    <p className="text-xs mb-4" style={{ color: C.muted }}>
                      {fileName ? `Selected: ${fileName}` : "Drag and drop a report here, or click to choose."}
                    </p>
                    <button
                      type="button"
                      onClick={() => inputRef.current && inputRef.current.click()}
                      disabled={importing}
                      className="px-4 py-2 rounded text-xs"
                      style={{ backgroundColor: C.ink, color: "#fff", fontWeight: 600 }}
                    >
                      Choose report file
                    </button>
                    <input
                      ref={inputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files && e.target.files[0];
                        e.target.value = "";
                        if (f) handleFile(f);
                      }}
                    />
                  </div>

                  {parsed && (
                    <div className="mt-5 p-4 rounded" style={{ backgroundColor: C.paper, border: `1px solid ${C.border}` }}>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2 text-sm" style={{ fontWeight: 700, color: C.inkDark }}>
                          <FileSpreadsheet size={16} style={{ color: C.gold }} />
                          <span>Ready to import ({parsed.detectedMode === "grouped" ? "Grouped ERP/Tally" : "Flat table"})</span>
                        </div>
                        <button
                          type="button"
                          onClick={runImport}
                          disabled={importing || parsed.rows.length === 0}
                          className="px-4 py-2 rounded text-xs"
                          style={{
                            backgroundColor: C.gold,
                            color: "#fff",
                            fontWeight: 600,
                            opacity: importing || parsed.rows.length === 0 ? 0.6 : 1,
                          }}
                        >
                          {importing ? importProgress || "Importing…" : `Import ${parsed.rows.length} rows`}
                        </button>
                      </div>

                      {(parsed.hasRIColumn || parsed.skippedCashSalesRows > 0 || !skipCashSales) && (
                        <div className="flex flex-wrap items-center gap-4 mb-3 text-xs" style={{ color: C.inkDark }}>
                          {parsed.hasRIColumn && (
                            <label className="flex items-center gap-1.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={salesOnly}
                                onChange={(e) => handleSalesOnlyToggle(e.target.checked)}
                              />
                              <span>
                                Sales invoices only (<code>I</code>) — skip supplier purchases &amp; CN returns (<code>R</code>)
                              </span>
                            </label>
                          )}
                          {(parsed.skippedCashSalesRows > 0 || !skipCashSales) && (
                            <label className="flex items-center gap-1.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={skipCashSales}
                                onChange={(e) => handleSkipCashToggle(e.target.checked)}
                              />
                              <span>Skip &quot;Cash Sales&quot; walk-in entries</span>
                            </label>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs mb-3">
                        <div className="p-2 rounded bg-white" style={{ border: `1px solid ${C.border}` }}>
                          <div style={{ color: C.muted }}>Customers</div>
                          <div className="text-base" style={{ fontWeight: 700, color: C.inkDark }}>
                            {parsed.uniqueCustomerCount}
                          </div>
                        </div>
                        <div className="p-2 rounded bg-white" style={{ border: `1px solid ${C.border}` }}>
                          <div style={{ color: C.muted }}>Unique Products</div>
                          <div className="text-base" style={{ fontWeight: 700, color: C.inkDark }}>
                            {parsed.rows.length}
                          </div>
                        </div>
                        <div className="p-2 rounded bg-white" style={{ border: `1px solid ${C.border}` }}>
                          <div style={{ color: C.muted }}>Totals Skipped</div>
                          <div className="text-base" style={{ fontWeight: 700, color: C.inkDark }}>
                            {parsed.skippedTotals}
                          </div>
                        </div>
                        <div className="p-2 rounded bg-white" style={{ border: `1px solid ${C.border}` }}>
                          <div style={{ color: C.muted }}>
                            {parsed.hasRIColumn && salesOnly ? "Receipts / CN Skipped" : "Credit Notes"}
                          </div>
                          <div className="text-base" style={{ fontWeight: 700, color: C.inkDark }}>
                            {parsed.hasRIColumn && salesOnly
                              ? parsed.skippedReceiptRows
                              : parsed.creditNoteCount}
                          </div>
                        </div>
                      </div>

                      {(parsed.skippedCashSalesRows > 0 ||
                        (parsed.hasRIColumn && salesOnly && parsed.skippedCreditNoteRows > 0)) && (
                        <div className="text-xs mb-3" style={{ color: C.muted }}>
                          {[
                            parsed.hasRIColumn && salesOnly && parsed.skippedCreditNoteRows > 0
                              ? `${parsed.skippedCreditNoteRows} Credit Note (CN) rows excluded inside ${parsed.skippedReceiptRows} Receipt rows`
                              : null,
                            parsed.skippedCashSalesRows > 0
                              ? `${parsed.skippedCashSalesRows} "Cash Sales" rows skipped`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      )}

                      <div className="overflow-x-auto rounded bg-white" style={{ border: `1px solid ${C.border}` }}>
                        <table className="w-full text-xs" style={{ borderCollapse: "collapse" }}>
                          <thead>
                            <tr style={{ backgroundColor: C.paperDark }}>
                              <th className="px-2 py-1.5 text-left">Customer</th>
                              <th className="px-2 py-1.5 text-left">Product</th>
                              <th className="px-2 py-1.5 text-right">Rate</th>
                              <th className="px-2 py-1.5 text-left">Bill Date</th>
                            </tr>
                          </thead>
                          <tbody>
                            {parsed.rows.slice(0, 8).map((r, i) => (
                              <tr key={i} style={{ borderTop: `1px solid ${C.paperDark}` }}>
                                <td className="px-2 py-1.5">{r.customerName}</td>
                                <td className="px-2 py-1.5">{r.productName}</td>
                                <td className="px-2 py-1.5 text-right">{formatCurrency(r.rate)}</td>
                                <td className="px-2 py-1.5">{r.billDate || "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {parsed.rows.length > 8 && (
                        <div className="text-xs mt-1.5" style={{ color: C.muted }}>
                          Showing first 8 of {parsed.rows.length} deduplicated rows. Uploaded in batches of{" "}
                          {IMPORT_BATCH_SIZE}.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {tab === "customers" && !viewingCustomer && (
                <div>
                  <div className="relative mb-3">
                    <Search
                      size={14}
                      style={{ color: C.muted, position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }}
                    />
                    <input
                      type="text"
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="Filter saved customers…"
                      aria-label="Filter saved customers"
                      className="w-full pl-8 pr-3 py-2 rounded text-sm"
                      style={{ border: `1px solid ${C.border}`, backgroundColor: "#fff" }}
                    />
                  </div>

                  {filteredCustomers.length === 0 ? (
                    <div className="text-center py-8 text-sm" style={{ color: C.muted }}>
                      {customers.length === 0
                        ? "No customers saved yet. Switch to Import Report to upload purchase history."
                        : "No customers match your filter."}
                    </div>
                  ) : (
                    <div className="rounded overflow-hidden" style={{ border: `1px solid ${C.border}` }}>
                      {filteredCustomers.map((cust, i) => (
                        <div
                          key={cust.id}
                          className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
                          style={{
                            backgroundColor: i % 2 ? "#fff" : C.paper,
                            borderTop: i > 0 ? `1px solid ${C.border}` : "none",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => openCustomerProducts(cust)}
                            className="text-left flex-1 min-w-0 flex items-center gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-sm truncate" style={{ fontWeight: 600, color: C.inkDark }}>
                                {cust.name}
                              </div>
                              <div className="text-xs" style={{ color: C.muted }}>
                                {cust.productCount} product{cust.productCount === 1 ? "" : "s"}
                                {cust.lastBillDate ? ` · Last bill ${cust.lastBillDate}` : ""}
                                {cust.mobile ? ` · ${cust.mobile}` : ""}
                              </div>
                            </div>
                            <ChevronRight size={14} style={{ color: C.muted, flexShrink: 0 }} />
                          </button>

                          {confirmDeleteId === cust.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingId === cust.id}
                                onClick={() => handleDeleteCustomer(cust)}
                                className="px-2 py-1 rounded text-xs"
                                style={{ backgroundColor: C.danger, color: "#fff", fontWeight: 600 }}
                              >
                                {deletingId === cust.id ? "Deleting…" : "Confirm"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded text-xs"
                                style={{ border: `1px solid ${C.border}`, color: C.muted, backgroundColor: "#fff" }}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(cust.id)}
                              aria-label={`Delete ${cust.name}`}
                              className="p-1.5 rounded"
                              style={{ color: C.muted }}
                              title="Delete customer"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === "customers" && viewingCustomer && (
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setViewingCustomer(null);
                      setCustomerProducts([]);
                    }}
                    className="text-xs flex items-center gap-1 mb-3"
                    style={{ color: C.ink, fontWeight: 600 }}
                  >
                    <ChevronLeft size={14} /> Back to customers
                  </button>
                  <div className="mb-3">
                    <div className="text-base" style={{ fontWeight: 700, color: C.inkDark }}>
                      {viewingCustomer.name}
                    </div>
                    <div className="text-xs" style={{ color: C.muted }}>
                      {[viewingCustomer.address, viewingCustomer.mobile, viewingCustomer.email]
                        .filter(Boolean)
                        .join(" · ") || `${customerProducts.length} saved products`}
                    </div>
                  </div>
                  {loadingProducts ? (
                    <div className="text-sm py-6 text-center" style={{ color: C.muted }}>
                      Loading products…
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded" style={{ border: `1px solid ${C.border}` }}>
                      <table className="w-full text-xs" style={{ borderCollapse: "collapse" }}>
                        <thead>
                          <tr style={{ backgroundColor: C.paperDark }}>
                            <th className="px-3 py-2 text-left">Product name</th>
                            <th className="px-3 py-2 text-left">UOM</th>
                            <th className="px-3 py-2 text-right">Last rate</th>
                            <th className="px-3 py-2 text-left">Last bill date</th>
                          </tr>
                        </thead>
                        <tbody>
                          {customerProducts.map((p, i) => (
                            <tr
                              key={p.id}
                              style={{
                                backgroundColor: i % 2 ? "#fff" : C.paper,
                                borderTop: `1px solid ${C.border}`,
                              }}
                            >
                              <td className="px-3 py-1.5">{p.productName}</td>
                              <td className="px-3 py-1.5">{p.lastUom || "—"}</td>
                              <td className="px-3 py-1.5 text-right">{formatCurrency(p.lastRate)}</td>
                              <td className="px-3 py-1.5">{p.lastBillDate || "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {tab === "gst" && (
                <div>
                  <p className="text-xs mb-3" style={{ color: C.muted }}>
                    Upload a Stock Item GST% Excel/CSV report (<code>GST %</code> and{" "}
                    <code>Product</code> columns). On Step 3, GST% is auto-applied only to items
                    without a GST% column in the uploaded quote — exact matches first, then AI
                    fallback via <code>GEMINI_API_KEY_2</code>.
                  </p>

                  {gstError && (
                    <div
                      className="mb-4 px-4 py-3 rounded flex items-start gap-2 text-sm"
                      style={{ backgroundColor: C.dangerSoft, border: `1px solid ${C.danger}`, color: C.danger }}
                    >
                      <AlertTriangle size={16} style={{ marginTop: 2, flexShrink: 0 }} />
                      <span>{gstError}</span>
                    </div>
                  )}

                  {gstImportResult !== null && (
                    <div
                      className="mb-4 px-4 py-3 rounded flex items-center gap-2 text-sm"
                      style={{ backgroundColor: C.goodSoft, border: `1px solid ${C.good}`, color: C.good }}
                    >
                      <Check size={16} />
                      <span>
                        Imported <strong>{gstImportResult}</strong> product GST% entries.
                      </span>
                    </div>
                  )}

                  <div
                    className="rounded-lg p-6 text-center transition-colors"
                    style={{
                      backgroundColor: gstDragOver ? C.goldSoft : C.paper,
                      border: `2px dashed ${gstDragOver ? C.gold : C.border}`,
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setGstDragOver(true);
                    }}
                    onDragLeave={() => setGstDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setGstDragOver(false);
                      const f = e.dataTransfer.files && e.dataTransfer.files[0];
                      if (f) handleGstFile(f);
                    }}
                  >
                    <Upload size={22} style={{ color: C.gold, margin: "0 auto 8px" }} />
                    <div className="text-sm mb-1" style={{ fontWeight: 600, color: C.inkDark }}>
                      Upload Stock Item GST% Report (.xlsx, .xls, .csv)
                    </div>
                    <p className="text-xs mb-3" style={{ color: C.muted }}>
                      {gstFileName ? `Selected: ${gstFileName}` : "Blank GST% cells are treated as 0% (exempt)."}
                    </p>
                    <button
                      type="button"
                      onClick={() => gstInputRef.current && gstInputRef.current.click()}
                      disabled={gstImporting}
                      className="px-4 py-2 rounded text-xs"
                      style={{ backgroundColor: C.ink, color: "#fff", fontWeight: 600 }}
                    >
                      Choose GST report file
                    </button>
                    <input
                      ref={gstInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files && e.target.files[0];
                        e.target.value = "";
                        if (f) handleGstFile(f);
                      }}
                    />
                  </div>

                  {gstParsed && (
                    <div className="mt-4 p-4 rounded" style={{ backgroundColor: C.paper, border: `1px solid ${C.border}` }}>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2 text-sm" style={{ fontWeight: 700, color: C.inkDark }}>
                          <FileSpreadsheet size={16} style={{ color: C.gold }} />
                          <span>Ready to import GST% catalog</span>
                        </div>
                        <button
                          type="button"
                          onClick={runGstImport}
                          disabled={gstImporting || gstParsed.rows.length === 0}
                          className="px-4 py-2 rounded text-xs"
                          style={{
                            backgroundColor: C.gold,
                            color: "#fff",
                            fontWeight: 600,
                            opacity: gstImporting || gstParsed.rows.length === 0 ? 0.6 : 1,
                          }}
                        >
                          {gstImporting ? gstProgress || "Uploading…" : `Import ${gstParsed.rows.length} items`}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 mb-3 text-xs" style={{ color: C.inkDark }}>
                        <label className="flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={gstSkipNotInUse}
                            onChange={(e) => {
                              setGstSkipNotInUse(e.target.checked);
                              if (gstParsed?.buffer) reparseGst(gstParsed.buffer, e.target.checked, gstSkipObPrefix);
                            }}
                          />
                          <span>Skip &quot;NOT IN USE&quot; / &quot;DNU&quot; rows</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={gstSkipObPrefix}
                            onChange={(e) => {
                              setGstSkipObPrefix(e.target.checked);
                              if (gstParsed?.buffer) reparseGst(gstParsed.buffer, gstSkipNotInUse, e.target.checked);
                            }}
                          />
                          <span>Skip &quot;OB &hellip;&quot; prefixed rows</span>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs mb-3">
                        <div className="p-2 rounded bg-white" style={{ border: `1px solid ${C.border}` }}>
                          <div style={{ color: C.muted }}>Valid Items</div>
                          <div className="text-base" style={{ fontWeight: 700, color: C.inkDark }}>
                            {gstParsed.rows.length}
                          </div>
                        </div>
                        <div className="p-2 rounded bg-white" style={{ border: `1px solid ${C.border}` }}>
                          <div style={{ color: C.muted }}>0% Exempt</div>
                          <div className="text-base" style={{ fontWeight: 700, color: C.inkDark }}>
                            {gstParsed.breakdown.find((b) => b.gstRate === 0)?.count || 0}
                          </div>
                        </div>
                        <div className="p-2 rounded bg-white" style={{ border: `1px solid ${C.border}` }}>
                          <div style={{ color: C.muted }}>5% / 18%</div>
                          <div className="text-base" style={{ fontWeight: 700, color: C.inkDark }}>
                            {(gstParsed.breakdown.find((b) => b.gstRate === 5)?.count || 0)} / {(gstParsed.breakdown.find((b) => b.gstRate === 18)?.count || 0)}
                          </div>
                        </div>
                        <div className="p-2 rounded bg-white" style={{ border: `1px solid ${C.border}` }}>
                          <div style={{ color: C.muted }}>Skipped</div>
                          <div className="text-base" style={{ fontWeight: 700, color: C.inkDark }}>
                            {gstParsed.skippedNotInUse + gstParsed.skippedObPrefix + gstParsed.skippedJunkOrTotals + gstParsed.skippedInvalidGst}
                          </div>
                        </div>
                      </div>

                      <div className="text-xs mb-3" style={{ color: C.muted }}>
                        {[
                          gstParsed.skippedNotInUse > 0 ? `${gstParsed.skippedNotInUse} NOT IN USE skipped` : null,
                          gstParsed.skippedObPrefix > 0 ? `${gstParsed.skippedObPrefix} OB-prefixed skipped` : null,
                          gstParsed.skippedJunkOrTotals > 0 ? `${gstParsed.skippedJunkOrTotals} header/total skipped` : null,
                          gstParsed.conflictCount > 0 ? `${gstParsed.conflictCount} duplicate conflict(s) resolved to higher GST%` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>

                      <div className="overflow-x-auto rounded bg-white" style={{ border: `1px solid ${C.border}` }}>
                        <table className="w-full text-xs" style={{ borderCollapse: "collapse" }}>
                          <thead>
                            <tr style={{ backgroundColor: C.paperDark }}>
                              <th className="px-2 py-1.5 text-left">Product</th>
                              <th className="px-2 py-1.5 text-right" style={{ width: 80 }}>GST %</th>
                            </tr>
                          </thead>
                          <tbody>
                            {gstParsed.rows.slice(0, 8).map((r, i) => (
                              <tr key={i} style={{ borderTop: `1px solid ${C.paperDark}` }}>
                                <td className="px-2 py-1.5">{r.productName}</td>
                                <td className="px-2 py-1.5 text-right">{r.gstRate}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Currently saved catalog summary + search */}
                  <div className="mt-5 pt-4" style={{ borderTop: `1px solid ${C.border}` }}>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="text-sm" style={{ fontWeight: 700, color: C.inkDark }}>
                        Saved GST Catalog ({gstSummary.totalCount})
                      </div>
                      {gstSummary.totalCount > 0 && (
                        confirmClearGst ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={clearingGst}
                              onClick={handleClearGstAll}
                              className="px-2.5 py-1 rounded text-xs"
                              style={{ backgroundColor: C.danger, color: "#fff", fontWeight: 600 }}
                            >
                              {clearingGst ? "Clearing…" : "Confirm clear all"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmClearGst(false)}
                              className="px-2.5 py-1 rounded text-xs"
                              style={{ border: `1px solid ${C.border}`, color: C.muted, backgroundColor: "#fff" }}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmClearGst(true)}
                            className="text-xs underline"
                            style={{ color: C.muted }}
                          >
                            Clear all
                          </button>
                        )
                      )}
                    </div>

                    {gstSummary.breakdown.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-3">
                        {gstSummary.breakdown.map((b) => (
                          <span
                            key={b.gstRate}
                            className="px-2 py-0.5 rounded text-xs"
                            style={{ backgroundColor: C.goldSoft, color: C.inkDark, fontWeight: 600 }}
                          >
                            {b.gstRate}%: {b.count}
                          </span>
                        ))}
                      </div>
                    )}

                    {gstSummary.totalCount > 0 && (
                      <>
                        <div className="relative mb-2">
                          <Search
                            size={14}
                            style={{ color: C.muted, position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)" }}
                          />
                          <input
                            type="text"
                            value={gstSearch}
                            onChange={(e) => setGstSearch(e.target.value)}
                            placeholder="Search saved GST items…"
                            aria-label="Search saved GST items"
                            className="w-full pl-8 pr-3 py-1.5 rounded text-sm"
                            style={{ border: `1px solid ${C.border}`, backgroundColor: "#fff" }}
                          />
                        </div>
                        {gstLoadingList ? (
                          <div className="text-xs py-4 text-center" style={{ color: C.muted }}>
                            Loading GST items…
                          </div>
                        ) : gstSummary.items.length === 0 ? (
                          <div className="text-xs py-4 text-center" style={{ color: C.muted }}>
                            No matching items found.
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded" style={{ border: `1px solid ${C.border}` }}>
                            <table className="w-full text-xs" style={{ borderCollapse: "collapse" }}>
                              <thead>
                                <tr style={{ backgroundColor: C.paperDark }}>
                                  <th className="px-3 py-1.5 text-left">Product name</th>
                                  <th className="px-3 py-1.5 text-right" style={{ width: 70 }}>GST %</th>
                                  <th className="px-2 py-1.5" style={{ width: 36 }}></th>
                                </tr>
                              </thead>
                              <tbody>
                                {gstSummary.items.map((item, i) => (
                                  <tr
                                    key={item.id}
                                    style={{
                                      backgroundColor: i % 2 ? "#fff" : C.paper,
                                      borderTop: `1px solid ${C.border}`,
                                    }}
                                  >
                                    <td className="px-3 py-1.5">{item.productName}</td>
                                    <td className="px-3 py-1.5 text-right" style={{ fontWeight: 600 }}>
                                      {item.gstRate}%
                                    </td>
                                    <td className="px-2 py-1.5 text-center">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteGstItem(item.id)}
                                        aria-label={`Delete ${item.productName}`}
                                        style={{ color: C.muted }}
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        <div className="text-xs mt-1.5" style={{ color: C.muted }}>
                          Showing up to 100 matching items.
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
