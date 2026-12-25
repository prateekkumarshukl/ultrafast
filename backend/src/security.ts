import dns from "node:dns/promises";
import net from "node:net";
import ipaddr from "ipaddr.js";

const allowedProtocols = new Set(["http:", "https:"]);
export function parseMediaUrl(input: unknown): URL {
  if (typeof input !== "string" || input.length > 4096) throw new Error("Enter a valid media URL.");
  let url: URL;
  try { url = new URL(input); } catch { throw new Error("Enter a valid absolute URL."); }
  if (!allowedProtocols.has(url.protocol)) throw new Error("Only HTTP and HTTPS media URLs are supported.");
  if (url.username || url.password) throw new Error("URLs containing embedded credentials are not allowed.");
  if (url.port && !["80", "443", "8080", "8443"].includes(url.port)) throw new Error("This destination port is not allowed.");
  if (url.hostname === "localhost" || url.hostname.endsWith(".localhost") || url.hostname.endsWith(".local")) throw new Error("Private network destinations are not allowed.");
  return url;
}
function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  const parsed = ipaddr.parse(address);
  return parsed.range() === "unicast";
}
export async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (!isPublicAddress(host)) throw new Error("Private or reserved network destinations are blocked.");
    return;
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length || records.some(r => !isPublicAddress(r.address))) throw new Error("The URL resolves to a private or reserved network address.");
}
export function safeFilename(input: string, extension: string): string {
  const base = input.normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/^[-_.]+|[-_.]+$/g, "").slice(0, 100) || "media";
  const ext = extension.replace(/[^a-z0-9]/gi, "").toLowerCase() || "mkv";
  return `${base}.${ext}`;
}
