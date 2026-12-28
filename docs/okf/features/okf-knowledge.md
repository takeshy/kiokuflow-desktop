---
type: Product Feature
title: OKF知識ソースとオントロジー
description: チャットで知識バンドルを参照し、単独ノートや OKF のオントロジーを使ってルールを検証・判定する方法。
tags: [okf, knowledge, chat, context, ontology]
timestamp: 2026-07-20T00:00:00+09:00
---

Open Knowledge Format（OKF）は、1ファイルを1概念として整理するvendor-neutralなMarkdown knowledge bundleです。各concept fileはYAML frontmatterに `type` を持ち、推奨fieldとして `title`、`description`、`tags` を使います。bundle rootの `index.md` は概念一覧です。

# kiokuflow-desktopでの利用

製品機能ガイドは `kiokuflow-desktop Help` built-in bundleとして常にselectorへ表示され、外部OKF rootを設定せず利用できます。他の知識を追加する場合は次の手順で外部bundleを登録します。

1. OKF bundleをWorkspace内に用意する。既定の検索rootは `Knowledge`。
2. OKF settingsで検索rootを設定する。
3. `index.md` を持つbundleを検出する。
4. チャット入力欄で、本のアイコンと同じ行の「＋」から「OKF」を開き、参照したいバンドルを選択する。

active bundleについては、**bundle内の`index.md`の内容だけ**が毎回system promptへ追加されます。個々のconceptファイルの本文は最初から注入されるわけではなく、AIが`read_okf_document`というtoolを呼び出して、bundleIdと`index.md`に書かれているpathを指定したときだけ、その1文書の全文を取得します。これはAgent SkillのWorkflowを`run_skill_workflow`で必要な時だけ実行する仕組みと同じ考え方で、常時の送信量を抑えつつ、必要な詳細だけを都度取りに行かせる設計です。

`kiokuflow-desktop Help` built-in bundleの文書はアプリと一緒にレビュー済みのため、`read_okf_document`で取得する本文は全文です。外部bundleの本文は1ファイルあたり最大20,000文字までに制限されます。`log.md`はどちらの場合もpathで直接指定しても取得できません。1bundleの文書数上限（built-in bundleは25）は、あくまでbundle内に置ける文書ファイル数の上限であり、system promptへ注入される量とは別の話です。

OKFはcurated knowledge向けです。全文検索が必要な大量資料には[Local RAG](/features/local-rag.md)を使います。

# オントロジーでルールを判定する

本のアイコンと同じ行の「＋」から「会員割引のサンプルを試す」を選ぶと、AI や API キーを使わずに動作を確認できます。「ローカルで判定」で 5 件の期待値と判定を比較します。注文額が 3,000 以上、会員資格が有効、購入回数が 5 回以上という条件です。テストデータの `orderB` の金額を 2999 から 3000 に変えて再実行すると、1 件だけ期待値と合わなくなります。情報が足りない場合は「情報不足」になり、判定の説明で不足項目を確認できます。

- 「オントロジーを作成」では、OWL の JSON-LD または `jsonld` コードブロックを含む Markdown を貼り付けて検証できます。テスト用の `individuals` と任意の `expected` は別の `json` ブロックに保存します。新規ファイルの保存先は Workspace 内の未使用の `.md` パスです。
- 「オントロジー」には、冒頭の YAML に `type: Ontology` のあるノート、`ontology.md`、`*.ontology.md`、`*.jsonld`、`Ontologies/` 内の候補が表示されます。「他のファイルから選択」で別の Markdown、JSON-LD、JSON も選べます。複数選択が可能で、チャットを切り替えると単独ファイルの選択は解除されます。
- 選択中のファイル名や Workspace の右クリックメニューから、概念と関係を確認してテストできます。保存済みファイルのテスト入力を変えても元ファイルは変わりません。コメントを保存すると、定義全体または概念の `rdfs:comment` が更新されます。
- OKF バンドルの `index.md` と同じ場所に `ontology.md` を置くと、そのバンドルの選択だけで判定に使えます。判定時は 20,000 文字を超える定義も全文を読み込みます。
- ツール呼び出し対応モデルでは、`describe_ontology` で概念とプロパティを確認し、`classify_with_ontology` で事実に基づく判定、理由、出典、不足項目を取得します。各呼び出しの対象は選択中の 1 ファイルまたは有効な 1 バンドルです。
- 単独ノートの下書きには `/ontology`、選択した OKF のルール抽出には `/okf-ontology` を使います。`validate_ontology` の結果から下書きを開き、警告や境界値テストを確認してから保存してください。検証だけではファイルは作成されません。

# 外部bundleを作るときの注意

`index.md`はAIが最初に見る唯一の手がかりになるため、単なる目次ではなく「目的から探す」ような分類と、各文書への正しいpath・簡潔な説明を必ず書いてください。AIはここに書かれたpathを頼りに`read_okf_document`を呼び出すため、リンク切れやpathの誤りがあると詳細を取得できません。1ファイル1概念の原則を保ち、`type`・`title`・`description`は各文書のfrontmatterに省略せず設定してください（`read_okf_document`で取得した文書のtitle表示に使われます）。
