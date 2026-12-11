/**
 * link-chooser.tsx — which of a node's links to open, when it has more than
 * one: its `url` first, then its `links`, each with what it is (PR, CI run,
 * logs, a document), its label and where it goes. A `file:` link opens the
 * other diagram through the host, as the single ↗ does.
 */
import type { DiagramNode, NodeLink } from "../contract/schema";
import { Modal } from "./chrome";

const KIND_WORD: Record<string, string> = { pr: "PR", ci: "CI", log: "Logs", doc: "Doc", other: "Link" };

/** Where a link goes, short: its host and path, or the file it names. */
function whereTo(url: string): string {
  if (url.startsWith("file:")) return `file: ${url.slice(5)}`;
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return url;
  }
}

export function LinkChooser({
  node,
  onNavigateFile,
  onClose,
}: {
  node: DiagramNode | undefined;
  onNavigateFile?: (ref: string) => void;
  onClose: () => void;
}) {
  const links: NodeLink[] = node ? [...(node.url ? [{ url: node.url }] : []), ...(node.links ?? [])] : [];
  return (
    <Modal title={node ? `Links — ${node.label}` : "Links"} onClose={onClose} cardClassName="as-linkchooser">
      <ul className="as-linkchooser__list">
        {links.map((link, i) => {
          const kind = KIND_WORD[link.kind ?? ""] ?? (i === 0 && node?.url === link.url ? "Link" : "Link");
          const label = link.label ?? whereTo(link.url);
          const body = (
            <>
              <span className="as-linkchooser__kind">{kind}</span>
              <span className="as-linkchooser__label">{label}</span>
              <span className="as-linkchooser__where">{whereTo(link.url)}</span>
            </>
          );
          return (
            <li key={`${i}:${link.url}`}>
              {link.url.startsWith("file:") ? (
                <button
                  type="button"
                  className="as-linkchooser__item"
                  disabled={!onNavigateFile}
                  onClick={() => {
                    onNavigateFile?.(link.url.slice(5));
                    onClose();
                  }}
                >
                  {body}
                </button>
              ) : (
                <a className="as-linkchooser__item" href={link.url} target="_blank" rel="noopener noreferrer" onClick={onClose}>
                  {body}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
