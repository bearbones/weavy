import JSZip from "jszip";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Asset, AssetMimeType, ForumProject } from "@/types";
import { CURRENT_SCHEMA_VERSION } from "@/types";
import { packProject, unpackProject } from "./bundle";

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

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin);
}

class NodeFileReaderShim {
  result: string | ArrayBuffer | null = null;
  error: Error | null = null;
  onload: ((ev: { target: NodeFileReaderShim }) => void) | null = null;
  onerror: ((ev: { target: NodeFileReaderShim }) => void) | null = null;

  readAsArrayBuffer(blob: Blob): void {
    blob
      .arrayBuffer()
      .then((buf) => {
        this.result = buf;
        this.onload?.({ target: this });
      })
      .catch((err) => {
        this.error = err instanceof Error ? err : new Error(String(err));
        this.onerror?.({ target: this });
      });
  }

  readAsDataURL(blob: Blob): void {
    blob
      .arrayBuffer()
      .then((buf) => {
        const b64 = uint8ToBase64(new Uint8Array(buf));
        const mime = blob.type || "application/octet-stream";
        this.result = `data:${mime};base64,${b64}`;
        this.onload?.({ target: this });
      })
      .catch((err) => {
        this.error = err instanceof Error ? err : new Error(String(err));
        this.onerror?.({ target: this });
      });
  }
}

const origFileReader = globalThis.FileReader;

beforeAll(() => {
  if (typeof globalThis.FileReader === "undefined") {
    (globalThis as unknown as { FileReader: typeof NodeFileReaderShim }).FileReader =
      NodeFileReaderShim;
  }
});

afterAll(() => {
  if (origFileReader === undefined) {
    delete (globalThis as unknown as { FileReader?: unknown }).FileReader;
  } else {
    globalThis.FileReader = origFileReader;
  }
});

const MIMES: AssetMimeType[] = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
];

function bytesToDataUrl(bytes: Uint8Array, mime: AssetMimeType): string {
  return `data:${mime};base64,${uint8ToBase64(bytes)}`;
}

function findSubarray(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function makeSeededProject(seed: number): ForumProject {
  const rng = mulberry32(seed);

  const specialFilenames = [
    `café-${seed}.png`,
    `cafe\u0301-${seed}.png`,
    `Avatar-${seed}.jpg`,
    `avatar-${seed}.jpg`,
    `日本語🦊-${seed}.webp`,
    `a-${seed}-empty.gif`,
  ];

  const assets: Record<string, Asset> = {};
  const assetIds: string[] = [];
  const assetCount = 1 + Math.floor(rng() * specialFilenames.length);
  for (let i = 0; i < assetCount; i++) {
    const id = `asset-${seed}-${i}`;
    const mime = MIMES[i % MIMES.length]!;
    const filename = specialFilenames[i]!;
    const byteLen = i === 5 ? 0 : i === 0 ? 256 : 1 + Math.floor(rng() * 512);
    const bytes = new Uint8Array(byteLen);
    if (i === 0) {
      for (let b = 0; b < 256; b++) bytes[b] = b;
    } else {
      for (let b = 0; b < byteLen; b++) bytes[b] = Math.floor(rng() * 256);
    }
    assetIds.push(id);
    assets[id] = {
      id,
      filename,
      mimeType: mime,
      dataUrl: bytesToDataUrl(bytes, mime),
    };
  }

  const users: ForumProject["users"] = {};
  const userIds: string[] = [];
  const names = ["Alice", "alice", "café", "cafe\u0301", "ユーザー🦊", "Αθήνα"];
  const userCount = 1 + Math.floor(rng() * names.length);
  for (let i = 0; i < userCount; i++) {
    const id = `u-${seed}-${i}`;
    userIds.push(id);
    users[id] = {
      id,
      name: names[i]!,
      avatarAssetId: i < assetIds.length ? assetIds[i]! : null,
      tagline: `tag ${names[i]}`,
      signature: `[b]${names[i]}[/b]`,
      rank: "Member",
      joinDate: "2020-01-15",
      postCount: Math.floor(rng() * 1000),
    };
  }

  const threadCount = 1 + Math.floor(rng() * 3);
  const threads: ForumProject["threads"] = {};
  const threadOrder: string[] = [];
  const posts: ForumProject["posts"] = {};
  let postSeq = 0;

  for (let t = 0; t < threadCount; t++) {
    const tid = `t-${seed}-${t}`;
    threadOrder.push(tid);
    const postIds: string[] = [];
    const postCount = Math.floor(rng() * 4);
    for (let p = 0; p < postCount; p++) {
      const pid = `p-${seed}-${postSeq++}`;
      postIds.push(pid);
      posts[pid] = {
        id: pid,
        authorId: userIds[Math.floor(rng() * userIds.length)]!,
        body: `Body ${p} 日本語 [color=#ff00aa]café[/color] & <tag>`,
        timestamp: "2026-04-15T08:47:00.000Z",
      };
    }
    threads[tid] = {
      id: tid,
      title: `Thread ${t} — café / cafe\u0301`,
      postIds,
    };
  }

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    projectTitle: `Project ${seed} — 日本語 🦊`,
    users,
    posts,
    assets,
    threads,
    threadOrder,
    updatedAt: "2026-04-15T08:52:00.000Z",
  };
}

describe("bundle packProject / unpackProject", () => {
  it("round-trips 40 seeded projects with binary assets, non-ASCII, and look-alike names unchanged", async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const project = makeSeededProject(seed);
      const blob = await packProject(project);
      const file = new File([blob], "export.zip", { type: "application/zip" });
      const unpacked = await unpackProject(file);
      expect(unpacked).toEqual(project);
    }
  });

  it("imports a valid legacy v1 zip bundle cleanly", async () => {
    const zip = new JSZip();
    const imgBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const posts = {
      p1: {
        id: "p1",
        authorId: "u1",
        body: "Hello",
        timestamp: "2026-04-14T19:22:00.000Z",
      },
      p2: {
        id: "p2",
        authorId: "u1",
        body: "[b]Read this first[/b]",
        timestamp: "2026-04-14T19:23:00.000Z",
      },
    };
    const thread = { id: "t1", title: "Legacy Thread", postIds: ["p2", "p1"] };
    zip.file("assets/a1.png", imgBytes);
    zip.file(
      "project.json",
      JSON.stringify({
        schemaVersion: 1,
        users: { u1: { id: "u1", name: "Eris", avatarAssetId: "a1" } },
        posts,
        assets: { a1: { id: "a1", filename: "a1.png", mimeType: "image/png" } },
        thread,
        updatedAt: "2026-04-14T19:23:00.000Z",
      }),
    );
    const blob = await zip.generateAsync({ type: "blob" });
    const unpacked = await unpackProject(new File([blob], "v1.zip"));
    expect(unpacked.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(unpacked.projectTitle).toBe("Legacy Thread");
    expect(unpacked.threadOrder).toEqual(["t1"]);
    expect(unpacked.threads.t1).toEqual(thread);
    expect(unpacked.posts).toEqual(posts);
    expect(unpacked.assets.a1?.dataUrl).toBe(
      bytesToDataUrl(imgBytes, "image/png"),
    );
  });

  it("rejects damaged, truncated, and foreign zip files with clear errors", async () => {
    // Non-zip bytes
    const garbage = new File([new Uint8Array([1, 2, 3, 4, 5])], "bad.zip");
    await expect(unpackProject(garbage)).rejects.toThrow();

    // Truncated zip
    const validBlob = await packProject(makeSeededProject(1));
    const fullBytes = new Uint8Array(await validBlob.arrayBuffer());
    const truncated = new File(
      [fullBytes.slice(0, Math.floor(fullBytes.length / 2))],
      "trunc.zip",
    );
    await expect(unpackProject(truncated)).rejects.toThrow();

    // Foreign zip missing project.json
    const foreignZip = new JSZip();
    foreignZip.file("readme.txt", "not a forum bundle");
    const foreignBlob = await foreignZip.generateAsync({ type: "blob" });
    await expect(
      unpackProject(new File([foreignBlob], "foreign.zip")),
    ).rejects.toThrow(/missing project\.json/i);

    // Invalid JSON inside project.json
    const badJsonZip = new JSZip();
    badJsonZip.file("project.json", "{not valid json");
    const badJsonBlob = await badJsonZip.generateAsync({ type: "blob" });
    await expect(
      unpackProject(new File([badJsonBlob], "badjson.zip")),
    ).rejects.toThrow();

    // Missing asset file
    const missingAssetZip = new JSZip();
    missingAssetZip.file(
      "project.json",
      JSON.stringify({
        schemaVersion: 2,
        projectTitle: "Broken",
        users: {},
        posts: {},
        assets: {
          a1: { id: "a1", filename: "missing.png", mimeType: "image/png" },
        },
        threads: { t1: { id: "t1", title: "T", postIds: [] } },
        threadOrder: ["t1"],
        updatedAt: "2026-04-15T00:00:00.000Z",
      }),
    );
    const missingAssetBlob = await missingAssetZip.generateAsync({
      type: "blob",
    });
    await expect(
      unpackProject(new File([missingAssetBlob], "missing-asset.zip")),
    ).rejects.toThrow(/missing asset file/i);
  });

  it("rejects CRC32-corrupted asset or project.json payloads instead of silently loading damaged data", async () => {
    const markerBytes = new Uint8Array(48);
    for (let i = 0; i < markerBytes.length; i++) markerBytes[i] = 0x5a;

    const project: ForumProject = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      projectTitle: "MARKER_TITLE_ORIGINAL",
      users: {
        u1: { id: "u1", name: "Alice", avatarAssetId: "a1" },
      },
      posts: {
        p1: {
          id: "p1",
          authorId: "u1",
          body: "Hello world",
          timestamp: "2026-04-15T00:00:00.000Z",
        },
      },
      assets: {
        a1: {
          id: "a1",
          filename: "a1.png",
          mimeType: "image/png",
          dataUrl: bytesToDataUrl(markerBytes, "image/png"),
        },
      },
      threads: {
        t1: { id: "t1", title: "Thread 1", postIds: ["p1"] },
      },
      threadOrder: ["t1"],
      updatedAt: "2026-04-15T00:00:00.000Z",
    };

    const blob = await packProject(project);
    const rawZip = new Uint8Array(await blob.arrayBuffer());

    // 1. Corrupt a single byte inside the stored asset payload.
    const assetOffset = findSubarray(rawZip, markerBytes);
    expect(assetOffset).toBeGreaterThan(0);
    const assetCorrupted = rawZip.slice();
    assetCorrupted[assetOffset + 12] = assetCorrupted[assetOffset + 12]! ^ 0xff;
    await expect(
      unpackProject(new File([assetCorrupted], "corrupted-asset.zip")),
    ).rejects.toThrow(/crc32/i);

    // 2. Corrupt a single byte inside project.json while keeping it valid JSON.
    const titleNeedle = new TextEncoder().encode("MARKER_TITLE_ORIGINAL");
    const jsonOffset = findSubarray(rawZip, titleNeedle);
    expect(jsonOffset).toBeGreaterThan(0);
    const jsonCorrupted = rawZip.slice();
    jsonCorrupted[jsonOffset] = "X".charCodeAt(0);
    await expect(
      unpackProject(new File([jsonCorrupted], "corrupted-json.zip")),
    ).rejects.toThrow(/crc32/i);
  });
});
