import { writeFileSync, existsSync, realpathSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

import { z } from "zod";

import { export_tool_handler } from "../tool.js";
import { resolveConfinedExportPath } from "./export-path.js";
import { target_page_field } from "./shared.js";
import { ToolRegistrar } from "./types.js";

export const TOOL_export_diagram = "export-diagram";

export const registerExportDiagramTool: ToolRegistrar = (server, context) => {
  server.tool(
    TOOL_export_diagram,
    "Export the target page or current diagram as SVG, PNG, or XML. Returns the diagram data as base64 (PNG) or text (SVG/XML). Optionally saves to a file.",
    {
      target_page: target_page_field(),
      format: z
        .enum(["svg", "png", "xml"])
        .describe(
          "Export format: svg for vector graphics, png for raster image, xml for raw diagram data",
        ),
      scale: z
        .number()
        .optional()
        .default(1)
        .describe("Zoom factor for the export (1 = 100%)"),
      border: z
        .number()
        .optional()
        .default(0)
        .describe("Border width in pixels around the diagram"),
      background: z
        .string()
        .optional()
        .default("#ffffff")
        .describe("Background color in hex format (e.g., #ffffff)"),
      shadow: z
        .boolean()
        .optional()
        .default(false)
        .describe("Include shadow effects in the export"),
      crop: z
        .boolean()
        .optional()
        .default(true)
        .describe(
          "Crop the export to diagram bounds (true) or full page (false)",
        ),
      selection_only: z
        .boolean()
        .optional()
        .default(false)
        .describe("Export only the currently selected cells"),
      transparent: z
        .boolean()
        .optional()
        .default(false)
        .describe("Use transparent background (overrides background color)"),
      dpi: z
        .number()
        .optional()
        .default(96)
        .describe("DPI for PNG export (affects quality)"),
      embed_xml: z
        .boolean()
        .optional()
        .default(false)
        .describe(
          "Embed the diagram XML data in SVG/PNG so it can be reopened in draw.io",
        ),
      size: z
        .enum(["selection", "page", "diagram"])
        .optional()
        .default("diagram")
        .describe(
          "What to export: 'selection' for selected cells only, 'page' for the target page, 'diagram' for the entire model",
        ),
      output_path: z
        .string()
        .optional()
        .describe(
          "File path to save the exported file. Relative paths resolve inside, and absolute paths must stay inside, the configured export directory (--export-dir; default: per-OS data dir)",
        ),
    },
    async (args, _extra) => {
      const exportHandler = export_tool_handler(TOOL_export_diagram, context, {
        queue: true,
      });
      const result = await exportHandler(args, _extra);

      if (args.output_path) {
        // Symlink-aware containment (CWE-59): creates the export dir on
        // demand and rejects paths whose real location escapes it.
        const resolved = resolveConfinedExportPath(
          context.export_dir,
          args.output_path,
        );
        if (resolved instanceof Error) {
          throw new Error(resolved.message);
        }

        // Inline resolve-then-contain guard. resolveConfinedExportPath above
        // already enforces containment; this guard restates the lexical part
        // in a shape security scanners recognize, and `path` below is the
        // guarded identifier, so the write sinks only ever see it.
        const path = resolve(context.export_dir, args.output_path);
        const realExportDir = realpathSync(context.export_dir);
        if (!path.startsWith(realExportDir + sep)) {
          throw new Error(
            `output_path "${args.output_path}" must stay inside the export directory ` +
              `(${context.export_dir}); pass --export-dir (or DRAWIO_MCP_EXPORT_DIR) to change it`,
          );
        }

        const dir = dirname(path);
        if (!existsSync(dir)) {
          throw new Error(`Directory does not exist: ${dir}`);
        }

        const exportContent = result.content;
        if (args.format === "png") {
          const imageContent = exportContent.find(
            (c: any) => c.type === "image",
          ) as any;
          if (imageContent) {
            writeFileSync(path, Buffer.from(imageContent.data, "base64"));
          }
        } else {
          const textContent = exportContent.find(
            (c: any) => c.type === "text",
          ) as any;
          if (textContent) {
            writeFileSync(path, textContent.text, "utf-8");
          }
        }

        result.content.push({
          type: "text" as const,
          text: `Saved to: ${path}`,
        });
      }

      return result;
    },
  );
};
