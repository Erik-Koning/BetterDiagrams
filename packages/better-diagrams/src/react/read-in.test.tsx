// @vitest-environment jsdom
/**
 * Every way another format gets into an editor: a file opened or dropped, a
 * block pasted on the canvas, the start screen's box.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EMPTY_TEMPLATE, type DiagramTemplate } from "../contract/schema";
import { validateSequence, type SequenceTemplate } from "../contract/sequence";
import { ArchitectureStudio } from "./ArchitectureStudio";
import { otherFormat } from "./read-in";
import { SequenceStudio } from "./sequence/SequenceStudio";
import { sniffKind } from "./WelcomeModal";

const FLOW = "flowchart LR\n  a[Web shop] --> b{Paid?}\n  b -->|yes| c[(Orders)]\n";
const TALK = "sequenceDiagram\n  Ana->>Shop: Order\n  Shop-->>Ana: Receipt\n";
const PAGE = `# Shop\n\nWords.\n\n## Checkout\n\n\`\`\`mermaid\n${FLOW}\`\`\`\n\n## Talking\n\n\`\`\`mermaid\n${TALK}\`\`\`\n\n## Later\n\n\`\`\`mermaid\npie\n  "a": 1\n\`\`\`\n`;

const mount = (ui: React.ReactElement) =>
  render(ui, { container: Object.assign(document.body.appendChild(document.createElement("div")), { style: "width: 1200px; height: 800px" }) });
const last = <T,>(fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1)?.[0] as T | undefined;
const pick = (container: HTMLElement, text: string, name: string) =>
  fireEvent.change(container.querySelector('input[type="file"][accept*=".mmd"]') as HTMLInputElement, { target: { files: [new File([text], name)] } });
const clipboard = (text: string) => Object.defineProperty(navigator, "clipboard", { value: { readText: async () => text, writeText: async () => undefined }, configurable: true });
const two: DiagramTemplate = { ...EMPTY_TEMPLATE, nodes: ["x", "y"].map((id, i) => ({ id, label: id.toUpperCase(), kind: "service", icon: "box", description: "", parentId: null, x: i * 300, y: 40, w: 170, h: 76 })) as DiagramTemplate["nodes"] };

describe("the architecture editor", () => {
  afterEach(() => vi.restoreAllMocks());

  it("opens a Mermaid file in place of an empty diagram, laid out", async () => {
    const onChange = vi.fn();
    const { container } = mount(<ArchitectureStudio defaultValue={EMPTY_TEMPLATE} welcome={false} onChange={onChange} />);
    pick(container, FLOW, "web-shop.mmd");
    await waitFor(() => expect(last<DiagramTemplate>(onChange)?.nodes).toHaveLength(3));
    const doc = last<DiagramTemplate>(onChange)!;
    expect(doc.nodes.map((n) => n.label).sort()).toEqual(["Orders", "Paid?", "Web shop"]);
    expect(new Set(doc.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(3);
    expect(await screen.findByText("Imported 3 boxes · 2 lines from web-shop.mmd")).toBeInTheDocument();
  });

  it("reads a dropped file as the picker does, and says why one can't be read", async () => {
    const { container } = mount(<ArchitectureStudio defaultValue={EMPTY_TEMPLATE} welcome={false} />);
    const canvas = container.querySelector(".as-canvas")!;
    fireEvent.drop(canvas, { dataTransfer: { files: [new File(['pie\n  "a": 1\n'], "share.mmd")] } });
    expect(await screen.findByText(/Could not load share\.mmd: .*pie chart/)).toBeInTheDocument();
    fireEvent.drop(canvas, { dataTransfer: { files: [new File(["# Notes\n"], "notes.md")] } });
    expect(await screen.findByText(/Could not load notes\.md: there is no diagram in it/)).toBeInTheDocument();
  });

  it("says a broken file can't be read, and doesn't ask to replace anything for it", async () => {
    const one = { ...two, nodes: two.nodes.slice(0, 1) };
    const { container } = mount(<ArchitectureStudio defaultValue={one} welcome={false} />);
    pick(container, '{"nodes": [', "half.json");
    expect(await screen.findByText(/^Could not load half\.json: /)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    // One that can be read still asks first.
    pick(container, JSON.stringify(two), "whole.json");
    expect(await screen.findByRole("dialog", { name: "Replace this diagram with “whole.json”?" })).toBeInTheDocument();
  });

  it("makes a mind map of a page with only headings and bullets", async () => {
    const onChange = vi.fn();
    const { container } = mount(<ArchitectureStudio defaultValue={EMPTY_TEMPLATE} welcome={false} onChange={onChange} />);
    pick(container, "# Garden\n\n## Beds\n\n- Beans\n- Peas\n\n## Paths\n", "garden-plan.md");
    await waitFor(() => expect(last<DiagramTemplate>(onChange)?.nodes.map((n) => n.label)).toEqual(["Garden", "Beds", "Beans", "Peas", "Paths"]));
    expect(new Set(last<DiagramTemplate>(onChange)!.nodes.map((n) => n.kind))).toEqual(new Set(["mind-topic"]));
  });

  it("asks which of a page's diagrams, and gives each a file of its own", async () => {
    const user = userEvent.setup();
    const onFileCreate = vi.fn();
    const { container } = mount(<ArchitectureStudio defaultValue={two} welcome={false} files={[{ id: "f", name: "Now" }]} activeFileId="f" onFileCreate={onFileCreate} />);
    pick(container, PAGE, "shop.md");
    const dialog = await screen.findByRole("dialog", { name: "2 diagrams in shop.md" });
    // What on the page couldn't be read is said before anything is taken.
    expect(within(dialog).getByText(/Not read, line \d+: .*pie chart/)).toBeInTheDocument();
    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(2);
    await user.click(within(dialog).getByRole("button", { name: "Open 2 diagrams" }));
    expect(onFileCreate.mock.calls.map(([f]) => [f.name, f.kind])).toEqual([["Checkout", "architecture"], ["Talking", "sequence"]]);
  });

  it("offers only what it can draw where the host makes no files", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = mount(<ArchitectureStudio defaultValue={EMPTY_TEMPLATE} welcome={false} onChange={onChange} />);
    pick(container, PAGE, "shop.md");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: /Talking/ })).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: "Open diagram" }));
    await waitFor(() => expect(last<DiagramTemplate>(onChange)?.nodes).toHaveLength(3));
  });

  it("puts a pasted block to the right of what is there, in one step", async () => {
    const onChange = vi.fn();
    clipboard(`Here you go:\n\n\`\`\`mermaid\n${FLOW}\`\`\`\n`);
    const { container } = mount(<ArchitectureStudio defaultValue={two} welcome={false} onChange={onChange} />);
    fireEvent.pointerDown(container.querySelector(".as-canvas")!);
    fireEvent.keyDown(window, { key: "v", metaKey: true, ctrlKey: true });
    await waitFor(() => expect(last<DiagramTemplate>(onChange)?.nodes).toHaveLength(5));
    const doc = last<DiagramTemplate>(onChange)!;
    const [old, fresh] = [doc.nodes.filter((n) => n.id === "x" || n.id === "y"), doc.nodes.filter((n) => n.id !== "x" && n.id !== "y")];
    expect(old.map((n) => [n.x, n.y])).toEqual([[0, 40], [300, 40]]);
    expect(Math.min(...fresh.map((n) => n.x))).toBeGreaterThanOrEqual(300 + 170 + 60);
    expect(doc.edges).toHaveLength(2);
    expect(await screen.findByText("Pasted 3 boxes · 2 lines from Mermaid flow chart")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "z", metaKey: true, ctrlKey: true });
    await waitFor(() => expect(last<DiagramTemplate>(onChange)?.nodes).toHaveLength(2));
  });

  it("the start screen names the format, and takes its title for an untitled file", async () => {
    const user = userEvent.setup();
    const onFileRename = vi.fn();
    const onChange = vi.fn();
    mount(<ArchitectureStudio defaultValue={EMPTY_TEMPLATE} files={[{ id: "f", name: "Untitled 1" }]} activeFileId="f" onFileCreate={vi.fn()} onFileRename={onFileRename} onChange={onChange} />);
    const box = await screen.findByRole("textbox", { name: "Diagram JSON" });
    fireEvent.change(box, { target: { value: `---\ntitle: Paying\n---\n${FLOW}` } });
    if (!screen.queryByText(/^Mermaid\. Insert diagram/)) {
      box.focus();
      await user.paste(`---\ntitle: Paying\n---\n${FLOW}`);
    }
    expect(await screen.findByText(/^Mermaid\. Insert diagram reads it in as a diagram/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Insert diagram" }));
    await waitFor(() => expect(last<DiagramTemplate>(onChange)?.nodes).toHaveLength(3));
    expect(onFileRename).toHaveBeenCalledWith("f", "Paying");
    expect(screen.queryByRole("button", { name: "Insert diagram" })).toBeNull();
  });
});

describe("the sequence editor", () => {
  const lone = validateSequence({ version: 1, participants: [{ id: "a", label: "A" }], messages: [] });

  it("opens Mermaid messages here, and what isn't messages through the host", async () => {
    const onChange = vi.fn();
    const onFileCreate = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={lone} onChange={onChange} files={[{ id: "f", name: "F", kind: "seq" }]} activeFileId="f" onFileCreate={onFileCreate} />);
    pick(container, FLOW, "web-shop.mmd");
    await waitFor(() => expect(onFileCreate).toHaveBeenCalledTimes(1));
    expect(onFileCreate.mock.calls[0]![0]).toMatchObject({ name: "Web shop", kind: "architecture" });
    pick(container, TALK, "talk.mmd");
    await waitFor(() => expect(last<SequenceTemplate>(onChange)?.participants.map((p) => p.label)).toEqual(["Ana", "Shop"]));
  });

  it("takes a dropped file, and shows what couldn't be brought", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={lone} onChange={onChange} />);
    fireEvent.drop(container.querySelector(".as-canvas")!, { dataTransfer: { files: [new File([`sequenceDiagram\n  rect rgb(0,0,0)\n  Ana->>Shop: Order\n  end\n`], "t.mmd")] } });
    await waitFor(() => expect(last<SequenceTemplate>(onChange)?.messages).toHaveLength(1));
    expect(await screen.findByText(/A coloured ground behind messages isn't brought in/)).toBeInTheDocument();
  });

  it("takes a pasted block, and leaves other text alone", async () => {
    const onChange = vi.fn();
    const { container } = mount(<SequenceStudio defaultValue={lone} onChange={onChange} />);
    fireEvent.pointerDown(container.querySelector(".as-canvas")!);
    fireEvent.paste(window, { clipboardData: { getData: () => "only words" } });
    fireEvent.paste(window, { clipboardData: { getData: () => TALK } });
    await waitFor(() => expect(last<SequenceTemplate>(onChange)?.messages).toHaveLength(2));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("what a text is", () => {
  it("tells the kind, and leaves an assistant's own JSON answer to be read as that", () => {
    expect(sniffKind(FLOW)).toBe("architecture");
    expect(sniffKind(TALK)).toBe("sequence");
    expect(sniffKind(PAGE)).toBeNull();
    expect(otherFormat(`Sure:\n\`\`\`json\n{"nodes": []}\n\`\`\`\nThe same in Mermaid:\n\`\`\`mermaid\n${FLOW}\`\`\``)).toBeNull();
    expect(otherFormat(FLOW)?.label).toBe("Mermaid");
  });
});
