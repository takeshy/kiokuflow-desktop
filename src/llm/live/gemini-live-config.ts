import { liveLanguageInstructions, type LiveOptions } from "./live-session";
import { liveToolDefinitions } from "./live-tool-definitions";

export const EXTENDED_THINKING_MODEL = "gemini-3.8-live-extended-thinking";
export const GEMINI_4_LIVE = "gemini-4-live";
export const GEMINI_LIVE_MODELS = [
  GEMINI_4_LIVE,
  "gemini-3.8-live",
  EXTENDED_THINKING_MODEL,
  "gemini-3.1-flash-live-preview",
] as const;
export const GEMINI_LIVE_VOICES = [
  "Kore",
  "Puck",
  "Aoede",
  "Charon",
  "Fenrir",
  "Leda",
  "Orus",
  "Zephyr",
] as const;

/** Wire-format setup, also locked into the single-use ephemeral token. */
export function geminiLiveSetup(options: LiveOptions) {
  const declarations = liveToolDefinitions(options);
  const thinkingLevel = options.model === EXTENDED_THINKING_MODEL ? options.thinkingLevel ?? "LOW"
    : options.model === GEMINI_4_LIVE ? options.thinkingLevel : undefined;
  const functionDeclarations = thinkingLevel
    ? declarations.map(declaration => ({ ...declaration, behavior: "NON_BLOCKING" as const }))
    : declarations;
  const tools = [
    ...(functionDeclarations.length ? [{ functionDeclarations }] : []),
    ...(options.webSearch ? [{ googleSearch: {} }] : []),
  ];
  return {
    model: `models/${options.model}`,
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: options.voice } } },
      ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
    },
    systemInstruction: {
      parts: [
        {
          text: [
            options.instructions,
            liveLanguageInstructions(options.language),
            options.webSearch
              ? "Use Google Search for questions that need current public information."
              : "",
          ]
            .filter(Boolean)
            .join("\n\n"),
        },
      ],
    },
    contextWindowCompression: { slidingWindow: {} },
    ...(tools.length ? { tools } : {}),
  };
}
