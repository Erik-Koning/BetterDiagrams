import { describe, expect, it } from "vitest";
import { pastedFilePath } from "./path-text";

describe("pastedFilePath", () => {
  it("reads one line that starts the way a path does", () => {
    expect(pastedFilePath("/private/tmp/scratch/approvals.json")).toBe("/private/tmp/scratch/approvals.json");
    expect(pastedFilePath("  ~/docs/arch.json\n")).toBe("~/docs/arch.json");
    expect(pastedFilePath("./docs/arch.json")).toBe("./docs/arch.json");
    expect(pastedFilePath("../shop/arch.json")).toBe("../shop/arch.json");
    expect(pastedFilePath("C:\\repos\\shop\\arch.json")).toBe("C:\\repos\\shop\\arch.json");
  });

  it("cleans what the copying added", () => {
    expect(pastedFilePath('"/tmp/My diagrams/a.json"')).toBe("/tmp/My diagrams/a.json");
    expect(pastedFilePath("'/tmp/My diagrams/a.json'")).toBe("/tmp/My diagrams/a.json");
    expect(pastedFilePath("/tmp/My\\ diagrams/a\\(1\\).json")).toBe("/tmp/My diagrams/a(1).json");
    expect(pastedFilePath("file:///tmp/My%20diagrams/a.json")).toBe("/tmp/My diagrams/a.json");
    expect(pastedFilePath("file:///C:/repos/arch.json")).toBe("C:/repos/arch.json");
    // A Windows path's backslashes are its folders, quoted or not.
    expect(pastedFilePath(".\\docs\\arch.json")).toBe(".\\docs\\arch.json");
  });

  it("is nothing else a person pastes into the box", () => {
    expect(pastedFilePath("")).toBeNull();
    expect(pastedFilePath('{ "version": 1, "nodes": [], "edges": [] }')).toBeNull();
    expect(pastedFilePath('{\n  "nodes": []\n}')).toBeNull();
    expect(pastedFilePath("CREATE TABLE orders (id int);")).toBeNull();
    expect(pastedFilePath("/* schema */ CREATE TABLE orders (id int);")).toBeNull();
    expect(pastedFilePath("// a comment")).toBeNull();
    expect(pastedFilePath("id,title,status")).toBeNull();
    expect(pastedFilePath('"just a string"')).toBeNull();
    expect(pastedFilePath("https://example.com/arch.json")).toBeNull();
    // Two paths are two lines, and no one file.
    expect(pastedFilePath("/tmp/a.json\n/tmp/b.json")).toBeNull();
  });
});
