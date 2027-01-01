import { describe, expect, it } from "vitest";
import { renderBBCode } from "./bbcode";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALLOWED_HTML_TAG_RE =
  /^<(?:\/?(?:strong|em|u|s|sub|sup|mark)|span class="bb-size-[1-7]"|span style="color:(?:#[0-9a-f]{3}|#[0-9a-f]{6}|[a-z]{3,20})"|\/span|br)>$/;

function assertWellFormedSafeHtml(html: string): void {
  const stack: string[] = [];
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    const gt = html.indexOf(">", i);
    if (lt === -1) {
      expect(gt, `stray '>' in text: ${html}`).toBe(-1);
      break;
    }
    if (gt !== -1 && gt < lt) {
      throw new Error(`stray '>' before '<' in: ${html}`);
    }
    const closeGt = html.indexOf(">", lt + 1);
    expect(closeGt, `unclosed '<' in: ${html}`).toBeGreaterThan(lt);
    const tag = html.slice(lt, closeGt + 1);
    expect(tag, `unexpected HTML tag: ${tag}`).toMatch(ALLOWED_HTML_TAG_RE);

    if (tag === "<br>") {
      // void element
    } else if (tag.startsWith("</")) {
      const name = tag.slice(2, -1);
      const top = stack.pop();
      expect(top, `mismatched closing tag ${tag} in: ${html}`).toBe(name);
    } else {
      const spaceIdx = tag.indexOf(" ");
      const name = spaceIdx === -1 ? tag.slice(1, -1) : tag.slice(1, spaceIdx);
      stack.push(name);
    }
    i = closeGt + 1;
  }
  expect(stack, `unclosed HTML tags ${stack.join(",")} in: ${html}`).toEqual([]);
}

function stripTagsAndUnescape(html: string): string {
  return html
    .replace(/<br>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

describe("renderBBCode", () => {
  it("handles documented tags, escaping, unknown tags, and newlines", () => {
    expect(renderBBCode("")).toBe("");
    expect(renderBBCode("hello <world> & \"'")).toBe(
      "hello &lt;world&gt; &amp; &quot;&#39;",
    );
    expect(renderBBCode("[b]x[/b]")).toBe("<strong>x</strong>");
    expect(renderBBCode("[i][b]x[/b][/i]")).toBe("<em><strong>x</strong></em>");
    expect(renderBBCode("[u][s][sub][sup][mark]x[/mark][/sup][/sub][/s][/u]")).toBe(
      "<u><s><sub><sup><mark>x</mark></sup></sub></s></u>",
    );
    expect(renderBBCode("[color=#ff0000]r[/color]")).toBe(
      '<span style="color:#ff0000">r</span>',
    );
    expect(renderBBCode("[color= #AbC ]r[/color]")).toBe(
      '<span style="color:#abc">r</span>',
    );
    expect(renderBBCode("[color=Crimson]r[/COLOR]")).toBe(
      '<span style="color:crimson">r</span>',
    );
    expect(renderBBCode("[color=javascript:alert(1)]x[/color]")).toBe("x");
    expect(renderBBCode("[size=5]big[/size]")).toBe(
      '<span class="bb-size-5">big</span>',
    );
    expect(renderBBCode("[size=9]nope[/size]")).toBe("[size=9]nope[/size]");
    expect(renderBBCode("line1\r\nline2\rline3\nline4")).toBe(
      "line1<br>line2<br>line3<br>line4",
    );
    expect(renderBBCode("[unknown]x[/unknown]")).toBe("[unknown]x[/unknown]");
  });

  it("does not drop literal text before a valid [color=...] tag", () => {
    expect(renderBBCode("[color=a[color=red]b[/color]")).toBe(
      '[color=a<span style="color:red">b</span>',
    );
    expect(renderBBCode("x[color=1] and [color=red]warning[/color]")).toBe(
      'x[color=1] and <span style="color:red">warning</span>',
    );
  });

  it("leaves unclosed outer tags literal and renders inner paired tags", () => {
    expect(renderBBCode("[b]oops [b]real[/b]")).toBe(
      "[b]oops <strong>real</strong>",
    );
    expect(renderBBCode("[color=red]unclosed [color=blue]ok[/color]")).toBe(
      '[color=red]unclosed <span style="color:blue">ok</span>',
    );
  });

  it("never emits crossed/misnested HTML on crossed BBCode tags", () => {
    const out = renderBBCode("[b][i]x[/b][/i]");
    assertWellFormedSafeHtml(out);
    expect(out).toBe("<strong>[i]x</strong>[/i]");
  });

  it("keeps nested valid and invalid [color=...] scopes independent", () => {
    expect(renderBBCode("[color=red]a[color=123]b[/color]c[/color]")).toBe(
      '<span style="color:red">abc</span>',
    );
    expect(renderBBCode("[color=123]a[color=blue]b[/color]c[/color]")).toBe(
      'a<span style="color:blue">b</span>c',
    );
  });

  it("satisfies safety, well-nestedness, and text preservation on 500 seeded inputs", () => {
    const rng = mulberry32(0xc0ffee01);
    const fragments = [
      "[b]",
      "[/b]",
      "[i]",
      "[/i]",
      "[u]",
      "[/u]",
      "[s]",
      "[/s]",
      "[sub]",
      "[/sub]",
      "[sup]",
      "[/sup]",
      "[mark]",
      "[/mark]",
      "[B]",
      "[/B]",
      "[size=1]",
      "[size=7]",
      "[size=0]",
      "[size=8]",
      "[/size]",
      "[color=red]",
      "[color=#0f8]",
      "[color=#a1b2c3]",
      "[color=javascript:alert(1)]",
      "[color=123]",
      "[color=red\" onclick=\"alert(1)]",
      "[color=a",
      "[/color]",
      "[quote]",
      "[/quote]",
      "[url=https://example.com]",
      "[/url]",
      "<script>alert(1)</script>",
      "<img src=x onerror=alert(1)>",
      "&<>\"'",
      "\n",
      "\r\n",
      "café 日本語 🦊",
      "[[",
      "]]",
    ];

    for (let trial = 0; trial < 500; trial++) {
      const len = 1 + Math.floor(rng() * 30);
      const parts: string[] = [];
      const markers: string[] = [];
      for (let i = 0; i < len; i++) {
        if (rng() < 0.35) {
          const marker = `TOK_${trial}_${i}`;
          markers.push(marker);
          parts.push(marker);
        } else {
          parts.push(fragments[Math.floor(rng() * fragments.length)]!);
        }
      }
      const input = parts.join("");
      const output = renderBBCode(input);

      assertWellFormedSafeHtml(output);

      // Every non-tag text marker must survive in order.
      const plain = stripTagsAndUnescape(output);
      let cursor = 0;
      for (const marker of markers) {
        const found = plain.indexOf(marker, cursor);
        expect(found, `lost marker ${marker} in trial ${trial}`).toBeGreaterThanOrEqual(0);
        cursor = found + marker.length;
      }
    }
  });

  it("handles long nested and unclosed inputs in linear time", () => {
    const nested = "[b]".repeat(6000) + "x" + "[/b]".repeat(6000);
    const t0 = performance.now();
    const out1 = renderBBCode(nested);
    const nestedMs = performance.now() - t0;
    expect(out1).toBe("<strong>".repeat(6000) + "x" + "</strong>".repeat(6000));
    expect(nestedMs).toBeLessThan(100);

    const unclosed = "[b]".repeat(25000);
    const t1 = performance.now();
    const out2 = renderBBCode(unclosed);
    const unclosedMs = performance.now() - t1;
    expect(out2).toBe(unclosed);
    expect(unclosedMs).toBeLessThan(100);

    const crossed = "[b][i]".repeat(5000) + "[/u]".repeat(5000);
    const t2 = performance.now();
    const out3 = renderBBCode(crossed);
    const crossedMs = performance.now() - t2;
    expect(out3).toBe(crossed);
    expect(crossedMs).toBeLessThan(100);
  });
});
