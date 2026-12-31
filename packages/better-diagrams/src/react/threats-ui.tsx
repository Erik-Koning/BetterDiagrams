/**
 * threats-ui.tsx — a threat model's list in the editor: the inspector's
 * section for what threatens the picked box or line, and the panel that lists
 * every threat in the document, the open ones first.
 *
 * Presentational: contract/threats.ts says what a threat is, the studio
 * stores what is edited here.
 */
import { useState } from "react";
import {
  STRIDE_THREATS,
  THREAT_SEVERITIES,
  threatName,
  threatState,
  threatTags,
  threatsOf,
  usualThreats,
  type Threat,
  type ThreatBearer,
  type ThreatEntry,
  type ThreatSeverity,
  type ThreatStatus,
} from "../contract/threats";
import { InspectorSection } from "./chrome";
import { SearchSelect } from "./SearchSelect";
import { threatHeadline } from "./analysis-text";
import type { PatchOptions } from "./studio-shared";
import { UiIcon } from "./ui-icons";

const STATUS_OPTIONS = [
  { value: "", label: "Open", keywords: "undecided todo" },
  { value: "mitigated", label: "Mitigated", keywords: "fixed done closed resolved" },
  { value: "accepted", label: "Accepted", keywords: "lived with transferred" },
];
const SEVERITY_OPTIONS = [
  { value: "", label: "severity: none" },
  ...[...THREAT_SEVERITIES].reverse().map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) })),
];

/** What an edit to an element's threats writes: the list, and the tags it takes the place of. */
export interface ThreatsPatch {
  threats: Threat[] | undefined;
  tags?: string[] | undefined;
}

/** What threatens the picked box or line, each settled here by saying what was done about it. */
export function ThreatsEditor({ el, kind, known, onChange }: { el: ThreatBearer; /** Its kind, or "line": which of STRIDE's threats are asked of it first. */ kind: string; /** The author's own words for a kind of threat, used elsewhere in the document. */ known: readonly string[]; onChange: (patch: ThreatsPatch, options?: PatchOptions) => void }) {
  const threats = threatsOf(el);
  const usual = usualThreats(kind);
  const next = usual.find((type) => !threats.some((t) => t.type === type)) ?? usual[0]!;
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const store = (list: readonly Threat[], options?: PatchOptions) => {
    const tagged = threatTags(el);
    const left = (el.tags ?? []).filter((tag) => !tagged.includes(tag));
    onChange({ threats: list.length ? [...list] : undefined, ...(tagged.length ? { tags: left.length ? left : undefined } : {}) }, options);
  };
  /** `typing`: the field a run of keystrokes is in, which is taken back as one edit. */
  const edit = (i: number, change: Partial<Threat>, typing?: string) =>
    store(
      threats.map((t, j) => {
        if (j !== i) return t;
        const { type, text, severity, status, answer } = { ...t, ...change };
        return { type, ...(text ? { text } : {}), ...(severity ? { severity } : {}), ...(status ? { status } : {}), ...(answer ? { answer } : {}) };
      }),
      typing ? { typing: `threats.${i}.${typing}` } : undefined,
    );
  const typeOptions = (own?: string) => [
    ...usual.map((type) => ({ value: type as string, label: STRIDE_THREATS[type] as string })),
    ...Object.entries(STRIDE_THREATS).flatMap(([type, label]) => (usual.includes(type as (typeof usual)[number]) ? [] : [{ value: type, label: label as string }])),
    ...[...new Set([...known, ...(own ? [own] : [])])].filter((type) => !Object.hasOwn(STRIDE_THREATS, type)).map((type) => ({ value: type, label: threatName(type) })),
  ];
  return (
    <InspectorSection caption="Threats">
      <div className="as-threatlist">
      {threats.map((t, i) => (
        <div className={`as-threat${t.status ? " as-threat--settled" : ""}`} key={i} role="group" aria-label={`${threatName(t.type)}, ${threatState(t).toLowerCase()}`}>
          <div className="as-threat__row">
            <SearchSelect value={t.type} options={typeOptions(t.type)} onChange={(type) => edit(i, { type })} aria-label="Kind of threat" title="STRIDE's six kinds, those usual for this first" />
            <SearchSelect value={t.severity ?? ""} options={SEVERITY_OPTIONS} onChange={(value) => edit(i, { severity: (value || undefined) as ThreatSeverity | undefined })} aria-label="Severity" title="How bad it would be" />
            <SearchSelect value={t.status ?? ""} options={STATUS_OPTIONS} onChange={(value) => edit(i, { status: (value || undefined) as ThreatStatus | undefined })} aria-label="What was decided" title="Open until something is done against it, or it is accepted" />
            <button type="button" className="as-btn as-btn--icon" aria-label={`Remove ${threatName(t.type)}`} onClick={() => store(threats.filter((_, j) => j !== i))}>
              <UiIcon name="close" />
            </button>
          </div>
          <input className="as-input" value={t.text ?? ""} placeholder="What could happen" aria-label="What could happen" onChange={(event) => edit(i, { text: event.target.value }, "text")} />
          {t.status || t.answer ? (
            <input
              className="as-input"
              value={t.answer ?? ""}
              placeholder={t.status === "accepted" ? "Why it is accepted" : "What was done against it"}
              aria-label={t.status === "accepted" ? "Why it is accepted" : "What was done against it"}
              onChange={(event) => edit(i, { answer: event.target.value }, "answer")}
            />
          ) : null}
        </div>
      ))}
      <form
        className="as-threat__row as-threat__row--new"
        onSubmit={(event) => {
          event.preventDefault();
          const text = draft.trim();
          store([...threats, { type: picked ?? next, ...(text ? { text } : {}) }]);
          setDraft("");
          setPicked(null);
        }}
      >
        <SearchSelect value={picked ?? next} options={typeOptions()} onChange={setPicked} aria-label="Kind of the new threat" />
        <input className="as-input as-linkrow__url" value={draft} placeholder="What could happen" aria-label="What could happen, for the new threat" onChange={(event) => setDraft(event.target.value)} />
        <button type="submit" className="as-btn">
          Add
        </button>
      </form>
      </div>
    </InspectorSection>
  );
}

export interface ThreatsState {
  kind: "threats";
  /** Only what nothing has been decided about. */
  openOnly: boolean;
}

export interface ThreatsPanelProps {
  state: ThreatsState;
  threats: readonly ThreatEntry[];
  onChange: (patch: Partial<ThreatsState>) => void;
  /** Go to the box or line a threat is at. */
  onJump: (threat: ThreatEntry) => void;
  /** Absent, no download button: the host switched exporting off. */
  onDownload?: () => void;
  /** Whether threats can be added here, which the empty panel explains. */
  canEdit: boolean;
  onClose: () => void;
}

const LIST_CAP = 300;

/** Every threat in the document, the open ones first and the worst of them at the top. */
export function ThreatsPanel({ state, threats, onChange, onJump, onDownload, canEdit, onClose }: ThreatsPanelProps) {
  const shown = state.openOnly ? threats.filter((t) => !t.status) : threats;
  return (
    <div className="as-panel as-panel--paths" role="region" aria-label="Threats">
      <div className="as-panel__head">
        <h2 className="as-panel__title">Threats</h2>
        {onDownload && threats.length ? (
          <button type="button" className="as-btn" title="The list as CSV, a row per threat" onClick={onDownload}>
            .csv
          </button>
        ) : null}
        <button type="button" className="as-btn as-btn--icon" onClick={onClose} aria-label="Close threats panel">
          <UiIcon name="close" />
        </button>
      </div>
      {threats.length ? (
        <>
          <p className="as-paths__note">{threatHeadline(threats)}</p>
          <label className="as-check">
            <input type="checkbox" checked={state.openOnly} onChange={(event) => onChange({ openOnly: event.target.checked })} />
            Only the open ones
          </label>
          <ul className="as-paths__list as-threats">
            {shown.slice(0, LIST_CAP).map((t, i) => (
              <li key={`${t.on}:${t.id}:${i}`}>
                <button type="button" className="as-threats__item" title={`Go to ${t.where}`} onClick={() => onJump(t)}>
                  <span className={`as-threats__state${t.status ? "" : " as-threats__state--open"}`}>{threatState(t)}</span>
                  <span className="as-threats__name">
                    {threatName(t.type)}
                    {t.severity ? <span className="as-threats__severity"> · {t.severity}</span> : null}
                  </span>
                  <span className="as-threats__where">{t.where}</span>
                  {t.text ? <span className="as-threats__text">{t.text}</span> : null}
                  {t.answer ? <span className="as-threats__answer">{t.answer}</span> : null}
                </button>
              </li>
            ))}
          </ul>
          {shown.length > LIST_CAP ? <p className="as-paths__note">{shown.length - LIST_CAP} more are in the CSV.</p> : null}
          {!shown.length ? <p className="as-paths__empty">Nothing is open.</p> : null}
        </>
      ) : (
        <p className="as-paths__empty">{canEdit ? "No threats yet. Pick a box or a line, and say under Threats what could go wrong there." : "Nothing in this diagram has a threat to its name."}</p>
      )}
    </div>
  );
}
