import { useEffect, useId, useRef, useState } from "react";
import { AudioLines, Mic, MicOff, PhoneOff, X } from "lucide-react";
import { useI18n } from "../../i18n/context";
import type { ChatMessage } from "../../lib/wailsBackend";
import { fileRefFromBackendPath, type FileRef } from "../../lib/fileRef";
import type { ChatSettings } from "../settings";
import { speechErrorMessage } from "../speechErrors";
import { RAG_SEARCH_TOOL_NAME } from "../chatRagTool";
import { GeminiLiveSession } from "./gemini-live";
import { EXTENDED_THINKING_MODEL, GEMINI_4_LIVE, GEMINI_LIVE_MODELS, GEMINI_LIVE_VOICES } from "./gemini-live-config";
import { OpenAILiveSession, LIVE_MODELS, LIVE_VOICES } from "./openai-live";
import {
  liveAPIKey,
  liveInstructions,
  type LiveProvider,
  type LiveSession,
  type LiveState,
  type LiveTranscript,
} from "./live-session";
import { searchWeb, savedSearchProviders, searchKey, webSearchTool, searchProviders, type SearchProvider } from "../externalSearch";
import { LiveAudioDevices } from "./LiveAudioDevices";
import { LiveReview, type PendingReview } from "./LiveReview";
import { autoApproved, type Approval, createLiveWorkspaceRunner } from "./live-workspace";
import type { LiveCallbacks } from "./live-session";
import {
  canRenderLiveSearchSuggestions,
  LiveSearchSuggestions,
} from "./LiveSearchSuggestions";

type RagReport =
  | { type: "pending" }
  | { type: "results"; count: number }
  | { type: "error"; message: string };

interface LiveConversationProps {
  settings: ChatSettings;
  workspace: string;
  messages: readonly ChatMessage[];
  currentFile: { path: string; content: string; file?: FileRef } | null;
  onClose: () => void;
  onSave: (prefix: string, messages: ChatMessage[]) => void;
  onMicrophone: (id: string) => void;
}

export function LiveConversation({
  settings,
  workspace,
  messages,
  currentFile,
  onClose, onSave, onMicrophone,
}: LiveConversationProps) {
  const { t, language } = useI18n();
  const titleId = useId();
  const geminiKey = liveAPIKey(settings, "gemini");
  const openAIKey = liveAPIKey(settings, "openai");
  const [provider, setProvider] = useState<LiveProvider>(
    openAIKey && (settings.provider === "openai" || !geminiKey)
      ? "openai"
      : "gemini",
  );
  const [state, setState] = useState<LiveState>("idle");
  const [model, setModel] = useState<string>("");
  const [thinkingLevel, setThinkingLevel] = useState<"LOW" | "MEDIUM" | "HIGH">();
  const [speaker, setSpeaker] = useState("");
  const [testing, setTesting] = useState(false);
  const [configuring, setConfiguring] = useState(true);
  const [approval, setApproval] = useState<Approval>("review");
  const [pending, setPending] = useState<PendingReview | null>(null);
  const reviewRef = useRef<PendingReview | null>(null);
  const [canSelectSpeaker] = useState(() => typeof HTMLAudioElement !== "undefined" && "setSinkId" in HTMLAudioElement.prototype);
  const [voice, setVoice] = useState<string>("");
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [transcript, setTranscript] = useState<LiveTranscript[]>([]);
  const [includeContext, setIncludeContext] = useState(true);
  const [fileAccess, setFileAccess] = useState(false);
  const [writeAccess, setWriteAccess] = useState(false);
  const canWrite = !!workspace && ["all", "noSearch"].includes(settings.fileToolMode);
  const [webSearch, setWebSearch] = useState<SearchProvider | "google" | "">("");
  const [searchStatus, setSearchStatus] = useState("");
  const [searchSupported] = useState(canRenderLiveSearchSuggestions);
  const [searchSuggestions, setSearchSuggestions] = useState<string[]>([]);
  const [ragName, setRagName] = useState(settings.selectedRagSetting ?? "");
  const [ragReport, setRagReport] = useState<RagReport | null>(null);
  const ragSearchID = useRef(0);
  const closeButton = useRef<HTMLButtonElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const session = useRef<LiveSession | null>(null);
  const currentFileRef = useRef(currentFile);
  const pendingSave = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  currentFileRef.current = currentFile;

  const apiKey = provider === "gemini" ? geminiKey : openAIKey;
  const models = provider === "gemini" ? GEMINI_LIVE_MODELS : LIVE_MODELS;
  const voices = provider === "gemini" ? GEMINI_LIVE_VOICES : LIVE_VOICES;
  const selectedModel = model || models[0];
  const selectedVoice = voice || voices[0];
  const thinkingAvailable = selectedModel === EXTENDED_THINKING_MODEL || selectedModel === GEMINI_4_LIVE;
  const hasTranscript = transcript.some(({ text }) => text.trim());
  const current = currentFile && (currentFile.file ?? fileRefFromBackendPath(currentFile.path));
  const target = current?.scope === "workspace" ? current.path : "";
  const folder = target.slice(0, target.lastIndexOf("/") + 1);
  useEffect(() => {
    setApproval(mode => mode === "file" || mode === "folder" ? "review" : mode);
  }, [target]);
  const canReadFiles = !!workspace && settings.fileToolMode !== "none";
  const canDiscover = canReadFiles && settings.fileToolMode !== "noSearch";
  const useFiles = fileAccess && canReadFiles;
  const showWebSearch = provider === "gemini" && searchSupported;
  const useWebSearch = showWebSearch && webSearch === "google";
  const external = webSearch === "google" ? "" : webSearch;
  const searchChoices = savedSearchProviders(settings);
  const canStart = apiKey && !testing && (!external || searchKey(settings, external));
  const ragNames = Object.keys(settings.ragSettings);
  const selectedRag = workspace && ragNames.includes(ragName) ? ragName : "";

  function flush() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    pendingSave.current?.();
    pendingSave.current = null;
  }

  useEffect(() => {
    closeButton.current?.focus();
    const stop = () => { session.current?.stop(); flush(); };
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, []);

  useEffect(() => {
    if (pending) bottom.current?.parentElement?.querySelector(".live-review")?.scrollIntoView({ block: "nearest" });
    else if (!configuring) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [transcript, pending, configuring, searchSuggestions]);

  function close() {
    if (closing.current) return;
    closing.current = true;
    session.current?.stop();
    flush();
    onClose();
  }

  function start() {
    if (state !== "idle" || !canStart || !audio.current) return;
    flush();
    const prefix = "live-" + crypto.randomUUID() + "-";
    setConfiguring(false);
    setSearchStatus("");
    setApproval("review");
    setError("");
    setMuted(false);
    setPlaybackBlocked(false);
    setSearchSuggestions([]);
    setRagReport(null);
    const access = {
      fileAccess: useFiles,
      writeAccess: canWrite && writeAccess,
      discovery: useFiles && canDiscover,
      ragEnabled: !!selectedRag,
      externalSearch: !!external,
    };
    const runTool = createLiveWorkspaceRunner({
      workspace,
      settings,
      ragName: selectedRag,
      review: access.writeAccess ? async (change, signal) => {
        if (autoApproved(approval, target, change.path)) return true;
        if (reviewRef.current) throw new Error(t("live.busy"));
        return new Promise<boolean | string>(resolve => {
          const cancel = () => finish(false);
          const finish = (decision: boolean | string) => {
            signal.removeEventListener("abort", cancel);
            reviewRef.current = null;
            setPending(null);
            resolve(decision);
          };
          signal.addEventListener("abort", cancel, { once: true });
          reviewRef.current = { ...change, finish };
          setPending(reviewRef.current);
        });
      } : undefined,
      currentFile: () => currentFileRef.current,
    });
    const callbacks: LiveCallbacks = {
      audio: audio.current,
      onState: next => {
        if (next === "idle") flush();
        setState(next);
      },
      onTranscript: (items) => {
        setTranscript(items);
        if (useWebSearch || !items.length) return;
        const snapshot: ChatMessage[] = items.filter(item => item.text.trim()).map(({ id, role, text }) => ({
          id: prefix + id, role, content: text,
          ...(role === "assistant" ? { provider, model: selectedModel } : {}),
        }));
        pendingSave.current = () => onSave(prefix, snapshot);
        if (timer.current === null) timer.current = setTimeout(flush, 1000);
      },
      onSearchSuggestions: useWebSearch
        ? (html) =>
            setSearchSuggestions((previous) =>
              previous.includes(html) ? previous : [...previous, html],
            )
        : undefined,
      onError: (caught) => setError(speechErrorMessage(caught, t)),
      onPlaybackBlocked: () => setPlaybackBlocked(true),
      onToolCall: async (call, signal) => {
        if (external && call.name === webSearchTool.name) {
          const label = searchProviders[external];
          setSearchStatus(label + "…");
          try {
            const response = await searchWeb(settings, external, call.args.query, signal);
            setSearchStatus(label + " · " + response.results.length);
            return response;
          } catch (error) {
            if (!signal.aborted) setSearchStatus(String(error));
            throw error;
          }
        }
        if (call.name !== RAG_SEARCH_TOOL_NAME) return runTool(call, signal);
        const id = ++ragSearchID.current;
        setRagReport({ type: "pending" });
        const cancel = () => {
          if (ragSearchID.current === id) setRagReport(null);
        };
        signal.addEventListener("abort", cancel, { once: true });
        try {
          const result = await runTool(call, signal);
          if (
            !signal.aborted &&
            ragSearchID.current === id &&
            result &&
            typeof result === "object" &&
            "results" in result &&
            Array.isArray(result.results)
          ) {
            setRagReport({ type: "results", count: result.results.length });
          }
          return result;
        } catch (caught) {
          if (!signal.aborted && ragSearchID.current === id) {
            setRagReport({
              type: "error",
              message: speechErrorMessage(caught, t),
            });
          }
          throw caught;
        } finally {
          signal.removeEventListener("abort", cancel);
        }
      },
    };
    const active =
      provider === "gemini"
        ? new GeminiLiveSession(callbacks)
        : new OpenAILiveSession(callbacks);
    session.current = active;
    void active.start({
      apiKey,
      model: selectedModel,
      voice: selectedVoice,
      thinkingLevel,
      microphoneId: settings.speech.microphoneId,
      instructions: liveInstructions(
        settings.systemPrompt,
        includeContext && settings.chatHistoryLimit !== 0 ? messages : [],
        access,
      ),
      language,
      webSearch: useWebSearch,
      ...access,
    });
  }

  return (
    <section
      className="live-conversation"
      aria-labelledby={titleId}
      onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}
    >
      <header>
        <h2 id={titleId}>
          <AudioLines size={18} />
          {t("live.title")}
        </h2>
        <button
          className="chat-clear"
          type="button"
          ref={closeButton}
          onClick={close}
          aria-label={t("live.close")}
        >
          <X size={16} />
        </button>
      </header>
      <div className="live-conversation-body">
        {configuring ? <>
          <p className="live-notice">{t("live.notice")}</p>
          <div className={thinkingAvailable ? "live-conversation-options" : "live-conversation-options live-no-thinking"}>
            <label className="settings-field">
              <span>{t("live.provider")}</span>
              <select value={provider} onChange={event => {
                setProvider(event.target.value === "openai" ? "openai" : "gemini");
                setModel("");
                setVoice("");
                setThinkingLevel(undefined);
                if (webSearch === "google") setWebSearch("");
                setError("");
              }}>
                <option value="gemini" disabled={!geminiKey}>Gemini</option>
                <option value="openai" disabled={!openAIKey}>OpenAI</option>
              </select>
            </label>
            <label className="settings-field live-model">
              <span>{t("live.model")}</span>
              <select value={selectedModel} title={selectedModel} onChange={event => {
                setModel(event.target.value);
                setThinkingLevel(undefined);
              }}>
                {models.map(item => <option key={item}>{item}</option>)}
              </select>
            </label>
            {thinkingAvailable &&
              <label className="settings-field">
                <span>{t("live.thinkingLevel")}</span>
                <select value={thinkingLevel ?? (selectedModel === GEMINI_4_LIVE ? "" : "LOW")} onChange={event => {
                  const value = event.target.value;
                  setThinkingLevel(value === "LOW" || value === "MEDIUM" || value === "HIGH" ? value : undefined);
                }}>
                  {selectedModel === GEMINI_4_LIVE && <option value="">{t("live.fast")}</option>}
                  {["LOW", "MEDIUM", "HIGH"].map(level => <option key={level}>{level}</option>)}
                </select>
              </label>}
            <label className="settings-field">
              <span>{t("live.voice")}</span>
              <select value={selectedVoice} onChange={event => setVoice(event.target.value)}>
                {voices.map(item => <option key={item}>{item}</option>)}
              </select>
            </label>
          </div>
          {!apiKey && <p>{t("live.keyRequired")}</p>}
          <section className="live-conversation-options">
            <strong>{t("live.audio")}</strong>
            <LiveAudioDevices microphone={settings.speech.microphoneId} onMicrophone={onMicrophone}
              speaker={speaker} canSelectSpeaker={canSelectSpeaker} onTesting={setTesting}
              onSpeaker={id => {
                void audio.current?.setSinkId(id).then(() => { setSpeaker(id); setError(""); })
                  .catch(error => setError(speechErrorMessage(error, t)));
              }} />
          </section>
          <section className="live-conversation-options">
            <strong>{t("live.tools")}</strong>
            {(showWebSearch || searchChoices.length > 0) && <label className="settings-field">
              <span>{t("search.title")}</span>
              <select value={webSearch} onChange={event => {
                const value = event.target.value;
                setWebSearch(value === "google" || value === "tavily" || value === "brave" ? value : "");
              }}>
                <option value="">{t("search.off")}</option>
                {showWebSearch && <option value="google">Google Search</option>}
                {searchChoices.map(id => <option key={id} value={id} disabled={!searchKey(settings, id)}>
                  {searchProviders[id]}{!searchKey(settings, id) ? " · " + t("search.locked") : ""}
                </option>)}
              </select>
            </label>}
            {!!workspace && ragNames.length > 0 && <label className="settings-field">
              <span>{t("live.rag")}</span>
              <select value={selectedRag} onChange={event => setRagName(event.target.value)}>
                <option value="">{t("live.noRag")}</option>
                {ragNames.map(item => <option key={item}>{item}</option>)}
              </select>
            </label>}
            {useWebSearch && <p className="live-notice">{t("live.webSearchHistory")}</p>}
            <label className="live-conversation-check">
              <input type="checkbox" checked={includeContext && settings.chatHistoryLimit !== 0} disabled={settings.chatHistoryLimit === 0}
                onChange={event => setIncludeContext(event.target.checked)} />
              {t("live.context")}
            </label>
            {canReadFiles && <label className="live-conversation-check">
              <input type="checkbox" checked={fileAccess} onChange={event => setFileAccess(event.target.checked)} />
              {t(canDiscover ? "live.fileSearch" : "live.fileAccess")}
            </label>}
            {target && useFiles && <p className="live-notice">{target}</p>}
            {canWrite && <label className="live-conversation-check">
              <input type="checkbox" checked={writeAccess} onChange={event => {
                setWriteAccess(event.target.checked);
                setApproval("review");
              }} />
              {t("live.writeAccess")}
            </label>}
            {canWrite && writeAccess && <label className="settings-field live-approval">
              <span>{t("live.approval")}</span>
              <select value={approval} onChange={event => setApproval(event.target.value as Approval)}>
                <option value="review">{t("live.ask")}</option>
                {/\.md$/i.test(target) && <option value="file">{t("live.file")} · {target}</option>}
                {folder && <option value="folder">{t("live.folder")} · {folder}</option>}
                <option value="all">{t("live.all")}</option>
              </select>
              {(approval === "file" || approval === "folder") && <small>{approval === "file" ? target : folder}</small>}
            </label>}
          </section>
        </> : <>
          <strong>{selectedModel} · {selectedVoice}</strong>
          <p role="status">{t(state === "idle" ? "live.stopped" : `live.${state}`)}</p>
          {useWebSearch && <p className="live-notice">{t("live.webSearchHistory")}</p>}
          {searchStatus && <p role="status">{searchStatus}</p>}
        {selectedRag && (
          <p role="status">
            {ragReport?.type === "pending"
              ? t("live.ragPending")
              : ragReport?.type === "results"
                ? `${t("live.ragResults")}: ${ragReport.count}`
                : ragReport?.type === "error"
                  ? `${t("live.ragFailed")}: ${ragReport.message}`
                  : t("live.ragNotRun")}
          </p>
        )}
        </>}
        {error && (
          <p className="chat-error" role="alert">
            {error}
          </p>
        )}
        {pending && <LiveReview review={pending} />}
        {playbackBlocked && state === "connected" && (
          <button
            type="button"
            className="speech-secondary-button"
            onClick={() => {
              void audio.current
                ?.play()
                .then(() => setPlaybackBlocked(false))
                .catch(() => {});
            }}
          >
            {t("live.playAudio")}
          </button>
        )}
        {!configuring && hasTranscript && (
          <div
            className="live-conversation-transcript"
            aria-label={t("live.transcript")}
          >
            {transcript
              .filter(({ text }) => text.trim())
              .map(({ id, role, text }) => (
                <div key={id}>
                  <strong>
                    {role === "user"
                      ? t("live.you")
                      : provider === "gemini"
                        ? "Gemini"
                        : "OpenAI"}
                  </strong>
                  <p>{text}</p>
                </div>
              ))}
          </div>
        )}
        {!configuring && searchSuggestions.map((html) => (
          <LiveSearchSuggestions
            key={html}
            html={html}
            title={t("live.searchSuggestions")}
          />
        ))}
        <div ref={bottom} />
        <audio ref={audio} autoPlay playsInline hidden />
      </div>
      <footer>
        {state === "idle" ? <>
          {!configuring && <button type="button" className="speech-secondary-button" onClick={() => {
            setConfiguring(true);
            setSearchSuggestions([]);
            setTranscript([]);
          }}>{t("live.configure")}</button>}
          <button type="button" className="live-conversation-primary" disabled={!canStart} onClick={start}>
            <Mic size={15} />{t(configuring ? "live.start" : "live.restart")}
          </button>
        </> : <>
          <button type="button" className="speech-secondary-button" disabled={state !== "connected"}
            aria-pressed={muted} onClick={() => { session.current?.mute(!muted); setMuted(!muted); }}>
            {muted ? <MicOff size={15} /> : <Mic size={15} />}{t(muted ? "live.unmute" : "live.mute")}
          </button>
          <button type="button" className="live-conversation-primary" onClick={() => session.current?.stop()}>
            <PhoneOff size={15} />{t("live.stop")}
          </button>
        </>}
      </footer>
    </section>
  );
}
