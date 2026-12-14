import assert from "node:assert/strict";
import { buildTurtleDiagram } from "../lib/turtleDiagram";
import TurtlePreview from "./TurtlePreview";
import { expect, test } from "vitest";
import { assertStringIncludes } from "../testing/assert";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownPreview } from "./MarkdownPreview.tsx";

test("Markdown tables render in the dashboard and scroll locally in chat", () => {
  const content = "| Name |\n| --- |\n| Example |";
  const plain = renderToStaticMarkup(<MarkdownPreview content={content} isDark={false} />);
  expect(plain).toContain("<table>");
  expect(plain).toContain("<td>Example</td>");
  expect(plain).not.toContain("markdown-table-scroll");

  const scrollable = renderToStaticMarkup(<MarkdownPreview content={content} isDark={false} scrollTables />);
  expect(scrollable).toContain('<div class="markdown-table-scroll"><table>');
  expect(scrollable).toContain("<td>Example</td>");
});

test("MarkdownPreview preserves Windows file links for local handling", () => {
  const html = renderToStaticMarkup(
    React.createElement(MarkdownPreview, {
      content: "[Canvas](C:\\Users\\takes\\Vault\\overview.canvas)",
      isDark: false,
      onLinkClick: () => undefined,
    }),
  );

  assertStringIncludes(html, 'class="markdown-link-button"');
  assertStringIncludes(html, ">Canvas</button>");
});

test("MarkdownPreview preserves the generated Japanese Canvas link", () => {
  const name = "人材マッチング業界におけるAI活用の最新動向（2026年）.canvas";
  const html = renderToStaticMarkup(
    React.createElement(MarkdownPreview, {
      content: `[${name}](C:\\Users\\takes\\takeshy\\${name})`,
      isDark: false,
      onLinkClick: () => undefined,
    }),
  );

  assertStringIncludes(html, 'class="markdown-link-button"');
  assertStringIncludes(html, `${name}</button>`);
});

test("footnote links and repeated backlinks keep citation numbers and stay inside their own preview", () => {
  const content = [
    "Hoganらの定義[^20] とオントロジー[^21]。再掲[^21]",
    "## 原注・参考文献",
    "[^20]: Noy et al.\n[^21]: Ehrlinger & Wöß",
  ].join("\n\n");
  const note = <MarkdownPreview content={content} isDark={false} onLinkClick={() => {}} />;
  const html = renderToStaticMarkup(<>{note}{note}</>);
  const hrefs = Array.from(html.matchAll(/href="#([^"]+)"/g), match => match[1]);
  const ids = Array.from(html.matchAll(/ id="([^"]*?-fn(?:ref)?-[^"]+)"/g), match => match[1]);
  assert.equal(hrefs.length, 12);
  assert.equal(new Set(ids).size, 10);
  for (const target of hrefs) assert.ok(ids.includes(target));
  assert.match(html, /-fn-21">21<\/a>/);
  assert.match(html, /-fn-20"[^>]*value="20"/);
  assert.match(html, /-fnref-21-2"/);
  assert.doesNotMatch(html, /target="_blank"/);
});

test("prefix declarations alone produce namespace mappings without invented triples", () => {
  const source = [
    "@prefix owl:    <http://www.w3.org/2002/07/owl#> .",
    "@prefix ntwf:   <https://ontology.specialsolutions.example.com/workflow#> .",
  ].join("\n");
  const result = buildTurtleDiagram(source);
  assert.equal(result.kind, "namespaces");
  assert.deepEqual(result.namespaces, [
    { prefix: "owl:", iri: "http://www.w3.org/2002/07/owl#" },
    { prefix: "ntwf:", iri: "https://ontology.specialsolutions.example.com/workflow#" },
  ]);
  const html = renderToStaticMarkup(<TurtlePreview source={source} />);
  assert.match(html, /<dt[^>]*>ntwf:<\/dt>/);
  assert.doesNotMatch(html, /<polyline/);
});

test("RDF graphs preserve parallel predicates, cycles, types, literals and blank nodes", () => {
  const source = `@prefix ex: <https://example.org/> .
ex:job a ex:Task ; ex:next ex:b ; ex:also ex:b ; ex:title "確認"@ja .
ex:b ex:next ex:job ; ex:info [ ex:label "確認"@en ] .`;
  const graph = buildTurtleDiagram(source);
  assert.equal(graph.kind, "graph");
  assert.equal(graph.nodes.length, 6);
  assert.equal(graph.edges.length, 7);
  assert.ok(graph.nodes.some(node => node.label === "ex:Task"));
  assert.ok(graph.edges.some(edge => edge.label === "a"));
  assert.ok(graph.edges.every(edge => edge.points.length >= 2 && Number.isFinite(edge.x)));
  assert.equal(graph.nodes.filter(node => node.literal).length, 2);
  const html = renderToStaticMarkup(<TurtlePreview source={source} />);
  assert.equal(html.match(/<polyline/g)?.length, 7);
});

test("invalid Turtle leaves the escaped source visible, and other languages still render as code", () => {
  const html = renderToStaticMarkup(<TurtlePreview source="<script>alert(1)</script>" />);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  const js = renderToStaticMarkup(<MarkdownPreview isDark={false} content={"```js\nconst x = 1;\n```"} />);
  assert.match(js, /hljs-keyword/);
});

test("large Turtle blocks fall back to source before laying out a graph", () => {
  const source = "@prefix ex: <https://example.org/> .\n" +
    Array.from({ length: 201 }, (_, i) => `ex:job ex:step ex:step${i} .`).join("\n");
  const html = renderToStaticMarkup(<TurtlePreview source={source} />);
  expect(html).toContain("ex:step200");
  expect(html).not.toContain("<svg");
});
