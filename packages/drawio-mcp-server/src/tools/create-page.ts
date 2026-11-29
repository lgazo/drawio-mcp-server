import { z } from "zod";

import { default_tool } from "../tool.js";
import { ToolRegistrar } from "./types.js";

export const TOOL_create_page = "create-page";

export const registerCreatePageTool: ToolRegistrar = (server, context) => {
  server.tool(
    TOOL_create_page,
    "Adds a new blank page at the end of the current Draw.io document without changing the visible page when the runtime supports background page insertion.",
    {
      name: z.string().describe("Name for the new page"),
    },
    default_tool(TOOL_create_page, context, { queue: true }),
  );
};
