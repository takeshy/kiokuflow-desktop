import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, afterEach, vi } from "vitest";
import { evaluateOntologyTest, extractOntologyFacts, validateOntology } from "onto-ts";
import { buildOkfSystemPrompt, discoverOkfBundles, okfOntologyPath } from "../okf/okf";
import { executeOntologyTool } from "./ontology-engine";
import {
  createOntologyContext, discoverOntologies, readOntologyFile, saveOntologyNote, standaloneOntologyPrompt, validOntologyPath,
} from "./ontology-files";
import { ONTOLOGY_TOOLS } from "./ontology-tools";

const workspace = { base: "/test", secretFolder: "private/keys" };
const ontology = JSON.stringify({
  format: "onto-schema/1", prefix: "https://example.org/rules#",
  properties: { price: { type: "integer", functional: true } },
  concepts: { Cheap: { equivalentTo: [{ op: "dataSome", property: "price", range: { lt: 100 } }] } },
});
const facts = JSON.stringify({ individuals: { item: { values: { price: 90 } } } });
const sample = (lang: string) => readFileSync(new URL("../../docs/examples/member-discount" + lang + ".md", import.meta.url), "utf8");
const ctx = createOntologyContext(workspace, [], "", [], "en");

afterEach(() => vi.unstubAllGlobals());

function seed(paths: Record<string, string>) {
  const contents = new Map(Object.entries(paths));
  const events = new EventTarget();
  const app = {
    ListWorkspaceFiles: () => [...contents.keys()].map(path => ({path})),
    ListWorkspaceDirectoryFiles: () => [...contents.keys()],
    ReadWorkspaceFile: (path: string) => ({path, content: contents.get(path)}),
    ListOntologyCandidates: () => [...contents].map(([path, frontmatter]) => ({path, frontmatter}))
      .sort((a, b) => a.path.localeCompare(b.path)),
    ReadOntologyFile: vi.fn((base: string, secret: string, path: string) => {
      assert.equal(base, workspace.base);
      assert.equal(secret, workspace.secretFolder);
      return contents.get(path);
    }),
    SaveOntologyNote: vi.fn((base: string, secret: string, path: string, content: string, original: string | null) => {
      assert.equal(base, workspace.base);
      assert.equal(secret, workspace.secretFolder);
      if ((contents.get(path) ?? null) !== original) throw new Error("Conflict");
      contents.set(path, content);
    }),
  };
  vi.stubGlobal("window", Object.assign(events, { go: { main: { App: app } } }));
  return { app, events };
}

test("draft validation returns reusable JSON-LD with boundary tests and preserves mismatches", async () => {
  assert.deepEqual(ONTOLOGY_TOOLS.map(tool => tool.name), ["describe_ontology", "classify_with_ontology", "validate_ontology"]);
  const result = await executeOntologyTool("validate_ontology", {
    ontology, facts: JSON.stringify({ ...JSON.parse(facts), expected: { item: { Cheap: "refuted" } } }),
  }, ctx);
  assert.equal(result.valid, true);
  assert.match(String(result.document), /type: Ontology/);
  assert.match(String(result.document), /xsd:maxExclusive/);
  assert.doesNotMatch(String(result.document), /onto-schema/);
  assert.match(String(result.document), /"expected"/);
  assert.partialDeepStrictEqual(result.test, { checks: [{ expected: "refuted", actual: "entailed" }] });
  const invalid = await executeOntologyTool("validate_ontology", { ontology: "bad" }, ctx);
  assert.equal(invalid.valid, false);
  const broken = await executeOntologyTool("validate_ontology", { ontology, facts: "{" }, ctx);
  assert.partialDeepStrictEqual(broken.test, { status: "invalid_facts", retry: { properties: { price: "integer" } } });
  assert.equal(extractOntologyFacts(String(broken.document)), null);
});

test("both samples pass all five checks, preserve unknown, and expose the order threshold", () => {
  for (const lang of ["", "-ja"]) {
    const note = sample(lang);
    const checked = validateOntology(note);
    assert.ok(checked.ok);
    const input = extractOntologyFacts(note)!;
    const result = evaluateOntologyTest(checked.schema, input);
    assert.equal(result.status, "ok");
    assert.equal(result.checks?.length, 5);
    assert.ok(result.checks?.every(c => c.actual === c.expected));
    assert.deepEqual(new Set(result.checks?.map(c => c.actual)), new Set(["entailed", "refuted", "unknown"]));
    const changed = evaluateOntologyTest(checked.schema, input.replace("2999", "3000"));
    assert.deepEqual(changed.checks?.filter(c => c.actual !== c.expected).map(c => c.individual), ["orderB"]);
  }
});

test("standalone selection is explicit, local and independent of OKF, with safe saves", async () => {
  seed({ "unused.md": "# Unrelated", "Secrets/rules.md": sample(""), "Notes/loyalty.md": sample("-ja") });
  const { all, suggested } = await discoverOntologies(workspace);
  assert.deepEqual(all.map(f => f.path), ["Notes/loyalty.md", "unused.md"]);
  assert.deepEqual(suggested.map(f => f.path), ["Notes/loyalty.md"]);
  for (const path of ["../rules.md", "a//b.md", "/rules.md", "Jobs/.private.md", "Secrets/rules.md", "x.json"]) {
    assert.equal(validOntologyPath(path), false, path);
  }
  const draft = await executeOntologyTool("validate_ontology", { ontology, facts }, ctx);
  const doc = String(draft.document);
  const created = await saveOntologyNote(workspace, "Rules.md", doc);
  await assert.rejects(saveOntologyNote(workspace, "Rules.md", "duplicate"));
  assert.equal((await readOntologyFile(workspace, created))?.content, doc);
  const selected = [created, ...suggested];
  const active = createOntologyContext(workspace, selected, "", [], "en");
  const prompt = standaloneOntologyPrompt(selected);
  assert.match(prompt, /Notes\/loyalty.md/);
  assert.match(prompt, /Rules.md/);
  assert.doesNotMatch(prompt, /DiscountOrder/);
  const args = { ontologyId: "Rules.md", facts, concepts: ["Cheap"] };
  assert.partialDeepStrictEqual(await executeOntologyTool("classify_with_ontology", args, active), {
    status: "ok", individuals: [{ individual: "item", concepts: [{ status: "entailed" }] }],
  });
  assert.ok((await executeOntologyTool("describe_ontology", args, ctx)).error);
  assert.ok((await executeOntologyTool("describe_ontology", { ontologyId: "unused.md" }, active)).error);
  assert.ok((await executeOntologyTool("describe_ontology", { ...args, bundleId: "" }, active)).error);
  const japanese = createOntologyContext(workspace, selected, "", [], "ja");
  const missing = await executeOntologyTool("classify_with_ontology", {
    ontologyId: "Notes/loyalty.md",
    facts: JSON.stringify({ individuals: { ren: { values: { active: true } } } }),
    individuals: ["ren"], concepts: ["PreferredMember"],
  }, japanese);
  assert.partialDeepStrictEqual(missing, {
    status: "ok",
    individuals: [{ individual: "ren", concepts: [{
      status: "unknown", label: "優待会員", citations: [{ id: "policy" }], missing: [{ property: "purchases" }],
    }] }],
  });
  const invalid = await executeOntologyTool("classify_with_ontology", { ...args, facts: '{"individuals":{"x":{"values":{"other":9}}}}' }, active);
  assert.equal(invalid.status, "invalid_facts");
  await saveOntologyNote(workspace, created.path, doc + "\n", { ...created, content: doc });
  await assert.rejects(saveOntologyNote(workspace, created.path, "stale", { ...created, content: doc }));
  assert.equal((await readOntologyFile(workspace, created))?.content, doc + "\n");
});

test("OKF limits access to active bundles and reads complete definitions exceeding the excerpt limit", async () => {
  seed({
    "Knowledge/shop/index.md": "# Orders", "Knowledge/shop/ontology.md": " ".repeat(23000) + "\n" + sample(""),
    "Knowledge/other/index.md": "# Other", "Knowledge/other/Ontology.md": sample("-ja"),
    "Knowledge/Shop/ontology.md": "Invalid ontology in another folder",
    "Root/index.md": "# Index", "Root/ontology.md": sample(""),
  });
  assert.ok((await discoverOkfBundles("Knowledge")).every(bundle => bundle.hasOntology));
  const prompt = await buildOkfSystemPrompt("Knowledge", ["shop"], undefined, true);
  assert.match(prompt, /classify_with_ontology/);
  assert.doesNotMatch(prompt, /DiscountOrder|Other/);
  assert.doesNotMatch(await buildOkfSystemPrompt("Knowledge", ["shop"]), /classify_with_ontology/);
  const active = createOntologyContext(workspace, [], "Knowledge", ["shop"], "en");
  const result = await executeOntologyTool("describe_ontology", { bundleId: "shop" }, active);
  assert.equal(result.ontology, "Knowledge/shop/ontology.md");
  assert.ok((await executeOntologyTool("describe_ontology", { bundleId: "other" }, active)).error);
  assert.equal(okfOntologyPath("Knowledge", "../other"), null);
  const other = createOntologyContext(workspace, [], "Knowledge", ["other"], "ja");
  assert.equal((await executeOntologyTool("describe_ontology", { bundleId: "other" }, other)).ontology, "Knowledge/other/Ontology.md");
  const root = createOntologyContext(workspace, [], "Root", [""], "en");
  assert.equal((await executeOntologyTool("validate_ontology", { ontology, bundleId: "" }, root)).suggestedPath, "Root/ontology.md");
  assert.equal((await executeOntologyTool("describe_ontology", { bundleId: "" }, root)).ontology, "Root/ontology.md");
});

test("discovery supports name hints and never reads unselected, hidden or encrypted files", async () => {
  const { app } = seed({
    "Ontologies/shop.json": "{}", "notes/item.ontology.md": "", "rule.jsonld": "{}",
    "notes/ordinary.md": "# Hi", "notes/other.json": "{}", "SeCrets/rule.jsonld": "{}",
    "private/Keys/ontology.md": "", ".llm-hub/rule.json": "{}", "settings.json": "{}",
    "encrypted.md": "---\nencrypted: true\n---\ncontent",
  });
  const { all, suggested } = await discoverOntologies(workspace);
  assert.deepEqual(suggested.map(f => f.path), ["notes/item.ontology.md", "Ontologies/shop.json", "rule.jsonld"]);
  assert.equal(all.length, 5);
  const active = createOntologyContext(workspace, suggested, "Knowledge", ["shop"], "ja");
  for (const args of [{ontologyId:"notes/ordinary.md"}, {bundleId:"other"}, {bundleId:"shop", ontologyId:"rule.jsonld"}]) {
    assert.ok((await executeOntologyTool("describe_ontology", args, active)).error);
  }
  assert.equal(app.ReadOntologyFile.mock.calls.length, 0);
  assert.equal(await readOntologyFile(workspace, { path: "encrypted.md" }), null);
});

test("comment changes refuse pending editor drafts and update matching open editors on success", async () => {
  const original = { path: "rule.jsonld", content: "{}" };
  const { app, events } = seed({ [original.path]: original.content });
  const release = vi.fn();
  let dirty = true;
  events.addEventListener("llm-hub:check-live-note", event => {
    const { detail } = event as CustomEvent;
    assert.equal(detail.workspace, workspace.base);
    assert.equal(detail.path, original.path);
    assert.equal(detail.expected, "{}");
    detail.release.push(release);
    if (dirty) event.preventDefault();
  });
  const save = () => saveOntologyNote(workspace, original.path, "updated", original);
  await assert.rejects(save());
  assert.equal(app.SaveOntologyNote.mock.calls.length, 0);
  dirty = false;
  await save();
  await assert.rejects(save());
  assert.deepEqual(release.mock.calls, [[undefined], ["updated"], [undefined]]);
});
