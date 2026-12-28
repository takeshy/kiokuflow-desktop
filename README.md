<p align="center">
  <img src="build/appicon.png" alt="kiokuflow-desktop icon" width="128">
</p>

# kiokuflow-desktop

Chat supports one-click normal/wide sidebar layouts, compact manual Markdown exports, and automatic history retention. Manual notes use `YYYYMMDD-HHmmss_Chat title.md`; the default history limit is 100 and `0` is unlimited.

> **As AI gets smarter, the value of your data keeps growing.**<br> **kiokuflow-desktop is the IDE for ideas—an open workspace that gathers thoughts, notes,
> reference materials, activity records, and even secret tokens on your own
> computer, then turns them into context for AI.**

[日本語 README](README_ja.md)

[Get it from the Microsoft Store](https://apps.microsoft.com/detail/9PH8RH26NTD5) ·
[Privacy Policy](https://takeshy.github.io/kiokuflow-desktop/privacy.html)

![kiokuflow-desktop workspace comparing a PDF with an HTML research note](docs/images/col.png)

## Start with the work, not the prompt

**Most AI tools start with a chat box. kiokuflow-desktop starts with what you're
reading.** Open a document, select the passage that matters, and turn the
surrounding work into grounded context for Chat, memos, or a Workflow. You do
not have to leave the source and reconstruct its meaning in a prompt.

**The best interface to an AI isn't syntax. It's intent.** kiokuflow-desktop treats
actions such as “ask about this selection,” “memo this,” “organize these
notes,” and “run this Workflow” as the interface. Files, selections, and the
current Workspace carry the context; the user supplies the intent.

## Why this app exists

kiokuflow-desktop brings together three ideas developed in earlier projects:

- the fast document viewing, editing, and source-linked memo experience of
  **[mdwys](https://github.com/takeshy/mdwys)**;
- the RAG, OKF, AI Chat, Dashboard, and Workflow features of
  **[kiokuflow](https://github.com/takeshy/kiokuflow)**;
- the LLM CLI and local-model integrations explored in
  **[obsidian-llm-hub](https://github.com/takeshy/obsidian-llm-hub)**.

The goal is a compact everyday Markdown application that can use AI deeply
without making an online service mandatory. It is distributed as a single
executable with no runtime dependency; the current Windows amd64 build is under
20 MB.

Files remain ordinary local files. Reading, editing, memos, Dashboards, Canvas,
Base, Kanban, history, and Trash work without AI. When needed, the same
Workspace can connect to OpenAI, Gemini, Vertex AI, Anthropic, Codex,
Claude CLI, Antigravity CLI, or a local LLM.

**No single model is the product.** Whichever provider is configured—a hosted
API, a coding CLI already installed on the machine, or a model running
locally—it reads the same Workspace and reaches the same tools. A configured CLI
can power Chat, draft and revise Workflows, and run the LLM steps inside a
Workflow, so changing providers is a settings change rather than a migration.

kiokuflow-desktop provides a complete environment for using AI together with MCP servers,
Agent Skills, OKF bundles, and Plugins.

## What you can do

- **Test rules locally.** In Chat, click **+** in the row with the book icon and choose **Try the member discount example** to run five checks without a model or API key. Select standalone [ontology notes](docs/examples/member-discount.md) or an OKF bundle with `ontology.md` beside `index.md`. A tool-capable chat model can classify facts and explain missing information. Use `/ontology` or `/okf-ontology` to draft rules and review them before saving.
- **Use it as your default Markdown app.** Associate `.md` files with kiokuflow-desktop,
  open them quickly from Explorer or Finder, and switch between Preview,
  WYSIWYG, and Raw editing. **Copy all** copies the current Markdown, including frontmatter and unsaved edits.
- **Find notes by meaning.** Build a local RAG index over Markdown, HTML, text, PDF,
  and supported media instead of relying on filenames or remembering where a
  note was written.
- **Let AI clean up the rough work.** Ask Chat to rewrite, summarize, classify,
  or reorganize notes, then review file changes before applying them.
- **Keep questions and impressions connected to their sources.** Add
  source-linked memos while reading Markdown, PDF, EPUB, HTML, or technical
  books, and return from a memo to the original passage.
- **Automate information gathering.** For example, a Workflow can take an
  English technical article, translate it, and create a readable infographic
  note.
- **Run daily work from one screen.** Use Kanban and Calendar for tasks and
  schedules, record miscellaneous activity in Timeline, and quickly access
  frequently used files. Password-protect account details and retrieve them
  only when needed.
- **Turn conversations into a daily record.** Ask Chat or the Discord bot to
  “memo this” and it can save the answer or key points directly to the Workspace
  system Timeline.
- **Give AI accurate product knowledge.** Publish your own app documentation as
  an OKF bundle so Chat can answer quickly from a curated LLM wiki.
- **Connect work systems.** Use an MCP server to turn Git history into a daily
  report, or a Plugin to back up and synchronize files with services such as
  Google Drive.

**Wiki links** — Type `[[` in raw Markdown to find a file. Drag files from the same tree into the editor to embed them. Use `[[Projects/Plan]]` to distinguish namesakes. Renaming or moving a file or folder within Workspace or Files updates unambiguous links in Markdown notes and saves their previous versions in local history. Preview and Timeline support nested notes up to three levels, headings, blocks, Canvas and PDF pages such as `![[report.pdf#page=3]]`.

## A workspace that grows with plugins

kiokuflow-desktop is not limited to built-in document and AI tools. Install
plugins from **Settings → Plugins** to add complete, task-focused applications
to the same local Workspace:

For desktop-specific release patches, use `kiokuflow-desktop` in `hostPatches`.
Plugin releases that use the previous desktop identifier can still be installed.

The same screen also supports portable [Agent Plugins v1.0.0](https://agent-plugins.org/).
Preview and install a public GitHub package to add its Agent Skills and stdio or
Streamable HTTP MCP servers. Packages are pinned to a commit and can be disabled,
updated, or removed independently from kiokuflow-desktop UI plugins. Updates are previewed
before installation, and an MCP server must be tested before it can be enabled;
approval is cleared automatically if an update changes its connection details.

- **[Audio Score](https://github.com/takeshy/hub-audio-score)** turns audio into
  playable sheet music with ML pitch detection, source separation, MIDI import
  and export, PDF export, and optional AI chord analysis.
- **[Accounting](https://github.com/takeshy/hub-accounting)** adds
  Beancount-compatible double-entry bookkeeping, transaction entry,
  validation, and financial reports while keeping the ledger in plain text.
- **[Ronginus](https://github.com/takeshy/hub-ronginus)** runs structured,
  role-based debates between multiple configured AI or local models, then
  collects conclusions and votes.
- **[Google Drive Sync](https://github.com/takeshy/kiokuflow-gdrive)** connects an
  entire Desktop Workspace to a kiokuflow Google Drive root with previewable
  pull/push operations and per-file conflict resolution.

AI is optional. Without an API key, cloud account, or network connection,
kiokuflow-desktop remains a local document and knowledge workspace.

## Voice input

In voice input settings, select the speech recognition API option to choose
OpenAI, whisper.cpp, an OpenAI-compatible API, or Gemini Transcribe.
Gemini and OpenAI reuse the matching API key registered in AI settings, regardless
of the active chat provider. When no matching key is configured, a speech-only
key can be entered. Registering an AI key automatically takes priority.
Transcribe supports two connections:

For lower-latency dictation, choose **Live transcription** with OpenAI, Gemini
API, or Vertex AI. Interim text appears in the Chat draft while you speak.
Speech settings also support question, line-break, exclamation and send commands,
plus replacement rules such as `daily note => /daily`.

- **AI Studio**: use a Gemini API key for `gemini-transcribe-1` (recorded) and `gemini-transcribe-live-1` (live).
- **Vertex AI**: reuse the current Google login and Project ID from AI settings,
  automatically following changes. No separate speech connection settings are needed.
  Enable the Vertex AI API and ensure access to the model. Choose `us` or `eu` in voice settings for the Transcribe 1 models. The default `global` location uses the 3.5 preview models.

For recorded and live transcription, choose a microphone in **Voice input →
Microphone and language**. **Test microphone** checks the selected device and
refreshes the device list. Browser speech recognition uses the system default
microphone.

Set the language to `auto`, `ja-JP`, `en-US`, or another supported language code.
Recording is limited to five minutes including retained clips. After recording
stops, the transcript is inserted into the draft. The connection test sends a
short silent recording; API usage may incur charges. Cloud Speech-to-Text V1
configuration is no longer needed.

The default send phrase is “以上” for Japanese and “over” for English. With
language set to `auto`, it follows the app language. Custom phrases and an empty
phrase remain unchanged.
Saying the send phrase with an empty draft ends listening instead of sending. A
recording with no speech in it is never transcribed, and the notices about
retained recordings or errors can be closed with their × button.

Answers can also be spoken: turn on **Read answers aloud automatically** in voice
settings or in the tool menu next to the Chat input, where the speaking rate can
be adjusted as well. Starting the microphone also starts voice mode, which
reopens the microphone after each answer; the × beside the microphone stops only
that automatic reopening.

References: [Gemini API](https://ai.google.dev/gemini-api/docs/generate-content/transcribe),
[Vertex AI](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-5-transcribe).

## Chat context and skills

Paste an image into the composer to attach it. Subsequent messages can refer to the original attachment. Use the fork button beside a user message to edit and resend it with its attachments in a new conversation. The original conversation stays in history. In AI settings, **Prior messages sent with each chat request** controls replay. Leave it blank for unlimited history or enter `0` to send only the current message.

A new chat carries over the skills selected in the previous chat. Your first chat starts with none selected, and switching files keeps your selection. Choose skills and MCP servers in the same searchable menu. The built-in `/skill-creator` helps write reusable Workspace skills. A skill can name a relative file such as `systemPrompt: SYSTEM.md` in its frontmatter. Active skills' prompt files and the local date and time are added to each chat request.

In AI settings, a provider's **Manual chat model ID** field accepts an exact API model ID. To use Claude Code, verify **Claude CLI** under CLI providers and select it in Chat. Claude receives text files, images and PDFs through print mode. The current turn includes all supported attachments. Earlier attachments share a 16 MiB base64 budget, newest first. When file tools are enabled, Claude can read files in the active Workspace. Additional working directories follow your Claude Code permission settings.

Antigravity chat requires an `agy` version with `--input-format stream-json`. **Verify CLI** checks protocol support and sends a short test message. If prompted to update, run `agy update` and verify again. When chat routing is off, a chat resumes Antigravity's own conversation and sends only the new message with the current instructions; the turn that starts a conversation sends the selected chat history. With chat routing on, each turn sends the selected chat history. Answering a turn with another provider, or a failed resumed turn, makes the next Antigravity turn start a new conversation from the full history. Earlier attachments use the same 16 MiB budget. If Google Search was enabled for a Gemini or Vertex AI turn, the earlier conversation is not sent, because Antigravity keeps its own transcripts. Text files travel inline. Other attachments are available to the CLI in a private temporary directory for that request. Which formats it can read depends on the CLI and model.

Jev or Gemini Decision 2 can optionally add relevant skills, knowledge bundles and enabled MCP servers for individual messages. Routing is off by default. The workflow `decision` node supports boolean branches, numeric thresholds (`score` or `noul`), named choices and a batch of questions saved as JSON.

Existing Gemini Decision 1 settings and workflows automatically use Gemini Decision 2. Thresholds stay unchanged. Check them against representative inputs because the [new model can assign different probabilities](https://aistudio.google.com/docs/decisions-api#calibration-migration).

## Live voice conversation

Choose **Live voice conversation** in the Chat sidebar. Select Gemini or OpenAI independently of the text model using the keys in **Settings → AI**. Choose a voice, test the microphone and select a speaker on supported systems. The microphone selection is shared with Voice input. Gemini defaults to `gemini-4-live` in Fast mode, with LOW, MEDIUM and HIGH thinking levels available.

Mute, interrupt, stop or restart without leaving the sidebar. The transcript is saved in the current chat. Gemini calls using Google Search keep their transcript and suggestions in Live only. You can choose recent chat context, Workspace file access and a RAG index separately.

When Workspace tools permit writing, enable Markdown creation, appending and targeted edits. Review each change, request a revision or cancel it. You can auto-approve changes to the current note, its folder or all Workspace notes for one call. Save your drafts first.

### Web search

Add a **Tavily** or **Brave Search** key in **Settings → AI → Web search**. The common password protects these keys when credential encryption is enabled. Choose the service separately in Live and in Chat with a model that supports function calls. Search terms go to the selected service and may incur charges.

## Screenshots

### Review AI changes before they touch your files

Chat can propose edits across Workspace files. Inspect the exact diff, choose
individual hunks when needed, and apply only the changes you approve.

![Reviewing an AI-proposed file replacement](docs/images/ai_file_review.png)

### Ideas stay linked to their sources

Select text in Markdown, PDF, or EPUB and create an anchored memo alongside the
document. Highlights navigate to memos, and memo quotes navigate back to the
source.

![Memo timeline with source-linked notes](docs/images/memo_timeline.png)

### A workspace shaped around the project

Arrange PDFs, HTML research notes, Markdown documents, and tools in rows or
columns, then save dashboards as portable YAML files.

Opening an associated file from Explorer or Finder opens only that file in the
special `single` dashboard. Splitting the view or adding a widget lets you choose
an existing dashboard or create one, carrying the open file into it. Launching
without a file restores the last dashboard, including `single`.

![kiokuflow-desktop row layout](docs/images/row.png)

### Knowledge remains discoverable

Browse every document with memos, ordered by recent activity.

![Memo list](docs/images/memo_list.png)

### Every edit has a way back

Review saved file versions and idle checkpoints, compare them with the current
file, and restore an earlier state when needed.

![File history with a side-by-side diff](docs/images/file_history.png)

## Architecture

kiokuflow-desktop is built with Go, Wails, Node.js, Vite, React, Wysimark-lite, and
pdf.js.

The desktop shell provides local filesystem access within a user-selected
workspace. The React frontend renders documents and workspace tools, while AI
providers, local CLIs, MCP servers, skills, plugins, and YAML workflows form an
extensible intelligence layer.

### Supported formats

- Documents: Markdown, plain text, HTML, PDF, EPUB, and images
- Workspace files: Dashboard, Base, Kanban, JSON Canvas, and Workflow YAML
- Encrypted files: self-contained `.encrypted` files that retain the original
  format

API providers include OpenRouter and OpenCode Go presets. Use **Verify & fetch
models** in AI settings, then select enabled models. Chat shows models from the
active provider profile. Existing API profiles need to be verified once after updating.

Local RAG stays on disk. Hybrid search (BM25 + vector, fused with RRF) is ON
by default and can be turned off. Each index has one Reranking selector:
**OFF** (default, including unselected/old settings), **Jev**, or **Gemini Decision 2**
(`gemini-decision-2`). Top K limits final results. Relevance scores of 0–3
are displayed separately from retrieval scores. Search until a match checks groups
of 40, up to 1,000 candidates. BM25 matches (including combined hits) qualify at 1/3, and vector-only matches at 2/3. The minimum cosine similarity applies to vector candidates. Hybrid results display their RRF ranking score. Scoring failures return original
results with a warning, and unscorable media keeps its retrieval position.
Gemini uses an unlocked native Gemini key from AI settings; Jev uses a direct key
from the [TypeSafe console](https://console.typesafe.ai/) or explicitly selected
OpenRouter credentials. Only the selected service receives indexed text for scoring;
there is no provider or credential fallback. Use **Verify selected provider** to
check the chosen connection.

### Safety model

Set up the common password under **Settings > Encryption** to encrypt saved API
keys with the same public key used for history; unlock them together after
restarting. Existing settings remain unencrypted until this is set up.

- Workspace APIs and AI file tools are limited to the selected Workspace
  directory. Files opened from elsewhere are limited to their explicitly opened
  Files directory; traversal through `..` or symlinks is rejected in both
  scopes.
- Up to 50 versions are saved before a file is overwritten, and deleted files
  can be restored from Trash.
- AI-proposed edits and renames require confirmation.
- Plugins declare permissions such as `files`, `storage`, `network`, and `llm`.
- File Widget text auto-saves after editing pauses. Encrypted text is
  re-encrypted with the session password and auto-saved; binary previews remain
  read-only.

## Install

On Windows, install it from the
[Microsoft Store](https://apps.microsoft.com/detail/9PH8RH26NTD5), which keeps
the app updated automatically.

Everywhere else, download a binary from the GitHub Releases page. Node.js and Go
are not required at runtime.

Available release artifacts:

- `kiokuflow-desktop-linux-amd64` (WebKitGTK 4.1)
- `kiokuflow-desktop-linux-arm64` (WebKitGTK 4.1)
- `kiokuflow-desktop-darwin-arm64.app.zip`
- `kiokuflow-desktop-windows-amd64.exe`
- `kiokuflow-desktop-windows-arm64.exe`
- `kiokuflow-desktop-windows-amd64.msix` (the Microsoft Store package, also
  installable directly)
- `kiokuflow-desktop-windows-arm64.msix` (the Microsoft Store package, also
  installable directly)

The Linux binaries use WebKitGTK 4.1 and support distributions such as Debian
12/13 and Ubuntu 24.04 or newer. Install the runtime library if it is
not already present:

```bash
sudo apt install libwebkit2gtk-4.1-0
```

Each release also includes `THIRD_PARTY_NOTICES.md`. The same notices are
available in the app under **Settings → General → Third-party notices**.

On Linux, make the downloaded file executable:

```bash
chmod +x kiokuflow-desktop-linux-amd64
```

On Apple Silicon Macs running macOS 12 or newer, install the app into
`~/Applications` with the installer (no Go, Node.js, or administrator access needed):

```bash
curl -fsSL https://raw.githubusercontent.com/takeshy/kiokuflow-desktop/main/scripts/install_macos.sh -o /tmp/kiokuflow-install.sh
sh /tmp/kiokuflow-install.sh
```

The installer verifies the release archive's SHA-256 digest before installation.
Pass a release tag, such as `v1.8.0`, to choose a version that includes the
`.app.zip` asset. Set `KIOKUFLOW_INSTALL_DIR` to choose another installation folder.
Existing installations are backed up. Launch **kiokuflow-desktop** from Finder.

Alternatively, extract `kiokuflow-desktop-darwin-arm64.app.zip` from GitHub Releases
and drag **kiokuflow-desktop.app** into Applications. The app is ad-hoc signed,
without Developer ID signing or notarization. For a trusted download, remove
its quarantine attribute before opening:

```bash
xattr -dr com.apple.quarantine "/Applications/kiokuflow-desktop.app"
```

To build the app archive locally on a Mac:

```bash
wails3 task darwin:package ARCH=arm64
```

## Quick start

1. Launch kiokuflow-desktop and choose a local workspace directory.
2. Click `+ Add Widget` or drag files into the window.
3. Arrange sources in rows or columns.
4. Enable AI in Settings and configure a provider if you want AI features.
5. Add a file with `@file`, or select text in a document and choose **Ask AI**
   from the context menu, to give Chat grounded context.

Files can also be opened through the operating system's **Open with** action or
as startup arguments:

```bash
kiokuflow-desktop note.md research.pdf book.epub
```

## Development

Requirements:

- Node.js 24 or newer
- Go 1.26 or newer
- Wails v3.1.0 (`go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0`)
- Wails platform dependencies for your OS

Install dependencies and run the web UI:

```bash
npm install
npm run dev
```

Run the desktop app in development mode:

```bash
npm run desktop
```

Type-check and build:

```bash
npm run check
npm run build
npm run desktop:build
```

Developer Tools are enabled in desktop builds. Press `Ctrl+Shift+I`
(`Cmd+Option+I` on macOS) to open the WebView inspector.

Build Microsoft Store MSIX packages on Windows with the Windows SDK installed:

```bash
wails3 task windows:msix ARCH=amd64
wails3 task windows:msix ARCH=arm64
```

Before Partner Center submission, replace the `Identity` name and publisher in
`build/windows/msix/AppxManifest.xml` with the exact values assigned to the
reserved Store product.

## Acknowledgments

kiokuflow-desktop's built-in Markdown, Base, and Canvas Agent Skills include documentation
adapted from
[kepano/obsidian-skills](https://github.com/kepano/obsidian-skills). The
corresponding file-format support in kiokuflow-desktop was independently implemented from
the publicly described formats and behavior; it does not incorporate Obsidian
source code. Canvas support follows the open
[JSON Canvas specification](https://jsoncanvas.org/).

We are grateful to Steph Ango (@kepano), the project contributors, and the
maintainers of JSON Canvas for making their work available to the community. See
[Third-Party Notices](THIRD_PARTY_NOTICES.md) for copyright and license details.

kiokuflow-desktop's WYSIWYG Markdown editor uses
[takeshy/wysimark-lite](https://github.com/takeshy/wysimark-lite), a lightweight
fork of [portive/wysimark](https://github.com/portive/wysimark). We thank the
Wysimark authors and contributors for the foundation they made available under
the MIT License.

kiokuflow-desktop is built with [Wails](https://wails.io/)
([wailsapp/wails](https://github.com/wailsapp/wails)). We thank Lea Anthony and
the Wails contributors for making the framework available under the MIT License.

kiokuflow-desktop is an independent project and is not affiliated with or endorsed by
Obsidian.


## MCP permissions and read-only tools

Chat displays inline images returned by MCP tools and keeps them in saved conversations. Vision-capable API models receive those images in the same turn. In a Workflow, set `saveImageTo: photos` on an HTTP `mcp` node and `attachments: photos` on the next `command`. To export files, use `saveFileTo: files` and a `file-save` node with `source: files` and a directory such as `Exports/`. Resource links are read through the same MCP server.

MCP tool calls require approval by default. The dialog shows the server name, tool name and execution arguments. Choose Allow once, Always allow this tool, or Deny; dismissing the dialog denies execution. Server settings provide an Always approve option (off by default) and a removable allowed-tool list. Workflow `command` and `mcp` nodes can use `confirm: "false"` to skip MCP approval for that node, including automatic runs. Later MCP App interactions follow the server settings again. Read-only mode allows built-in reading, listing and searching, and blocks built-in writes (including timeline append). External MCP and skill/workflow operations retain their own permissions. Connection tests disable editing while running and display errors for correction.
