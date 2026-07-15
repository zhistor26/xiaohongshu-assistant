export const PROJECT_FILE_EXTENSION = ".mintatelier";
export const PROJECT_FILE_MIME = "application/vnd.mint-atelier.project+json";
const PROJECT_TYPE = "mint-atelier-project";
const PROJECT_SCHEMA_VERSION = 1;
const MAX_PROJECT_BYTES = 25 * 1024 * 1024;

function plainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function limitedString(value, maxLength = 20_000) {
  return typeof value === "string" ? value.slice(0, maxLength) : "";
}

function limitedArray(value, maxLength = 100) {
  return Array.isArray(value) ? value.slice(0, maxLength) : [];
}

function safeModelChannel(value, fallback) {
  const source = plainObject(value);
  const provider = source.provider === "cloud" ? "cloud" : "local";
  return {
    provider,
    modelName: limitedString(source.modelName, 200) || fallback.modelName,
    apiKey: "",
    baseUrl: provider === "cloud" ? limitedString(source.baseUrl, 2_000) : "",
  };
}

export function projectModelConfig(value, fallback) {
  const source = plainObject(value);
  const safeFallback = {
    text: plainObject(fallback?.text),
    image: plainObject(fallback?.image),
  };
  return {
    text: safeModelChannel(source.text, { modelName: safeFallback.text.modelName || "text-model" }),
    image: safeModelChannel(source.image, { modelName: safeFallback.image.modelName || "image-model" }),
  };
}

function safeCoverImage(value) {
  const source = plainObject(value);
  const src = limitedString(source.src, MAX_PROJECT_BYTES);
  if (!src || (!src.startsWith("data:image/png;base64,") && !/^\/generated\/covers\/cover-[a-z0-9.-]+\.png$/i.test(src))) {
    return null;
  }
  return {
    promptId: limitedString(source.promptId, 300),
    src,
    alt: limitedString(source.alt, 500),
    title: limitedString(source.title, 300),
    createdAt: limitedString(source.createdAt, 100),
    generatedAt: limitedString(source.generatedAt, 100),
  };
}

export function createProjectDocument(state) {
  const source = plainObject(state);
  return {
    type: PROJECT_TYPE,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    project: {
      persona: limitedString(source.persona),
      keyword: limitedString(source.keyword, 1_000),
      writingBrief: limitedString(source.writingBrief),
      modelConfig: projectModelConfig(source.modelConfig, source.defaultModelConfig),
      searchResults: limitedArray(source.searchResults),
      selectedSearchIds: limitedArray(source.selectedSearchIds),
      ragItems: limitedArray(source.ragItems),
      topics: limitedArray(source.topics),
      selectedTopicId: limitedString(source.selectedTopicId, 300) || null,
      drafts: limitedArray(source.drafts),
      selectedDraftId: limitedString(source.selectedDraftId, 300) || null,
      prompts: limitedArray(source.prompts),
      selectedPromptId: limitedString(source.selectedPromptId, 300) || null,
      coverImage: safeCoverImage(source.coverImage),
    },
  };
}

export function parseProjectDocument(text, defaultModelConfig) {
  if (typeof text !== "string" || new TextEncoder().encode(text).length > MAX_PROJECT_BYTES) {
    throw new Error("项目文件超过 25 MB 限制。");
  }
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    throw new Error("项目文件不是合法 JSON。");
  }
  if (document?.type !== PROJECT_TYPE || document?.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    throw new Error("不是受支持的薄荷工坊项目文件。");
  }

  const source = plainObject(document.project);
  return {
    persona: limitedString(source.persona),
    keyword: limitedString(source.keyword, 1_000),
    writingBrief: limitedString(source.writingBrief),
    modelConfig: projectModelConfig(source.modelConfig, defaultModelConfig),
    searchResults: limitedArray(source.searchResults),
    selectedSearchIds: limitedArray(source.selectedSearchIds),
    ragItems: limitedArray(source.ragItems),
    topics: limitedArray(source.topics),
    selectedTopicId: limitedString(source.selectedTopicId, 300) || null,
    drafts: limitedArray(source.drafts),
    selectedDraftId: limitedString(source.selectedDraftId, 300) || null,
    prompts: limitedArray(source.prompts),
    selectedPromptId: limitedString(source.selectedPromptId, 300) || null,
    coverImage: safeCoverImage(source.coverImage),
  };
}

export async function readProjectFile(file, defaultModelConfig) {
  if (!file || typeof file.text !== "function") throw new Error("没有选择项目文件。");
  if (Number(file.size ?? 0) > MAX_PROJECT_BYTES) throw new Error("项目文件超过 25 MB 限制。");
  return parseProjectDocument(await file.text(), defaultModelConfig);
}

function normalizedDrivePath(value) {
  let path = String(value ?? "").trim().replace(/^\/_lzc\/files\/home(?=\/|$)/, "");
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.includes("\0") || path.includes("\\") || path.split("/").includes("..")) {
    throw new Error("应用关联文件路径无效。");
  }
  return path.split("/").map((segment, index) => index === 0 ? "" : encodeURIComponent(segment)).join("/");
}

export async function readAssociatedProject(path, defaultModelConfig) {
  const response = await fetch(`/_lzc/files/home${normalizedDrivePath(path)}`, {
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error(`读取懒猫网盘项目失败：HTTP ${response.status}`);
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_PROJECT_BYTES) throw new Error("项目文件超过 25 MB 限制。");
  return parseProjectDocument(await response.text(), defaultModelConfig);
}

export async function coverImageAsDataUrl(coverImage) {
  if (!coverImage?.src || String(coverImage.src).startsWith("data:")) return coverImage ?? null;
  const response = await fetch(coverImage.src, { credentials: "same-origin" });
  if (!response.ok) return coverImage;
  const blob = await response.blob();
  if (blob.size > 20 * 1024 * 1024) return coverImage;
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error("封面图读取失败。"));
    reader.readAsDataURL(blob);
  });
  return { ...coverImage, src: dataUrl };
}

export async function saveProjectDocument(document, suggestedName) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const blob = new Blob([json], { type: PROJECT_FILE_MIME });
  const filename = `${suggestedName || "mint-atelier-project"}${PROJECT_FILE_EXTENSION}`;

  if (typeof window.showSaveFilePicker === "function") {
    const handle = await window.showSaveFilePicker({
      suggestedName: filename,
      types: [{
        description: "薄荷工坊项目",
        accept: { [PROJECT_FILE_MIME]: [PROJECT_FILE_EXTENSION] },
      }],
    });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return filename;
  }

  const url = URL.createObjectURL(blob);
  const anchor = documentGlobal().createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return filename;
}

function documentGlobal() {
  return window.document;
}
