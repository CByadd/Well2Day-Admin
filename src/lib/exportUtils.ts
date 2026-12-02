import * as XLSX from "xlsx";

export type ExportFormat = "excel" | "csv" | "json";

export interface ExportOptions {
  rows: Record<string, unknown>[];
  filenamePrefix: string;
  sheetName?: string;
  format: ExportFormat;
  colWidths?: number[];
}

/**
 * Exports tabular records to Excel (.xlsx), CSV (.csv), or JSON (.json).
 */
export function exportRecords({
  rows,
  filenamePrefix,
  sheetName = "Export",
  format,
  colWidths,
}: ExportOptions): { filename: string; count: number } {
  if (!rows.length) {
    throw new Error("No records to export");
  }

  const date = new Date().toISOString().split("T")[0];

  if (format === "excel") {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    const headers = Object.keys(rows[0]);
    ws["!cols"] = headers.map((header, idx) => {
      if (colWidths?.[idx]) return { wch: colWidths[idx] };
      const maxLen = Math.max(
        header.length,
        ...rows.slice(0, 100).map((r) => String(r[header] ?? "").length)
      );
      return { wch: Math.min(40, Math.max(10, maxLen + 2)) };
    });
    XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
    const filename = `${filenamePrefix}_${date}.xlsx`;
    XLSX.writeFile(wb, filename);
    return { filename, count: rows.length };
  }

  if (format === "json") {
    const jsonContent = JSON.stringify(rows, null, 2);
    const filename = `${filenamePrefix}_${date}.json`;
    triggerBlobDownload(jsonContent, "application/json;charset=utf-8;", filename);
    return { filename, count: rows.length };
  }

  // CSV with UTF-8 BOM so Excel renders Unicode (e.g. ₹) properly
  const headers = Object.keys(rows[0]);
  const csvRows = rows.map((row) =>
    headers
      .map((h) => `"${String(row[h] ?? "").replace(/"/g, '""')}"`)
      .join(",")
  );
  const csvContent = "\uFEFF" + [headers.join(","), ...csvRows].join("\n");
  const filename = `${filenamePrefix}_${date}.csv`;
  triggerBlobDownload(csvContent, "text/csv;charset=utf-8;", filename);
  return { filename, count: rows.length };
}

function triggerBlobDownload(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
