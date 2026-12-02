import { test } from "vitest";
import { assertEquals } from "../testing/assert";
import {
  chatModelChoices,
  cliSessionIdsAfterTurn,
  usesNativeCliSession,
  configuredModelOptions,
  configuredChatProviders,
  configuredEmbeddingProviders,
  defaultChatSettings,
  defaultRAGSetting,
  defaultSpeechSettings,
  getOpenRouterAPIKey,
  loadChatSettings,
  loadSpeechSettings,
  localLLMFrameworks,
  newModelProfile,
  resolveRAGSetting,
  selectConfiguredModel,
  selectModelProfile,
  selectSpeechEndpoint,
  updateModelProfile,
  activeChatModelOptions,
  assertChatModelEnabled,
  syncActiveModelProfile,
} from "./settings.ts";
import { expect } from "vitest";

test("Chat lists only the active provider and never re-enables an unchecked model", () => {
  const first = { ...newModelProfile(), id: "first", apiKey: "key", availableModels: ["gpt-6.1-sol", "gpt-6.1-terra"], enabledModels: ["gpt-6.1-sol"], modelsVerified: true, model: "gpt-6.1-sol" };
  const second = { ...newModelProfile("gemini"), id: "second", apiKey: "other-key", availableModels: ["gemini-test"], enabledModels: ["gemini-test"], modelsVerified: true, model: "gemini-test" };
  const selected = selectModelProfile({ ...defaultChatSettings, modelProfiles: [first, second] }, first.id);
  expect(activeChatModelOptions(selected).map(item => item.model)).toEqual(["gpt-6.1-sol"]);
  expect(configuredModelOptions(selected).map(item => item.model)).toEqual(["gpt-6.1-sol", "gemini-test"]);
  expect(() => assertChatModelEnabled(selected)).not.toThrow();
  const removed = updateModelProfile(selected, first.id, { enabledModels: [] });
  expect(syncActiveModelProfile(removed).modelProfiles[0].enabledModels).toEqual([]);
  expect(activeChatModelOptions(removed)).toEqual([]);
  expect(() => assertChatModelEnabled(removed)).toThrow("Verify");
  const changed = updateModelProfile(selected, first.id, { apiKey: "replacement" });
  expect(changed.modelProfiles[0].modelsVerified).toBe(false);
  expect(activeChatModelOptions(changed)).toEqual([]);
  expect(() => assertChatModelEnabled({ ...selected, apiKey: "" })).toThrow("Unlock");
});

test("Jev OpenRouter mode never silently falls back to a direct key", () => {
  const resolved = resolveRAGSetting({ ...defaultChatSettings, jevUseOpenRouter: true, jevApiKey: "direct-key", jevRagFilterEnabled: true }, defaultRAGSetting);
  expect(resolved.jevUseOpenRouter).toBe(true);
  expect(resolved.jevApiKey).toBe("");
  expect(resolveRAGSetting({ ...defaultChatSettings, jevRagFilterEnabled: true }, { ...defaultRAGSetting, jevRagFilterEnabled: false }).jevRagFilterEnabled).toBe(false);
});

test("speech settings keep browser as default and load compatible endpoints with an empty key", () => {
  assertEquals(
    loadChatSettings({ getItem: () => "{}" }).speech.provider,
    "browser",
  );
  const speech = loadChatSettings({
    getItem: () =>
      JSON.stringify({
        speech: {
          provider: "openai-compatible",
          baseUrl: "http://127.0.0.1:8080/v1",
          apiKey: "",
          model: "whisper",
        },
      }),
  }).speech;
  assertEquals(speech, {
    provider: "openai-compatible",
    baseUrl: "http://127.0.0.1:8080/v1",
    apiKey: "",
    model: "whisper",
    language: "auto",
    microphoneId: "",
    sendPhrase: "over",
    endpointType: "custom",
    shortcut: "",
    silenceSeconds: 3,
    questionPhrases: "question, question mark",
    newlinePhrases: "enter",
    exclamationPhrases: "exclamation",
    replacements: "",
    autoReadAloud: false,
    readAloudRate: 1,
  });
  assertEquals(
    loadChatSettings({ getItem: () => '{"speech":{"sendPhrase":""}}' }).speech
      .sendPhrase,
    "",
  );
});

test("read-aloud settings load with clamped values", () => {
  const loaded = loadSpeechSettings({
    autoReadAloud: true,
    readAloudRate: 99,
  });
  assertEquals(loaded.autoReadAloud, true);
  assertEquals(loaded.readAloudRate, 5);
  assertEquals(loadSpeechSettings({ readAloudRate: 0 }).readAloudRate, 0.5);
  assertEquals(loadSpeechSettings({ readAloudRate: NaN }).readAloudRate, 1);
  assertEquals(loadSpeechSettings({}).autoReadAloud, false);
});

test("speech settings restore the exact saved microphone selection", () => {
  const speech = loadChatSettings({
    getItem: () => '{"speech":{"provider":"live","microphoneId":"usb-mic"}}',
  }).speech;
  assertEquals(speech.microphoneId, "usb-mic");
  assertEquals(selectSpeechEndpoint(speech, "gemini-transcribe").microphoneId, "usb-mic");
  assertEquals(loadSpeechSettings(JSON.parse('{"microphoneId":null}')).microphoneId, "");
});

test("current OpenAI and Gemini model choices omit Gemini 2.5", () => {
  assertEquals(chatModelChoices.openai.includes("gpt-6-astra"), true);
  assertEquals(chatModelChoices.openai.includes("gpt-6.1-sol"), true);
  assertEquals(
    chatModelChoices.gemini.some((model) => model.includes("2.5")),
    false,
  );
  assertEquals(
    chatModelChoices.vertex.some((model) => model.includes("2.5")),
    false,
  );
});

test("Gemini defaults and legacy Flash settings follow GemiHub", () => {
  let stored = JSON.stringify({
    ...defaultChatSettings,
    provider: "gemini",
    model: "gemini-3.1-flash-lite",
  });
  const storage = {
    getItem: (key: string) =>
      key === "gemihub-desktop:chat-settings" ? stored : null,
  };
  assertEquals(loadChatSettings(storage).model, "gemini-3.5-flash-lite");
  for (
    const model of [
      "gemini-3.5-flash",
      "gemini-3.6-flash",
      "gemini-3.7-flash",
    ]
  ) {
    stored = JSON.stringify({
      ...defaultChatSettings,
      provider: "gemini",
      model,
    });
    assertEquals(loadChatSettings(storage).model, "gemini-3.8-flash");
  }
  assertEquals(defaultChatSettings.model, "gpt-5.5");
});

// A stored Gemini 2.x id would be sent as-is and rejected by the API, and it gets
// no reasoning control in the chat bar, so loading drops it for a current model.
test("stored Gemini 2.x models are migrated out of profiles on load", () => {
  const stored = JSON.stringify({
    ...defaultChatSettings,
    provider: "gemini",
    model: "gemini-2.5-pro",
    modelProfiles: [{
      id: "profile-gemini",
      name: "Gemini",
      provider: "gemini",
      endpoint: "https://generativelanguage.googleapis.com/v1beta",
      apiKey: "key",
      model: "gemini-2.5-pro",
      enabledModels: [
        "gemini-2.5-pro",
        "gemini-2.5-flash",
        "gemini-2.5-flash-lite",
        "gemini-3.8-flash",
      ],
      enabled: true,
    }],
    selectedModelProfileId: "profile-gemini",
  });
  const settings = loadChatSettings({
    getItem: (key: string) =>
      key === "gemihub-desktop:chat-settings" ? stored : null,
  });
  assertEquals(settings.model, "gemini-3.1-pro-preview");
  assertEquals(settings.modelProfiles[0].model, "gemini-3.1-pro-preview");
  // gemini-2.5-flash and gemini-3.8-flash collapse onto one entry.
  assertEquals(settings.modelProfiles[0].enabledModels, [
    "gemini-3.1-pro-preview",
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
  ]);
  assertEquals(
    configuredModelOptions(settings).some((option) =>
      option.model.includes("2.5")
    ),
    false,
  );
});

test("OpenAI reasoning effort defaults to provider behavior and validates stored values", () => {
  const storage = (value: string) => ({
    getItem: (key: string) =>
      key === "gemihub-desktop:chat-settings" ? value : null,
  });
  assertEquals(
    loadChatSettings(storage("{}")).openAIReasoningEffort,
    "default",
  );
  assertEquals(
    loadChatSettings(storage(JSON.stringify({ openAIReasoningEffort: "max" })))
      .openAIReasoningEffort,
    "max",
  );
  assertEquals(
    loadChatSettings(
      storage(JSON.stringify({ openAIReasoningEffort: "invalid" })),
    ).openAIReasoningEffort,
    "default",
  );
});

test("Gemini reasoning effort defaults to provider behavior and validates stored values", () => {
  const storage = (value: string) => ({
    getItem: (key: string) =>
      key === "gemihub-desktop:chat-settings" ? value : null,
  });
  assertEquals(
    loadChatSettings(storage("{}")).geminiReasoningEffort,
    "default",
  );
  assertEquals(
    loadChatSettings(storage(JSON.stringify({ geminiReasoningEffort: "high" })))
      .geminiReasoningEffort,
    "high",
  );
  assertEquals(
    loadChatSettings(
      storage(JSON.stringify({ geminiReasoningEffort: "invalid" })),
    ).geminiReasoningEffort,
    "default",
  );
});

test("multiple API and local profiles become distinct selectable models", () => {
  const cloud = {
    ...newModelProfile("openai"),
    id: "cloud",
    name: "OpenRouter",
    endpoint: "https://openrouter.ai/api/v1",
    enabledModels: ["model-a", "model-b"],
    availableModels: ["model-a", "model-b"],
    modelsVerified: true,
    model: "model-a",
  };
  const local = {
    ...newModelProfile("openai", true),
    id: "local",
    name: "Ollama",
    enabledModels: ["qwen3"],
    model: "qwen3",
  };
  const settings = selectModelProfile({
    ...defaultChatSettings,
    modelProfiles: [cloud, local],
  }, cloud.id);
  assertEquals(configuredModelOptions(settings).map((item) => item.label), [
    "OpenRouter — model-a",
    "OpenRouter — model-b",
    "Ollama — qwen3",
  ]);
  const selected = selectConfiguredModel(settings, "profile:local:qwen3");
  assertEquals({
    id: selected.selectedModelProfileId,
    endpoint: selected.endpoint,
    model: selected.model,
  }, { id: "local", endpoint: "http://127.0.0.1:11434/v1", model: "qwen3" });
});

test("OpenAI and OpenAI Compatible profiles have distinct defaults", () => {
  const official = newModelProfile("openai");
  const compatible = newModelProfile("openai", false, true);
  assertEquals({
    name: official.name,
    endpoint: official.endpoint,
    compatible: official.openAICompatible,
  }, {
    name: "OpenAI",
    endpoint: "https://api.openai.com/v1",
    compatible: false,
  });
  assertEquals({
    name: compatible.name,
    endpoint: compatible.endpoint,
    compatible: compatible.openAICompatible,
  }, {
    name: "OpenAI Compatible",
    endpoint: "",
    compatible: true,
  });
});

test("Local LLM frameworks expose the expected connection presets", () => {
  assertEquals(Object.keys(localLLMFrameworks), [
    "ollama",
    "lm-studio",
    "anythingllm",
    "vllm",
    "opencode",
  ]);
  assertEquals(
    localLLMFrameworks.anythingllm.endpoint,
    "http://127.0.0.1:3001/api/v1/openai",
  );
  assertEquals(
    localLLMFrameworks.opencode.endpoint,
    "http://127.0.0.1:4096",
  );
});

test("editing the active profile keeps type and credentials in sync", () => {
  const anthropic = {
    ...newModelProfile("anthropic"),
    id: "provider",
    model: "claude-sonnet-5",
    enabledModels: ["claude-sonnet-5"],
  };
  const selected = selectModelProfile({
    ...defaultChatSettings,
    modelProfiles: [anthropic],
  }, anthropic.id);
  const compatible = updateModelProfile(selected, anthropic.id, {
    provider: "openai",
    openAICompatible: true,
    endpoint: "https://example.test/v1",
    apiKey: "pasted-key",
    model: "custom-model",
  });
  assertEquals({
    provider: compatible.provider,
    endpoint: compatible.endpoint,
    apiKey: compatible.apiKey,
    profile: compatible.modelProfiles[0],
  }, {
    provider: "openai",
    endpoint: "https://example.test/v1",
    apiKey: "pasted-key",
    profile: {
      ...anthropic,
      provider: "openai",
      openAICompatible: true,
      endpoint: "https://example.test/v1",
      apiKey: "pasted-key",
      model: "",
      enabledModels: [],
      modelsVerified: false,
    },
  });
});

test("selecting a CLI clears the previous API model", () => {
  const settings = {
    ...defaultChatSettings,
    model: "gemini-3.8-flash",
    verifiedCliTypes: ["codex" as const],
  };
  const selected = selectConfiguredModel(settings, "cli:codex");
  assertEquals(
    {
      provider: selected.provider,
      cliType: selected.cliType,
      model: selected.model,
    },
    { provider: "cli", cliType: "codex", model: "" },
  );
});

test("RAG embeddings use AI provider credentials or isolated custom credentials", () => {
  const ai = resolveRAGSetting({
    ...defaultChatSettings,
    provider: "gemini",
    apiKey: "chat-key",
  }, { ...defaultRAGSetting, embeddingProvider: "gemini" });
  assertEquals(ai.embeddingApiKey, "chat-key");

  const custom = resolveRAGSetting(defaultChatSettings, {
    ...defaultRAGSetting,
    embeddingSource: "custom",
    embeddingProvider: "openai",
    embeddingBaseUrl: "http://localhost:11434/v1",
    embeddingApiKey: "custom-key",
  });
  assertEquals({
    provider: custom.embeddingProvider,
    url: custom.embeddingBaseUrl,
    key: custom.embeddingApiKey,
  }, {
    provider: "openai",
    url: "http://localhost:11434/v1",
    key: "custom-key",
  });
});

test("Jev RAG filtering resolves a configured OpenRouter key", () => {
  const profile = {
    ...newModelProfile("openai"),
    enabled: true,
    endpoint: "https://openrouter.ai/api/v1",
    apiKey: " router-key ",
  };
  const settings = {
    ...defaultChatSettings,
    modelProfiles: [profile],
    jevRagFilterEnabled: true,
    jevApiKey: "direct-key",
    jevUseOpenRouter: true,
  };
  assertEquals(getOpenRouterAPIKey(settings), "router-key");
  const resolved = resolveRAGSetting(settings, defaultRAGSetting);
  assertEquals({
    enabled: resolved.jevRagFilterEnabled,
    key: resolved.jevApiKey,
    openRouter: resolved.jevUseOpenRouter,
  }, { enabled: true, key: "router-key", openRouter: true });
});

test("speech service presets set OpenAI defaults and preserve legacy whisper settings", () => {
  const legacy = loadSpeechSettings({
    provider: "whisper-cpp",
    baseUrl: "http://127.0.0.1:8080",
    language: "ja",
    apiKey: "local-key",
  });
  assertEquals(legacy.provider, "openai-compatible");
  assertEquals(legacy.endpointType, "whisper-cpp");
  assertEquals(legacy.baseUrl, "http://127.0.0.1:8080");
  const openai = selectSpeechEndpoint(legacy, "openai");
  assertEquals(openai.baseUrl, "https://api.openai.com/v1");
  assertEquals(openai.model, "whisper-1");
  assertEquals(openai.apiKey, "");
  assertEquals(openai.language, "ja");
  const local = selectSpeechEndpoint({
    ...defaultSpeechSettings,
    apiKey: "cloud-key",
  }, "whisper-cpp");
  assertEquals(local.baseUrl, "http://127.0.0.1:8080");
  assertEquals(local.apiKey, "");
  assertEquals(
    selectSpeechEndpoint({ ...openai, apiKey: "openai-key" }, "openai").apiKey,
    "openai-key",
  );
  assertEquals(selectSpeechEndpoint(local, "custom").baseUrl, local.baseUrl);
  const edited = { ...local, baseUrl: "http://192.168.1.20:9090" };
  assertEquals(loadSpeechSettings(edited).baseUrl, "http://192.168.1.20:9090");
  assertEquals(loadSpeechSettings(edited).endpointType, "whisper-cpp");
});

test("Transcribe presets persist both backends without sharing API keys", () => {
  const gemini = selectSpeechEndpoint({
    ...defaultSpeechSettings,
    apiKey: "openai-secret",
  }, "gemini-transcribe");
  assertEquals(gemini.model, "gemini-3.5-transcribe");
  assertEquals(gemini.language, "auto");
  assertEquals(gemini.apiKey, "");
  assertEquals(loadSpeechSettings(gemini), gemini);
  const vertex = selectSpeechEndpoint({
    ...gemini,
    apiKey: "gemini-key",
    vertexProjectId: "my-project",
  }, "vertex-transcribe");
  assertEquals(vertex.apiKey, "");
  assertEquals(vertex.vertexProjectId, "my-project");
  assertEquals(vertex.model, "gemini-3.5-transcribe-preview");
  assertEquals(loadSpeechSettings(vertex), vertex);
  const openai = selectSpeechEndpoint(vertex, "openai");
  assertEquals(openai.model, "whisper-1");
  assertEquals(openai.language, "auto");
  assertEquals(
    selectSpeechEndpoint(
      { ...defaultSpeechSettings, language: "ja" },
      "gemini-transcribe",
    ).language,
    "ja-JP",
  );
});

test("old Cloud STT settings migrate to Transcribe without reusing Cloud STT credentials", () => {
  const migrated = loadSpeechSettings({
    provider: "openai-compatible",
    endpointType: "google-cloud",
    baseUrl: "https://speech.googleapis.com/v1",
    apiKey: "old-cloud-key",
    model: "default",
    language: "ja-JP",
    shortcut: "Ctrl+Space",
    silenceSeconds: 5,
  });
  assertEquals(migrated.endpointType, "gemini-transcribe");
  assertEquals(migrated.model, "gemini-3.5-transcribe");
  assertEquals(
    migrated.baseUrl,
    "https://generativelanguage.googleapis.com/v1beta",
  );
  assertEquals(migrated.apiKey, "");
  assertEquals(migrated.language, "ja-JP");
  assertEquals(migrated.shortcut, "Ctrl+Space");
  assertEquals(migrated.silenceSeconds, 5);
});

test("reranking is OFF unless selected and Gemini resolves only native Gemini keys", () => {
  const gemini = { ...newModelProfile("gemini"), id: "gemini", apiKey: "gemini-only", enabled: true };
  const jevSettings = { ...defaultChatSettings, jevApiKey: "jev-only", modelProfiles: [gemini] };
  expect(resolveRAGSetting(jevSettings, defaultRAGSetting).rerankProvider).toBe("off");
  expect(resolveRAGSetting(jevSettings, { ...defaultRAGSetting, rerankProvider: "gemini" }).geminiApiKey).toBe("gemini-only");
  const compatible = { ...gemini, openAICompatible: true };
  expect(resolveRAGSetting({ ...jevSettings, modelProfiles: [compatible] }, { ...defaultRAGSetting, rerankProvider: "gemini", embeddingProvider: "openai" }).geminiApiKey).toBe("");
  expect(loadChatSettings({ getItem: () => JSON.stringify({ ragSettings: { old: { topK: 7, jevRagFilterEnabled: true } } }) }).ragSettings.old.rerankProvider).toBe("off");
  expect(resolveRAGSetting(jevSettings, { ...defaultRAGSetting, hybridSearch: false }).hybridSearch).toBe(false);
});

test("Gemini embedding is available without enabling or verifying any Chat models", () => {
  const profile = { ...newModelProfile("gemini"), id: "gemini", apiKey: "gemini-key", enabled: true, modelsVerified: false, availableModels: [], enabledModels: [] };
  const settings = { ...defaultChatSettings, modelProfiles: [profile] };
  expect(configuredChatProviders(settings)).not.toContain("gemini");
  expect(configuredEmbeddingProviders(settings)).toContain("gemini");
  expect(resolveRAGSetting(settings, defaultRAGSetting).embeddingApiKey).toBe("gemini-key");
  expect(configuredEmbeddingProviders({ ...settings, modelProfiles: [{ ...profile, enabled: false }] })).not.toContain("gemini");
  expect(configuredEmbeddingProviders({ ...settings, modelProfiles: [{ ...profile, apiKey: "" }] })).not.toContain("gemini");
  expect(configuredEmbeddingProviders({ ...settings, modelProfiles: [{ ...profile, openAICompatible: true }] })).not.toContain("gemini");
});

test("saved locked Gemini connections remain selectable for RAG without Chat models", () => {
  const profile = { ...newModelProfile("gemini"), id: "gemini", apiKey: "", enabled: true };
  const settings = {
    ...defaultChatSettings,
    modelProfiles: [profile],
    encryptedCredentials: { '["modelProfiles","gemini","apiKey"]': "saved-key" },
  };
  expect(configuredEmbeddingProviders(settings)).toContain("gemini");
  expect(resolveRAGSetting(settings, defaultRAGSetting).embeddingApiKey).toBe("");
});

test("legacy Gemini embedding checkboxes are removed without enabling any Chat models", () => {
  const profile = {
    ...newModelProfile("gemini"), id: "gemini", apiKey: "key", modelsVerified: true,
    model: "gemini-embedding-2-preview",
    availableModels: ["gemini-embedding-2-preview", "gemini-chat", "text-embedding-004"],
    enabledModels: ["gemini-embedding-2-preview", "text-embedding-004"],
  };
  const settings = loadChatSettings({ getItem: () => JSON.stringify({
    provider: "gemini", model: profile.model, selectedModelProfileId: profile.id, apiKey: "key", modelProfiles: [profile],
  }) });
  expect(settings.modelProfiles[0].availableModels).toEqual(["gemini-chat"]);
  expect(settings.modelProfiles[0].enabledModels).toEqual([]);
  expect(settings.modelProfiles[0].model).toBe("");
  expect(settings.model).toBe("");
  expect(configuredModelOptions({ ...defaultChatSettings, modelProfiles: [profile] })).toEqual([]);
  expect(configuredEmbeddingProviders(settings)).toContain("gemini");
  const legacy = loadChatSettings({ getItem: () => JSON.stringify({ provider: "gemini", model: "gemini-embedding-2-preview", apiKey: "key" }) });
  expect(legacy.modelProfiles[0].enabledModels).toEqual([]);
  expect(legacy.model).toBe("");
  expect(configuredEmbeddingProviders(legacy)).toContain("gemini");
});

test("OpenAI and compatible embedding connections do not require checked Chat models", () => {
  for (const [local, compatible, endpoint] of [
    [false, false, "https://api.openai.com/v1"],
    [false, true, "https://embedding.example/v1"],
    [true, true, "http://127.0.0.1:11434/v1"],
  ] as const) {
    const profile = { ...newModelProfile("openai", local, compatible), id: "embedding", apiKey: "embedding-key", endpoint };
    const settings = { ...defaultChatSettings, provider: "cli" as const, modelProfiles: [profile] };
    const rag = { ...defaultRAGSetting, embeddingProvider: "openai" as const };
    expect(configuredChatProviders(settings)).not.toContain("openai");
    expect(configuredEmbeddingProviders(settings)).toContain("openai");
    expect(resolveRAGSetting(settings, rag)).toMatchObject({ embeddingApiKey: "embedding-key", embeddingBaseUrl: endpoint });
    expect(configuredEmbeddingProviders({ ...settings, modelProfiles: [{ ...profile, enabled: false }] })).not.toContain("openai");
    const locked = { ...settings, modelProfiles: [{ ...profile, apiKey: "" }], encryptedCredentials: { '["modelProfiles","embedding","apiKey"]': "saved-key" } };
    expect(configuredEmbeddingProviders(locked)).toContain("openai");
    expect(resolveRAGSetting(locked, rag).embeddingApiKey).toBe("");
  }
});

test("Vertex AI embedding selection does not depend on a Chat model", () => {
  const settings = { ...defaultChatSettings, provider: "vertex" as const, model: "", vertexProjectId: "project", vertexOAuthClientId: "client" };
  expect(configuredEmbeddingProviders(settings)).toContain("vertex");
  expect(resolveRAGSetting(settings, { ...defaultRAGSetting, embeddingProvider: "vertex" }).vertexProjectId).toBe("project");
});

test("saved OpenAI embedding model checkboxes are removed without enabling Chat", () => {
  const profile = {
    ...newModelProfile(), id: "openai", apiKey: "key", modelsVerified: true,
    model: "text-embedding-3-small",
    availableModels: ["text-embedding-3-small", "gpt-6.1-sol", "openai/text-embedding-3-large"],
    enabledModels: ["text-embedding-3-small", "openai/text-embedding-3-large"],
  };
  const settings = loadChatSettings({ getItem: () => JSON.stringify({
    provider: "openai", model: profile.model, selectedModelProfileId: profile.id, apiKey: "key", modelProfiles: [profile],
  }) });
  expect(settings.modelProfiles[0].availableModels).toEqual(["gpt-6.1-sol"]);
  expect(settings.modelProfiles[0].enabledModels).toEqual([]);
  expect(settings.model).toBe("");
  expect(configuredModelOptions({ ...defaultChatSettings, modelProfiles: [profile] })).toEqual([]);
  expect(configuredEmbeddingProviders(settings)).toContain("openai");
  expect(settings.modelProfiles[0].embeddingModels).toEqual(["text-embedding-3-small", "openai/text-embedding-3-large"]);
});

test("embedding model aliases stay available for RAG and never appear in Chat options", () => {
  const profile = {
    ...newModelProfile("openai", false, true), id: "compatible", apiKey: "key", modelsVerified: true,
    embeddingModels: ["custom-encoder"], availableModels: ["custom-encoder", "chat-model"],
    enabledModels: ["custom-encoder"], model: "custom-encoder",
  };
  const settings = loadChatSettings({ getItem: () => JSON.stringify({ provider: "openai", apiKey: "key", model: profile.model, selectedModelProfileId: profile.id, modelProfiles: [profile] }) });
  expect(settings.modelProfiles[0].availableModels).toEqual(["chat-model"]);
  expect(settings.modelProfiles[0].enabledModels).toEqual([]);
  expect(settings.modelProfiles[0].embeddingModels).toEqual(["custom-encoder"]);
  expect(settings.model).toBe("");
  expect(configuredModelOptions({ ...defaultChatSettings, modelProfiles: [profile] })).toEqual([]);
  const changed = updateModelProfile(settings, profile.id, { apiKey: "changed-key" });
  expect(changed.modelProfiles[0].embeddingModels).toEqual([]);
});

test("manually registered API IDs work before discovery and remain scoped to their provider", () => {
  const id = "vendor/experimental-chat";
  const profile = { ...newModelProfile("openai", false, true), id: "gateway",
    manualModels: [id], enabledModels: [id], model: id, apiKey: "test", endpoint: "https://gateway.test/v1" };
  const settings = selectModelProfile({ ...defaultChatSettings, modelProfiles: [profile] }, profile.id);
  expect(configuredModelOptions(settings).map(option => option.model)).toContain(id);
  expect(() => assertChatModelEnabled(settings)).not.toThrow();
  const changed = updateModelProfile(settings, profile.id, { endpoint: "https://other.test/v1" });
  expect(configuredModelOptions(changed)).toEqual([]);
});

test("chats resume Codex and Antigravity transcripts unless routing is on", () => {
  const base = { ...defaultChatSettings, provider: "cli" as const, chatHistoryLimit: null, chatRoutingEnabled: false };
  assertEquals(usesNativeCliSession({ ...base, cliType: "antigravity" }), true);
  assertEquals(usesNativeCliSession({ ...base, cliType: "codex" }), true);
  assertEquals(usesNativeCliSession({ ...base, cliType: "claude" }), false);
  // The limit shapes only the turn that starts a transcript.
  assertEquals(usesNativeCliSession({ ...base, cliType: "antigravity", chatHistoryLimit: 4 }), true);
  assertEquals(usesNativeCliSession({ ...base, cliType: "antigravity", chatRoutingEnabled: true }), false);
  assertEquals(usesNativeCliSession({ ...base, cliType: "antigravity", provider: "gemini" }), false);
});

test("a turn keeps only the transcript of the CLI that answered it", () => {
  assertEquals(cliSessionIdsAfterTurn(true, "antigravity", "agy-1"), { antigravity: "agy-1" });
  // Another provider answered, or the CLI did not resume: every stored transcript is now behind.
  assertEquals(cliSessionIdsAfterTurn(false, "antigravity", "agy-1"), {});
  assertEquals(cliSessionIdsAfterTurn(true, "codex", undefined), {});
});
