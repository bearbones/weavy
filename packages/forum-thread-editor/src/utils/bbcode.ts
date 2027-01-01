/**
 * BBCode subset that round-trips to Unity TextMeshPro + Roblox rich text.
 *
 * Supported tags:
 *   [b] [i] [u] [s] [sub] [sup] [mark]
 *   [size=1..7]   — maps to CSS class bb-size-N in preview
 *   [color=hex|name] — whitelisted (#rgb / #rrggbb, or lowercase name <=20 chars)
 *
 * Anything not in this set is left as escaped text — authors see exactly what
 * they wrote, and downstream consumers don't get surprised by extra markup.
 */

const SIMPLE_TAGS: Record<string, string> = {
  b: "strong",
  i: "em",
  u: "u",
  s: "s",
  sub: "sub",
  sup: "sup",
  mark: "mark",
};

const COLOR_NAME_RE = /^[a-z]{3,20}$/;
const COLOR_HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function htmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeText(s: string): string {
  return htmlEscape(s).replace(/\r\n|\r|\n/g, "<br>");
}

interface OpenFrame {
  tag: string;
  openHtml: string;
  closeHtml: string;
  outIndex: number;
}

type ParsedTag =
  | { kind: "open"; tag: string; openHtml: string; closeHtml: string }
  | { kind: "close"; tag: string };

function parseTag(inner: string): ParsedTag | null {
  if (inner.length === 0) return null;

  if (inner.charCodeAt(0) === 47 /* '/' */) {
    const tag = inner.slice(1).toLowerCase();
    if (
      tag === "size" ||
      tag === "color" ||
      Object.prototype.hasOwnProperty.call(SIMPLE_TAGS, tag)
    ) {
      return { kind: "close", tag };
    }
    return null;
  }

  const eqIdx = inner.indexOf("=");
  if (eqIdx === -1) {
    const tag = inner.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(SIMPLE_TAGS, tag)) {
      const html = SIMPLE_TAGS[tag]!;
      return {
        kind: "open",
        tag,
        openHtml: `<${html}>`,
        closeHtml: `</${html}>`,
      };
    }
    return null;
  }

  const tag = inner.slice(0, eqIdx).toLowerCase();
  const rawValue = inner.slice(eqIdx + 1);
  if (rawValue.length === 0) return null;

  if (tag === "size") {
    if (rawValue.length === 1 && rawValue >= "1" && rawValue <= "7") {
      return {
        kind: "open",
        tag: "size",
        openHtml: `<span class="bb-size-${rawValue}">`,
        closeHtml: "</span>",
      };
    }
    return null;
  }

  if (tag === "color") {
    const value = rawValue.trim();
    if (COLOR_HEX_RE.test(value) || COLOR_NAME_RE.test(value.toLowerCase())) {
      const safe = value.toLowerCase();
      return {
        kind: "open",
        tag: "color",
        openHtml: `<span style="color:${safe}">`,
        closeHtml: "</span>",
      };
    }
    // Invalid [color=...] drops its tags when paired with [/color], keeping inner text.
    return { kind: "open", tag: "color", openHtml: "", closeHtml: "" };
  }

  return null;
}

export function renderBBCode(source: string): string {
  if (!source) return "";

  const out: string[] = [];
  const stack: OpenFrame[] = [];
  const openCount = new Map<string, number>();

  let cursor = 0;
  let textStart = 0;

  const flushText = (end: number) => {
    if (end > textStart) {
      out.push(escapeText(source.slice(textStart, end)));
    }
  };

  while (cursor < source.length) {
    const openBracket = source.indexOf("[", cursor);
    if (openBracket === -1) break;

    let closeBracket = -1;
    let nextCursor = source.length;
    for (let j = openBracket + 1; j < source.length; j++) {
      const ch = source.charCodeAt(j);
      if (ch === 93 /* ']' */) {
        closeBracket = j;
        nextCursor = j + 1;
        break;
      }
      if (ch === 91 /* '[' */) {
        nextCursor = j;
        break;
      }
      if (ch === 10 /* '\n' */ || ch === 13 /* '\r' */) {
        nextCursor = j + 1;
        break;
      }
    }

    if (closeBracket === -1) {
      cursor = nextCursor;
      continue;
    }

    const parsed = parseTag(source.slice(openBracket + 1, closeBracket));
    if (!parsed) {
      cursor = nextCursor;
      continue;
    }

    flushText(openBracket);
    const rawTag = source.slice(openBracket, closeBracket + 1);

    if (parsed.kind === "open") {
      const outIndex = out.length;
      out.push(escapeText(rawTag));
      stack.push({
        tag: parsed.tag,
        openHtml: parsed.openHtml,
        closeHtml: parsed.closeHtml,
        outIndex,
      });
      openCount.set(parsed.tag, (openCount.get(parsed.tag) ?? 0) + 1);
    } else {
      const count = openCount.get(parsed.tag) ?? 0;
      if (count > 0) {
        while (stack.length > 0) {
          const frame = stack.pop()!;
          openCount.set(frame.tag, (openCount.get(frame.tag) ?? 1) - 1);
          if (frame.tag === parsed.tag) {
            out[frame.outIndex] = frame.openHtml;
            if (frame.closeHtml) out.push(frame.closeHtml);
            break;
          }
          // Intermediate unclosed frames stay as their literal escaped open tag in `out`.
        }
      } else {
        out.push(escapeText(rawTag));
      }
    }

    cursor = closeBracket + 1;
    textStart = cursor;
  }

  flushText(source.length);
  return out.join("");
}

export const PORTABLE_TAG_NAMES = [
  "b",
  "i",
  "u",
  "s",
  "sub",
  "sup",
  "mark",
  "size=1..7",
  "color=#rgb|name",
] as const;

if (import.meta.env.DEV) {
  const assert = (cond: boolean, label: string) => {
    if (!cond) {
      // eslint-disable-next-line no-console
      console.error("[bbcode] smoke test failed:", label);
    }
  };
  assert(
    renderBBCode("hello <world>") === "hello &lt;world&gt;",
    "escape",
  );
  assert(renderBBCode("[b]x[/b]") === "<strong>x</strong>", "bold");
  assert(
    renderBBCode("[i][b]x[/b][/i]") === "<em><strong>x</strong></em>",
    "nested",
  );
  assert(
    renderBBCode("[color=#ff0000]r[/color]") ===
      '<span style="color:#ff0000">r</span>',
    "color hex",
  );
  assert(
    renderBBCode("[color=javascript:alert(1)]x[/color]") === "x",
    "color rejects junk",
  );
  assert(
    renderBBCode("[size=5]big[/size]") ===
      '<span class="bb-size-5">big</span>',
    "size",
  );
  assert(renderBBCode("line1\nline2") === "line1<br>line2", "newline");
  assert(
    renderBBCode("[unknown]x[/unknown]") === "[unknown]x[/unknown]",
    "unknown tag left as text",
  );
}
