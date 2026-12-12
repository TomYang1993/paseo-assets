import type { PluginClientContext } from "@getpaseo/plugin/client";
import { WorkspaceGrid } from "./client/grid";
import { z } from "zod";
import { ViewerPanel } from "./client/screen";


export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({
    id: "grid", title: "Assets", icon: "LayoutGrid", locations: ["explorer"], minWidth: 340, Component: WorkspaceGrid,
  });
  client.addWorkspacePanel({
    id: "viewer", title: "Asset", icon: "Layers", locations: ["workspace"],
    params: z.object({ id: z.string().min(1) }), identity: p => p.id, Component: ViewerPanel,
  });
  client.addCommandCenterItem({
    id: "open-grid", title: "Open workspace assets", icon: "LayoutGrid", context: "workspace",
    onSelect({ workspaceLayout }) { workspaceLayout.open({ panelId: "grid" }, { placement: { type: "explorer" } }); },
  });
  // One header button per workspace: seed from the list, then follow upserts/removals.
  const buttons = new Map<string, { remove(): void }>();
  const addButton = (workspaceId: string) => {
    if (buttons.has(workspaceId)) return;
    buttons.set(workspaceId, client.addHeaderButton({ id: "artifacts", workspaceId, button: {
      title: "Workspace assets", icon: "Layers",
      behavior: { kind: "action", onPress() { client.workspaceLayout(workspaceId).open({ panelId: "grid" }, { placement: { type: "explorer" } }); } },
    } }));
  };
  const stop = client.paseo.workspaces.subscribe(u => {
    if (u.kind === "upsert") addButton(u.workspace.id);
    else { buttons.get(u.id)?.remove(); buttons.delete(u.id); }
  });
  // The list is paged and can fail while the app is still connecting, so walk every page and retry.
  let disposed = false, timer: ReturnType<typeof setTimeout> | undefined;
  const seed = async (attempt = 0) => {
    try {
      let cursor: string | undefined;
      do {
        const r = await client.paseo.workspaces.list({ page: { limit: 200, cursor } });
        if (disposed) return;
        r.entries.forEach(w => addButton(w.id));
        cursor = r.pageInfo.hasMore ? r.pageInfo.nextCursor ?? undefined : undefined;
      } while (cursor);
    } catch (e) {
      console.warn("[assets] workspace list failed", e);
      if (!disposed) timer = setTimeout(() => seed(attempt + 1), Math.min(30000, 1000 * 2 ** attempt));
    }
  };
  seed();
  return () => { disposed = true; clearTimeout(timer); stop(); buttons.forEach(b => b.remove()); };
}
