import {
  runCoverImagegen,
  serveGeneratedCover,
  validateCoverImageRequest,
} from "./coverImage.mjs";
import {
  runCloudCoverImage,
  runCloudDecision,
  runCloudGeneration,
} from "./cloudProvider.mjs";
import { buildCodexPrompt, buildDecisionPrompt } from "./prompts.mjs";
import { runCodex } from "./runCodex.mjs";
import {
  CodexApiError,
  normalizeDecisionResult,
  normalizeCodexItems,
  parseJsonFromCodex,
  validateDecisionRequest,
  validateRequest,
} from "./validation.mjs";
import {
  runXhsSearch,
  validateXhsSearchRequest,
} from "../xhs/runXhs.mjs";
import {
  getXhsLoginState,
  logoutXhs,
  refreshXhsLoginState,
  startXhsQrLogin,
} from "../xhs/authManager.mjs";

const MAX_BODY_BYTES = 128 * 1024;

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function lazyCatIdentity(req) {
  const trustHeaders = String(process.env.TRUST_LAZYCAT_HEADERS ?? "").toLowerCase() === "true";
  if (!trustHeaders) {
    return { id: "local-development", role: "ADMIN", lazycat: false };
  }

  const id = String(req.headers["x-hc-user-id"] ?? "").trim().slice(0, 128);
  const role = String(req.headers["x-hc-user-role"] ?? "").trim().toUpperCase();
  if (!id) {
    throw new CodexApiError("AUTH_REQUIRED", "请先通过懒猫微服登录。", 401);
  }
  if (role !== "ADMIN") {
    throw new CodexApiError("ADMIN_REQUIRED", "本应用仅允许懒猫管理员访问。", 403);
  }
  return { id, role, lazycat: true };
}

async function readJsonBody(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk.toString("utf8");
    if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
      throw new CodexApiError("BAD_REQUEST", "请求体过大。");
    }
  }

  try {
    return JSON.parse(body || "{}");
  } catch {
    throw new CodexApiError("BAD_REQUEST", "请求体不是合法 JSON。");
  }
}

function serializeError(error) {
  if (error instanceof CodexApiError) {
    return {
      status: error.status,
      payload: {
        ok: false,
        code: error.code,
        error: error.message,
        details: error.details,
      },
    };
  }

  return {
    status: 500,
    payload: {
      ok: false,
      code: "INTERNAL_ERROR",
      error: process.env.NODE_ENV === "production"
        ? "服务发生内部错误，请稍后重试。"
        : error?.message || "本地生成服务发生未知错误。",
    },
  };
}

export function codexGenerateMiddleware() {
  return async (req, res, next) => {
    const requestUrl = new URL(req.url ?? "/", "http://localhost");
    if (requestUrl.pathname === "/api/health") {
      sendJson(res, 200, { ok: true, status: "healthy" });
      return;
    }

    if (requestUrl.pathname.startsWith("/generated/covers/")) {
      try {
        lazyCatIdentity(req);
        await serveGeneratedCover(requestUrl, res, next);
      } catch (error) {
        const serialized = serializeError(error);
        sendJson(res, serialized.status, serialized.payload);
      }
      return;
    }

    const handledPath = new Set([
      "/api/session",
      "/api/xhs/auth/status",
      "/api/xhs/auth/start",
      "/api/xhs/auth/logout",
      "/api/codex/generate",
      "/api/codex/decide",
      "/api/codex/cover-image",
      "/api/cloud/generate",
      "/api/cloud/decide",
      "/api/cloud/cover-image",
      "/api/xhs/search",
    ]);

    if (!handledPath.has(requestUrl.pathname)) {
      next();
      return;
    }

    try {
      const identity = lazyCatIdentity(req);

      if (requestUrl.pathname === "/api/session") {
        if (req.method !== "GET") {
          sendJson(res, 405, { ok: false, code: "METHOD_NOT_ALLOWED", error: "Only GET is supported." });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          user: { id: identity.id, role: identity.role },
          runtime: { lazycat: identity.lazycat, localCliAvailable: !identity.lazycat },
        });
        return;
      }

      if (requestUrl.pathname === "/api/xhs/auth/status") {
        if (req.method !== "GET") {
          sendJson(res, 405, { ok: false, code: "METHOD_NOT_ALLOWED", error: "Only GET is supported." });
          return;
        }
        const state = requestUrl.searchParams.get("refresh") === "1"
          ? await refreshXhsLoginState()
          : getXhsLoginState();
        sendJson(res, 200, { ok: true, auth: state });
        return;
      }

      if (requestUrl.pathname === "/api/xhs/auth/start") {
        if (req.method !== "POST") {
          sendJson(res, 405, { ok: false, code: "METHOD_NOT_ALLOWED", error: "Only POST is supported." });
          return;
        }
        sendJson(res, 202, { ok: true, auth: startXhsQrLogin() });
        return;
      }

      if (requestUrl.pathname === "/api/xhs/auth/logout") {
        if (req.method !== "POST") {
          sendJson(res, 405, { ok: false, code: "METHOD_NOT_ALLOWED", error: "Only POST is supported." });
          return;
        }
        sendJson(res, 200, { ok: true, auth: await logoutXhs() });
        return;
      }

      if (req.method !== "POST") {
        sendJson(res, 405, {
          ok: false,
          code: "METHOD_NOT_ALLOWED",
          error: "Only POST is supported.",
        });
        return;
      }

      const payload = await readJsonBody(req);

      if (requestUrl.pathname === "/api/xhs/search") {
        const searchPayload = validateXhsSearchRequest(payload);
        const searchResult = await runXhsSearch(searchPayload);

        sendJson(res, 200, {
          ok: true,
          kind: "xhsSearch",
          items: searchResult.items,
          hasMore: searchResult.hasMore,
          commandPreview: searchResult.commandPreview,
          durationMs: searchResult.durationMs,
          generatedAt: new Date().toISOString(),
        });
        return;
      }

      if (requestUrl.pathname === "/api/codex/cover-image") {
        validateCoverImageRequest(payload);
        const codexResult = await runCoverImagegen(payload);

        sendJson(res, 200, {
          ok: true,
          kind: "coverImage",
          image: codexResult.image,
          raw: codexResult.raw,
          commandPreview: codexResult.commandPreview,
          durationMs: codexResult.durationMs,
          generatedAt: new Date().toISOString(),
        });
        return;
      }

      if (requestUrl.pathname === "/api/cloud/cover-image") {
        validateCoverImageRequest(payload);
        const cloudResult = await runCloudCoverImage(payload);

        sendJson(res, 200, {
          ok: true,
          kind: "coverImage",
          image: cloudResult.image,
          raw: cloudResult.raw,
          commandPreview: cloudResult.commandPreview,
          durationMs: cloudResult.durationMs,
          generatedAt: new Date().toISOString(),
        });
        return;
      }

      if (requestUrl.pathname === "/api/cloud/decide") {
        validateDecisionRequest(payload);
        const cloudResult = await runCloudDecision(payload);

        sendJson(res, 200, {
          ok: true,
          kind: "decision",
          decisionKind: payload.decisionKind,
          selectedIds: cloudResult.selectedIds,
          reason: cloudResult.reason,
          raw: cloudResult.raw,
          commandPreview: cloudResult.commandPreview,
          durationMs: cloudResult.durationMs,
          generatedAt: new Date().toISOString(),
        });
        return;
      }

      if (requestUrl.pathname === "/api/codex/decide") {
        validateDecisionRequest(payload);
        const prompt = buildDecisionPrompt(payload);
        const codexResult = await runCodex({
          prompt,
          modelName: payload.modelName,
        });
        const parsed = parseJsonFromCodex(codexResult.raw);
        const decision = normalizeDecisionResult(parsed, payload);

        sendJson(res, 200, {
          ok: true,
          kind: "decision",
          decisionKind: payload.decisionKind,
          selectedIds: decision.selectedIds,
          reason: decision.reason,
          raw: codexResult.raw,
          commandPreview: codexResult.commandPreview,
          durationMs: codexResult.durationMs,
          generatedAt: new Date().toISOString(),
        });
        return;
      }

      validateRequest(payload);

      if (requestUrl.pathname === "/api/cloud/generate") {
        const cloudResult = await runCloudGeneration(payload);

        sendJson(res, 200, {
          ok: true,
          kind: payload.kind,
          items: cloudResult.items,
          raw: cloudResult.raw,
          commandPreview: cloudResult.commandPreview,
          durationMs: cloudResult.durationMs,
          generatedAt: new Date().toISOString(),
        });
        return;
      }

      const prompt = buildCodexPrompt(payload);
      const codexResult = await runCodex({
        prompt,
        modelName: payload.modelName,
      });
      const parsed = parseJsonFromCodex(codexResult.raw);
      const items = normalizeCodexItems(payload.kind, parsed, payload);

      sendJson(res, 200, {
        ok: true,
        kind: payload.kind,
        items,
        raw: codexResult.raw,
        commandPreview: codexResult.commandPreview,
        durationMs: codexResult.durationMs,
        generatedAt: new Date().toISOString(),
      });
    } catch (error) {
      const { status, payload } = serializeError(error);
      sendJson(res, status, payload);
    }
  };
}
