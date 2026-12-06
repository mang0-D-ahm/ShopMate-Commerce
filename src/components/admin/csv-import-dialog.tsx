"use client";

import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  XCircle,
} from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { type BulkImportProductRow, useCatalog } from "@/context/catalog-context";
import { formatMoney } from "@/lib/format";
import type { ProductStatus } from "@/types/commerce";

interface CsvImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface ParsedCsvPreviewRow {
  lineNumber: number;
  name: string;
  sku: string;
  categorySlug: string;
  brandSlug: string;
  priceUsdRaw: string;
  priceUsd: number;
  statusRaw: string;
  status: ProductStatus;
  shortDesc: string;
  errors: string[];
  isValid: boolean;
}

const SAMPLE_CSV_CONTENT = [
  "name,sku,categorySlug,brandSlug,priceUsd,status,shortDesc",
  '"Studio Acoustic Desk Mat","MNL-MAT-CHR","keyboards-peripherals","monolith",48.00,"active","Wool-felt desktop mat with stitched perimeter."',
  '"Pour-Over Carafe 600ml","HRT-CRF-CLR","coffee-tea-gear","hearthstone",36.50,"draft","Double-walled borosilicate glass coffee server."',
].join("\n");

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function CsvImportDialog({ open, onOpenChange }: CsvImportDialogProps) {
  const { products, categories, brands, bulkImportProducts } = useCatalog();
  const [csvText, setCsvText] = React.useState("");
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const previewRows = React.useMemo<ParsedCsvPreviewRow[]>(() => {
    const rawLines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (rawLines.length < 2) return [];

    const headers = parseCsvLine(rawLines[0]).map((h) => h.toLowerCase());
    const idxName = headers.indexOf("name");
    const idxSku = headers.indexOf("sku");
    const idxCategory = headers.indexOf("categoryslug");
    const idxBrand = headers.indexOf("brandslug");
    const idxPrice = headers.indexOf("priceusd");
    const idxStatus = headers.indexOf("status");
    const idxShortDesc = headers.indexOf("shortdesc");

    const categorySlugs = new Set(categories.map((c) => c.slug.toLowerCase()));
    const brandSlugs = new Set(brands.map((b) => b.slug.toLowerCase()));
    const existingSkus = new Set(
      products.flatMap((p) => p.variants.map((v) => v.sku.toUpperCase()))
    );
    const seenBatchSkus = new Set<string>();

    return rawLines.slice(1).map((line, rowIdx) => {
      const cols = parseCsvLine(line);
      const getCol = (idx: number) => (idx >= 0 ? (cols[idx] ?? "").trim() : "");

      const name = getCol(idxName);
      const sku = getCol(idxSku).toUpperCase();
      const categorySlug = getCol(idxCategory).toLowerCase();
      const brandSlug = getCol(idxBrand).toLowerCase();
      const priceUsdRaw = getCol(idxPrice);
      const statusRaw = getCol(idxStatus).toLowerCase() || "draft";
      const shortDesc = getCol(idxShortDesc);

      const errors: string[] = [];
      if (!name) errors.push("Missing name");
      if (!sku) {
        errors.push("Missing sku");
      } else if (existingSkus.has(sku) || seenBatchSkus.has(sku)) {
        errors.push(`Duplicate SKU (${sku})`);
      } else {
        seenBatchSkus.add(sku);
      }

      if (!categorySlug || !categorySlugs.has(categorySlug)) {
        errors.push(`Unknown categorySlug (${categorySlug || "empty"})`);
      }
      if (!brandSlug || !brandSlugs.has(brandSlug)) {
        errors.push(`Unknown brandSlug (${brandSlug || "empty"})`);
      }

      const priceNum = Number(priceUsdRaw);
      if (!priceUsdRaw || Number.isNaN(priceNum) || priceNum <= 0) {
        errors.push("Invalid priceUsd");
      }

      const validStatuses: ProductStatus[] = ["draft", "active", "archived"];
      const status = validStatuses.includes(statusRaw as ProductStatus)
        ? (statusRaw as ProductStatus)
        : "draft";
      if (!validStatuses.includes(statusRaw as ProductStatus)) {
        errors.push(`Invalid status (${statusRaw})`);
      }

      return {
        lineNumber: rowIdx + 2,
        name,
        sku,
        categorySlug,
        brandSlug,
        priceUsdRaw,
        priceUsd: Number.isNaN(priceNum) ? 0 : priceNum,
        statusRaw,
        status,
        shortDesc,
        errors,
        isValid: errors.length === 0,
      };
    });
  }, [csvText, categories, brands, products]);

  const validRows = previewRows.filter((r) => r.isValid);

  const handleDownloadTemplate = () => {
    const blob = new Blob([SAMPLE_CSV_CONTENT], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "shopmate-products-template.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success("Downloaded sample CSV template");
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmImport = () => {
    if (validRows.length === 0) return;
    const payload: BulkImportProductRow[] = validRows.map((row) => ({
      name: row.name,
      sku: row.sku,
      categorySlug: row.categorySlug,
      brandSlug: row.brandSlug,
      priceUsd: row.priceUsd,
      status: row.status,
      shortDesc: row.shortDesc || undefined,
    }));

    const result = bulkImportProducts(payload);
    toast.success(
      `Imported ${result.createdCount} ${result.createdCount === 1 ? "product" : "products"}`,
      {
        description:
          result.skippedCount > 0
            ? `${result.skippedCount} rows were skipped.`
            : "Catalog synced cleanly to local store.",
      }
    );
    setCsvText("");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto p-6 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-zinc-900">
            Bulk Import Products (CSV)
          </DialogTitle>
          <DialogDescription className="text-xs text-zinc-500">
            Required columns:{" "}
            <span className="font-mono text-zinc-700">
              name, sku, categorySlug, brandSlug, priceUsd, status
            </span>
            . Optional:{" "}
            <span className="font-mono text-zinc-700">shortDesc</span>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5">
            <div className="flex items-center gap-2.5 text-xs text-zinc-700">
              <FileSpreadsheet className="size-4 text-indigo-600" />
              <span>Need valid column headers and category/brand slugs?</span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadTemplate}
                className="border-zinc-200 bg-white text-xs"
              >
                <Download className="size-3.5" />
                <span>Download Sample CSV Template</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="border-zinc-200 bg-white text-xs"
              >
                <Upload className="size-3.5" />
                <span>Upload .csv File</span>
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="csv-paste-input"
              className="text-xs font-medium text-zinc-700"
            >
              Paste CSV Content or Upload Above
            </label>
            <textarea
              id="csv-paste-input"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={SAMPLE_CSV_CONTENT}
              className="w-full rounded-md border border-zinc-200 bg-white px-3 py-2 font-mono text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 focus:outline-none"
            />
          </div>

          {previewRows.length > 0 ? (
            <div className="overflow-hidden rounded-lg border border-zinc-200">
              <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 px-3.5 py-2 text-xs">
                <span className="font-semibold text-zinc-800">
                  Preview ({previewRows.length} rows parsed)
                </span>
                <span className="font-mono text-zinc-600">
                  {validRows.length} valid ·{" "}
                  {previewRows.length - validRows.length} errors
                </span>
              </div>
              <div className="max-h-56 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-zinc-50/50 text-xs">
                      <TableHead>Line</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>SKU</TableHead>
                      <TableHead>Category / Brand</TableHead>
                      <TableHead>Price</TableHead>
                      <TableHead>Validation</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewRows.map((row) => (
                      <TableRow key={row.lineNumber} className="text-xs">
                        <TableCell className="font-mono text-zinc-500">
                          {row.lineNumber}
                        </TableCell>
                        <TableCell className="font-medium text-zinc-900">
                          {row.name || "—"}
                        </TableCell>
                        <TableCell className="font-mono text-zinc-700">
                          {row.sku || "—"}
                        </TableCell>
                        <TableCell className="font-mono text-zinc-600">
                          {row.categorySlug || "?"} / {row.brandSlug || "?"}
                        </TableCell>
                        <TableCell className="font-mono text-zinc-800">
                          {row.priceUsd > 0
                            ? formatMoney(Math.round(row.priceUsd * 100))
                            : row.priceUsdRaw || "—"}
                        </TableCell>
                        <TableCell>
                          {row.isValid ? (
                            <Badge className="border border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700 hover:bg-emerald-50">
                              <CheckCircle2 className="size-3" />
                              <span>Valid ({row.status})</span>
                            </Badge>
                          ) : (
                            <Badge className="border border-rose-200 bg-rose-50 text-[10px] text-rose-700 hover:bg-rose-50">
                              <XCircle className="size-3" />
                              <span>{row.errors.join("; ")}</span>
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter className="mt-2 bg-zinc-50 px-6 py-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="border-zinc-200"
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={validRows.length === 0}
            onClick={handleConfirmImport}
            className="bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            Confirm Import ({validRows.length} valid{" "}
            {validRows.length === 1 ? "row" : "rows"})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
