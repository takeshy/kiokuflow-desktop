import { test } from "vitest";
import { assertEquals } from "../testing/assert";
import { dashboardPluginWidgetForPath, dashboardWidgetDefinition, dashboardWidgetFilePath, dashboardWidgetHasSettings, shouldKeepNewWidget, pluginMainViewWidgetType, registerDashboardWidget, registerPluginWidget } from "./widgetRegistry.ts";

test("dashboard plugin widgets register and resolve file-backed paths", () => {
  registerDashboardWidget({ type: "test:chart", label: "Chart", description: "test", defaultConfig: {}, defaultSize: { w: 4, h: 3 }, filePathKey: "source" });
  assertEquals(dashboardWidgetDefinition("test:chart")?.label, "Chart");
  assertEquals(dashboardWidgetFilePath({ id: "one", type: "test:chart", title: "Chart", layout: { x: 0, y: 0, w: 4, h: 3 }, config: { source: "data/report.md" } }), "data/report.md");
});

test("Web-compatible plugin widgets use a portable type", () => {
  const render = () => "rendered";
  const ConfigEditor = () => null;
  registerPluginWidget("example", {
    type: "summary",
    label: "Summary",
    defaultConfig: { path: "" },
    defaultSize: { w: 6, h: 4 },
    render,
    ConfigEditor,
    filePathOf: (config) => (config as { path?: string }).path,
  });

  assertEquals(dashboardWidgetDefinition("summary")?.render, render);
  assertEquals(dashboardWidgetDefinition("example:summary"), null);
  assertEquals(dashboardWidgetFilePath({ id: "two", type: "summary", title: "Summary", layout: { x: 0, y: 0, w: 6, h: 4 }, config: { path: "report.md" } }), "report.md");
  assertEquals(dashboardWidgetHasSettings("summary"), true);
  assertEquals(dashboardWidgetDefinition("summary")?.pluginId, "example");
  assertEquals(pluginMainViewWidgetType("example:main"), "plugin-view:example:main");
});

const widget = (type: string, config: Record<string, unknown>) => ({ id: "one", type, title: "", layout: { x: 0, y: 0, w: 4, h: 3 }, config });

test("Done keeps newly added widgets even with empty settings", () => {
  for (const type of ["file", "markdown", "kanban", "workflow", "web", "timeline", "calendar", "base"]) {
    assertEquals(shouldKeepNewWidget(widget(type, {}), "done"), true);
  }
});

test("dismissing a new widget checks its primary selection", () => {
  for (const type of ["file", "markdown"]) {
    for (const scope of ["workspace", "files", "absolute"]) {
      const selected = widget(type, { file: { scope, path: "note.md" }, path: "stale.md" });
      assertEquals(dashboardWidgetFilePath(selected), "note.md");
      assertEquals(shouldKeepNewWidget(selected, "dismiss"), true);
    }
    assertEquals(shouldKeepNewWidget(widget(type, { file: { scope: "workspace", path: "" } }), "dismiss"), false);
    assertEquals(shouldKeepNewWidget(widget(type, { filePath: "note.md" }), "dismiss"), true);
    assertEquals(shouldKeepNewWidget(widget(type, { path: "note.md" }), "dismiss"), true);
  }
  assertEquals(shouldKeepNewWidget(widget("timeline", { name: "" }), "dismiss"), false);
  assertEquals(shouldKeepNewWidget(widget("timeline", { name: "Journal" }), "dismiss"), true);
  assertEquals(shouldKeepNewWidget(widget("workflow", { workflow: "" }), "dismiss"), false);
  assertEquals(shouldKeepNewWidget(widget("web", { url: "https://example.com" }), "dismiss"), true);
  assertEquals(shouldKeepNewWidget(widget("kanban", { kanban: "" }), "dismiss"), false);
  assertEquals(shouldKeepNewWidget(widget("kanban", { kanban: "Dashboards/Kanbans/work.kanban" }), "dismiss"), true);
  assertEquals(shouldKeepNewWidget(widget("kanban", { folder: "Work", title: "Tasks" }), "dismiss"), true);
  assertEquals(shouldKeepNewWidget(widget("memo-list", {}), "dismiss"), true);
});

test("plugin main-view extensions route files to their widget", () => {
  registerPluginWidget("audio", {
    type: "plugin-view:audio:main",
    label: "Audio",
    defaultConfig: {},
    extensions: [".mid", "midi", ".audioscore"],
    render: () => null,
  });
  assertEquals(dashboardPluginWidgetForPath("Scores/demo.MID")?.type, "plugin-view:audio:main");
  assertEquals(dashboardPluginWidgetForPath("Scores/demo.md"), null);
});
