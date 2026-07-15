import { spawn } from "node:child_process";

const MAX_OUTPUT_CHARS = 48_000;
const STATUS_TIMEOUT_MS = 45_000;

let activeLoginProcess = null;
let loginState = {
  state: "idle",
  output: "",
  code: "",
  startedAt: "",
  finishedAt: "",
};

export function sanitizeXhsOutput(value) {
  return String(value ?? "")
    .replace(/\u001b\[[0-9;]*m/g, "")
    .replace(/(a1|web_session|web_session_sec|id_token|xsec_token)(["'=:\s]+)[^\s,;"']+/gi, "$1$2[redacted]")
    .replace(/Cookie:\s*[^\r\n]+/gi, "Cookie: [redacted]")
    .slice(-MAX_OUTPUT_CHARS);
}

function commandPath() {
  return process.env.XHS_CLI_COMMAND || "xhs";
}

function childEnvironment() {
  return {
    ...process.env,
    NO_COLOR: "1",
    PYTHONUNBUFFERED: "1",
  };
}

function publicLoginState() {
  return { ...loginState };
}

function appendOutput(chunk) {
  loginState = {
    ...loginState,
    output: sanitizeXhsOutput(loginState.output + String(chunk ?? "")),
  };
}

function runFixedCommand(args, timeoutMs = STATUS_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const child = spawn(commandPath(), args, {
      env: childEnvironment(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGTERM");
      reject(new Error("xhs CLI 请求超时。"));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout = sanitizeXhsOutput(stdout + chunk.toString("utf8"));
    });
    child.stderr.on("data", (chunk) => {
      stderr = sanitizeXhsOutput(stderr + chunk.toString("utf8"));
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

export function getXhsLoginState() {
  return publicLoginState();
}

export async function refreshXhsLoginState() {
  if (activeLoginProcess) return publicLoginState();
  try {
    const result = await runFixedCommand(["status", "--json"]);
    let payload = null;
    try {
      payload = JSON.parse(result.stdout.trim());
    } catch {
      payload = null;
    }
    const authenticated = result.code === 0 && payload?.ok === true;
    loginState = {
      state: authenticated ? "authenticated" : "signed_out",
      output: authenticated ? "小红书登录态有效。" : "尚未登录小红书，请发起扫码登录。",
      code: authenticated ? "" : "XHS_AUTH_REQUIRED",
      startedAt: "",
      finishedAt: new Date().toISOString(),
    };
  } catch (error) {
    loginState = {
      state: "error",
      output: sanitizeXhsOutput(error?.message || "无法检查小红书登录状态。"),
      code: "XHS_CLI_UNAVAILABLE",
      startedAt: "",
      finishedAt: new Date().toISOString(),
    };
  }
  return publicLoginState();
}

export function startXhsQrLogin() {
  if (activeLoginProcess) return publicLoginState();

  loginState = {
    state: "running",
    output: "正在创建小红书登录二维码…\n",
    code: "",
    startedAt: new Date().toISOString(),
    finishedAt: "",
  };

  const child = spawn(commandPath(), ["login", "--qrcode", "--json"], {
    env: childEnvironment(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  activeLoginProcess = child;

  child.stdout.on("data", (chunk) => appendOutput(chunk.toString("utf8")));
  child.stderr.on("data", (chunk) => appendOutput(chunk.toString("utf8")));
  child.on("error", (error) => {
    appendOutput(`\n${error.message}`);
    loginState = {
      ...loginState,
      state: "error",
      code: "XHS_CLI_UNAVAILABLE",
      finishedAt: new Date().toISOString(),
    };
    activeLoginProcess = null;
  });
  child.on("close", (code) => {
    loginState = {
      ...loginState,
      state: code === 0 ? "authenticated" : "error",
      code: code === 0 ? "" : "XHS_LOGIN_FAILED",
      finishedAt: new Date().toISOString(),
    };
    if (code === 0 && !loginState.output.includes("登录态")) {
      appendOutput("\n小红书扫码登录成功，登录态已安全保存。\n");
    }
    activeLoginProcess = null;
  });

  return publicLoginState();
}

export async function logoutXhs() {
  if (activeLoginProcess) {
    activeLoginProcess.kill("SIGTERM");
    activeLoginProcess = null;
  }
  const result = await runFixedCommand(["logout", "--json"]);
  loginState = {
    state: result.code === 0 ? "signed_out" : "error",
    output: result.code === 0 ? "已退出小红书，保存的登录态已删除。" : sanitizeXhsOutput(result.stderr || result.stdout),
    code: result.code === 0 ? "" : "XHS_LOGOUT_FAILED",
    startedAt: "",
    finishedAt: new Date().toISOString(),
  };
  return publicLoginState();
}
