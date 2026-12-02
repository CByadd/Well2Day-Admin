import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import axiosInstance from "@/lib/axios";
import { exportRecords, ExportFormat } from "@/lib/exportUtils";
import { cn } from "@/lib/utils";
import {
  Check,
  Copy,
  Download,
  FileArchive,
  Loader2,
  RefreshCw,
  Search,
  Upload,
  X,
} from "lucide-react";

const DEFAULT_PACKAGE = "com.example.playerapp.f3.f1";

interface Release {
  packageName: string;
  versionCode: number;
  versionName: string;
  url?: string;
  sha256: string;
  size: number;
  screenIds: string[];
  publishedAt: string;
  publishedBy?: string;
}

interface Report {
  packageName?: string | null;
  status: string;
  versionCode: number | null;
  error: string | null;
  at: string;
}

interface ScreenRow {
  screenId: string;
  deviceName: string | null;
  location: string | null;
  appVersionCode: string | null;
  lastSeen: string;
}

type FleetFilter = "all" | "up_to_date" | "outdated" | "failed";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, i)).toFixed(i >= 2 ? 1 : 0)} ${units[i]}`;
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  if (Number.isNaN(diffMs)) return "—";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString();
}

function isRecentlySeen(iso: string): boolean {
  const ms = Date.now() - new Date(iso).getTime();
  return !Number.isNaN(ms) && ms < 5 * 60 * 1000;
}

const AppUpdates = () => {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [releases, setReleases] = useState<Record<string, Release>>({});
  const [reports, setReports] = useState<Record<string, Report>>({});
  const [screens, setScreens] = useState<ScreenRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Publish state
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [packageName, setPackageName] = useState(DEFAULT_PACKAGE);
  const [versionCode, setVersionCode] = useState("");
  const [versionName, setVersionName] = useState("");
  const [rolloutMode, setRolloutMode] = useState<"all" | "staged">("all");
  const [selectedScreenIds, setSelectedScreenIds] = useState<string[]>([]);
  const [manualScreenIds, setManualScreenIds] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Fleet filters
  const [searchQuery, setSearchQuery] = useState("");
  const [fleetFilter, setFleetFilter] = useState<FleetFilter>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Export modal state
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("excel");
  const [exportScope, setExportScope] = useState<"filtered" | "all">("filtered");
  const [exportStates, setExportStates] = useState<Record<string, boolean>>({
    up_to_date: true,
    outdated: true,
    failed: true,
    unknown: true,
  });

  const load = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const { data } = await axiosInstance.get("/api/app-releases");
      setReleases(data.releases || {});
      setReports(data.reports || {});
      setScreens(data.screens || []);
    } catch (e: any) {
      toast({
        title: "Error loading updates",
        description: e.response?.data?.error || e.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const latest = releases[packageName.trim()];

  const enrichedScreens = useMemo(() => {
    return screens.map((s) => {
      const report = reports[s.screenId];
      const installedCode = s.appVersionCode != null ? Number(s.appVersionCode) : null;
      const hasFailed = Boolean(report && report.status !== "installed");
      const isUpToDate =
        latest != null &&
        installedCode != null &&
        !Number.isNaN(installedCode) &&
        installedCode >= latest.versionCode;
      const isOutdated =
        latest != null &&
        (installedCode == null || Number.isNaN(installedCode) || installedCode < latest.versionCode);

      let state: "failed" | "up_to_date" | "outdated" | "unknown" = "unknown";
      if (hasFailed) state = "failed";
      else if (isUpToDate) state = "up_to_date";
      else if (isOutdated) state = "outdated";

      return {
        ...s,
        report,
        installedCode,
        state,
        online: isRecentlySeen(s.lastSeen),
      };
    });
  }, [screens, reports, latest]);

  const fleetStats = useMemo(() => {
    const total = enrichedScreens.length;
    const upToDate = enrichedScreens.filter((s) => s.state === "up_to_date").length;
    const outdated = enrichedScreens.filter((s) => s.state === "outdated").length;
    const failed = enrichedScreens.filter((s) => s.state === "failed").length;
    const adoptionPct = total > 0 && latest ? Math.round((upToDate / total) * 100) : 0;
    return { total, upToDate, outdated, failed, adoptionPct };
  }, [enrichedScreens, latest]);

  const filteredScreens = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedScreens.filter((s) => {
      if (fleetFilter !== "all" && s.state !== fleetFilter) return false;
      if (!q) return true;
      return (
        (s.deviceName || "").toLowerCase().includes(q) ||
        (s.location || "").toLowerCase().includes(q) ||
        s.screenId.toLowerCase().includes(q)
      );
    });
  }, [enrichedScreens, fleetFilter, searchQuery]);

  const exportRowsSource = useMemo(() => {
    const base = exportScope === "filtered" ? filteredScreens : enrichedScreens;
    return base.filter((s) => exportStates[s.state] !== false);
  }, [exportScope, filteredScreens, enrichedScreens, exportStates]);

  const effectiveTargetIds = useMemo(() => {
    if (rolloutMode === "all") return [];
    const manual = manualScreenIds
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set([...selectedScreenIds, ...manual]));
  }, [rolloutMode, selectedScreenIds, manualScreenIds]);

  const handleSelectedApk = (picked: File | null) => {
    if (!picked) return;
    if (!picked.name.toLowerCase().endsWith(".apk")) {
      toast({
        title: "Invalid file",
        description: "Please select a valid .apk file.",
        variant: "destructive",
      });
      return;
    }
    setFile(picked);
    if (!versionName) {
      const vnMatch = picked.name.match(/v?(\d+\.\d+(?:\.\d+)?)/i);
      if (vnMatch) setVersionName(vnMatch[1]);
    }
    if (!versionCode && latest) {
      setVersionCode(String(latest.versionCode + 1));
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") setDragActive(true);
    else if (e.type === "dragleave") setDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    handleSelectedApk(e.dataTransfer.files?.[0] ?? null);
  };

  const toggleTargetScreen = (screenId: string) => {
    setRolloutMode("staged");
    setSelectedScreenIds((prev) =>
      prev.includes(screenId) ? prev.filter((id) => id !== screenId) : [...prev, screenId]
    );
  };

  const selectOutdatedScreens = () => {
    const ids = enrichedScreens
      .filter((s) => s.state === "outdated" || s.state === "failed")
      .map((s) => s.screenId);
    setRolloutMode("staged");
    setSelectedScreenIds(ids);
  };

  const copyScreenId = async (screenId: string) => {
    try {
      await navigator.clipboard.writeText(screenId);
      setCopiedId(screenId);
      setTimeout(() => setCopiedId((prev) => (prev === screenId ? null : prev)), 1500);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  const versionCodeInvalid =
    Boolean(latest && versionCode && Number(versionCode) < latest.versionCode);

  const publish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    if (rolloutMode === "staged" && effectiveTargetIds.length === 0) {
      toast({
        title: "No screens selected",
        description: "Select at least one screen or switch to All Screens.",
        variant: "destructive",
      });
      return;
    }

    const form = new FormData();
    form.append("packageName", packageName.trim());
    form.append("versionCode", versionCode.trim());
    form.append("versionName", versionName.trim());
    form.append("screenIds", rolloutMode === "all" ? "" : effectiveTargetIds.join(","));
    form.append("apk", file);

    setUploading(true);
    setUploadProgress(0);
    try {
      await axiosInstance.post("/api/app-releases", form, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 10 * 60 * 1000,
        onUploadProgress: (evt) => {
          if (evt.total) setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        },
      });
      toast({
        title: "Published",
        description: `v${versionName || versionCode} sent to ${
          rolloutMode === "all" ? "all screens" : `${effectiveTargetIds.length} screen(s)`
        }.`,
      });
      setFile(null);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = "";
      load();
    } catch (e: any) {
      toast({
        title: "Upload failed",
        description: e.response?.data?.error || e.message,
        variant: "destructive",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleExportFleet = () => {
    if (exportRowsSource.length === 0) {
      toast({
        title: "Nothing to export",
        description: "No screens match your export filters.",
        variant: "destructive",
      });
      return;
    }
    const rows = exportRowsSource.map((s, idx) => ({
      "#": idx + 1,
      "Screen Name": s.deviceName || "Unnamed Screen",
      "Screen ID": s.screenId,
      "Location": s.location || "-",
      "Status": s.state.replace("_", " "),
      "Installed versionCode": s.appVersionCode ?? "-",
      "Latest versionCode": latest?.versionCode ?? "-",
      "Last OTA Status": s.report?.status ?? "-",
      "Last OTA Error": s.report?.error ?? "-",
      "Last OTA At": s.report?.at ? new Date(s.report.at).toLocaleString() : "-",
      "Last Seen": new Date(s.lastSeen).toLocaleString(),
    }));

    const { filename, count } = exportRecords({
      rows,
      filenamePrefix: "app_updates_fleet",
      sheetName: "Fleet Updates",
      format: exportFormat,
    });
    toast({
      title: "Export successful",
      description: `Exported ${count} screen(s) to ${filename}`,
    });
    setExportModalOpen(false);
  };

  return (
    <div className="container mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">App Updates</h1>
          <p className="text-sm text-muted-foreground">
            Publish signed APK releases and monitor kiosk rollout status.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setExportModalOpen(true)}
            disabled={enrichedScreens.length === 0}
          >
            <Download className="mr-2 h-4 w-4" />
            Export
          </Button>
          <Button variant="outline" size="sm" onClick={() => load(true)} disabled={refreshing}>
            <RefreshCw className={cn("mr-2 h-4 w-4", refreshing && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Minimal Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="border-border/70">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Active Release</p>
            {latest ? (
              <>
                <p className="mt-1 text-xl font-semibold text-foreground">
                  v{latest.versionName}{" "}
                  <span className="font-mono text-xs font-normal text-muted-foreground">
                    ({latest.versionCode})
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatBytes(latest.size)} · {formatRelativeTime(latest.publishedAt)}
                </p>
              </>
            ) : (
              <p className="mt-1 text-lg font-medium text-muted-foreground">None</p>
            )}
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Up to Date</p>
              <span className="text-xs font-medium text-muted-foreground">{fleetStats.adoptionPct}%</span>
            </div>
            <p className="mt-1 text-xl font-semibold text-emerald-600 dark:text-emerald-400">
              {fleetStats.upToDate}
              <span className="text-sm font-normal text-muted-foreground"> / {fleetStats.total}</span>
            </p>
            <Progress value={fleetStats.adoptionPct} className="mt-2.5 h-1" />
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Pending</p>
            <p className="mt-1 text-xl font-semibold text-amber-600 dark:text-amber-400">
              {fleetStats.outdated}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Installs when idle</p>
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Failed</p>
            <p
              className={cn(
                "mt-1 text-xl font-semibold",
                fleetStats.failed > 0 ? "text-destructive" : "text-foreground"
              )}
            >
              {fleetStats.failed}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {fleetStats.failed > 0 ? "Needs attention" : "All healthy"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Publish Card */}
      <Card className="border-border/70">
        <CardHeader className="pb-4">
          <CardTitle className="text-base font-semibold">Publish Release</CardTitle>
          <CardDescription>
            Signed with the release keystore. Kiosks verify SHA-256 and install automatically when idle.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={publish} className="grid gap-6 lg:grid-cols-12">
            {/* Drag & Drop APK Zone */}
            <div className="space-y-2 lg:col-span-5">
              <Label className="text-xs font-medium text-muted-foreground">APK File</Label>
              <input
                ref={fileInputRef}
                id="apk"
                type="file"
                accept=".apk"
                className="hidden"
                onChange={(e) => handleSelectedApk(e.target.files?.[0] ?? null)}
              />

              {!file ? (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  onDragEnter={handleDrag}
                  onDragOver={handleDrag}
                  onDragLeave={handleDrag}
                  onDrop={handleDrop}
                  className={cn(
                    "flex min-h-[188px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed p-6 text-center transition-colors",
                    dragActive
                      ? "border-primary bg-primary/5"
                      : "border-border bg-muted/20 hover:border-foreground/30 hover:bg-muted/35"
                  )}
                >
                  <Upload className="mb-2.5 h-6 w-6 text-muted-foreground" />
                  <p className="text-sm font-medium text-foreground">
                    {dragActive ? "Drop APK to attach" : "Drop .apk file here, or click to browse"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">Max 300 MB</p>
                </div>
              ) : (
                <div className="flex min-h-[188px] flex-col justify-between rounded-xl border border-border bg-muted/20 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-background border border-border">
                        <FileArchive className="h-4 w-4 text-foreground" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground" title={file.name}>
                          {file.name}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{formatBytes(file.size)}</p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      onClick={() => {
                        setFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = "";
                      }}
                      disabled={uploading}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>

                  {uploading ? (
                    <div className="space-y-1.5 pt-4">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>Uploading...</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <Progress value={uploadProgress} className="h-1.5" />
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full mt-4"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Replace file
                    </Button>
                  )}
                </div>
              )}
            </div>

            {/* Metadata & Rollout */}
            <div className="flex flex-col justify-between space-y-4 lg:col-span-7">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="pkg" className="text-xs font-medium text-muted-foreground">
                    Package Name
                  </Label>
                  <Input
                    id="pkg"
                    value={packageName}
                    required
                    onChange={(e) => setPackageName(e.target.value)}
                    className="font-mono text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="vc" className="text-xs font-medium text-muted-foreground">
                      versionCode
                    </Label>
                    {latest && (
                      <button
                        type="button"
                        onClick={() => setVersionCode(String(latest.versionCode + 1))}
                        className="text-xs text-primary hover:underline"
                      >
                        Next ({latest.versionCode + 1})
                      </button>
                    )}
                  </div>
                  <Input
                    id="vc"
                    type="number"
                    min={1}
                    required
                    placeholder={latest ? String(latest.versionCode + 1) : "1"}
                    value={versionCode}
                    onChange={(e) => setVersionCode(e.target.value)}
                    className={cn(versionCodeInvalid && "border-destructive")}
                  />
                  {versionCodeInvalid && latest && (
                    <p className="text-xs text-destructive">
                      Must be &ge; {latest.versionCode}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="vn" className="text-xs font-medium text-muted-foreground">
                    versionName
                  </Label>
                  <Input
                    id="vn"
                    placeholder="2.05"
                    value={versionName}
                    onChange={(e) => setVersionName(e.target.value)}
                  />
                </div>
              </div>

              {/* Rollout Target */}
              <div className="space-y-2.5 rounded-lg border border-border/70 bg-muted/15 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">Rollout Scope</span>
                  <div className="inline-flex rounded-md border border-border bg-background p-0.5">
                    <button
                      type="button"
                      onClick={() => setRolloutMode("all")}
                      className={cn(
                        "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                        rolloutMode === "all"
                          ? "bg-foreground text-background"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      All Screens
                    </button>
                    <button
                      type="button"
                      onClick={() => setRolloutMode("staged")}
                      className={cn(
                        "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                        rolloutMode === "staged"
                          ? "bg-foreground text-background"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      Staged ({effectiveTargetIds.length})
                    </button>
                  </div>
                </div>

                {rolloutMode === "staged" && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        Select screens from cards below or enter IDs:
                      </span>
                      <div className="flex items-center gap-2">
                        {fleetStats.outdated + fleetStats.failed > 0 && (
                          <button
                            type="button"
                            onClick={selectOutdatedScreens}
                            className="text-xs text-primary hover:underline"
                          >
                            Select outdated ({fleetStats.outdated + fleetStats.failed})
                          </button>
                        )}
                        {effectiveTargetIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedScreenIds([]);
                              setManualScreenIds("");
                            }}
                            className="text-xs text-muted-foreground hover:text-foreground"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                    <Input
                      id="targets"
                      placeholder="Comma-separated Screen IDs"
                      value={manualScreenIds}
                      onChange={(e) => setManualScreenIds(e.target.value)}
                      className="font-mono text-xs bg-background"
                    />
                    {selectedScreenIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedScreenIds.map((id) => (
                          <Badge key={id} variant="secondary" className="gap-1 font-mono text-[11px] font-normal">
                            {id}
                            <button
                              type="button"
                              onClick={() => toggleTargetScreen(id)}
                              className="hover:text-destructive"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={uploading || !file || versionCodeInvalid}>
                  {uploading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Publishing ({uploadProgress}%)
                    </>
                  ) : (
                    "Publish Release"
                  )}
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Fleet Cards */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold text-foreground">
            Fleet ({filteredScreens.length})
          </h2>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-56">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search screens..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {(
                [
                  { key: "all", label: "All", count: fleetStats.total },
                  { key: "up_to_date", label: "Up to Date", count: fleetStats.upToDate },
                  { key: "outdated", label: "Pending", count: fleetStats.outdated },
                  { key: "failed", label: "Failed", count: fleetStats.failed },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFleetFilter(tab.key)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    fleetFilter === tab.key
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Card key={idx} className="border-border/70">
                <CardContent className="space-y-3 p-4">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
                  <div className="h-10 w-full animate-pulse rounded bg-muted" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : filteredScreens.length === 0 ? (
          <Card className="border-dashed border-border/70">
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              No screens match the current filter.
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {filteredScreens.map((s) => {
              const isTargeted = selectedScreenIds.includes(s.screenId);
              return (
                <Card
                  key={s.screenId}
                  className={cn(
                    "border-border/70 transition-colors",
                    s.state === "failed" && "border-destructive/50",
                    isTargeted && rolloutMode === "staged" && "border-foreground/50 ring-1 ring-foreground/20"
                  )}
                >
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "h-1.5 w-1.5 shrink-0 rounded-full",
                              s.online ? "bg-emerald-500" : "bg-muted-foreground/40"
                            )}
                          />
                          <p className="truncate text-sm font-medium text-foreground">
                            {s.deviceName || "Unnamed Screen"}
                          </p>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground pl-3.5">
                          {s.location || "No location"}
                        </p>
                      </div>

                      {s.state === "failed" ? (
                        <Badge variant="destructive" className="text-[11px] font-normal">
                          {s.report?.status || "Failed"}
                        </Badge>
                      ) : s.state === "up_to_date" ? (
                        <Badge variant="secondary" className="text-[11px] font-normal text-emerald-700 dark:text-emerald-400">
                          Up to date
                        </Badge>
                      ) : s.state === "outdated" ? (
                        <Badge variant="secondary" className="text-[11px] font-normal text-amber-700 dark:text-amber-400">
                          Pending
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[11px] font-normal">
                          —
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center justify-between rounded-md bg-muted/40 px-3 py-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate font-mono text-muted-foreground">{s.screenId}</span>
                        <button
                          type="button"
                          onClick={() => copyScreenId(s.screenId)}
                          className="text-muted-foreground hover:text-foreground"
                          title="Copy ID"
                        >
                          {copiedId === s.screenId ? (
                            <Check className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                      <span className="font-mono font-medium text-foreground shrink-0">
                        {s.appVersionCode ?? "—"}
                        {latest ? <span className="text-muted-foreground font-normal"> / {latest.versionCode}</span> : null}
                      </span>
                    </div>

                    {s.report?.error && (
                      <p className="line-clamp-2 rounded-md bg-destructive/5 px-2.5 py-1.5 font-mono text-[11px] text-destructive">
                        {s.report.error}
                      </p>
                    )}

                    <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                      <span title={new Date(s.lastSeen).toLocaleString()}>
                        {formatRelativeTime(s.lastSeen)}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleTargetScreen(s.screenId)}
                        className={cn(
                          "font-medium transition-colors",
                          isTargeted && rolloutMode === "staged"
                            ? "text-foreground underline underline-offset-2"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {isTargeted && rolloutMode === "staged" ? "Targeted" : "Target"}
                      </button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Export Fleet Modal */}
      <Dialog open={exportModalOpen} onOpenChange={setExportModalOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Export Fleet Status</DialogTitle>
            <DialogDescription>
              Download screen version and OTA report data.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Format</Label>
                <Select value={exportFormat} onValueChange={(v) => setExportFormat(v as ExportFormat)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="excel">Excel (.xlsx)</SelectItem>
                    <SelectItem value="csv">CSV (.csv)</SelectItem>
                    <SelectItem value="json">JSON (.json)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Scope</Label>
                <Select value={exportScope} onValueChange={(v) => setExportScope(v as "filtered" | "all")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="filtered">Filtered ({filteredScreens.length})</SelectItem>
                    <SelectItem value="all">All ({enrichedScreens.length})</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-medium">Include Statuses</Label>
              <div className="grid grid-cols-2 gap-2.5 rounded-lg border p-3 bg-muted/20">
                {[
                  { key: "up_to_date", label: "Up to date" },
                  { key: "outdated", label: "Pending" },
                  { key: "failed", label: "Failed" },
                  { key: "unknown", label: "No release" },
                ].map((item) => (
                  <div key={item.key} className="flex items-center space-x-2">
                    <Checkbox
                      id={`ota-st-${item.key}`}
                      checked={exportStates[item.key] !== false}
                      onCheckedChange={(checked) =>
                        setExportStates((prev) => ({ ...prev, [item.key]: checked === true }))
                      }
                    />
                    <label htmlFor={`ota-st-${item.key}`} className="text-xs cursor-pointer">
                      {item.label}
                    </label>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setExportModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleExportFleet} disabled={exportRowsSource.length === 0}>
              Export ({exportRowsSource.length})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AppUpdates;
