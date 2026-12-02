import { useMemo, useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Plus, Search, Download, Filter, Eye, Loader2 } from "lucide-react";
import ScreenEmptyState from "@/components/screens/ScreenEmptyState";
import ConnectScreenModal from "@/components/screens/ConnectScreenModal";
import ScreenCard from "@/components/screens/ScreenCard";
import ScreenCardSkeleton from "@/components/screens/ScreenCardSkeleton";
import { useToast } from "@/hooks/use-toast";
import { useData } from "@/contexts/DataContext";
import api from "@/lib/api";
import { exportRecords, ExportFormat } from "@/lib/exportUtils";

interface Screen {
  id: string;
  name: string;
  model: string;
  status: "online" | "offline" | "maintenance";
  location: string;
  lastSync: string;
  todayUsers: number;
  totalUsers: number;
  flowType: string | null;
  paymentAmount: number | null;
  playlistId: string | null;
}

const Screens = () => {
  const { screens, isLoadingScreens, refreshScreens, updateScreen, removeScreen, addScreen } = useData();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [showEmptyState, setShowEmptyState] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("excel");
  const [exportScope, setExportScope] = useState<"filtered" | "all">("filtered");
  const [exportStatuses, setExportStatuses] = useState<Record<string, boolean>>({
    online: true,
    offline: true,
    maintenance: true,
  });
  const [exportFlowFilter, setExportFlowFilter] = useState("all");
  const [exportMinUsers, setExportMinUsers] = useState("");
  const [exportColumns, setExportColumns] = useState<Record<string, boolean>>({
    "Screen Name": true,
    "Screen ID": true,
    "Location": true,
    "Status": true,
    "Model": true,
    "Last Sync": true,
    "Playlist ID": true,
    "Flow Type": true,
    "Today Users": true,
    "Total Users": true,
    "Payment Amount": true,
  });
  const { toast } = useToast();

  useEffect(() => {
    // Refresh screens on mount if needed (context handles caching)
    refreshScreens();
  }, [refreshScreens]);

  const handleConnectScreen = async (newScreen: any) => {
    try {
      // The actual registration happens in ConnectScreenModal
      // Refresh the list to get the new screen
      await refreshScreens();
      toast({
        title: "Success",
        description: "Screen connected successfully",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to connect screen",
        variant: "destructive",
      });
    }
  };

  const handleEditScreen = async (updatedScreen: Screen) => {
    try {
      // Update the screen in context
      updateScreen(updatedScreen.id, updatedScreen);
      // Refresh to get latest data from server
      await refreshScreens();
    } catch (error) {
      console.error('Error refreshing screens:', error);
    }
  };

  const handleDeleteScreen = async (screenId: string) => {
    try {
      await api.deletePlayer(screenId);
      // Remove from context
      removeScreen(screenId);
      toast({
        title: "Success",
        description: "Screen deleted successfully",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to delete screen",
        variant: "destructive",
      });
    }
  };

  const filteredScreens = screens.filter((screen) => {
    const matchesSearch =
      (screen.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (screen.id || "").toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === "all" || screen.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const availableFlowTypes = useMemo(() => {
    const types = new Set<string>();
    screens.forEach((s) => {
      if (s.flowType) types.add(s.flowType);
    });
    return Array.from(types).sort();
  }, [screens]);

  const exportFilteredScreens = useMemo(() => {
    const base = exportScope === "filtered" ? filteredScreens : screens;
    const minUsersNum = exportMinUsers.trim() ? Number(exportMinUsers) : null;
    return base.filter((s) => {
      if (exportStatuses[s.status] === false) return false;
      if (exportFlowFilter !== "all" && (s.flowType || "") !== exportFlowFilter) return false;
      if (minUsersNum != null && !Number.isNaN(minUsersNum) && (s.totalUsers || 0) < minUsersNum) {
        return false;
      }
      return true;
    });
  }, [exportScope, filteredScreens, screens, exportStatuses, exportFlowFilter, exportMinUsers]);

  const handleExportScreens = () => {
    try {
      setIsExporting(true);
      const selectedCols = Object.entries(exportColumns)
        .filter(([_, enabled]) => enabled)
        .map(([col]) => col);

      if (selectedCols.length === 0) {
        toast({
          title: "No columns selected",
          description: "Select at least one column to export.",
          variant: "destructive",
        });
        return;
      }

      if (exportFilteredScreens.length === 0) {
        toast({
          title: "No screens match filters",
          description: "Adjust your export filters and try again.",
          variant: "destructive",
        });
        return;
      }

      const rows = exportFilteredScreens.map((screen, index) => {
        const fullRow: Record<string, unknown> = {
          "#": index + 1,
          "Screen Name": screen.name || "Unnamed Screen",
          "Screen ID": screen.id,
          "Location": screen.location || "Not Specified",
          "Status": screen.status,
          "Model": screen.model || "-",
          "Last Sync": screen.lastSync ? new Date(screen.lastSync).toLocaleString() : "-",
          "Playlist ID": screen.playlistId || "None",
          "Flow Type": screen.flowType || "-",
          "Today Users": screen.todayUsers || 0,
          "Total Users": screen.totalUsers || 0,
          "Payment Amount": screen.paymentAmount != null ? screen.paymentAmount : "-",
        };
        const filteredRow: Record<string, unknown> = { "#": fullRow["#"] };
        selectedCols.forEach((col) => {
          filteredRow[col] = fullRow[col];
        });
        return filteredRow;
      });

      const { filename, count } = exportRecords({
        rows,
        filenamePrefix: "screens_export",
        sheetName: "Screens",
        format: exportFormat,
      });

      toast({
        title: "Export successful",
        description: `Exported ${count} screen(s) to ${filename}`,
      });
      setExportModalOpen(false);
    } catch (error: any) {
      console.error("Export error:", error);
      toast({
        title: "Export failed",
        description: error.message || "Failed to export screens",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const hasScreens = !showEmptyState && !isLoadingScreens && screens.length > 0;

  if (isLoadingScreens && screens.length === 0) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="space-y-6">
          {/* Stats Summary Skeleton */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="p-4 bg-card rounded-lg border border-border">
                <div className="h-4 w-24 bg-muted animate-pulse rounded mb-2" />
                <div className="h-8 w-16 bg-muted animate-pulse rounded" />
              </div>
            ))}
          </div>

          {/* Screen Cards Skeleton */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <ScreenCardSkeleton key={i} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8">
      {/* Empty State Toggle */}
      {/* <div className="flex items-center justify-end gap-2 mb-4 p-3 bg-muted/30 rounded-lg border border-border">
        <Eye className="w-4 h-4 text-muted-foreground" />
        <Label htmlFor="empty-state" className="text-sm text-muted-foreground cursor-pointer">
          Show Empty State (Demo)
        </Label>
        <Switch
          id="empty-state"
          checked={showEmptyState}
          onCheckedChange={setShowEmptyState}
        />
      </div> */}

      {!hasScreens && !isLoadingScreens ? (
        <ScreenEmptyState onConnect={() => setIsModalOpen(true)} />
      ) : (
        <div className="space-y-6">
          {/* Actions Bar */}
          <div className="flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
              <div className="flex-1 w-full sm:max-w-md">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    placeholder="Search by screen name or ID..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="w-full sm:w-[150px]">
                    <Filter className="w-4 h-4 mr-2" />
                    <SelectValue placeholder="Filter status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="online">Online</SelectItem>
                    <SelectItem value="offline">Offline</SelectItem>
                    <SelectItem value="maintenance">Maintenance</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  onClick={() => setExportModalOpen(true)}
                  disabled={isExporting || screens.length === 0}
                >
                  <Download className="w-4 h-4 mr-2" />
                  <span className="hidden md:inline">Export Data</span>
                  <span className="md:hidden">Export</span>
                </Button>
              </div>
            </div>
            {/* <Button 
                className="bg-gradient-primary hover:opacity-90 w-full sm:hidden"
                onClick={() => setIsModalOpen(true)}
              >
                <Plus className="w-4 h-4 mr-2" />
                Connect Screen
              </Button>
              <Button 
                className="bg-gradient-primary hover:opacity-90 hidden sm:flex sm:self-end"
                onClick={() => setIsModalOpen(true)}
              >
                <Plus className="w-4 h-4 mr-2" />
                Connect Screen
              </Button> */}
          </div>

          {/* Stats Summary */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {isLoadingScreens && screens.length === 0 ? (
              // Show skeleton stats while loading
              Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="p-4 bg-card rounded-lg border border-border">
                  <div className="h-4 w-24 bg-muted animate-pulse rounded mb-2" />
                  <div className="h-8 w-16 bg-muted animate-pulse rounded" />
                </div>
              ))
            ) : (
              // Show actual stats
              <>
                <div className="p-4 bg-card rounded-lg border border-border">
                  <p className="text-sm text-muted-foreground">Total Screens</p>
                  <p className="text-3xl font-bold text-foreground mt-1">{screens.length}</p>
                </div>
                <div className="p-4 bg-card rounded-lg border border-border">
                  <p className="text-sm text-muted-foreground">Online</p>
                  <p className="text-3xl font-bold text-success mt-1">
                    {screens.filter(s => s.status === "online").length}
                  </p>
                </div>
                <div className="p-4 bg-card rounded-lg border border-border">
                  <p className="text-sm text-muted-foreground">Offline</p>
                  <p className="text-3xl font-bold text-danger mt-1">
                    {screens.filter(s => s.status === "offline").length}
                  </p>
                </div>
                <div className="p-4 bg-card rounded-lg border border-border">
                  <p className="text-sm text-muted-foreground">Maintenance</p>
                  <p className="text-3xl font-bold text-warning mt-1">
                    {screens.filter(s => s.status === "maintenance").length}
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Screen Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {isLoadingScreens && screens.length === 0 ? (
              // Show skeletons while loading
              Array.from({ length: 6 }).map((_, i) => (
                <ScreenCardSkeleton key={i} />
              ))
            ) : (
              // Show actual screens
              filteredScreens.map((screen) => (
                <ScreenCard
                  key={screen.id}
                  screen={screen}
                  onEdit={handleEditScreen}
                  onDelete={handleDeleteScreen}
                />
              ))
            )}
          </div>

          {filteredScreens.length === 0 && (
            <div className="text-center py-12">
              <p className="text-muted-foreground">No screens found matching your filters</p>
            </div>
          )}
        </div>
      )}

      {/* Connect Screen Modal */}
      <ConnectScreenModal
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        onConnect={handleConnectScreen}
      />

      {/* Advanced Export Modal */}
      <Dialog open={exportModalOpen} onOpenChange={setExportModalOpen}>
        <DialogContent className="sm:max-w-[540px]">
          <DialogHeader>
            <DialogTitle>Export Screens Data</DialogTitle>
            <DialogDescription>
              Choose file format, scope, status/flow filters, and columns to include.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 max-h-[65vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">File Format</Label>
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
                <Label className="text-xs font-semibold">Data Scope</Label>
                <Select value={exportScope} onValueChange={(v) => setExportScope(v as "filtered" | "all")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="filtered">Active Filters ({filteredScreens.length})</SelectItem>
                    <SelectItem value="all">All Screens ({screens.length})</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Flow Type</Label>
                <Select value={exportFlowFilter} onValueChange={setExportFlowFilter}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Flow Types</SelectItem>
                    {availableFlowTypes.map((ft) => (
                      <SelectItem key={ft} value={ft}>{ft}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="min-users" className="text-xs font-semibold">Min Total Users</Label>
                <Input
                  id="min-users"
                  type="number"
                  min={0}
                  placeholder="Any"
                  value={exportMinUsers}
                  onChange={(e) => setExportMinUsers(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold">Include Statuses</Label>
              <div className="flex flex-wrap gap-4 p-3 bg-muted/30 rounded-lg border">
                {(["online", "offline", "maintenance"] as const).map((st) => (
                  <div key={st} className="flex items-center space-x-2">
                    <Checkbox
                      id={`screen-st-${st}`}
                      checked={exportStatuses[st] !== false}
                      onCheckedChange={(checked) =>
                        setExportStatuses((prev) => ({ ...prev, [st]: checked === true }))
                      }
                    />
                    <label htmlFor={`screen-st-${st}`} className="text-xs font-medium capitalize cursor-pointer">
                      {st}
                    </label>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Include Columns</Label>
                <button
                  type="button"
                  onClick={() => {
                    const allSelected = Object.values(exportColumns).every(Boolean);
                    const next: Record<string, boolean> = {};
                    Object.keys(exportColumns).forEach((k) => { next[k] = !allSelected; });
                    setExportColumns(next);
                  }}
                  className="text-xs text-primary hover:underline"
                >
                  {Object.values(exportColumns).every(Boolean) ? "Deselect All" : "Select All"}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 p-3 bg-muted/30 rounded-lg border">
                {Object.keys(exportColumns).map((col) => (
                  <div key={col} className="flex items-center space-x-2">
                    <Checkbox
                      id={`screen-col-${col}`}
                      checked={exportColumns[col] !== false}
                      onCheckedChange={(checked) =>
                        setExportColumns((prev) => ({ ...prev, [col]: checked === true }))
                      }
                    />
                    <label htmlFor={`screen-col-${col}`} className="text-xs font-medium cursor-pointer">
                      {col}
                    </label>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setExportModalOpen(false)} disabled={isExporting}>
              Cancel
            </Button>
            <Button onClick={handleExportScreens} disabled={isExporting || exportFilteredScreens.length === 0}>
              {isExporting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Exporting...
                </>
              ) : (
                <>
                  <Download className="w-4 h-4 mr-2" />
                  Export {exportFilteredScreens.length} Screen{exportFilteredScreens.length === 1 ? "" : "s"}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Screens;
