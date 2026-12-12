import { test } from "vitest";
import { assertEquals, assertRejects } from "../testing/assert";
import { speechHTTPRequest } from "../lib/wailsBackend.ts";
import { encodeSpeechWav, transcribeSpeech } from "./speechTranscription.ts";
import { defaultSpeechSettings, selectSpeechEndpoint } from "./settings.ts";
import type { ExternalHTTPRequest } from "../lib/wailsBackend.ts";

test("recorded speech routes Vertex to native OAuth and AI Studio to the API-key transport", async () => {
  const scope = globalThis as unknown as { window?: unknown };
  const previous = scope.window;
  const calls: string[] = [];
  const response = {
    status: 200,
    headers: {},
    body:
      '{"candidates":[{"content":{"parts":[{"text":"認識結果"}]},"finishReason":"STOP"}]}',
    bodyBase64: "",
  };
  scope.window = {
    go: {
      main: {
        App: {
          VertexSpeechHTTPRequest: (request: ExternalHTTPRequest) => {
            const location = new URL(request.url).pathname.split("/")[5];
            const host = location === "global" ? "aiplatform.googleapis.com" : `aiplatform.${location}.rep.googleapis.com`;
            const model = location === "global" ? "gemini-3.5-transcribe-preview" : "gemini-transcribe-1";
            assertEquals(request.url, `https://${host}/v1beta1/projects/test-project/locations/${location}/publishers/google/models/${model}:generateContent`);
            calls.push("vertex");
            assertEquals(request.headers?.Authorization, undefined);
            assertEquals(request.headers?.["x-goog-api-key"], undefined);
            return Promise.resolve(response);
          },
          WorkflowHTTPRequest: (request: ExternalHTTPRequest) => {
            calls.push("gemini");
            assertEquals(request.headers?.["x-goog-api-key"], "ai-studio-key");
            return Promise.resolve(response);
          },
        },
      },
    },
  };
  try {
    for (const [endpointType, vertexLocation] of [
      ["vertex-transcribe", "global"],
      ["vertex-transcribe", "us"],
      ["vertex-transcribe", "eu"],
      ["gemini-transcribe", "global"],
    ] as const) {
      const settings = {
        ...selectSpeechEndpoint(defaultSpeechSettings, endpointType),
        vertexLocation,
        apiKey: "ai-studio-key",
        vertexProjectId: "test-project",
      };
      assertEquals(
        await transcribeSpeech(
          encodeSpeechWav(new Float32Array(160)),
          settings,
          speechHTTPRequest,
          new AbortController().signal,
        ),
        "認識結果",
      );
    }
    assertEquals(calls, ["vertex", "vertex", "vertex", "gemini"]);
    scope.window = {};
    await assertRejects(
      () =>
        speechHTTPRequest({
          url: "https://aiplatform.googleapis.com/",
          method: "POST",
          headers: {},
        }),
      Error,
      "デスクトップアプリが必要",
    );
  } finally {
    if (previous === undefined) delete scope.window;
    else scope.window = previous;
  }
});
