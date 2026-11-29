"use client";
import { Panel, useReactFlow, useViewport } from "@xyflow/react";
import React from "react";

/** Bottom-left zoom read-out and "Fit view" button (mockup screen 1). */
export function ZoomLevel() {
  const { zoom } = useViewport();
  const { fitView } = useReactFlow();
  return (
    <Panel position="bottom-left" style={{ marginLeft: 56 }} className="flex items-center gap-2">
      <span className="rounded-md border bg-white px-2 py-1 text-xs text-gray-700 shadow-sm" data-testid="rb-zoom-level">
        {Math.round(zoom * 100)}%
      </span>
      <button type="button" onClick={() => fitView({ padding: 0.2 })} className="rounded-md border bg-white px-2 py-1 text-xs text-gray-700 shadow-sm hover:bg-gray-50">
        Fit view
      </button>
    </Panel>
  );
}

/** Bottom-right legend explaining the highlighted test path vs. other paths. */
export function PathLegend() {
  return (
    <Panel position="bottom-right" style={{ marginBottom: 28 }}>
      <div className="flex items-center gap-4 rounded-md border bg-white px-3 py-1.5 text-xs text-gray-600 shadow-sm" data-testid="rb-path-legend">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-5 bg-indigo-600" /> Test path
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-5 border-t-2 border-dashed border-gray-400" /> Other path
        </span>
      </div>
    </Panel>
  );
}
