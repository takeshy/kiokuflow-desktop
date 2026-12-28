<p align="center">
  <img src="build/appicon.png" alt="kiokuflow-desktop アイコン" width="128">
</p>

# kiokuflow-desktop

Chatはサイドバーの通常幅・拡張幅のワンクリック切替、コンパクトなMarkdown手動保存、自動履歴の保存件数上限に対応しています。手動ノートは`YYYYMMDD-HHmmss_チャットタイトル.md`形式で、履歴上限の初期値は100件、`0`は無制限です。

> **AI が賢くなった今、データの価値はどんどん高まっています。**<br> **kiokuflow-desktopはアイデアのためのIDE。感想、メモ、資料、活動記録や秘密のトークンなどあらゆる情報を自分のパソコンのディスクに集めて、AIのコンテキストに変える、オープンなワークスペースです。**
[English README](README.md)

[Microsoft Storeで入手](https://apps.microsoft.com/detail/9PH8RH26NTD5) ·
[プライバシーポリシー](https://takeshy.github.io/kiokuflow-desktop/privacy.html)

![PDFとHTMLの調査ノートを比較するkiokuflow-desktopワークスペース](docs/images/col.png)

## プロンプトではなく、いま取り組んでいるものから始める

**多くのAIツールはチャットボックスから始まります。kiokuflow-desktopは、いま読んでいるものから始まります。**
ドキュメントを開き、重要な箇所を選択すれば、その作業と周辺情報をChat、メモ、Workflowの根拠あるコンテキストとして使えます。元の資料を離れ、その意味をプロンプトとして組み立て直す必要はありません。

**AIを使うための最高のインターフェースは、構文ではなく意図です。**
kiokuflow-desktopでは、「この選択範囲について聞く」「これをメモする」「これらのnoteを整理する」「このWorkflowを実行する」といった意図そのものがインターフェースになります。file、選択範囲、現在のWorkspaceがコンテキストを運び、ユーザーは意図を伝えます。

## このアプリで実現したかったこと

kiokuflow-desktopは、これまで自作してきた3つのプロジェクトの発想を組み合わせたアプリです。

- **[mdwys](https://github.com/takeshy/mdwys)**の、すぐ開けてメモと出典を結びつけられるドキュメント閲覧・編集体験
- **[kiokuflow](https://github.com/takeshy/kiokuflow)**の、RAG、OKF、AI Chat、Dashboard、Workflow機能
- **[obsidian-llm-hub](https://github.com/takeshy/obsidian-llm-hub)**で試してきた、LLM CLIとローカルmodelの連携

目標は、オンラインサービスを必須にせず、普段使いできる軽量なMarkdownアプリでAIをフル活用することです。runtimeを必要としない単一実行ファイルとして配布し、現在のWindows amd64 buildは20 MB未満です。

ファイルは通常のローカルファイルのままです。AIを使わなくても、閲覧・編集、引用付きメモ、Dashboard、Canvas、Base、Kanban、履歴、Trashを利用できます。必要なときだけ、OpenAI、Gemini、Vertex AI、Anthropic、Codex、Claude CLI、Antigravity CLI、Local LLMへ同じWorkspaceから接続します。

**特定のmodelに依存しない設計です。**
hosted APIでも、すでに入っているcoding CLIでも、手元で動くlocal
modelでも、同じWorkspaceを読み、同じtoolを使います。設定したCLIはChat、Workflowの作成・修正、Workflow内のLLM
stepにも利用でき、providerの変更は設定の切り替えだけで済みます。

MCP Server、Agent Skill、OKF bundle、PluginとAIをフルで活用できる環境が整っています。

## Chat の添付・分岐・スキル

入力欄に画像を貼り付けて送信すると、次の質問でも同じ添付を参照できます。ユーザーメッセージの横にある分岐ボタンを押すと、その時点までの会話を新しいチャットに引き継ぎ、本文と添付を編集して送り直せます。元の会話も履歴に残ります。AI 設定の **Prior messages sent with each chat request** は送信する過去のメッセージ数です。空欄で無制限、`0` で今回のメッセージのみを送ります。

初回はスキルがすべて未選択です。次の新規チャットには、直前のチャットで選んだスキルを引き継ぎます。開いているファイルを切り替えても、チャットの選択は変わりません。スキルと MCP サーバーは同じメニューで検索・選択できます。組み込みの `/skill-creator` でスキルを作成でき、`SKILL.md` の先頭に `systemPrompt: SYSTEM.md` と書くと、そのスキルを選んだときに同じフォルダーのファイルをシステムプロンプトに追加します。送信時のローカル日時も反映します。

API モデル一覧にないモデルは **Manual chat model ID** で登録できます。Claude Code を使うには CLI 設定で **Claude CLI** を検証してから Chat で選びます。print モードでテキストファイル、画像、PDF を送信できます。今回の添付はすべて送信し、過去の添付は新しい順に、Base64 換算で合計 16 MiB まで再送します。ファイルツールが有効なとき、Claude は現在の Workspace 内を読み取れます。追加の作業ディレクトリには Claude Code の権限設定が適用されます。

Antigravity のチャットには `--input-format stream-json` に対応した `agy` が必要です。**Verify CLI** は対応状況を確認し、短いテストメッセージを送信します。更新を案内された場合は `agy update` の後に再検証してください。チャットルーティングがオフのときは Antigravity 側の会話を再開し、新しいメッセージと現在の指示だけを送ります。会話を始めるターンでは、設定した件数の履歴を送ります。チャットルーティングがオンのときは、設定した件数の履歴を毎回送ります。途中で別のプロバイダが回答したときや、再開したターンが失敗したときは、次の Antigravity のターンで履歴全体から新しい会話を始めます。過去の添付には同じ 16 MiB の上限を適用します。Antigravity 自身も履歴を保存するため、Gemini・Vertex AI で Google 検索を有効にした会話では、それまでの会話を送りません。テキストは本文に含め、それ以外の添付はそのリクエスト専用の一時ディレクトリに展開します。読み取れる形式は CLI とモデルによって異なります。

Jev または Gemini Decision 2 を有効にすると、手動選択を維持しながら、メッセージに応じてスキル、OKF、MCP を追加できます。自動選択は初期状態でオフです。Workflow の `decision` ノードは真偽値、数値のしきい値、選択肢ごとの分岐、複数の判定結果の JSON 保存に対応します。

Gemini Decision 1 を指定した既存の設定やワークフローでも、自動的に Gemini Decision 2 を使います。しきい値はそのまま引き継ぎます。[モデルの変更で判定確率が変わる場合がある](https://aistudio.google.com/docs/decisions-api#calibration-migration)ため、普段の入力で意図した分岐になるか確認してください。

## できること

- **ルールを端末内で判定する。** チャットで、本のアイコンと同じ行の「＋」から「会員割引のサンプルを試す」→「ローカルで判定」を選ぶと、モデルや API キーなしで 5 件のテストを試せます。[単独のオントロジーノート](docs/examples/member-discount-ja.md)や、`index.md` と同じ場所に `ontology.md` を置いた OKF バンドルを選択できます。ツール対応モデルなら、判定理由や不足情報をチャットで確認できます。下書きには `/ontology` または `/okf-ontology` を使い、内容を確認してから保存します。
- **普段使いのMarkdownアプリにする。**
  `.md`へ関連付け、ExplorerやFinderからすぐ開き、Preview、WYSIWYG、Rawを切り替えて編集できます。**全文コピー**で、フロントマターや未保存の編集を含む Markdown 原文をコピーできます。
- **書いた場所を忘れたメモを意味で探す。** Markdown、HTML、text、PDF、対応mediaをLocal
  RAGへ索引し、ファイル名や保存場所を思い出せなくても検索できます。
- **雑なメモをAIに整えてもらう。**
  Chatへ清書、要約、分類、再構成を依頼し、提案されたfile変更を確認してから適用できます。
- **読書中の疑問や感想を出典と一緒に残す。**
  Markdown、PDF、EPUB、HTML、技術書を読みながら引用付きメモを作り、後からメモと原文を行き来できます。
- **情報収集を自動化する。**
  たとえば英語の技術記事をWorkflowで翻訳し、読みやすいインフォグラフィックnoteへ変換できます。
- **日々の作業をひとつの画面に集める。**
  KanbanやCalendarでTaskや予定を管理し、Timelineへ雑多な活動を記録し、よく使うfileへすぐアクセスしたり、アカウントなどの情報をパスワードをかけて必要な時に取り出せます。
- **会話をそのまま日々の記録にする。** ChatやDiscord
  Botへ「メモして」と頼むと、回答や要点をWorkspaceの標準Timelineへ保存できます。
- **自作アプリの知識をAIへ正確に渡す。** ドキュメントをOKF bundleというLLM
  Wikiにし、Chatから素早く根拠のある回答を得られます。
- **外部の作業環境と接続する。** MCP
  ServerでGit履歴から日報を作り、PluginでGoogle
  Driveなどへfileを同期・backupできます。

**Wikiリンク** — Markdownのソース編集で `[[` を入力するとファイルを検索できます。同じツリーからファイルをドラッグすると埋め込みになります。同名のノートは `[[Projects/Plan]]` のようにパスで区別できます。Workspace内またはFiles内でファイルやフォルダを移動・改名すると、参照先を特定できるMarkdownのリンクを更新し、更新前の内容をローカル履歴に保存します。プレビューとTimelineでは、3階層までのノート、見出し、ブロック、Canvas、`![[report.pdf#page=3]]` のようなPDFページを表示できます。

## PluginでWorkspaceを育てる

kiokuflow-desktopは、内蔵のドキュメント機能やAI機能だけに限定されません。**Settings
→ Plugins**からPluginを追加すると、用途に特化したアプリケーションを同じローカルWorkspace内で利用できます。

Desktop 専用パッチは、リリースの `hostPatches` に `kiokuflow-desktop` を指定します。
旧識別子を指定したプラグインのリリースもインストールできます。

同じ画面から、ポータブルな[Agent Plugins v1.0.0](https://agent-plugins.org/)も利用できます。公開GitHub
packageをpreviewしてinstallすると、含まれるAgent Skillsとstdio／Streamable HTTP MCP
Serverが追加されます。packageはcommitへ固定され、kiokuflow-desktop固有のUI Pluginとは独立して有効化、更新、削除できます。更新内容はinstall前にpreviewされ、MCP
Serverはtest後にのみ有効化できます。更新で接続設定が変わった場合、以前の承認は自動的に解除されます。

- **[Audio Score](https://github.com/takeshy/hub-audio-score)**：機械学習による音高検出、音源分離、MIDI入出力、PDF出力、任意のAIコード解析を使い、音声から再生可能な楽譜を作成します。
- **[Accounting](https://github.com/takeshy/hub-accounting)**：Beancount互換の複式簿記、取引入力、検証、財務レポートを追加し、帳簿はplain textのまま保持します。
- **[Ronginus](https://github.com/takeshy/hub-ronginus)**：設定済みの複数AI・ローカルmodelへ異なる役割を与えて討論させ、結論と投票結果をまとめます。
- **[Google Drive Sync](https://github.com/takeshy/kiokuflow-gdrive)**：Desktop
  Workspace全体をkiokuflowのGoogle Drive rootへ接続し、Pull/Push対象の事前確認とfile単位のconflict解消を提供します。

AIは任意です。API key、cloud
account、network接続がなくても、kiokuflow-desktopはローカルのドキュメント・ナレッジWorkspaceとして動作します。

## 音声入力

設定の「音声入力」で「音声認識API」を選ぶと、OpenAI、whisper.cpp、
OpenAI互換API、Gemini Transcribeを切り替えられます。
Gemini／OpenAIは、現在チャットで選択中のAIに関係なく、AI設定に登録済みの対応するAPIキーを使用します。
未登録の場合だけ音声入力用のAPIキーを設定できます。AI設定へ登録すると、自動でそちらに切り替わります。
Transcribeは次の2つの接続方法に対応しています。

より低遅延で入力する場合は、OpenAI、Gemini API、Vertex AI に対応する
「Live transcription」を選べます。話している途中の認識結果も Chat の下書きへ表示されます。
疑問符・改行・感嘆符・送信の音声コマンドと、`日記書いて => /daily` のような
置換ルールも設定できます。

- **AI Studio**：Gemini APIキーを使用します。
- **Vertex AI**：現在のAI設定のGoogleログインとProject IDを使用し、変更にも自動追従します。
  音声用の接続設定は不要です。Vertex AI APIの有効化とモデルの利用権限が必要です。
  音声設定で `us` または `eu` を選ぶと、AI Studio と同じく録音に `gemini-transcribe-1`、ライブに `gemini-transcribe-live-1` を使用します。既定の `global` では 3.5 プレビュー版を使用します。

録音方式と Live transcription では、設定の「音声入力 > マイクと言語」でマイクを選べます。
「マイクを確認」を押すと、選択した機器への接続を確認し、機器一覧を更新します。
ブラウザ音声認識では、OS の既定のマイクを使用します。

言語は `auto`（自動判定）、`ja-JP`（日本語）、`en-US`（英語）などを指定できます。
録音は保持分を含めて最大5分で、停止後に認識結果を下書きに反映します。
接続テストは短い無音データを送信します。API利用料金が発生する場合があります。
Cloud Speech-to-Text V1の設定は不要です。

日本語の送信の合図は既定で「以上」、英語では「over」です。言語が`auto`の場合はアプリの表示言語に合わせます。独自の合図や空欄の設定はそのまま使えます。
下書きが空のまま送信の合図だけを言うと、送信せずに聞き取りを終了します。
発話を検出できなかった録音は文字起こしせず、APIへも送りません。
保持中の録音の案内やエラー表示は、右端の×でその場で閉じられます。

返信の読み上げにも対応しています。設定の「音声入力 > 読み上げ」、またはChat入力欄の
ツールボタンのメニューで「返信を自動で読み上げる」を有効にでき、読み上げ速度も同じ場所で変更できます。
マイクボタンで開始すると音声モードに入り、返信のたびにマイクを自動で開き直します。
マイク横の×は、この「返信後に自動でマイクをオンにする」動作だけを止めます。

仕様：[Gemini API](https://ai.google.dev/gemini-api/docs/generate-content/transcribe)、
[Vertex AI](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-5-transcribe)。

## ライブ音声会話

通話は Chat サイドバー内で開くため、会話中も Workspace を操作できます。

Chat 上部の「ライブ音声会話」から、通常のチャットとは別に Gemini または OpenAI を選べます。「設定 → AI」で登録したキーを使います。声の選択、マイクの確認、対応環境でのスピーカーの選択ができます。マイク設定は音声入力と共通です。Gemini の既定は `gemini-4-live` の高速モードで、推論レベルを LOW・MEDIUM・HIGH から選べます。

サイドバーでミュート、割り込み、停止、再開ができます。文字起こしは現在のチャットに保存されます。Gemini の Google 検索を使った通話の文字起こしと検索候補は Live 内だけに表示されます。直近の会話、Workspace のファイル参照、RAG インデックスを個別に選べます。

書き込み可能な Workspace では、Markdown ノートの作成・追記・指定箇所の編集を許可できます。変更ごとに差分を確認し、適用・修正依頼・キャンセルを選べます。通話中に限り、現在のノート、同じフォルダ以下、または Workspace 内の全ノートの変更を自動承認できます。編集中の内容は先に保存してください。

### ウェブ検索

「設定 → AI → ウェブ検索」で **Tavily** または **Brave Search** のキーを登録します。認証情報の暗号化を有効にすると、共通パスワードで保護されます。Live と、関数呼び出しに対応したモデルの通常チャットで検索先を個別に選べます。検索語は選んだサービスに送信され、利用料がかかる場合があります。

## スクリーンショット

### AIの変更をファイルへ反映する前に確認する

ChatはWorkspace内のファイル変更を提案できます。実際のdiffを確認し、必要ならhunk単位で選び、承認した変更だけを適用できます。

![AIが提案したファイル変更のレビュー](docs/images/ai_file_review.png)

### アイデアと出典をつないだままにする

Markdown、PDF、EPUBの文章を選択し、ドキュメントの横で引用付きメモを作成できます。本文のハイライトからメモへ、メモの引用から原文へ移動できます。

![出典とつながったメモタイムライン](docs/images/memo_timeline.png)

### プロジェクトに合わせてワークスペースを組み立てる

PDF、HTMLの調査ノート、Markdown、各種ツールを行・列に配置し、Dashboardを可搬なYAMLファイルとして保存できます。

ExplorerやFinderから関連付けられたファイルを開くと、特殊な `single` Dashboardでそのファイルだけを表示します。分割やウィジェット追加を選ぶと、既存のDashboardを選択するか新規作成でき、開いていたファイルを引き継ぎます。ファイルを指定せずに起動すると、`single` を含む前回のDashboardを復元します。

![kiokuflow-desktopの行レイアウト](docs/images/row.png)

### 知識を見失わない

メモのあるすべてのドキュメントを、最近の活動順に確認できます。

![メモ一覧](docs/images/memo_list.png)

### 編集前の状態へいつでも戻る

保存済みのファイルversionとidle checkpointを確認し、現在の内容との差分を比較して、必要な時点へ復元できます。

![左右のdiffを表示したファイル履歴](docs/images/file_history.png)

## アーキテクチャ

kiokuflow-desktop は Go、Wails、Node.js、Vite、React、Wysimark-lite、pdf.js
で構築されています。

デスクトップシェルが、ユーザーの選んだワークスペース内のローカルファイル操作を提供します。React
フロントエンドがドキュメントとワークスペースツールを描画し、AI
Provider、ローカル CLI、MCP Server、Skill、Plugin、YAML Workflow
が拡張可能なインテリジェンス層を構成します。

### 対応形式

- ドキュメント：Markdown、テキスト、HTML、PDF、EPUB、画像
- ワークスペース：Dashboard、Base、Kanban、JSON Canvas、Workflow YAML
- 暗号化ファイル：元の形式を保持する自己完結型の `.encrypted`

### セーフティモデル

- Workspace APIとAI file
  toolsは、選択したWorkspaceフォルダ内に限定されます。Workspace外から開いたファイルは、明示的に開いたFiles
  directory内に限定され、どちらのscopeでも`..`やシンボリックリンクによる脱出を拒否します。
- 上書き前のファイルを最大50世代保存し、削除したファイルは Trash
  から復元できます。
- AI が提案した編集やファイル名変更は、確認後にのみ適用されます。
- Plugin は `files`、`storage`、`network`、`llm` などの権限を宣言します。
- File Widgetのテキストは入力停止後に自動保存されます。暗号化テキストもsession
  passwordで再暗号化して自動保存し、binary previewはread-onlyです。

## インストール

Windowsでは[Microsoft Store](https://apps.microsoft.com/detail/9PH8RH26NTD5)からインストールできます。更新は自動で適用されます。

それ以外の環境では、GitHub Releases から実行ファイルをダウンロードしてください。実行時に
Node.js や Go は必要ありません。

配布される実行ファイル：

- `kiokuflow-desktop-linux-amd64`（WebKitGTK 4.1）
- `kiokuflow-desktop-linux-arm64`（WebKitGTK 4.1）
- `kiokuflow-desktop-darwin-arm64.app.zip`
- `kiokuflow-desktop-windows-amd64.exe`
- `kiokuflow-desktop-windows-arm64.exe`
- `kiokuflow-desktop-windows-amd64.msix`（Microsoft Storeと同じpackage。直接installも可能）
- `kiokuflow-desktop-windows-arm64.msix`（Microsoft Storeと同じpackage。直接installも可能）

Linux版はWebKitGTK 4.1を使用し、Debian 12/13やUbuntu 24.04以降に対応
します。runtime libraryが未installの場合は、次のcommandでinstallしてください。

```bash
sudo apt install libwebkit2gtk-4.1-0
```

各リリースには `THIRD_PARTY_NOTICES.md` も含まれます。同じ内容をアプリ内の
**Settings → General → Third-party notices** から確認できます。

Linux では、ダウンロードしたファイルに実行権限を付けます。

```bash
chmod +x kiokuflow-desktop-linux-amd64
```

macOS 12以降のApple Silicon Macでは、次のinstallerで `~/Applications` に
アプリを配置できます。Go、Node.js、管理者権限は不要です。

```bash
curl -fsSL https://raw.githubusercontent.com/takeshy/kiokuflow-desktop/main/scripts/install_macos.sh -o /tmp/kiokuflow-install.sh
sh /tmp/kiokuflow-install.sh
```

installerは配布archiveのSHA-256を検証してからinstallします。
`.app.zip` を含むreleaseのtag（例: `v1.8.0`）を引数に渡すとversionを指定できます。
配置先は環境変数 `KIOKUFLOW_INSTALL_DIR` で変更できます。既存アプリはbackupされます。
Finderから **kiokuflow-desktop** を起動してください。

手動の場合はGitHub Releasesの `kiokuflow-desktop-darwin-arm64.app.zip` を展開し、
**kiokuflow-desktop.app** をApplicationsへ移動してください。アプリはad-hoc署名で、
Developer ID署名・公証はありません。信頼できるdownloadについて、起動前に
quarantine属性を削除してください。

```bash
xattr -dr com.apple.quarantine "/Applications/kiokuflow-desktop.app"
```

Mac上でapp archiveをbuildするには、次を実行します。

```bash
wails3 task darwin:package ARCH=arm64
```

## クイックスタート

1. kiokuflow-desktop を起動し、ローカルのワークスペースフォルダを選びます。
2. `+ Add Widget` を押すか、ファイルをウィンドウへドラッグします。
3. 資料を行または列に配置します。
4. AI を使う場合は Settings で有効にし、Provider を設定します。
5. `@file` でファイルを追加するか、文章を選択して右クリックメニューの
   「AIに相談」を使い、Chat に根拠を渡します。

OS の「プログラムから開く」または起動引数からもファイルを開けます。

```bash
kiokuflow-desktop note.md research.pdf book.epub
```

## 開発

必要な環境：

- Node.js 24 以上
- Go 1.26 以上
- Wails v3.1.0（`go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0`）
- 利用する OS 向けの Wails platform dependencies

依存関係をインストールし、Web UI を起動します。

```bash
npm install
npm run dev
```

デスクトップアプリを開発モードで起動します。

```bash
npm run desktop
```

型チェックとビルド：

```bash
npm run check
npm run build
npm run desktop:build
```

デスクトップビルドでは Developer Tools が有効です。`Ctrl+Shift+I`（macOS では
`Cmd+Option+I`）で WebView のインスペクターを開けます。

Windows SDKを導入したWindows環境では、Microsoft Store提出用MSIXを生成できます。

```bash
wails3 task windows:msix ARCH=amd64
wails3 task windows:msix ARCH=arm64
```

Partner Centerへ提出する前に、`build/windows/msix/AppxManifest.xml` の
`Identity`名とPublisherを、予約したStore製品に割り当てられた正確な値へ
置き換えてください。

## RAG検索

Local RAGのhybrid検索（BM25＋ベクトル検索・RRF統合）は標準ONで、明示的にOFFにできます。
リランキングはRAGごとに **OFF（標準・未選択時）／Jev／Gemini Decision 2** を選択します。
GeminiはAI設定のnative Geminiキー、Jevは直接キーまたは明示的に選択したOpenRouterキーを使います。
点数は0〜3、Top Kは最終件数です。「一致するまで検索」は40候補ずつ最大1,000候補を調べ、
BM25で一致した候補（ベクトルとの両方を含む）は1/3点以上、ベクトルのみは2/3点以上で停止します。最小コサイン類似度はベクトル候補に適用し、ハイブリッド検索結果にはRRFスコアを表示します。採点失敗時は警告付きで元の結果を返し、採点できないメディアの順位を保持します。
選択したサービスだけに索引本文を送信します。**Verify selected provider** で接続を確認できます。


## 謝辞

kiokuflow-desktop に組み込まれている Markdown、Base、Canvas の Agent Skill
には、[kepano/obsidian-skills](https://github.com/kepano/obsidian-skills)
を参考に翻案したドキュメントが含まれます。これらのファイル形式に対応する kiokuflow-desktop
の機能は、公開されている仕様と振る舞いをもとに独自実装したものであり、Obsidian
のソースコードは使用していません。Canvas は、オープンな
[JSON Canvas 仕様](https://jsoncanvas.org/)に準拠しています。

成果をコミュニティへ公開してくださった Steph
Ango（@kepano）氏、プロジェクトのコントリビューター、JSON Canvas
のメンテナーの皆様に、心より敬意と感謝を表します。著作権およびライセンスの詳細は、[第三者ライセンス通知](THIRD_PARTY_NOTICES.md)をご覧ください。

kiokuflow-desktop の WYSIWYG Markdown
エディターには、[portive/wysimark](https://github.com/portive/wysimark)
を軽量化したフォークである
[takeshy/wysimark-lite](https://github.com/takeshy/wysimark-lite)
を使用しています。MIT License のもとで基盤を公開してくださった Wysimark
の作者とコントリビューターの皆様に、敬意と感謝を表します。

kiokuflow-desktop は
[Wails](https://wails.io/)（[wailsapp/wails](https://github.com/wailsapp/wails)）で構築されています。MIT
License のもとでフレームワークを公開してくださった Lea Anthony 氏と Wails
のコントリビューターの皆様に、敬意と感謝を表します。

kiokuflow-desktop は独立したプロジェクトであり、Obsidian との提携または Obsidian
による承認を受けたものではありません。


## MCP の承認と read-only ツール

MCPツールが返した画像はチャットに表示され、会話履歴にも保存されます。画像入力に対応したAPIモデルは同じターンで画像を読み取れます。WorkflowではHTTPの `mcp` ノードに `saveImageTo: photos`、次の `command` に `attachments: photos` を設定します。ファイル保存には `saveFileTo: files` と、`source: files`、`path: Exports/` の `file-save` を使います。リソースリンクは同じMCPサーバーから取得します。

MCP ツールは初期状態では実行ごとに承認が必要です。承認画面でサーバー名・ツール名・実行引数を確認し、「今回だけ許可」「このツールを常に許可」「拒否」を選べます。画面を閉じた場合も拒否になります。サーバー設定の「常に承認」は初期状態ではオフです。オンにするとそのサーバーの全ツールを承認なしで実行できます。個別に許可したツールは設定の許可リストから削除できます。ワークフローの `command` / `mcp` ノードで `confirm: "false"` を指定すると、自動実行を含め、そのノードの MCP 承認を省略します。その後の MCP App 操作には通常のサーバー設定が適用されます。read-only モードでは組み込みの読み取り・一覧・検索のみが使え、タイムライン追記を含む書き込みは禁止されます。外部 MCP やスキル内のワークフローはそれぞれの権限設定に従います。接続テスト中は編集操作が無効になり、失敗時のエラーを確認して修正できます。
