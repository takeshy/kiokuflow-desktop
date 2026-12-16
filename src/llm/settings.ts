import type { RAGSetting } from "../lib/wailsBackend";
import {
  defaultKakerattaSettings,
  type KakerattaSettings,
  normalizeKakerattaSettings,
} from "../lib/kakerattaSettings";
import { validSpeechShortcut } from "./speechShortcut";
import { hydrateSettingsCredentials, protectSettingsCredentials, unlockSettingsCredentials } from "../lib/settingsCredentials";
import { isEmbeddingModel, isProfileEmbeddingModel } from "./providerPresets";
import type { Language } from "../i18n/translations";

export type ChatProvider = "openai" | "gemini" | "vertex" | "anthropic" | "cli";
export type LocalLLMFramework =
  | "ollama"
  | "lm-studio"
  | "anythingllm"
  | "vllm"
  | "opencode";

export const localLLMFrameworks: Record<
  LocalLLMFramework,
  { label: string; endpoint: string }
> = {
  ollama: { label: "Ollama", endpoint: "http://127.0.0.1:11434/v1" },
  "lm-studio": {
    label: "LM Studio (OpenAI compatible)",
    endpoint: "http://127.0.0.1:1234/v1",
  },
  anythingllm: {
    label: "AnythingLLM",
    endpoint: "http://127.0.0.1:3001/api/v1/openai",
  },
  vllm: { label: "vLLM", endpoint: "http://127.0.0.1:8000/v1" },
  opencode: { label: "OpenCode (Local)", endpoint: "http://127.0.0.1:4096" },
};
export type CLIType = "codex" | "antigravity" | "claude";
export type FileToolMode = "all" | "noSearch" | "readOnly" | "none";
export type CodexReasoningEffort =
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";
export type OpenAIReasoningEffort =
  | "default"
  | "none"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";
export type GeminiReasoningEffort =
  | "default"
  | "none"
  | "minimal"
  | "low"
  | "medium"
  | "high";

export interface MCPServerConfig {
  id: string;
  name: string;
  transport: "http" | "stdio";
  url: string;
  headers: Record<string, string>;
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
  pluginRoot?: string;
  pluginData?: string;
  framing: "content-length" | "newline";
  enabled: boolean;
  autoApprove?: boolean;
  allowedTools?: string[];
  toolHints: string[];
  verified: boolean;
  oauth: boolean;
  oauthClientId?: string;
  oauthClientSecret?: string;
  oauthScopes?: string[];
  agentPlugin?: { pluginName: string; serverName: string };
}

export interface APIProviderProfile {
  endpoint: string;
  apiKey: string;
  model: string;
  streamIdleTimeoutSeconds?: number;
  vertexProjectId: string;
  vertexLocation: string;
  vertexOAuthClientId: string;
  vertexOAuthClientSecret: string;
}

export interface ModelProviderProfile extends APIProviderProfile {
  id: string;
  name: string;
  provider: Exclude<ChatProvider, "cli" | "vertex">;
  enabledModels: string[];
  manualModels?: string[];
  availableModels: string[];
  /** Available for RAG without individual enable checkboxes. */
  embeddingModels?: string[];
  modelsVerified?: boolean;
  enabled: boolean;
  local: boolean;
  openAICompatible: boolean;
  localFramework: LocalLLMFramework;
  username: string;
  password: string;
}

export interface SlashCommand {
  id: string;
  name: string;
  promptTemplate: string;
  description: string;
  enabledMcpServers?: string[] | null;
  enabledSkills?: string[];
}

export interface DiscordIntegrationSettings {
  enabled: boolean;
  botToken: string;
  allowedChannelIds: string;
  allowedUserIds: string;
  provider: ChatProvider | "";
  model: string;
  systemPrompt: string;
  maxResponseLength: number;
  respondToDMs: boolean;
  requireMention: boolean;
  ragSetting: string | null;
}

export const MIN_READ_ALOUD_RATE = 0.5;
export const MAX_READ_ALOUD_RATE = 5;

export function clampReadAloudRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  return Math.min(MAX_READ_ALOUD_RATE, Math.max(MIN_READ_ALOUD_RATE, rate));
}

export interface SpeechSettings {
  silenceSeconds: number;
  shortcut: string;
  sendPhrase: string;
  provider: "browser" | "openai-compatible" | "live";
  // Filled from AI settings at use time; old speech-specific values are ignored.
  vertexProjectId?: string;
  vertexLocation?: "global" | "us" | "eu";
  endpointType:
    | "openai"
    | "whisper-cpp"
    | "custom"
    | "azure-mai-transcribe"
    | "gemini-transcribe"
    | "vertex-transcribe";
  baseUrl: string;
  apiKey: string;
  model: string;
  language: string;
  microphoneId: string;
  questionPhrases?: string;
  newlinePhrases?: string;
  exclamationPhrases?: string;
  replacements?: string;
  /** Read each new assistant answer aloud after it finishes streaming. */
  autoReadAloud: boolean;
  /** Speech synthesis rate, clamped to MIN_READ_ALOUD_RATE..MAX_READ_ALOUD_RATE. */
  readAloudRate: number;
}

export const defaultSpeechSettings: SpeechSettings = {
  silenceSeconds: 3,
  shortcut: "",
  sendPhrase: "over",
  provider: "browser",
  endpointType: "openai",
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  model: "whisper-1",
  language: "auto",
  microphoneId: "",
  questionPhrases: "question, question mark",
  newlinePhrases: "enter",
  exclamationPhrases: "exclamation",
  replacements: "",
  autoReadAloud: false,
  readAloudRate: 1,
};

export function isGeminiSpeech(
  endpointType: SpeechSettings["endpointType"],
): boolean {
  return endpointType === "gemini-transcribe" ||
    endpointType === "vertex-transcribe";
}

export function geminiSpeechModel(endpoint: SpeechSettings["endpointType"], location = "global", live = false): string {
  if (endpoint === "vertex-transcribe" && location === "global") {
    return live ? "gemini-3.5-transcribe-live-preview" : "gemini-3.5-transcribe-preview";
  }
  return live ? "gemini-transcribe-live-1" : "gemini-transcribe-1";
}

export function loadSpeechSettings(
  saved?: Partial<Omit<SpeechSettings, "provider" | "endpointType">> & {
    provider?: string;
    endpointType?: string;
  },
): SpeechSettings {
  const legacyWhisper = saved?.provider === "whisper-cpp";
  const legacyGoogle = saved?.endpointType === "google-cloud";
  const endpointType: SpeechSettings["endpointType"] = legacyGoogle
    ? "gemini-transcribe"
    : legacyWhisper
    ? "whisper-cpp"
    : saved?.endpointType === "gemini-transcribe" ||
        saved?.endpointType === "vertex-transcribe" ||
        saved?.endpointType === "whisper-cpp" ||
        saved?.endpointType === "custom" || saved?.endpointType === "openai" ||
        saved?.endpointType === "azure-mai-transcribe"
    ? saved.endpointType
    : !saved?.baseUrl ||
        saved.baseUrl.replace(/\/+$/, "") === defaultSpeechSettings.baseUrl
    ? "openai"
    : "custom";
  const settings: SpeechSettings = {
    ...defaultSpeechSettings,
    ...saved,
    microphoneId: typeof saved?.microphoneId === "string"
      ? saved.microphoneId
      : defaultSpeechSettings.microphoneId,
    shortcut: validSpeechShortcut(saved?.shortcut),
    silenceSeconds: typeof saved?.silenceSeconds === "number" &&
        Number.isInteger(saved.silenceSeconds) && saved.silenceSeconds >= 0 &&
        saved.silenceSeconds <= 10
      ? saved.silenceSeconds
      : defaultSpeechSettings.silenceSeconds,
    provider: saved?.provider === "live"
      ? "live"
      : legacyWhisper || saved?.provider === "openai-compatible"
      ? "openai-compatible"
      : "browser",
    endpointType,
    ...(saved?.vertexLocation && {
      vertexLocation: saved.vertexLocation === "us" || saved.vertexLocation === "eu" ? saved.vertexLocation : "global",
    }),
    sendPhrase: typeof saved?.sendPhrase === "string"
      ? saved.sendPhrase
      : defaultSpeechSettings.sendPhrase,
    autoReadAloud: saved?.autoReadAloud === true,
    readAloudRate: clampReadAloudRate(
      typeof saved?.readAloudRate === "number"
        ? saved.readAloudRate
        : defaultSpeechSettings.readAloudRate,
    ),
  };
  if (isGeminiSpeech(endpointType)) {
    settings.model = geminiSpeechModel(endpointType, settings.vertexLocation, settings.provider === "live");
  }
  // Cloud STT credentials must not silently move to a different API.
  return legacyGoogle
    ? {
      ...selectSpeechEndpoint(settings, "gemini-transcribe"),
      provider: settings.provider,
      apiKey: "",
    }
    : settings;
}

export function selectSpeechEndpoint(
  settings: SpeechSettings,
  endpointType: SpeechSettings["endpointType"],
): SpeechSettings {
  const google = isGeminiSpeech(endpointType);
  const azure = endpointType === "azure-mai-transcribe";
  const leavingGoogle = isGeminiSpeech(settings.endpointType) && !google;
  const baseUrl = endpointType === "gemini-transcribe"
    ? "https://generativelanguage.googleapis.com/v1beta"
    : endpointType === "vertex-transcribe"
    ? "https://aiplatform.googleapis.com/v1beta1"
    : endpointType === "whisper-cpp"
    ? "http://127.0.0.1:8080"
    : azure
    ? ""
    : endpointType === "openai" || leavingGoogle
    ? "https://api.openai.com/v1"
    : settings.baseUrl;
  const language = settings.language.trim();
  return {
    ...settings,
    provider: "openai-compatible",
    endpointType,
    baseUrl,
    model: azure
      ? "MAI-Transcribe-2"
      : google
      ? geminiSpeechModel(endpointType, settings.vertexLocation)
      : endpointType === "openai" || leavingGoogle
      ? "whisper-1"
      : settings.model,
    language: azure
      ? "auto"
      : google
      ? language === "en"
        ? "en-US"
        : language === "ja"
        ? "ja-JP"
        : language || "auto"
      : leavingGoogle
      ? "auto"
      : settings.language,
    apiKey: !azure && baseUrl === settings.baseUrl &&
        google === isGeminiSpeech(settings.endpointType)
      ? settings.apiKey
      : "",
  };
}

export const GEMINI_DECISION_MODEL = "gemini-decision-2";

// Saved settings and workflow nodes may still name the previous model.
export function isGeminiDecisionModel(model: unknown): boolean {
  return model === GEMINI_DECISION_MODEL || model === "gemini-decision-1";
}

export interface ChatSettings {
  encryptedCredentials?: Record<string, string>;
  speech: SpeechSettings;
  provider: ChatProvider;
  endpoint: string;
  apiKey: string;
  model: string;
  vertexProjectId: string;
  vertexLocation: string;
  vertexOAuthClientId: string;
  vertexOAuthClientSecret: string;
  providerProfiles: Partial<
    Record<Exclude<ChatProvider, "cli">, APIProviderProfile>
  >;
  modelProfiles: ModelProviderProfile[];
  selectedModelProfileId: string;
  localFramework: LocalLLMFramework;
  localUsername: string;
  localPassword: string;
  streamIdleTimeoutSeconds: number;
  verifiedCliTypes: CLIType[];
  systemPrompt: string;
  enableFileTools: boolean;
  fileToolMode: FileToolMode;
  cliType: CLIType;
  cliPaths: Record<CLIType, string>;
  cliModels: Record<CLIType, string>;
  codexReasoningEffort: CodexReasoningEffort;
  openAIReasoningEffort: OpenAIReasoningEffort;
  geminiReasoningEffort: GeminiReasoningEffort;
  slashCommands: SlashCommand[];
  mcpServers: MCPServerConfig[];
  webSearchEnabled: boolean;
  externalSearch: "tavily" | "brave" | "";
  tavilyApiKey: string;
  braveApiKey: string;
  selectedRagSetting: string | null;
  ragSettings: Record<string, RAGSetting>;
  jevRagFilterEnabled: boolean;
  jevApiKey: string;
  jevUseOpenRouter: boolean;
  okfRoot: string;
  decisionModel: "jev" | typeof GEMINI_DECISION_MODEL;
  chatRoutingEnabled: boolean;
  chatHistoryLimit: number | null;
  maxSavedChatHistories: number;
  manualChatSaveFolder: string;
  discord: DiscordIntegrationSettings;
  kakeratta: KakerattaSettings;
  /** Timeline posts show a Bluesky button only while this is on and an account is connected. */
  bluesky: { enabled: boolean };
}

// Resolve AI credentials and the Vertex project at use time so changes follow
// AI settings without keeping a second configuration for speech.
export function resolveSpeechSettings(
  settings: ChatSettings,
  speech: SpeechSettings = settings.speech,
  uiLanguage: Language = "en",
): SpeechSettings {
  // Resolve the new and legacy defaults from the speech language, falling back
  // to the app language for auto. Explicit custom/empty phrases stay unchanged.
  if (speech.sendPhrase === defaultSpeechSettings.sendPhrase || speech.sendPhrase === "over, オーバー") {
    const language = speech.language && speech.language !== "auto" ? speech.language : uiLanguage;
    const sendPhrase = /^ja(?:-|$)/i.test(language) ? "以上" : "over";
    if (speech.sendPhrase !== sendPhrase) speech = { ...speech, sendPhrase };
  }
  if (speech.provider === "browser") return speech;
  if (speech.endpointType === "vertex-transcribe") {
    const project = settings.provider === "vertex"
      ? settings.vertexProjectId
      : settings.providerProfiles.vertex?.vertexProjectId ??
        settings.vertexProjectId;
    return { ...speech, vertexProjectId: project.trim(), apiKey: "" };
  }
  const provider = speech.endpointType === "gemini-transcribe"
    ? "gemini"
    : speech.endpointType === "openai"
    ? "openai"
    : null;
  if (!provider) return speech;
  const origin = provider === "openai"
    ? "https://api.openai.com"
    : "https://generativelanguage.googleapis.com";
  const officialEndpoint = (endpoint: string) => {
    if (!endpoint.trim()) return true; // The AI provider's default endpoint.
    try {
      const url = new URL(endpoint.trim());
      return url.origin === origin && !url.username && !url.password &&
        !url.search && !url.hash;
    } catch {
      return false;
    }
  };
  // OpenAI speech allows editing Base URL. Never inherit an AI key for a
  // custom host, even if the service preset still says OpenAI.
  if (provider === "openai" && !officialEndpoint(speech.baseUrl)) return speech;
  const profiles = settings.modelProfiles.filter((profile) =>
    profile.provider === provider
  );
  const ordered = [...profiles].sort((a, b) =>
    Number(b.id === settings.selectedModelProfileId) -
    Number(a.id === settings.selectedModelProfileId)
  );
  for (const profile of ordered) {
    if (!profile.enabled || profile.local || profile.openAICompatible) continue;
    const active = profile.id === settings.selectedModelProfileId &&
      settings.provider === provider;
    const endpoint = active ? settings.endpoint : profile.endpoint;
    const apiKey = (active ? settings.apiKey : profile.apiKey).trim();
    if (apiKey && officialEndpoint(endpoint)) return { ...speech, apiKey };
  }
  // Modern profiles are authoritative; do not revive removed/disabled keys
  // from the legacy provider cache.
  if (profiles.length) return speech;
  const legacy = settings.provider === provider
    ? settings
    : settings.providerProfiles[provider];
  if (legacy?.apiKey.trim() && officialEndpoint(legacy.endpoint)) {
    return { ...speech, apiKey: legacy.apiKey.trim() };
  }
  return speech;
}

export const CHAT_SETTINGS_KEY = "gemihub-desktop:chat-settings";

export const chatModelChoices: Record<Exclude<ChatProvider, "cli">, string[]> =
  {
    openai: [
      "gpt-6-astra",
      "gpt-6.1-sol",
      "gpt-6.1-terra",
      "gpt-6-luna",
      "gpt-5.5",
      "gpt-5.5-pro",
      "gpt-5.4",
      "gpt-5.4-mini",
      "gpt-5.4-nano",
      "o3",
    ],
    gemini: [
      "gemini-3.8-flash",
      "gemini-3.1-pro-preview",
      "gemini-3.1-pro-preview-customtools",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-image-preview",
      "gemini-3-pro-image-preview",
    ],
    vertex: [
      "gemini-3.8-flash",
      "gemini-3.1-pro-preview",
      "gemini-3.1-pro-preview-customtools",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-image-preview",
      "gemini-3-pro-image-preview",
    ],
    anthropic: [
      "claude-opus-4-8",
      "claude-sonnet-5",
      "claude-fable-5",
      "claude-haiku-4-5",
      "claude-sonnet-4-6",
      "claude-opus-4-6",
    ],
  };

export const defaultChatSettings: ChatSettings = {
  speech: { ...defaultSpeechSettings },
  provider: "openai",
  endpoint: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-5.5",
  vertexProjectId: "",
  vertexLocation: "global",
  vertexOAuthClientId: "",
  vertexOAuthClientSecret: "",
  providerProfiles: {},
  modelProfiles: [],
  selectedModelProfileId: "",
  localFramework: "ollama",
  localUsername: "",
  localPassword: "",
  streamIdleTimeoutSeconds: 120,
  verifiedCliTypes: [],
  systemPrompt:
    "You are a helpful assistant working inside the user's active Workspace. Inspect Workspace files before making assumptions. Use propose_file_edit for changes.",
  enableFileTools: true,
  fileToolMode: "all",
  cliType: "codex",
  cliPaths: { codex: "", antigravity: "", claude: "" },
  cliModels: { codex: "", antigravity: "", claude: "" },
  codexReasoningEffort: "low",
  openAIReasoningEffort: "default",
  geminiReasoningEffort: "default",
  slashCommands: [{
    id: "cmd_infographic_default",
    name: "infographic",
    promptTemplate:
      "Convert the following content into an HTML infographic. Output the HTML directly in your response, do not create a file:\n\n{input}",
    description: "Generate an HTML infographic",
  }],
  mcpServers: [],
  webSearchEnabled: false,
  externalSearch: "",
  tavilyApiKey: "",
  braveApiKey: "",
  selectedRagSetting: null,
  ragSettings: {},
  jevRagFilterEnabled: false,
  jevApiKey: "",
  jevUseOpenRouter: false,
  okfRoot: "Knowledge",
  decisionModel: "jev",
  chatRoutingEnabled: false,
  chatHistoryLimit: null,
  maxSavedChatHistories: 100,
  manualChatSaveFolder: "",
  kakeratta: defaultKakerattaSettings(),
  bluesky: { enabled: false },
  discord: {
    enabled: false,
    botToken: "",
    allowedChannelIds: "",
    allowedUserIds: "",
    provider: "",
    model: "",
    systemPrompt:
      "You are a helpful assistant connected to the user's active Workspace. Use Workspace file tools when needed and keep Discord responses concise.",
    maxResponseLength: 1900,
    respondToDMs: true,
    requireMention: true,
    ragSetting: null,
  },
};

export const defaultRAGSetting: RAGSetting = {
  hybridSearch: true,
  rerankProvider: "off",
  geminiApiKey: "",
  embeddingSource: "ai",
  embeddingProvider: "gemini",
  embeddingBaseUrl: "",
  embeddingApiKey: "",
  embeddingModel: "",
  chunkSize: 500,
  chunkOverlap: 100,
  pdfChunkPages: 6,
  topK: 5,
  scoreThreshold: 0.3,
  targetFolders: [],
  excludePatterns: [],
  searchFileExtensions: [],
  lastFullSync: null,
  externalIndexPath: "",
  sourceRagSettings: [],
  indexMultimodal: false,
  vertexProjectId: "",
  vertexLocation: "us",
  vertexOAuthClientId: "",
  vertexOAuthClientSecret: "",
  jevRagFilterEnabled: true,
  jevApiKey: "",
  jevUseOpenRouter: false,
  searchUntilMatch: false,
};

export function getOpenRouterAPIKey(settings: ChatSettings): string {
  const isOpenRouter = (endpoint: string) => {
    try {
      const url = new URL(endpoint);
      return url.origin === "https://openrouter.ai" && !url.username && !url.password && !url.search && !url.hash;
    } catch {
      return false;
    }
  };
  const profile = settings.modelProfiles.find((candidate) =>
    candidate.enabled && isOpenRouter(candidate.endpoint) &&
    candidate.apiKey.trim()
  );
  if (profile) return profile.apiKey.trim();
  if (settings.modelProfiles.some(candidate => isOpenRouter(candidate.endpoint))) return "";
  if (isOpenRouter(settings.endpoint)) return settings.apiKey.trim();
  const legacy = settings.providerProfiles.openai;
  return legacy && isOpenRouter(legacy.endpoint) ? legacy.apiKey.trim() : "";
}

export function providerDefaults(
  provider: ChatProvider,
): Pick<ChatSettings, "endpoint" | "model"> {
  if (provider === "gemini") {
    return {
      endpoint: "https://generativelanguage.googleapis.com/v1beta",
      model: "gemini-3.8-flash",
    };
  }
  if (provider === "vertex") return { endpoint: "", model: "gemini-3.8-flash" };
  if (provider === "anthropic") {
    return {
      endpoint: "https://api.anthropic.com/v1/messages",
      model: "claude-opus-4-8",
    };
  }
  if (provider === "cli") return { endpoint: "", model: "" };
  return { endpoint: "https://api.openai.com/v1", model: "gpt-5.5" };
}

// Gemini 2.x is no longer offered, so a stored 2.x id is mapped to the closest
// current model rather than left to fail at request time.
function migrateRetiredGeminiModel(model: string): string {
  if (!/^gemini-2\./i.test(model)) return model;
  if (/pro/i.test(model)) return "gemini-3.1-pro-preview";
  if (/flash-lite/i.test(model)) return "gemini-3.5-flash-lite";
  return "gemini-3.8-flash";
}

function migrateOldDefaultModel(
  provider: ChatProvider,
  model: string | undefined,
): string {
  if (!model) return providerDefaults(provider).model;
  if (provider === "openai" && model === "gpt-5-mini") return "gpt-5.5";
  if (provider === "gemini" || provider === "vertex") {
    const current = migrateRetiredGeminiModel(model);
    if (current !== model) return current;
  }
  if (
    (provider === "gemini" || provider === "vertex") &&
    (model === "gemini-3.5-flash" ||
      model === "gemini-3.6-flash" ||
      model === "gemini-3.7-flash")
  ) return "gemini-3.8-flash";
  if (
    (provider === "gemini" || provider === "vertex") &&
    (model === "gemini-3.1-flash-lite" ||
      model === "gemini-3.1-flash-lite-preview")
  ) return "gemini-3.5-flash-lite";
  if (provider === "anthropic" && model === "claude-sonnet-4-5") {
    return "claude-opus-4-8";
  }
  return model;
}

function profileFromSettings(settings: ChatSettings): APIProviderProfile {
  return {
    endpoint: settings.endpoint,
    apiKey: settings.apiKey,
    model: settings.model,
    streamIdleTimeoutSeconds: settings.streamIdleTimeoutSeconds,
    vertexProjectId: settings.vertexProjectId,
    vertexLocation: settings.vertexLocation,
    vertexOAuthClientId: settings.vertexOAuthClientId,
    vertexOAuthClientSecret: settings.vertexOAuthClientSecret,
  };
}

function currentModelProfile(
  settings: ChatSettings,
): ModelProviderProfile | undefined {
  return settings.modelProfiles.find((profile) =>
    profile.id === settings.selectedModelProfileId
  );
}

export function syncActiveModelProfile(settings: ChatSettings): ChatSettings {
  if (settings.provider === "cli" || settings.provider === "vertex") {
    return settings;
  }
  const activeProvider: ModelProviderProfile["provider"] = settings.provider;
  const active = currentModelProfile(settings);
  if (!active) return settings;
  const model = settings.model.trim();
  return {
    ...settings,
    modelProfiles: settings.modelProfiles.map((profile) =>
      profile.id === active.id
        ? {
          ...profile,
          provider: activeProvider,
          endpoint: settings.endpoint,
          apiKey: settings.apiKey,
          localFramework: settings.localFramework,
          username: settings.localUsername,
          password: settings.localPassword,
          streamIdleTimeoutSeconds: settings.streamIdleTimeoutSeconds,
          model: profile.enabledModels.includes(model) ? model : profile.enabledModels[0] || "",
        }
        : profile
    ),
  };
}

export function selectModelProfile(
  settings: ChatSettings,
  id: string,
  model?: string,
): ChatSettings {
  const synced = syncActiveModelProfile(settings);
  const profile = synced.modelProfiles.find((item) => item.id === id);
  if (!profile) return synced;
  return {
    ...synced,
    providerProfiles: synced.provider === "vertex"
      ? { ...synced.providerProfiles, vertex: profileFromSettings(synced) }
      : synced.providerProfiles,
    selectedModelProfileId: id,
    provider: profile.provider,
    endpoint: profile.endpoint,
    apiKey: profile.apiKey,
    localFramework: profile.localFramework,
    localUsername: profile.username,
    localPassword: profile.password,
    streamIdleTimeoutSeconds: profile.streamIdleTimeoutSeconds || 120,
    model: model && profile.enabledModels.includes(model) ? model
      : profile.enabledModels.includes(profile.model) ? profile.model : profile.enabledModels[0] || "",
    vertexProjectId: "",
    vertexLocation: "global",
    vertexOAuthClientId: "",
    vertexOAuthClientSecret: "",
  };
}

export function updateModelProfile(
  settings: ChatSettings,
  id: string,
  changes: Partial<ModelProviderProfile>,
): ChatSettings {
  const synced = syncActiveModelProfile(settings);
  const current = synced.modelProfiles.find((profile) => profile.id === id);
  if (!current) return synced;
  const connectionChanged = (["provider", "endpoint", "apiKey", "localFramework", "username", "password", "local", "openAICompatible"] as const)
    .some(key => changes[key] !== undefined && changes[key] !== current[key]);
  const destinationChanged = (["provider", "endpoint", "localFramework", "local", "openAICompatible"] as const)
    .some(key => changes[key] !== undefined && changes[key] !== current[key]);
  const updated = { ...current, ...changes };
  if (destinationChanged) {
    delete updated.manualModels;
    updated.apiKey = changes.apiKey ?? "";
    updated.password = changes.password ?? "";
  }
  if (connectionChanged) {
    updated.modelsVerified = false;
    updated.availableModels = [];
    updated.embeddingModels = [];
    updated.enabledModels = [];
  }
  updated.model = updated.enabledModels.includes(updated.model) ? updated.model : updated.enabledModels[0] || "";
  const next = {
    ...synced,
    encryptedCredentials: { ...synced.encryptedCredentials },
    modelProfiles: synced.modelProfiles.map((profile) =>
      profile.id === id ? updated : profile
    ),
  };
  for (const [field, activeField] of [["apiKey", "apiKey"], ["password", "localPassword"]] as const) {
    if (destinationChanged || changes[field] === "") {
      next.encryptedCredentials[JSON.stringify(["modelProfiles", id, field])] = "";
      if (next.selectedModelProfileId === id) next.encryptedCredentials[JSON.stringify([activeField])] = "";
    }
  }
  if (next.selectedModelProfileId !== id) return next;
  return {
    ...next,
    provider: updated.provider,
    endpoint: updated.endpoint,
    apiKey: updated.apiKey,
    localFramework: updated.localFramework,
    localUsername: updated.username,
    localPassword: updated.password,
    model: updated.model,
  };
}

export function newModelProfile(
  provider: ModelProviderProfile["provider"] = "openai",
  local = false,
  openAICompatible = false,
): ModelProviderProfile {
  const defaults = providerDefaults(provider);
  return {
    id: crypto.randomUUID(),
    name: local
      ? localLLMFrameworks.ollama.label
      : provider === "openai"
      ? openAICompatible ? "OpenAI Compatible" : "OpenAI"
      : provider === "gemini"
      ? "Google Gemini"
      : "Anthropic",
    provider,
    endpoint: local
      ? "http://127.0.0.1:11434/v1"
      : openAICompatible
      ? ""
      : defaults.endpoint,
    apiKey: "",
    model: "",
    enabledModels: [],
    availableModels: [],
    embeddingModels: [],
    modelsVerified: false,
    enabled: true,
    local,
    openAICompatible: local || openAICompatible,
    localFramework: "ollama",
    username: "",
    password: "",
    streamIdleTimeoutSeconds: 120,
    vertexProjectId: "",
    vertexLocation: "global",
    vertexOAuthClientId: "",
    vertexOAuthClientSecret: "",
  };
}

export function switchChatProvider(
  settings: ChatSettings,
  provider: ChatProvider,
): ChatSettings {
  const synced = syncActiveModelProfile(settings);
  if (provider !== "cli" && provider !== "vertex") {
    const profile = synced.modelProfiles.find((item) =>
      item.provider === provider && item.enabled &&
      item.enabledModels.length > 0
    );
    if (profile) return selectModelProfile(synced, profile.id);
  }
  settings = synced;
  const providerProfiles = { ...settings.providerProfiles };
  if (settings.provider !== "cli") {
    providerProfiles[settings.provider] = profileFromSettings(settings);
  }
  if (provider === "cli") {
    return {
      ...settings,
      provider,
      providerProfiles,
      endpoint: "",
      model: "",
      cliType: settings.verifiedCliTypes.includes(settings.cliType)
        ? settings.cliType
        : settings.verifiedCliTypes[0] ?? settings.cliType,
      fileToolMode: "none",
      enableFileTools: false,
    };
  }
  const saved = providerProfiles[provider];
  const defaults = providerDefaults(provider);
  return {
    ...settings,
    provider,
    providerProfiles,
    endpoint: saved?.endpoint ?? defaults.endpoint,
    apiKey: saved?.apiKey ?? "",
    model: saved?.model ?? defaults.model,
    streamIdleTimeoutSeconds: saved?.streamIdleTimeoutSeconds || 120,
    vertexProjectId: saved?.vertexProjectId ?? "",
    vertexLocation: saved?.vertexLocation ?? "global",
    vertexOAuthClientId: saved?.vertexOAuthClientId ?? "",
    vertexOAuthClientSecret: saved?.vertexOAuthClientSecret ?? "",
    fileToolMode: settings.provider === "cli" ? "all" : settings.fileToolMode,
    enableFileTools: true,
  };
}

export function resolveRAGSetting(
  settings: ChatSettings,
  rag: RAGSetting,
): RAGSetting {
  const openRouterKey = getOpenRouterAPIKey(settings);
  const useOpenRouter = settings.jevUseOpenRouter;
  const withJev = (resolved: RAGSetting): RAGSetting => ({
    ...resolved,
    hybridSearch: resolved.hybridSearch !== false,
    rerankProvider: resolved.rerankProvider === "gemini" || resolved.rerankProvider === "jev" ? resolved.rerankProvider : "off",
    geminiApiKey: getGeminiRerankAPIKey(settings) || (resolved.embeddingProvider === "gemini" && !resolved.embeddingBaseUrl ? resolved.embeddingApiKey : ""),
    jevRagFilterEnabled: settings.jevRagFilterEnabled && resolved.jevRagFilterEnabled,
    jevApiKey: useOpenRouter ? openRouterKey : settings.jevApiKey,
    jevUseOpenRouter: useOpenRouter,
  });
  if (rag.embeddingSource === "custom") {
    return withJev(rag);
  }
  const provider = rag.embeddingProvider;
  let resolved = switchChatProvider(settings, provider);
  if (provider !== "vertex") {
    const profiles = settings.modelProfiles.filter(profile => profile.provider === provider);
    const profile = ragEmbeddingProfile(settings, provider);
    if (profile) resolved = { ...resolved, endpoint: profile.endpoint, apiKey: profile.apiKey };
    else if (profiles.length) resolved = { ...resolved, endpoint: providerDefaults(provider).endpoint, apiKey: "" };
  }
  return withJev({
    ...rag,
    embeddingBaseUrl: provider === "openai" ? resolved.endpoint : "",
    embeddingApiKey: provider === "vertex" ? "" : resolved.apiKey,
    vertexProjectId: provider === "vertex" ? resolved.vertexProjectId : "",
    vertexLocation: provider === "vertex" ? resolved.vertexLocation : "global",
    vertexOAuthClientId: provider === "vertex"
      ? resolved.vertexOAuthClientId
      : "",
    vertexOAuthClientSecret: provider === "vertex"
      ? resolved.vertexOAuthClientSecret
      : "",
  });
}

/** The exact AI connection used for both RAG credentials and model discovery. */
export function ragEmbeddingProfile(settings: ChatSettings, provider: RAGSetting["embeddingProvider"]): ModelProviderProfile | undefined {
  if (provider === "vertex") return undefined;
  return [...settings.modelProfiles].sort((a, b) => Number(b.id === settings.selectedModelProfileId) - Number(a.id === settings.selectedModelProfileId))
    .find(profile => profile.provider === provider && profile.enabled &&
      (provider === "openai" || (!profile.local && !profile.openAICompatible)) &&
      profile.apiKey.trim());
}

/** Reuse only an explicitly configured native Gemini connection. */
export function getGeminiRerankAPIKey(settings: ChatSettings): string {
  if (settings.modelProfiles.length === 0 && settings.provider === "gemini" && settings.apiKey.trim()) return settings.apiKey.trim();
  return [...settings.modelProfiles].sort((a, b) => Number(b.id === settings.selectedModelProfileId) - Number(a.id === settings.selectedModelProfileId))
    .find(profile => profile.provider === "gemini" && profile.enabled && !profile.local && !profile.openAICompatible && profile.apiKey.trim())?.apiKey.trim() ?? "";
}

function profileConfigured(
  provider: Exclude<ChatProvider, "cli">,
  profile: APIProviderProfile,
): boolean {
  if (!profile.model.trim()) return false;
  if (provider === "vertex") {
    return !!(profile.vertexOAuthClientId.trim() &&
      profile.vertexProjectId.trim());
  }
  if (provider === "openai") {
    return !!(profile.apiKey.trim() ||
      (profile.endpoint.trim() &&
        profile.endpoint !== providerDefaults("openai").endpoint));
  }
  return !!profile.apiKey.trim();
}

export function configuredChatProviders(
  settings: ChatSettings,
): ChatProvider[] {
  const profiles = { ...settings.providerProfiles };
  if (settings.provider !== "cli") {
    profiles[settings.provider] = profileFromSettings(settings);
  }
  const apiProviders = (["openai", "gemini", "vertex", "anthropic"] as const)
    .filter((provider) => {
      const profile = profiles[provider];
      return !settings.modelProfiles.some(item => item.provider === provider) && !!profile && profileConfigured(provider, profile);
    });
  const profileProviders = settings.modelProfiles.filter((profile) =>
    profile.enabled && enabledProfileModels(profile).length > 0
  ).map((profile) => profile.provider);
  const combined = [
    ...new Set([...apiProviders, ...profileProviders]),
  ] as ChatProvider[];
  return settings.verifiedCliTypes.length > 0 ? [...combined, "cli"] : combined;
}

// Embedding uses the provider connection, independently of checked Chat models.
// A saved encrypted key remains configured while the session is locked.
export function configuredEmbeddingProviders(settings: ChatSettings): RAGSetting["embeddingProvider"][] {
  const encrypted = settings.encryptedCredentials ?? {};
  return (["gemini", "vertex", "openai"] as const).filter(provider => {
    if (provider === "vertex") {
      const connection = settings.provider === "vertex" ? settings : settings.providerProfiles.vertex;
      return Boolean(connection?.vertexOAuthClientId.trim() && connection.vertexProjectId.trim());
    }
    const profiles = settings.modelProfiles.filter(profile => profile.provider === provider);
    if (profiles.length) {
      return profiles.some(profile => profile.enabled &&
        (provider === "openai" || (!profile.local && !profile.openAICompatible)) &&
        (profile.apiKey.trim() || encrypted[JSON.stringify(["modelProfiles", profile.id, "apiKey"])]));
    }
    const connection = settings.provider === provider ? settings : settings.providerProfiles[provider];
    const path = settings.provider === provider ? ["apiKey"] : ["providerProfiles", provider, "apiKey"];
    return Boolean(connection && (connection.apiKey.trim() || encrypted[JSON.stringify(path)]));
  });
}

export function loadChatSettings(
  storage: Pick<Storage, "getItem"> = localStorage,
): ChatSettings {
  try {
    const legacy = storage.getItem("llm-hub:chat-settings");
    const stored = storage.getItem(CHAT_SETTINGS_KEY) ?? legacy ?? "{}";
    const parsed = hydrateSettingsCredentials(JSON.parse(stored) as Record<string, unknown>) as Partial<ChatSettings>;
    const provider = parsed.provider ?? defaultChatSettings.provider;
    const legacyProfiles =
      parsed.modelProfiles && Array.isArray(parsed.modelProfiles)
        ? parsed.modelProfiles
        : [];
    const migratedProfiles: ModelProviderProfile[] = legacyProfiles.length
      ? legacyProfiles.map((item) => {
        const compatible = item.provider === "openai" &&
          (item.local || (item.endpoint !== "" &&
            providerEndpointHost(item.endpoint) !== "api.openai.com"));
        const embeddingModels = [...new Set([
          ...(item.embeddingModels || []),
          ...(item.availableModels || []).filter(isEmbeddingModel),
          ...(item.enabledModels || []).filter(isEmbeddingModel),
        ])];
        const isChatModel = (model: string) => !isEmbeddingModel(model) && !embeddingModels.includes(model);
        const enabledModels = [...new Set((item.enabledModels || []).map(model => item.manualModels?.includes(model) ? model : migrateOldDefaultModel(item.provider, model)))].filter(isChatModel);
        const model = item.manualModels?.includes(item.model) ? item.model : item.model ? migrateOldDefaultModel(item.provider, item.model) : "";
        return {
          ...newModelProfile(item.provider, item.local, compatible),
          ...item,
          model: isChatModel(model) ? model : enabledModels[0] || "",
          availableModels: (item.availableModels || []).filter(isChatModel),
          embeddingModels,
          modelsVerified: item.modelsVerified === true,
          // Deduped because two retired ids can migrate onto the same model.
          enabledModels,
          openAICompatible: item.openAICompatible ?? compatible,
        };
      })
      : (["openai", "gemini", "anthropic"] as const).flatMap((kind) => {
        const profile = kind === provider
          ? profileFromSettings(
            { ...defaultChatSettings, ...parsed, provider } as ChatSettings,
          )
          : parsed.providerProfiles?.[kind];
        if (
          !profile ||
          (!profile.apiKey &&
            profile.endpoint === providerDefaults(kind).endpoint)
        ) return [];
        const model = isEmbeddingModel(profile.model) ? "" : profile.model;
        return [{
          ...newModelProfile(kind),
          ...profile,
          id: crypto.randomUUID(),
          model,
          enabledModels: model ? [model] : [],
        }];
      });
    const selectedModelProfileId =
      parsed.selectedModelProfileId && migratedProfiles.some((item) =>
          item.id === parsed.selectedModelProfileId
        )
        ? parsed.selectedModelProfileId
        : migratedProfiles.find((item) =>
          item.provider === provider
        )?.id || "";
    return {
      ...defaultChatSettings,
      ...parsed,
      decisionModel: isGeminiDecisionModel(parsed.decisionModel)
        ? GEMINI_DECISION_MODEL
        : parsed.decisionModel ?? defaultChatSettings.decisionModel,
      speech: loadSpeechSettings(parsed.speech),
      provider,
      model: isEmbeddingModel(parsed.model ?? "") || migratedProfiles.find(profile => profile.id === selectedModelProfileId)?.embeddingModels?.includes(parsed.model ?? "")
        ? migratedProfiles.find(profile => profile.id === selectedModelProfileId)?.model || ""
        : parsed.model && migratedProfiles.find(profile => profile.id === selectedModelProfileId)?.manualModels?.includes(parsed.model) ? parsed.model : migrateOldDefaultModel(provider, parsed.model),
      providerProfiles:
        parsed.providerProfiles && typeof parsed.providerProfiles === "object"
          ? parsed.providerProfiles
          : {},
      modelProfiles: migratedProfiles,
      selectedModelProfileId,
      verifiedCliTypes: Array.isArray(parsed.verifiedCliTypes)
        ? parsed.verifiedCliTypes.filter((type): type is CLIType =>
          type === "codex" || type === "antigravity" || type === "claude"
        )
        : [],
      fileToolMode: parsed.fileToolMode ??
        (parsed.enableFileTools === false ? "none" : "all"),
      externalSearch: parsed.externalSearch === "tavily" || parsed.externalSearch === "brave" ? parsed.externalSearch : "",
      tavilyApiKey: typeof parsed.tavilyApiKey === "string" ? parsed.tavilyApiKey : "",
      braveApiKey: typeof parsed.braveApiKey === "string" ? parsed.braveApiKey : "",
      webSearchEnabled: parsed.webSearchEnabled === true ||
        parsed.selectedRagSetting === "__websearch__",
      selectedRagSetting: parsed.selectedRagSetting === "__websearch__"
        ? null
        : parsed.selectedRagSetting ?? null,
      cliPaths: { ...defaultChatSettings.cliPaths, ...(parsed.cliPaths ?? {}) },
      cliModels: {
        ...defaultChatSettings.cliModels,
        ...(parsed.cliModels ?? {}),
      },
      codexReasoningEffort:
        ["minimal", "low", "medium", "high", "xhigh", "max"].includes(
            parsed.codexReasoningEffort ?? "",
          )
          ? parsed.codexReasoningEffort as CodexReasoningEffort
          : "low",
      openAIReasoningEffort:
        ["default", "none", "low", "medium", "high", "xhigh", "max"].includes(
            parsed.openAIReasoningEffort ?? "",
          )
          ? parsed.openAIReasoningEffort as OpenAIReasoningEffort
          : "default",
      geminiReasoningEffort:
        ["default", "none", "minimal", "low", "medium", "high"].includes(
            parsed.geminiReasoningEffort ?? "",
          )
          ? parsed.geminiReasoningEffort as GeminiReasoningEffort
          : "default",
      slashCommands: Array.isArray(parsed.slashCommands)
        ? parsed.slashCommands.map((command) => ({
          ...command,
          enabledSkills: Array.isArray(command.enabledSkills)
            ? command.enabledSkills.filter((path): path is string =>
              typeof path === "string"
            )
            : [],
          promptTemplate: command.promptTemplate.replaceAll(
            "{selection}",
            "{input}",
          ),
        }))
        : defaultChatSettings.slashCommands,
      mcpServers: Array.isArray(parsed.mcpServers)
        ? parsed.mcpServers.map((server) => {
          const toolHints = Array.isArray(server.toolHints)
            ? server.toolHints
            : [];
          const verified = server.verified === true ||
            (server.verified === undefined && toolHints.length > 0);
          return {
            autoApprove: server.autoApprove === true,
            allowedTools: Array.isArray(server.allowedTools)
              ? server.allowedTools.filter((tool): tool is string =>
                typeof tool === "string"
              )
              : [],
            id: server.id || `mcp-${crypto.randomUUID()}`,
            name: server.name || "MCP server",
            transport: server.transport === "stdio" ? "stdio" : "http",
            url: server.url || "",
            headers: server.headers && typeof server.headers === "object"
              ? server.headers
              : {},
            command: server.command || "",
            args: Array.isArray(server.args) ? server.args : [],
            env: server.env && typeof server.env === "object" ? server.env : {},
            cwd: typeof server.cwd === "string" ? server.cwd : undefined,
            pluginRoot: typeof server.pluginRoot === "string"
              ? server.pluginRoot
              : undefined,
            pluginData: typeof server.pluginData === "string"
              ? server.pluginData
              : undefined,
            framing: server.framing === "newline"
              ? "newline"
              : "content-length",
            enabled: verified && server.enabled !== false,
            toolHints,
            verified,
            oauth: server.oauth === true,
            oauthClientId: typeof server.oauthClientId === "string"
              ? server.oauthClientId
              : "",
            oauthClientSecret: typeof server.oauthClientSecret === "string"
              ? server.oauthClientSecret
              : "",
            oauthScopes: Array.isArray(server.oauthScopes)
              ? server.oauthScopes.filter((scope): scope is string =>
                typeof scope === "string"
              )
              : [],
            agentPlugin: server.agentPlugin &&
                typeof server.agentPlugin.pluginName === "string" &&
                typeof server.agentPlugin.serverName === "string"
              ? server.agentPlugin
              : undefined,
          };
        })
        : [],
      discord: { ...defaultChatSettings.discord, ...(parsed.discord ?? {}) },
      kakeratta: normalizeKakerattaSettings(parsed.kakeratta),
      bluesky: { enabled: parsed.bluesky?.enabled === true },
      ragSettings: parsed.ragSettings && typeof parsed.ragSettings === "object"
        ? Object.fromEntries(
          Object.entries(parsed.ragSettings).map(([name, setting]) => {
            const value = setting as Partial<RAGSetting>;
            const inferredProvider = value.embeddingProvider ??
              (value.embeddingBaseUrl ? "openai" : "gemini");
            const embeddingSource = value.embeddingSource ??
              (value.embeddingBaseUrl || value.embeddingApiKey ||
                  value.vertexOAuthClientId
                ? "custom"
                : "ai");
            return [name, {
              ...defaultRAGSetting,
              ...value,
              hybridSearch: value.hybridSearch !== false,
              rerankProvider: value.rerankProvider === "jev" || value.rerankProvider === "gemini" ? value.rerankProvider : "off",
              embeddingProvider: inferredProvider,
              embeddingSource,
              jevRagFilterEnabled: value.searchUntilMatch === undefined ? true : value.jevRagFilterEnabled ?? true,
              searchUntilMatch: value.searchUntilMatch ?? false,
            }];
          }),
        )
        : {},
    };
  } catch {
    return defaultChatSettings;
  }
}

function providerEndpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).hostname.toLowerCase();
  } catch {
    return "";
  }
}

let settingsSaveQueue: Promise<void> = Promise.resolve();

export function saveChatSettings(settings: ChatSettings): Promise<void> {
  settings = syncActiveModelProfile(settings);
  const providerProfiles = { ...settings.providerProfiles };
  if (settings.provider !== "cli") {
    providerProfiles[settings.provider] = profileFromSettings(settings);
  }
  const snapshot = JSON.parse(JSON.stringify({ ...settings, providerProfiles })) as Record<string, unknown>;
  const save = settingsSaveQueue.then(async () => {
    const previous = JSON.parse(localStorage.getItem(CHAT_SETTINGS_KEY) || "{}") as Record<string, unknown>;
    const protectedSettings = await protectSettingsCredentials(snapshot, previous);
    localStorage.setItem(CHAT_SETTINGS_KEY, JSON.stringify(protectedSettings));
    // Remove the old plaintext migration source after a successful save.
    localStorage.removeItem?.("llm-hub:chat-settings");
  });
  settingsSaveQueue = save.catch(() => {});
  return save;
}

export async function unlockChatSettings(): Promise<ChatSettings> {
  await settingsSaveQueue;
  await unlockSettingsCredentials(JSON.parse(localStorage.getItem(CHAT_SETTINGS_KEY) || "{}") as Record<string, unknown>);
  return loadChatSettings();
}

export const cliNames: Record<CLIType, string> = {
  codex: "Codex App Server",
  antigravity: "Antigravity",
  claude: "Claude CLI",
};

export interface ConfiguredModelOption {
  key: string;
  label: string;
  profileId?: string;
  provider: ChatProvider;
  model: string;
  cliType?: CLIType;
}

export function configuredModelOptions(
  settings: ChatSettings,
): ConfiguredModelOption[] {
  const synced = syncActiveModelProfile(settings);
  const profiles = synced.modelProfiles.flatMap((profile) =>
    profile.enabled
      ? enabledProfileModels(profile).map((model) => ({
        key: `profile:${profile.id}:${model}`,
        label: `${profile.name} — ${model}`,
        profileId: profile.id,
        provider: profile.provider as ChatProvider,
        model,
      }))
      : []
  );
  const vertex = configuredChatProviders(synced).includes("vertex")
    ? chatModelChoices.vertex.map((model) => ({
      key: `vertex:${model}`,
      label: `Vertex AI — ${model}`,
      provider: "vertex" as ChatProvider,
      model,
    }))
    : [];
  const cli = synced.verifiedCliTypes.map((cliType) => ({
    key: `cli:${cliType}`,
    label: cliNames[cliType],
    provider: "cli" as ChatProvider,
    model: synced.cliModels[cliType] || "",
    cliType,
  }));
  return [...profiles, ...vertex, ...cli];
}

export function enabledProfileModels(profile: ModelProviderProfile): string[] {
  const manual = profile.manualModels ?? [];
  return [...new Set(profile.enabledModels)].filter(model => model &&
    !isProfileEmbeddingModel(profile, model) &&
    (manual.includes(model) || profile.local || (profile.modelsVerified === true && profile.availableModels.includes(model))));
}

export function activeChatModelOptions(settings: ChatSettings): ConfiguredModelOption[] {
  return configuredModelOptions(settings).filter(option =>
    option.profileId ? option.profileId === settings.selectedModelProfileId && option.provider === settings.provider
      : option.provider === settings.provider
  );
}

export function assertChatModelEnabled(settings: ChatSettings): void {
  const profile = currentModelProfile(settings);
  if (profile && settings.provider === profile.provider && !profile.local && !settings.apiKey.trim()) {
    throw new Error("Unlock the saved API key in Settings > Encryption or enter a key in AI features.");
  }
  if (!activeChatModelOptions(settings).some(option => option.key === selectedModelOptionKey(settings))) {
    throw new Error("Verify the provider and enable a model in Settings > AI features before sending.");
  }
}

export function selectedModelOptionKey(settings: ChatSettings): string {
  if (settings.provider === "cli") return `cli:${settings.cliType}`;
  if (settings.provider === "vertex") return `vertex:${settings.model}`;
  return settings.selectedModelProfileId
    ? `profile:${settings.selectedModelProfileId}:${settings.model}`
    : "";
}

export function selectConfiguredModel(
  settings: ChatSettings,
  key: string,
): ChatSettings {
  const option = configuredModelOptions(settings).find((item) =>
    item.key === key
  );
  if (!option) return settings;
  if (option.provider === "cli" && option.cliType) {
    return {
      ...syncActiveModelProfile(settings),
      provider: "cli",
      model: settings.cliModels[option.cliType] || "",
      cliType: option.cliType,
    };
  }
  if (option.profileId) {
    return selectModelProfile(settings, option.profileId, option.model);
  }
  return {
    ...syncActiveModelProfile(settings),
    provider: option.provider,
    model: option.model,
  };
}

export function settingsForModel(
  settings: ChatSettings,
  model: string,
): ChatSettings {
  if (settings.provider === "cli") return settings;
  const options = configuredModelOptions(settings).filter(option => option.provider === settings.provider && option.model === model);
  const option = options.find(option => option.profileId === settings.selectedModelProfileId) ?? options[0];
  if (!option) throw new Error("Select a verified, enabled model for this provider.");
  return selectConfiguredModel(settings, option.key);
}

// Codex and Antigravity keep their own transcripts, so a chat can resume them
// instead of replaying its history. The history limit applies only to the turn
// that starts a transcript. Per-turn routing changes the capabilities each
// message, so those turns always start over.
export function usesNativeCliSession(
  settings: Pick<ChatSettings, "provider" | "cliType" | "chatRoutingEnabled">,
): boolean {
  return settings.provider === "cli" &&
    (settings.cliType === "codex" || settings.cliType === "antigravity") &&
    !settings.chatRoutingEnabled;
}

// Only the CLI that answered a turn holds it in its transcript. Every other
// stored transcript now lacks that turn, so it is dropped and the next send to
// that CLI replays the full history instead of resuming.
export function cliSessionIdsAfterTurn(
  nativeSession: boolean,
  cliType: CLIType,
  sessionId: string | undefined,
): Partial<Record<CLIType, string>> {
  return nativeSession && sessionId ? { [cliType]: sessionId } : {};
}
