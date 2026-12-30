/**
 * KindSelect — the node-type picker, relevance-aware.
 *
 * A native <select> can't style its options, and the cloud packs need
 * structure a flat list can't give: core kinds first, then the clouds this
 * document actually references (a zone/node/edge names the provider), and at
 * the bottom a dimmed "Other clouds" section holding every cloud the
 * document doesn't touch — visually demoted, still fully selectable, so
 * discovering a pack never requires leaving the dropdown. The diagramming
 * methods' packs (IDEF0, ArchiMate…) are listed the same way: the ones this
 * document is drawn with above, the rest under "Diagram methods".
 *
 * Typing searches, as in every inspector picker (`useSearchMenu`): the box
 * at the top narrows every section at once, by kind name, id or cloud — so
 * "lambda" or "aws queue" finds a pack kind without scrolling to it.
 */
import { Fragment } from "react";
import { METHOD_PACKS, type MethodPackId } from "../contract/methods";
import type { ResolvedRegistry } from "./registry-types";
import { matchesQuery, SearchMenuBox, useSearchMenu } from "./SearchSelect";

export interface KindSelectProps {
  registry: ResolvedRegistry;
  value: string;
  onChange: (kind: string) => void;
  /** Providers the document references — these clouds list un-demoted. */
  relevantProviders: ReadonlySet<string>;
  /** The diagramming methods the document is drawn with — these list un-demoted. */
  relevantMethods?: ReadonlySet<string>;
  /**
   * Kinds this picker must not offer. Used where a kind would be a category
   * error rather than a bad choice — nesting a group cannot turn it into
   * another container, or the contents would stay inline.
   */
  omit?: (kind: string) => boolean;
  /**
   * What the button reads while `value` is empty — a selection whose nodes
   * are of different kinds has no one kind to show.
   */
  placeholder?: string;
}

interface PackGroup {
  id: string;
  label: string;
  color: string;
  kinds: string[];
}

export function KindSelect({ registry, value, onChange, relevantProviders, relevantMethods, omit, placeholder }: KindSelectProps) {
  const menu = useSearchMenu({ selected: value || null });
  const labelOf = (kind: string) => registry.nodeKinds[kind]?.label ?? kind;

  const coreKinds: string[] = [];
  const clouds = new Map<string, PackGroup>();
  const methods = new Map<string, PackGroup>();
  for (const kind of registry.kindOrder) {
    if (omit?.(kind)) continue;
    const { provider, method, frameOf } = registry.nodeKinds[kind] ?? {};
    // An element drawn open is a way to draw it, not another element: "Open in place" does that.
    if (frameOf && kind !== value) continue;
    const pack = provider
      ? { id: provider, label: registry.providers[provider]?.label ?? provider, color: registry.providers[provider]?.color ?? "var(--as-text-dim)" }
      : method
        ? { id: method, label: METHOD_PACKS[method as MethodPackId]?.label ?? method, color: METHOD_PACKS[method as MethodPackId]?.color ?? "var(--as-text-dim)" }
        : undefined;
    if (!matchesQuery(menu.query, labelOf(kind), kind, pack?.label)) continue;
    if (!pack) {
      coreKinds.push(kind);
      continue;
    }
    const groups = provider ? clouds : methods;
    const group = groups.get(pack.id) ?? { ...pack, kinds: [] };
    group.kinds.push(kind);
    groups.set(pack.id, group);
  }
  const isRelevant = (method: PackGroup) => !!relevantMethods?.has(method.id);
  const relevant = [...[...methods.values()].filter(isRelevant), ...[...clouds.values()].filter((c) => relevantProviders.has(c.id))];
  const demoted = [
    { heading: "Diagram methods", groups: [...methods.values()].filter((m) => !isRelevant(m)) },
    { heading: "Other clouds", groups: [...clouds.values()].filter((c) => !relevantProviders.has(c.id)) },
  ].filter((section) => section.groups.length);
  // The rows in the order they show, for the arrow keys.
  const visible = [...coreKinds, ...relevant.flatMap((c) => c.kinds), ...demoted.flatMap((s) => s.groups).flatMap((c) => c.kinds)].map(
    (kind) => ({ value: kind }),
  );
  const active = visible.find((o) => o.value === menu.activeValue)?.value ?? visible[0]?.value;

  const pick = (kind: string) => {
    menu.close(true);
    onChange(kind);
  };

  /** A method's kind may be called what a built-in is (ArchiMate has a Service too): said with its method, the two are told apart without seeing the heading. */
  const saidOf = (kind: string) => {
    const method = registry.nodeKinds[kind]?.method;
    return method ? `${labelOf(kind)}, ${METHOD_PACKS[method as MethodPackId]?.label ?? method}` : undefined;
  };

  const option = (kind: string) => (
    <button
      key={kind}
      id={menu.optionId(kind)}
      type="button"
      role="option"
      tabIndex={-1}
      aria-selected={kind === value}
      aria-label={saidOf(kind)}
      title={saidOf(kind)}
      data-active={kind === active}
      className={`as-kindmenu__option${kind === value ? " as-kindmenu__option--active" : ""}`}
      // Keep focus in the search box, so the keys go on working.
      onMouseDown={(event) => event.preventDefault()}
      onMouseEnter={() => menu.setActiveValue(kind)}
      onClick={() => pick(kind)}
    >
      {labelOf(kind)}
    </button>
  );

  return (
    <div className="as-kindselect" ref={menu.wrapRef}>
      <button
        ref={menu.triggerRef}
        type="button"
        className="as-select as-kindselect__button"
        onClick={menu.toggle}
        onKeyDown={menu.onTriggerKeyDown}
        aria-haspopup="listbox"
        aria-expanded={menu.open}
        aria-label="Node kind"
        title="Node kind"
      >
        {value ? labelOf(value) : placeholder}
      </button>
      {menu.open ? (
        <div className="as-menu as-kindmenu as-searchmenu">
          <SearchMenuBox menu={menu} visible={visible} pick={pick} label="Node kind" />
          <div ref={menu.listRef} id={menu.listId} role="listbox" aria-label="Node kind">
            {coreKinds.map(option)}
            {relevant.map((pack) => (
              <Fragment key={pack.id}>
                <div className="as-kindmenu__header">
                  <span className="as-kindmenu__dot" style={{ background: pack.color }} />
                  {pack.label}
                </div>
                {pack.kinds.map(option)}
              </Fragment>
            ))}
            {demoted.map((section) => (
              <div key={section.heading} className="as-kindmenu__dim">
                <div className="as-kindmenu__header">{section.heading}</div>
                {section.groups.map((pack) => (
                  <Fragment key={pack.id}>
                    <div className="as-kindmenu__header as-kindmenu__header--sub">
                      <span className="as-kindmenu__dot" style={{ background: pack.color }} />
                      {pack.label}
                    </div>
                    {pack.kinds.map(option)}
                  </Fragment>
                ))}
              </div>
            ))}
            {!visible.length ? <div className="as-searchmenu__empty">No matches</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
