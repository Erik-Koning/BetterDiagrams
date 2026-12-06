/**
 * path-text.ts — a file path, pasted where a diagram's JSON was expected.
 *
 * A diagram an agent or a script wrote is usually handed over as a path, and
 * the welcome modal's box is where a person pastes what they were handed. A
 * host that can open a file where it is (`onOpenPath`) is given the path,
 * rather than the box calling it broken JSON.
 */

/**
 * The file path `text` holds, cleaned of what the copying added (a shell's
 * quotes or escaped spaces, a file: URL's encoding), or null when it is
 * anything else. A path is one line that starts the way only a path does:
 * `/`, `~/`, `./`, `../`, a drive letter or `file://`. JSON, SQL and CSV
 * never do.
 */
export function pastedFilePath(text: string): string | null {
  let path = text.trim();
  if (!path || /[\r\n]/.test(path)) return null;
  // One pair of quotes, as a shell needs round a path with a space in it.
  const quoted = /^(["'`])(.*)\1$/.exec(path);
  if (quoted) path = quoted[2]!.trim();
  if (/^file:\/\//i.test(path)) {
    try {
      // file:///C:/repo/a.json names C:/repo/a.json.
      path = decodeURIComponent(new URL(path).pathname).replace(/^\/([A-Za-z]:[\\/])/, "$1");
    } catch {
      return null;
    }
  } else if (!quoted && /^(\/|~\/)/.test(path)) {
    // What a shell would have made of it: `My\ diagrams` is `My diagrams`.
    path = path.replace(/\\(.)/g, "$1");
  }
  // `//` and `/*` open a comment, not a path.
  return /^(\/(?![/*])|~[\\/]|\.{1,2}[\\/]|[A-Za-z]:[\\/])/.test(path) ? path : null;
}
