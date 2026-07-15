async function requestJson(endpoint, payload, fallbackMessage, badJsonCode) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Object.assign(new Error(fallbackMessage.nonJson), {
      code: badJsonCode,
      details: text.slice(0, 400),
    });
  }

  if (!response.ok || !data.ok) {
    throw Object.assign(new Error(data.error || fallbackMessage.failed), {
      code: data.code || badJsonCode,
      details: data.details,
    });
  }

  return data;
}

async function requestControl(endpoint, method = "GET") {
  const response = await fetch(endpoint, {
    method,
    headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
    body: method === "POST" ? "{}" : undefined,
  });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Object.assign(new Error("服务返回了非 JSON 内容。"), { code: "BAD_RESPONSE" });
  }
  if (!response.ok || !data.ok) {
    throw Object.assign(new Error(data.error || "请求失败。"), { code: data.code || "REQUEST_FAILED" });
  }
  return data;
}

export function requestSession() {
  return requestControl("/api/session");
}

export function requestXhsAuthStatus(refresh = false) {
  return requestControl(`/api/xhs/auth/status${refresh ? "?refresh=1" : ""}`);
}

export function requestXhsAuthStart() {
  return requestControl("/api/xhs/auth/start", "POST");
}

export function requestXhsLogout() {
  return requestControl("/api/xhs/auth/logout", "POST");
}

export async function requestCodexGeneration(payload) {
  return requestJson(
    "/api/codex/generate",
    payload,
    {
      nonJson: "本地生成服务返回了非 JSON 内容。",
      failed: "Codex CLI 生成失败。",
    },
    "CODEX_BAD_JSON",
  );
}

export async function requestCloudGeneration(payload) {
  return requestJson(
    "/api/cloud/generate",
    payload,
    {
      nonJson: "云端文本 API 返回了非 JSON 内容。",
      failed: "云端文本 API 生成失败。",
    },
    "API_BAD_JSON",
  );
}

export async function requestCodexDecision(payload) {
  return requestJson(
    "/api/codex/decide",
    payload,
    {
      nonJson: "本地决策服务返回了非 JSON 内容。",
      failed: "Codex CLI 决策失败。",
    },
    "CODEX_BAD_JSON",
  );
}

export async function requestCloudDecision(payload) {
  return requestJson(
    "/api/cloud/decide",
    payload,
    {
      nonJson: "云端文本 API 返回了非 JSON 内容。",
      failed: "云端文本 API 决策失败。",
    },
    "API_BAD_JSON",
  );
}

export async function requestCodexCoverImage(payload) {
  return requestJson(
    "/api/codex/cover-image",
    payload,
    {
      nonJson: "本地封面图服务返回了非 JSON 内容。",
      failed: "Codex CLI 封面图生成失败。",
    },
    "CODEX_BAD_JSON",
  );
}

export async function requestCloudCoverImage(payload) {
  return requestJson(
    "/api/cloud/cover-image",
    payload,
    {
      nonJson: "云端图片 API 返回了非 JSON 内容。",
      failed: "云端图片 API 生成失败。",
    },
    "API_BAD_JSON",
  );
}

export async function requestXhsSearch(payload) {
  return requestJson(
    "/api/xhs/search",
    payload,
    {
      nonJson: "小红书搜索服务返回了非 JSON 内容。",
      failed: "小红书热门内容搜索失败。",
    },
    "XHS_BAD_JSON",
  );
}
