import assert from "node:assert/strict";
import test from "node:test";

import { createProjectDocument, parseProjectDocument } from "../../src/projectFile.js";

const defaults = {
  text: { provider: "cloud", modelName: "text-model", apiKey: "", baseUrl: "https://api.example/v1" },
  image: { provider: "cloud", modelName: "image-model", apiKey: "", baseUrl: "https://api.example/v1" },
};

test("project export never includes provider API keys", () => {
  const document = createProjectDocument({
    defaultModelConfig: defaults,
    modelConfig: {
      text: { ...defaults.text, apiKey: "text-secret" },
      image: { ...defaults.image, apiKey: "image-secret" },
    },
  });
  const json = JSON.stringify(document);
  assert.doesNotMatch(json, /text-secret|image-secret/);
});

test("project import clears keys even when a crafted file contains them", () => {
  const document = createProjectDocument({ defaultModelConfig: defaults, modelConfig: defaults });
  document.project.modelConfig.text.apiKey = "crafted-secret";
  const parsed = parseProjectDocument(JSON.stringify(document), defaults);
  assert.equal(parsed.modelConfig.text.apiKey, "");
});

test("project parser rejects unrelated JSON", () => {
  assert.throws(() => parseProjectDocument("{}", defaults), /不是受支持/);
});
