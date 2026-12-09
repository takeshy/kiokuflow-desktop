import type { McpAppResource } from "./appCsp";
import type { GeneratedImage } from "../lib/wailsBackend";

interface McpContentBlock {
  type?: string;
  text?: string;
  mimeType?: string;
  data?: string;
  name?: string;
  uri?: string;
  resource?: McpAppResource;
}

export function mcpContentBlocks(result: Record<string, unknown>): McpContentBlock[] {
  return Array.isArray(result.content)
    ? result.content.filter(item => item && typeof item === "object")
    : [];
}

export function inlineMcpImages(result: Record<string, unknown>): GeneratedImage[] {
  if (result.isError) return [];
  return mcpContentBlocks(result).flatMap(({ type, mimeType, data }) =>
    type === "image" && typeof mimeType === "string" && mimeType.startsWith("image/") && typeof data === "string" && data
      ? [{ mimeType, data }] : []);
}

export interface WorkflowMcpFile {
  path: string;
  name: string;
  basename: string;
  extension: string;
  mimeType: string;
  contentType: "binary" | "text";
  data: string;
}

// Resource names come from the server. Only a filename may enter a workflow destination.
function basename(value?: string) {
  return value?.split(/[\\/]/).pop()?.replace(/[<>:"|?*\u0000-\u001f]/g, "-").replace(/^[. ]+|[. ]+$/g, "") || "";
}

function resourceName(uri?: string) {
  if (!uri) return "";
  try {
    const url = new URL(uri);
    return basename(decodeURIComponent(url.pathname.split("/").pop() || url.hostname));
  } catch {
    return "";
  }
}

export function mcpOutputFile(resource: McpAppResource, fallback: string, extensionFor: (mime: string) => string, suggestedName?: string): WorkflowMcpFile {
  const binary = typeof resource.blob === "string";
  const data = binary ? resource.blob : resource.text;
  if (typeof data !== "string") throw new Error("MCP resource has no file contents.");
  const mimeType = resource.mimeType || (binary ? "application/octet-stream" : "text/plain");
  const mediaType = mimeType.split(";")[0].trim().toLowerCase();
  const suggested = basename(suggestedName);
  const filename = suggested.includes(".") ? suggested : resourceName(resource.uri) || suggested || fallback;
  const dot = filename.lastIndexOf(".");
  const name = dot > 0 ? filename.slice(0, dot) : filename;
  const extension = dot > 0 ? filename.slice(dot + 1) : extensionFor(mediaType) ||
    /^(?:image|audio|video)\/([a-z0-9]+)$/.exec(mediaType)?.[1] || (binary ? "bin" : "txt");
  const path = name + "." + extension;
  return { path, basename: path, name, extension, mimeType, contentType: binary ? "binary" : "text", data };
}

export async function mcpOutputFiles(
  result: Record<string, unknown>, read: (uri: string) => Promise<McpAppResource[]>, extensionFor: (mime: string) => string,
) {
  const files: WorkflowMcpFile[] = [];
  const add = (resource: McpAppResource, suggestedName?: string) =>
    files.push(mcpOutputFile(resource, `mcp-file-${files.length + 1}`, extensionFor, suggestedName));
  for (const block of mcpContentBlocks(result)) {
    if (block.type === "image" || block.type === "audio") add({ mimeType: block.mimeType, blob: block.data });
    else if (block.type === "resource" && block.resource) add(block.resource);
    else if (block.type === "resource_link" && block.uri) {
      const contents = await read(block.uri);
      if (!contents.length) throw new Error(`No resource contents returned for ${block.uri}`);
      for (const resource of contents) {
        add({ ...resource, mimeType: resource.mimeType || block.mimeType }, contents.length === 1 ? block.name : undefined);
      }
    }
  }
  return files;
}
