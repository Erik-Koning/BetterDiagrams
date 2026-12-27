import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { committedAt } from "./agent";
import { FileRecords, type Store } from "./history";

/** A Memento kept in memory. */
function store(): Store & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: <T>(key: string) => data.get(key) as T | undefined,
    update: async (key: string, value: unknown) => {
      data.set(key, value);
    },
  };
}

describe("FileRecords", () => {
  it("notes a person's edit and the tool's arrangement, per file", async () => {
    let now = new Date("2026-12-18T10:00:00.000Z");
    const records = new FileRecords(store(), () => now);
    expect(records.of("file:///a.json")).toEqual({});
    await records.personEdited("file:///a.json");
    now = new Date("2026-12-18T11:00:00.000Z");
    await records.arranged("file:///a.json");
    expect(records.of("file:///a.json")).toEqual({
      personEditedAt: "2026-12-18T10:00:00.000Z",
      arrangedAt: "2026-12-18T11:00:00.000Z",
    });
    expect(records.of("file:///b.json")).toEqual({});
  });

  it("takes a run of edits as one, rather than writing on every keystroke", async () => {
    let now = new Date("2026-12-18T10:00:00.000Z");
    const memento = store();
    const records = new FileRecords(memento, () => now);
    await records.personEdited("file:///a.json");
    now = new Date("2026-12-18T10:00:30.000Z");
    await records.personEdited("file:///a.json");
    expect(records.of("file:///a.json").personEditedAt).toBe("2026-12-18T10:00:00.000Z");
    now = new Date("2026-12-18T10:02:00.000Z");
    await records.personEdited("file:///a.json");
    expect(records.of("file:///a.json").personEditedAt).toBe("2026-12-18T10:02:00.000Z");
  });

  it("follows a file, or a folder of them, to its new name", async () => {
    const records = new FileRecords(store());
    await records.personEdited("file:///docs/a.json");
    await records.arranged("file:///docs/sub/b.json");
    await records.arranged("file:///docsier/c.json");
    await records.moved("file:///docs/a.json", "file:///docs/renamed.json");
    expect(records.of("file:///docs/a.json")).toEqual({});
    expect(records.of("file:///docs/renamed.json").personEditedAt).toBeDefined();
    await records.moved("file:///docs", "file:///diagrams");
    expect(records.of("file:///diagrams/renamed.json").personEditedAt).toBeDefined();
    expect(records.of("file:///diagrams/sub/b.json").arrangedAt).toBeDefined();
    // A folder whose name merely starts the same stays where it is.
    expect(records.of("file:///docsier/c.json").arrangedAt).toBeDefined();
  });

  it("forgets a deleted file, or what a deleted folder held, so one made again in its place is new", async () => {
    const records = new FileRecords(store());
    await records.personEdited("file:///docs/a.json");
    await records.arranged("file:///docs/sub/b.json");
    await records.arranged("file:///docsier/c.json");
    await records.deleted("file:///docs/a.json");
    expect(records.of("file:///docs/a.json")).toEqual({});
    expect(records.of("file:///docs/sub/b.json").arrangedAt).toBeDefined();
    await records.deleted("file:///docs");
    expect(records.of("file:///docs/sub/b.json")).toEqual({});
    expect(records.of("file:///docsier/c.json").arrangedAt).toBeDefined();
  });

  it("keeps the most recently touched files when there are too many", async () => {
    let tick = Date.parse("2026-12-18T00:00:00.000Z");
    const records = new FileRecords(store(), () => new Date((tick += 1000)), 3);
    for (let i = 0; i < 5; i++) await records.arranged(`file:///${i}.json`);
    expect(records.of("file:///1.json")).toEqual({});
    expect(records.of("file:///2.json").arrangedAt).toBeDefined();
    expect(records.of("file:///4.json").arrangedAt).toBeDefined();
  });
});

describe("committedAt", () => {
  const dir = mkdtempSync(join(tmpdir(), "bd-history-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir });

  it("is when git last committed the file, and undefined for one it never did", async () => {
    git("init", "-q");
    writeFileSync(join(dir, "kept.json"), "{}");
    writeFileSync(join(dir, "fresh.json"), "{}");
    git("add", "kept.json");
    git("commit", "-q", "-m", "kept");
    expect(await committedAt(join(dir, "kept.json"))).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(await committedAt(join(dir, "fresh.json"))).toBeUndefined();
    // Added but not yet committed.
    git("add", "fresh.json");
    expect(await committedAt(join(dir, "fresh.json"))).toBeUndefined();
  });

  it("is undefined outside a repository", async () => {
    const outside = mkdtempSync(join(tmpdir(), "bd-norepo-"));
    try {
      writeFileSync(join(outside, "a.json"), "{}");
      expect(await committedAt(join(outside, "a.json"))).toBeUndefined();
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
