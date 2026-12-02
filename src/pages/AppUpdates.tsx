import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import axiosInstance from "@/lib/axios";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  FileArchive,
  HardDrive,
  Loader2,
  MapPin,
  Monitor,
  Package,
  RefreshCw,
  Rocket,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  UploadCloud,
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
  return `${(bytes / Math.pow(1024, i)).toFixed(i >= 2 ? 2 : 0)} ${units[i]}`;
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  if (Number.isNaN(diffMs)) return "—";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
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

  // Publish form state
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

  // Fleet filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [fleetFilter, setFleetFilter] = useState<FleetFilter>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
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

  // Compute screen statuses against latest release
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

  // Combine chip-selected IDs and manual comma-separated IDs cleanly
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
        title: "Invalid file type",
        description: "Please drop or select a valid .apk file.",
        variant: "destructive",
      });
      return;
    }
    setFile(picked);

    // Smart filename hints for versionName / versionCode if empty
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
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const dropped = e.dataTransfer.files?.[0] ?? null;
    handleSelectedApk(dropped);
  };

  const toggleTargetScreen = (screenId: string) => {
    setRolloutMode("staged");
    setSelectedScreenIds((prev) =>
      prev.includes(screenId) ? prev.filter((id) => id !== screenId) : [...prev, screenId]
    );
  };

  const selectOutdatedScreens = () => {
    const outdatedIds = enrichedScreens
      .filter((s) => s.state === "outdated" || s.state === "failed")
      .map((s) => s.screenId);
    setRolloutMode("staged");
    setSelectedScreenIds(outdatedIds);
    toast({
      title: "Outdated screens selected",
      description: `${outdatedIds.length} screen(s) added to staged rollout.`,
    });
  };

  const copyScreenId = async (screenId: string) => {
    try {
      await navigator.clipboard.writeText(screenId);
      setCopiedId(screenId);
      setTimeout(() => setCopiedId((prev) => (prev === screenId ? null : prev)), 1500);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts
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
        description: "Select at least one screen for a staged rollout, or switch to All Screens.",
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
          if (evt.total) {
            setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
          }
        },
      });
      toast({
        title: "Release published",
        description: `v${versionName || versionCode} (code ${versionCode}) pushed to ${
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

  return (
    <div className="container mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Rocket className="h-5 w-5" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">App Updates (OTA)</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Push signed Android APK releases to your kiosk fleet with staged rollout and live install tracking.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => load(true)}
          disabled={refreshing}
          className="self-start sm:self-auto"
        >
          <RefreshCw className={cn("mr-2 h-4 w-4", refreshing && "animate-spin")} />
          Refresh Fleet
        </Button>
      </div>

      {/* Fleet KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-border/80 shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Active Release
              </span>
              <Package className="h-4 w-4 text-primary" />
            </div>
            {latest ? (
              <div className="mt-2 space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-foreground">v{latest.versionName}</span>
                  <Badge variant="secondary" className="font-mono text-xs">
                    code {latest.versionCode}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatBytes(latest.size)} ·{" "}
                  {latest.screenIds.length ? `${latest.screenIds.length} targeted` : "All screens"} ·{" "}
                  {formatRelativeTime(latest.publishedAt)}
                </p>
              </div>
            ) : (
              <div className="mt-2">
                <span className="text-xl font-semibold text-muted-foreground">No release yet</span>
                <p className="mt-1 text-xs text-muted-foreground">Upload an APK below to publish</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Up to Date
              </span>
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                {fleetStats.upToDate}
                <span className="text-sm font-normal text-muted-foreground"> / {fleetStats.total}</span>
              </span>
              <span className="text-xs font-medium text-muted-foreground">{fleetStats.adoptionPct}%</span>
            </div>
            <Progress value={fleetStats.adoptionPct} className="mt-3 h-1.5" />
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Pending / Outdated
              </span>
              <Clock className="h-4 w-4 text-amber-500" />
            </div>
            <div className="mt-2">
              <span className="text-2xl font-bold text-amber-600 dark:text-amber-400">
                {fleetStats.outdated}
              </span>
              <p className="mt-1 text-xs text-muted-foreground">
                {fleetStats.outdated > 0
                  ? "Will auto-install when kiosk is idle"
                  : "No screens waiting for update"}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-sm">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Failed / Rolled Back
              </span>
              <AlertTriangle className="h-4 w-4 text-destructive" />
            </div>
            <div className="mt-2">
              <span
                className={cn(
                  "text-2xl font-bold",
                  fleetStats.failed > 0 ? "text-destructive" : "text-foreground"
                )}
              >
                {fleetStats.failed}
              </span>
              <p className="mt-1 text-xs text-muted-foreground">
                {fleetStats.failed > 0
                  ? "Inspect error details on flagged cards"
                  : "All reported installs healthy"}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Publish New Release Card */}
      <Card className="overflow-hidden border-border/80 shadow-sm">
        <CardHeader className="border-b border-border/60 bg-muted/20 pb-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Sparkles className="h-4 w-4 text-primary" />
                Publish New Release
              </CardTitle>
              <CardDescription className="mt-1">
                Kiosks download, verify SHA-256 &amp; signature, and install automatically when idle.
              </CardDescription>
            </div>
            <Badge variant="outline" className="w-fit gap-1.5 text-xs font-normal">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              Signed Release Keystore Required
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="p-6">
          <form onSubmit={publish} className="grid gap-6 lg:grid-cols-12">
            {/* Left: Drag & Drop APK Zone */}
            <div className="space-y-3 lg:col-span-5">
              <Label className="text-sm font-medium">APK Package</Label>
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
                    "group flex min-h-[210px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-all",
                    dragActive
                      ? "border-primary bg-primary/5 ring-4 ring-primary/10"
                      : "border-border bg-muted/20 hover:border-primary/60 hover:bg-muted/40"
                  )}
                >
                  <div
                    className={cn(
                      "mb-3 flex h-12 w-12 items-center justify-center rounded-full transition-transform group-hover:scale-105",
                      dragActive ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary"
                    )}
                  >
                    <UploadCloud className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-semibold text-foreground">
                    {dragActive ? "Drop your APK here" : "Drag & drop your .apk file"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    or <span className="font-medium text-primary underline-offset-2 group-hover:underline">browse files</span> (max 300 MB)
                  </p>
                  <p className="mt-3 rounded-md bg-background/80 px-2.5 py-1 font-mono text-[11px] text-muted-foreground border border-border/60">
                    aapt2 dump badging app.apk
                  </p>
                </div>
              ) : (
                <div className="flex min-h-[210px] flex-col justify-between rounded-xl border border-primary/30 bg-primary/5 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                        <FileArchive className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground" title={file.name}>
                          {file.name}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <HardDrive className="h-3 w-3" />
                            {formatBytes(file.size)}
                          </span>
                          <span>•</span>
                          <Badge variant="secondary" className="text-[10px] uppercase">
                            APK Ready
                          </Badge>
                        </div>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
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
                    <div className="space-y-2 pt-4">
                      <div className="flex items-center justify-between text-xs font-medium">
                        <span className="text-primary">Uploading APK to server...</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <Progress value={uploadProgress} className="h-2" />
                    </div>
                  ) : (
                    <div className="pt-4">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        Replace APK file
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right: Metadata & Rollout Targeting */}
            <div className="flex flex-col justify-between space-y-4 lg:col-span-7">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="pkg">Package Name</Label>
                  <Input
                    id="pkg"
                    value={packageName}
                    required
                    onChange={(e) => setPackageName(e.target.value)}
                    className="font-mono text-sm"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="vc">versionCode</Label>
                    {latest && (
                      <button
                        type="button"
                        onClick={() => setVersionCode(String(latest.versionCode + 1))}
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        Use {latest.versionCode + 1} (+1)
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
                    className={cn(versionCodeInvalid && "border-destructive focus-visible:ring-destructive")}
                  />
                  {versionCodeInvalid && latest && (
                    <p className="text-xs text-destructive">
                      Must be &ge; current release ({latest.versionCode}).
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="vn">versionName</Label>
                  <Input
                    id="vn"
                    placeholder="e.g. 2.05"
                    value={versionName}
                    onChange={(e) => setVersionName(e.target.value)}
                  />
                </div>
              </div>

              {/* Rollout Target Mode */}
              <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Target className="h-4 w-4 text-primary" />
                    <span className="text-sm font-medium">Rollout Target</span>
                  </div>
                  <div className="inline-flex rounded-lg border border-border bg-background p-0.5">
                    <button
                      type="button"
                      onClick={() => setRolloutMode("all")}
                      className={cn(
                        "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                        rolloutMode === "all"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      All Screens
                    </button>
                    <button
                      type="button"
                      onClick={() => setRolloutMode("staged")}
                      className={cn(
                        "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                        rolloutMode === "staged"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      Staged ({effectiveTargetIds.length})
                    </button>
                  </div>
                </div>

                {rolloutMode === "staged" ? (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        Click <strong>Target</strong> on screen cards below or enter comma-separated IDs:
                      </p>
                      <div className="flex items-center gap-2">
                        {fleetStats.outdated + fleetStats.failed > 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={selectOutdatedScreens}
                          >
                            Select Outdated ({fleetStats.outdated + fleetStats.failed})
                          </Button>
                        )}
                        {effectiveTargetIds.length > 0 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-muted-foreground"
                            onClick={() => {
                              setSelectedScreenIds([]);
                              setManualScreenIds("");
                            }}
                          >
                            Clear
                          </Button>
                        )}
                      </div>
                    </div>
                    <Input
                      id="targets"
                      placeholder="e.g. 12345678, 87654321"
                      value={manualScreenIds}
                      onChange={(e) => setManualScreenIds(e.target.value)}
                      className="font-mono text-xs bg-background"
                    />
                    {selectedScreenIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedScreenIds.map((id) => (
                          <Badge key={id} variant="secondary" className="gap-1 font-mono text-[11px]">
                            {id}
                            <button
                              type="button"
                              onClick={() => toggleTargetScreen(id)}
                              className="ml-0.5 rounded-full hover:text-destructive"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Every connected kiosk running <span className="font-mono">{packageName}</span> will receive this update.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-muted-foreground">
                  {file ? `Ready to publish ${file.name}` : "Drop or select an APK to enable publishing"}
                </span>
                <Button
                  type="submit"
                  size="lg"
                  disabled={uploading || !file || versionCodeInvalid}
                  className="min-w-[170px]"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Publishing ({uploadProgress}%)
                    </>
                  ) : (
                    <>
                      <Send className="mr-2 h-4 w-4" />
                      Publish Release
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Fleet Card Grid */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-foreground">Fleet Version Status</h2>
            <p className="text-xs text-muted-foreground">
              {filteredScreens.length} of {enrichedScreens.length} screen(s) shown
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search name, location, ID..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 h-9"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { key: "all", label: "All", count: fleetStats.total },
                  { key: "up_to_date", label: "Up to Date", count: fleetStats.upToDate },
                  { key: "outdated", label: "Outdated", count: fleetStats.outdated },
                  { key: "failed", label: "Failed", count: fleetStats.failed },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFleetFilter(tab.key)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                    fleetFilter === tab.key
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.2 text-[10px]",
                      fleetFilter === tab.key ? "bg-primary-foreground/20" : "bg-muted"
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <Card key={idx} className="border-border/80">
                <CardContent className="space-y-3 p-5">
                  <div className="h-5 w-2/3 animate-pulse rounded bg-muted" />
                  <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
                  <div className="h-16 w-full animate-pulse rounded-lg bg-muted" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : filteredScreens.length === 0 ? (
          <Card className="border-dashed border-border">
            <CardContent className="flex flex-col items-center justify-center py-12 text-center">
              <Monitor className="h-10 w-10 text-muted-foreground/50" />
              <p className="mt-3 text-sm font-medium text-foreground">No screens match your filter</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try clearing your search query or switching status filters.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredScreens.map((s) => {
              const isTargeted = selectedScreenIds.includes(s.screenId);
              const statusBadge =
                s.state === "failed" ? (
                  <Badge variant="destructive" className="gap-1 text-[11px]">
                    <AlertTriangle className="h-3 w-3" />
                    {s.report?.status || "Failed"}
                  </Badge>
                ) : s.state === "up_to_date" ? (
                  <Badge className="gap-1 bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-400 border-emerald-500/30 text-[11px]">
                    <CheckCircle2 className="h-3 w-3" />
                    Up to Date
                  </Badge>
                ) : s.state === "outdated" ? (
                  <Badge className="gap-1 bg-amber-500/15 text-amber-600 hover:bg-amber-500/20 dark:text-amber-400 border-amber-500/30 text-[11px]">
                    <Clock className="h-3 w-3" />
                    Outdated
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="text-[11px]">
                    No Release
                  </Badge>
                );

              return (
                <Card
                  key={s.screenId}
                  className={cn(
                    "group relative flex flex-col justify-between transition-all hover:shadow-md",
                    s.state === "failed" && "border-destructive/50",
                    isTargeted && rolloutMode === "staged" && "border-primary ring-2 ring-primary/20"
                  )}
                >
                  <CardContent className="space-y-4 p-5">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "h-2 w-2 shrink-0 rounded-full",
                              s.online ? "bg-emerald-500" : "bg-muted-foreground/40"
                            )}
                            title={s.online ? "Recently active" : "Idle / Offline"}
                          />
                          <h3 className="truncate text-sm font-semibold text-foreground">
                            {s.deviceName || "Unnamed Screen"}
                          </h3>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span className="truncate">{s.location || "No location set"}</span>
                        </div>
                      </div>
                      {statusBadge}
                    </div>

                    {/* Screen ID + Version Box */}
                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-border/60 bg-muted/30 p-3 text-xs">
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                          Screen ID
                        </span>
                        <div className="mt-0.5 flex items-center gap-1">
                          <span className="truncate font-mono font-medium text-foreground">
                            {s.screenId}
                          </span>
                          <button
                            type="button"
                            onClick={() => copyScreenId(s.screenId)}
                            className="shrink-0 text-muted-foreground hover:text-foreground"
                            title="Copy Screen ID"
                          >
                            {copiedId === s.screenId ? (
                              <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                          Installed Code
                        </span>
                        <div className="mt-0.5 flex items-center gap-1.5 font-mono font-semibold">
                          <span
                            className={cn(
                              s.state === "outdated" && "text-amber-600 dark:text-amber-400",
                              s.state === "up_to_date" && "text-emerald-600 dark:text-emerald-400"
                            )}
                          >
                            {s.appVersionCode ?? "—"}
                          </span>
                          {latest && (
                            <span className="text-[11px] font-normal text-muted-foreground">
                              / {latest.versionCode}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* OTA Report / Error Box */}
                    {s.report && (
                      <div
                        className={cn(
                          "rounded-lg border p-2.5 text-xs",
                          s.report.status !== "installed"
                            ? "border-destructive/30 bg-destructive/5 text-destructive"
                            : "border-border/60 bg-background text-muted-foreground"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium capitalize">
                            Last OTA: {s.report.status.replace("_", " ")}
                            {s.report.versionCode != null ? ` (code ${s.report.versionCode})` : ""}
                          </span>
                          <span className="text-[11px] opacity-80">
                            {formatRelativeTime(s.report.at)}
                          </span>
                        </div>
                        {s.report.error && (
                          <p className="mt-1 line-clamp-2 font-mono text-[11px] leading-relaxed">
                            {s.report.error}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Card Footer */}
                    <div className="flex items-center justify-between border-t border-border/50 pt-3 text-xs text-muted-foreground">
                      <span title={new Date(s.lastSeen).toLocaleString()}>
                        Seen {formatRelativeTime(s.lastSeen)}
                      </span>
                      <Button
                        type="button"
                        variant={isTargeted && rolloutMode === "staged" ? "default" : "outline"}
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={() => toggleTargetScreen(s.screenId)}
                      >
                        <Target className="mr-1 h-3 w-3" />
                        {isTargeted && rolloutMode === "staged" ? "Targeted" : "Target"}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default AppUpdates;
