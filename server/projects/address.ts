import type { IncomingHttpHeaders } from "node:http";
import { BlockList, isIP } from "node:net";

// https://www.cloudflare.com/ips/. If Cloudflare adds a range, visitors through it share one address here until it is listed.
const CLOUDFLARE = [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
  "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
];
const cloudflare = new BlockList();
for (const range of CLOUDFLARE) {
  const [start, bits] = range.split("/");
  cloudflare.addSubnet(start, Number(bits), start.includes(":") ? "ipv6" : "ipv4");
}

const plain = (address: string) => address.trim().replace(/^::ffff:(?=\d+\.)/i, "");

/**
 * Who is asking. The proxy in front (nginx, README "Deploying to Lightsail") adds the address that connected to it at the end of X-Forwarded-For. Cloudflare's own header is
 * believed only when that was Cloudflare, because anyone who reaches the server directly can write whatever they like there.
 */
export function visitorAddress(headers: IncomingHttpHeaders, socket = ""): string {
  const forwarded = [headers["x-forwarded-for"] ?? ""].flat().join(",");
  const connected = plain(forwarded.split(",").at(-1) || socket);
  const named = plain(String(headers["cf-connecting-ip"] ?? ""));
  const family = isIP(connected);
  return family && isIP(named) && cloudflare.check(connected, family === 6 ? "ipv6" : "ipv4") ? named : connected;
}

/** One customer's network: an IPv4 address, or an IPv6 /48, since one IPv6 customer can have thousands of addresses to try from. */
export function networkOf(address: string): string {
  if (isIP(address) !== 6) return address;
  const start = address.split("::")[0].split(":");
  return `${[0, 1, 2].map((at) => parseInt(start[at] || "0", 16).toString(16)).join(":")}::/48`;
}
