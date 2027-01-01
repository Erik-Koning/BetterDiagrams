/**
 * AskArrangeModal — Arrange → Ask the AI: the model says where everything
 * goes, and the person picks between that and Best fit, seeing both drawn.
 *
 * Nothing changes until one of them is chosen, and that is one undo step.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { arrangementBrief, askForArrangement, type ArrangementAnswer, type ArrangementScope, type SaidArrangement } from "../contract/ask-arrange";
import type { ArrangeOptions } from "../contract/arrange";
import { lintLayout, type LintLayoutOptions } from "../contract/layout-lint";
import type { AiModelOption, DiagramGenerator, GenerateTurn } from "../contract/llm";
import type { DiagramTemplate } from "../contract/schema";
import { AiModelSelect, pickedAiModel } from "./ai-model-select";
import { ArrangingNote } from "./Arranging";
import type { ArrangeJob } from "./arrange-jobs";
import { Modal } from "./chrome";
import { useArranged } from "./use-arranger";

export type ArrangementPick = { by: "rows"; said: SaidArrangement; drawn: DiagramTemplate } | { by: "best-fit"; drawn: DiagramTemplate };

export interface AskArrangeModalProps {
  /** The document as it stands, off any time axis. */
  template: DiagramTemplate;
  /** The level on screen. */
  scope: ArrangementScope;
  /** Which canvas is on screen and how far apart things stand on it, as the Layout panel has them. */
  options: ArrangeOptions & LintLayoutOptions;
  /** What it takes to arrange a document the way choosing Best fit does. */
  bestFit: (template: DiagramTemplate) => ArrangeJob & { do: "tidy" };
  generate: DiagramGenerator;
  aiLabel?: string;
  aiModels?: AiModelOption[];
  aiModel?: string;
  onAiModelChange?: (id: string) => void;
  /** The level on screen of a document, as a picture's address. */
  picture: (template: DiagramTemplate) => string;
  onPick: (pick: ArrangementPick) => void;
  onCancel: () => void;
}

/** Long enough for what the dialog says to be on screen before the arranging, which holds the page up, begins. */
const PAINTED = 30;
const WISHES = "For example: customers at the top, databases along the bottom";

export function AskArrangeModal({
  template,
  scope,
  options,
  bestFit,
  generate,
  aiLabel,
  aiModels,
  aiModel,
  onAiModelChange,
  picture,
  onPick,
  onCancel,
}: AskArrangeModalProps) {
  const [wish, setWish] = useState("");
  const [busy, setBusy] = useState<"asking" | "drawing" | false>(false);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState<(ArrangementAnswer & { history: GenerateTurn[] }) | null>(null);
  const asking = useRef<AbortController | null>(null);
  useEffect(() => () => asking.current?.abort(), []);

  const picked = pickedAiModel(aiModels, aiModel);
  const model = picked?.label ?? aiLabel;
  const { boxes, lines } = useMemo(() => arrangementBrief(template, scope), [template, scope]);

  const ask = async () => {
    if (busy) return;
    const controller = new AbortController();
    asking.current = controller;
    setBusy("asking");
    setError("");
    const asked: DiagramGenerator = async (request, signal) => {
      setBusy("asking");
      const reply = await generate(request, signal);
      if (!signal.aborted) setBusy("drawing");
      await new Promise((ok) => setTimeout(ok, PAINTED));
      return reply;
    };
    try {
      const next = await askForArrangement(
        asked,
        template,
        { ...scope, wish, options, ...(answer ? { history: answer.history } : {}), ...(picked ? { model: picked.id } : {}) },
        controller.signal,
      );
      setAnswer(next);
      setWish("");
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError((err as Error).message || "The request failed.");
    } finally {
      if (asking.current === controller) {
        asking.current = null;
        setBusy(false);
      }
    }
  };
  const stop = () => {
    asking.current?.abort();
    asking.current = null;
    setBusy(false);
  };

  return (
    <Modal title="Ask the AI to arrange this" onClose={onCancel} cardClassName={`as-ask-arrange${answer ? " as-ask-arrange--answered" : ""}`}>
      {answer ? (
        <Options key={answer.rows} template={template} answer={answer} options={options} bestFit={bestFit} picture={picture} onPick={onPick} />
      ) : (
        <p className="as-modal__body">
          It reads the names, the groups and the lines, and says what should stand where. You see its arrangement beside Best fit before anything changes.
        </p>
      )}
      <label className="as-ask-arrange__wish">
        <span className="as-panel__label">{answer ? "Something to change?" : "Anything it should know? (optional)"}</span>
        <textarea
          className="as-textarea"
          rows={2}
          autoFocus
          value={wish}
          placeholder={answer ? "For example: move the outside services to the right" : WISHES}
          disabled={!!busy}
          onChange={(event) => setWish(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!answer || wish.trim()) void ask();
          }}
        />
      </label>
      <AiModelSelect models={aiModels} value={aiModel} onChange={onAiModelChange} disabled={!!busy} />
      {error ? (
        <p className="as-ask-arrange__error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="as-paths__hint" role="status">
        {busy === "asking" ? `Asking ${model ?? "the model"}…` : busy ? "Drawing what it said, and Best fit…" : `Sends the names, descriptions and lines on this level (${count(boxes, "box", "boxes")}, ${count(lines, "line", "lines")}) to ${model ?? "your app's model"}.`}
      </p>
      <div className="as-modal__actions">
        <button type="button" className="as-btn as-btn--outline" onClick={onCancel}>
          {answer ? "Keep it as it is" : "Cancel"}
        </button>
        {busy ? (
          <button type="button" className="as-btn as-btn--primary" onClick={stop}>
            Stop
          </button>
        ) : (
          <button type="button" className={`as-btn ${answer ? "as-btn--outline" : "as-btn--primary"}`} disabled={!!answer && !wish.trim()} onClick={() => void ask()}>
            {answer ? "Ask again" : "Ask"}
          </button>
        )}
      </div>
    </Modal>
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The two to choose between, drawn as the canvas would. */
function Options({
  template,
  answer,
  options,
  bestFit,
  picture,
  onPick,
}: Pick<AskArrangeModalProps, "template" | "options" | "bestFit" | "picture" | "onPick"> & { answer: ArrangementAnswer }) {
  // Frozen with the answer: a file that changes underneath doesn't swap the pictures while someone compares them.
  const [job] = useState(() => bestFit(template));
  const { result: best, pending } = useArranged(job);
  const shown = useMemo(() => {
    const card = (name: string, doc: DiagramTemplate, said: string, pick: ArrangementPick) => {
      const { score, metrics } = lintLayout(doc, options);
      return { name, said, pick, src: picture(doc), score, size: `${Math.round(metrics.width)} × ${Math.round(metrics.height)}` };
    };
    const drawn = [
      card("The AI's arrangement", answer.template, answer.idea, { by: "rows", said: { sketch: answer.sketch, ordered: answer.ordered }, drawn: answer.template }),
    ];
    return best ? [...drawn, card("Best fit", best, "Placed by who is joined to whom.", { by: "best-fit", drawn: best })] : drawn;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- frozen with the answer, as above
  }, [best]);
  const named = (ids: readonly string[]) => ids.map((id) => template.nodes.find((n) => n.id === id)?.label || id).join(", ");
  return (
    <>
      <div className="as-ask-arrange__options">
        {shown.map((option) => (
          <button key={option.name} type="button" className="as-ask-arrange__option" onClick={() => onPick(option.pick)}>
            <span className="as-ask-arrange__name">
              Use {option.name === "Best fit" ? "Best fit" : "the AI's arrangement"}
              <span className="as-layout__cardscore" title="How cleanly it reads, out of 100: crossings, lines behind boxes and the like">
                score {option.score} · {option.size}
              </span>
            </span>
            <img className="as-ask-arrange__picture" src={option.src} alt={`${option.name}, drawn`} />
            <span className="as-ask-arrange__said">{option.said}</span>
          </button>
        ))}
        {pending ? <ArrangingNote>Arranging Best fit, to compare…</ArrangingNote> : null}
      </div>
      {answer.left.length ? <p className="as-paths__hint">It left out {named(answer.left)}: placed beside what they&apos;re wired to.</p> : null}
      {answer.locked.length ? <p className="as-paths__hint">Locked, so left where they are: {named(answer.locked)}.</p> : null}
    </>
  );
}
