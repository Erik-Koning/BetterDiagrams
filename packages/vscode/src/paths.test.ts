import { describe, expect, it } from "vitest";
import { readPastedPath } from "./paths";

const posix = { home: "/Users/ana", windows: false };

describe("readPastedPath", () => {
  it("takes an absolute path as it is written", () => {
    expect(readPastedPath("/private/tmp/scratch/approvals.json", posix)).toEqual({ kind: "absolute", paths: ["/private/tmp/scratch/approvals.json"] });
    // Pasted with the line it came on.
    expect(readPastedPath("  /tmp/a.json\n", posix)).toEqual({ kind: "absolute", paths: ["/tmp/a.json"] });
  });

  it("reads nothing typed as nothing", () => {
    expect(readPastedPath("", posix)).toBeNull();
    expect(readPastedPath("  \n", posix)).toBeNull();
    expect(readPastedPath('""', posix)).toBeNull();
  });

  it("drops the quotes a shell needs round a path with a space in it", () => {
    expect(readPastedPath('"/tmp/My diagrams/a.json"', posix)).toEqual({ kind: "absolute", paths: ["/tmp/My diagrams/a.json"] });
    expect(readPastedPath("'/tmp/My diagrams/a.json'", posix)).toEqual({ kind: "absolute", paths: ["/tmp/My diagrams/a.json"] });
    // A quote that is part of the name stays.
    expect(readPastedPath("/tmp/it's.json", posix)).toEqual({ kind: "absolute", paths: ["/tmp/it's.json"] });
  });

  it("offers a shell's escaped spaces both ways: a name may hold a backslash of its own", () => {
    expect(readPastedPath("/tmp/My\\ diagrams/a\\(1\\).json", posix)).toEqual({
      kind: "absolute",
      paths: ["/tmp/My\\ diagrams/a\\(1\\).json", "/tmp/My diagrams/a(1).json"],
    });
    // Inside quotes a backslash is the name's.
    expect(readPastedPath('"/tmp/a\\ b.json"', posix)).toEqual({ kind: "absolute", paths: ["/tmp/a\\ b.json"] });
  });

  it("reads ~ as home", () => {
    expect(readPastedPath("~/docs/arch.json", posix)).toEqual({ kind: "absolute", paths: ["/Users/ana/docs/arch.json"] });
    expect(readPastedPath("~", posix)).toEqual({ kind: "absolute", paths: ["/Users/ana"] });
    // A file called ~draft.json is a file in the workspace, not in home.
    expect(readPastedPath("~draft.json", posix)).toEqual({ kind: "relative", paths: ["~draft.json"] });
  });

  it("hands a URI over as written", () => {
    expect(readPastedPath("file:///tmp/My%20diagrams/a.json", posix)).toEqual({ kind: "uri", uri: "file:///tmp/My%20diagrams/a.json" });
    expect(readPastedPath("vscode-vfs://github/acme/shop/docs/arch.json", posix)).toEqual({
      kind: "uri",
      uri: "vscode-vfs://github/acme/shop/docs/arch.json",
    });
  });

  it("leaves any other path to be looked for in the workspace", () => {
    expect(readPastedPath("docs/arch.json", posix)).toEqual({ kind: "relative", paths: ["docs/arch.json"] });
    expect(readPastedPath("./docs/arch.json", posix)).toEqual({ kind: "relative", paths: ["./docs/arch.json"] });
  });

  it("never unescapes on Windows, where a backslash separates folders", () => {
    const windows = { home: "C:\\Users\\ana", windows: true };
    expect(readPastedPath("C:\\repos\\shop\\arch.json", windows)).toEqual({ kind: "absolute", paths: ["C:\\repos\\shop\\arch.json"] });
    expect(readPastedPath("docs\\arch.json", windows)).toEqual({ kind: "relative", paths: ["docs\\arch.json"] });
    // A drive path is no URI: its scheme would be one letter.
    expect(readPastedPath("C://repos/arch.json", windows)?.kind).toBe("absolute");
  });
});
