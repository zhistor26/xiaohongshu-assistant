import { lookup as dnsLookup } from "node:dns/promises";
import net from "node:net";

const BLOCKED_HOST_SUFFIXES = [".local", ".internal", ".home", ".lan", ".localhost"];
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function normalizedHostname(value) {
  return String(value ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

function configuredPrivateHosts() {
  return new Set(
    String(process.env.ALLOWED_PRIVATE_API_HOSTS ?? "")
      .split(",")
      .map(normalizedHostname)
      .filter(Boolean),
  );
}

function isBlockedIpv4(address) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }

  const [a, b, c] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function mappedIpv4FromIpv6(address) {
  const lower = address.toLowerCase();
  if (!lower.startsWith("::ffff:")) return "";
  const tail = lower.slice(7);
  if (net.isIP(tail) === 4) return tail;
  const groups = tail.split(":");
  if (groups.length !== 2 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return "";
  const high = Number.parseInt(groups[0], 16);
  const low = Number.parseInt(groups[1], 16);
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}

function isBlockedIpv6(address) {
  const lower = address.toLowerCase().split("%")[0];
  const mapped = mappedIpv4FromIpv6(lower);
  if (mapped) return isBlockedIpv4(mapped);
  return (
    lower === "::" ||
    lower === "::1" ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    /^fe[89ab]/.test(lower) ||
    lower.startsWith("ff") ||
    lower.startsWith("2001:db8:") ||
    lower === "2001:db8::"
  );
}

export function isBlockedAddress(address) {
  const version = net.isIP(address);
  if (version === 4) return isBlockedIpv4(address);
  if (version === 6) return isBlockedIpv6(address);
  return true;
}

export async function validateRemoteUrl(
  input,
  {
    allowedPrivateHosts = configuredPrivateHosts(),
    lookup = dnsLookup,
  } = {},
) {
  let url;
  try {
    url = input instanceof URL ? new URL(input) : new URL(String(input ?? ""));
  } catch {
    throw new Error("API Base URL 不是合法 URL。");
  }

  if (!new Set(["http:", "https:"]).has(url.protocol)) {
    throw new Error("API Base URL 只支持 http 或 https。");
  }
  if (url.username || url.password) {
    throw new Error("API Base URL 不能包含用户名或密码。");
  }

  const hostname = normalizedHostname(url.hostname);
  const privateHostAllowed = allowedPrivateHosts.has(hostname);
  if (!privateHostAllowed && url.protocol !== "https:") {
    throw new Error("第三方 API 默认只允许 HTTPS；私有服务需由管理员加入允许列表。");
  }

  if (!hostname || hostname === "localhost" || BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    if (!privateHostAllowed) throw new Error("API Base URL 不能指向本机或内部域名。");
  }

  if (!privateHostAllowed) {
    if (net.isIP(hostname)) {
      if (isBlockedAddress(hostname)) throw new Error("API Base URL 不能指向内网或保留地址。");
    } else {
      let addresses;
      try {
        addresses = await lookup(hostname, { all: true, verbatim: true });
      } catch {
        throw new Error("API Base URL 域名无法解析。");
      }
      if (!addresses.length || addresses.some((entry) => isBlockedAddress(entry.address))) {
        throw new Error("API Base URL 解析到了内网或保留地址。");
      }
    }
  }

  url.hash = "";
  return url;
}

export async function safeFetch(
  input,
  options = {},
  {
    maxRedirects = 3,
    allowedPrivateHosts = configuredPrivateHosts(),
    lookup = dnsLookup,
    fetchImpl = fetch,
  } = {},
) {
  let currentUrl = await validateRemoteUrl(input, { allowedPrivateHosts, lookup });
  let method = String(options.method ?? "GET").toUpperCase();
  let body = options.body;

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const response = await fetchImpl(currentUrl, {
      ...options,
      method,
      body,
      redirect: "manual",
    });
    if (!REDIRECT_STATUSES.has(response.status)) return response;

    const location = response.headers.get("location");
    if (!location || redirectCount === maxRedirects) {
      throw new Error("第三方 API 重定向次数过多或缺少目标地址。");
    }
    const nextUrl = await validateRemoteUrl(new URL(location, currentUrl), { allowedPrivateHosts, lookup });
    if (nextUrl.origin !== currentUrl.origin) {
      throw new Error("第三方 API 不允许跨站重定向，以免泄露访问凭据。");
    }
    currentUrl = nextUrl;
    if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === "POST")) {
      method = "GET";
      body = undefined;
    }
  }

  throw new Error("第三方 API 重定向失败。");
}

export async function readResponseBytes(response, maxBytes) {
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > maxBytes) throw new Error("第三方服务响应体过大。");

  const chunks = [];
  let total = 0;
  for await (const chunk of response.body ?? []) {
    const bytes = Buffer.from(chunk);
    total += bytes.length;
    if (total > maxBytes) {
      throw new Error("第三方服务响应体过大。");
    }
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, total);
}
