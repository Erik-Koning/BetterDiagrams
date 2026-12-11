/**
 * color-field.tsx — the inspector's one way to set a colour.
 *
 * A swatch (the platform's own picker, for choosing by eye), a button naming
 * the format, the colour in that format, and — where the colour has a
 * strength — an opacity in percent. Hex is the default every time the field
 * appears; the button switches it to RGB, then HSL, then back. A node's
 * background and a group's fill use the same field, so they are set the same
 * way in the studio, the example app and the VS Code extension alike.
 *
 * Text is held as a draft while it is being typed and reaches the document
 * when it reads as a colour: the hex box on Enter, on leaving it, or once a
 * full `#rrggbb` is in; a number box on every valid keystroke, so its arrow
 * keys and spinner show the change as it happens. Escape in the hex box
 * puts back what it showed before.
 */
import { useRef, useState, type InputHTMLAttributes, type KeyboardEvent } from "react";
import {
  COLOR_FORMAT_LABEL,
  alphaToPercent,
  colorChannels,
  nextColorFormat,
  parseColorText,
  parsePercent,
  withChannel,
  type ColorFormat,
} from "./color-format";

export interface ColorFieldProps {
  /** What the colour is, for the boxes' names: "Background colour" names "Background colour hex", and so on. */
  label: string;
  /** The stored `#rrggbb`, or nothing when the element follows its own (an "Auto" field) or the selection disagrees. */
  value: string | undefined;
  /** The colour the swatch shows while `value` is absent — and the hex box, greyed, unless `autoText` says otherwise. */
  fallback: string;
  /** What the empty boxes say while `value` is absent, when the fallback isn't what the element looks like ("Auto"). */
  autoText?: string;
  /** The selection disagrees about the colour. */
  mixed?: boolean;
  /** The swatch's name, for a field that keeps an existing one. Default `${label} picker`. */
  pickerLabel?: string;
  /** The swatch's tooltip. */
  title?: string;
  /** Off: the field shows but takes nothing (a group with its fill switched off). */
  disabled?: boolean;
  /** A new colour, and the alpha it was typed with (`#rrggbbaa`), if any. `continuous` marks a frame of a drag or a typing run. */
  onColor: (hex: string, options: { alpha?: number; continuous: boolean }) => void;
  /**
   * Show an opacity box. `alpha` is what it holds, 0..1; null shows it
   * empty (an "Auto" fill whose strength is the kind's own).
   */
  opacity?: {
    alpha: number | null;
    mixed?: boolean;
    onAlpha: (alpha: number, options: { continuous: boolean }) => void;
  };
}

/**
 * A text box that holds what is typed until it reads, so a half-typed value
 * never fights the stored one. `live` sends every value that reads; without
 * it a value goes on Enter or blur. Escape drops the draft.
 */
function DraftInput({
  shown,
  read,
  onValue,
  live,
  ...rest
}: {
  shown: string;
  read: (text: string) => boolean;
  onValue: (text: string, final: boolean) => void;
  live?: (text: string) => boolean;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur" | "onFocus" | "onKeyDown">) {
  const [draft, setDraft] = useState<string | null>(null);
  // Escape blurs too, and the blur must not send what Escape dropped.
  const dropped = useRef(false);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      dropped.current = true;
      setDraft(null);
      event.currentTarget.blur();
    }
    // The canvas's own keys (Delete, the arrows, ⌘D) stay out of a box being typed in.
    event.stopPropagation();
  };
  return (
    <input
      {...rest}
      value={draft ?? shown}
      onFocus={(event) => {
        dropped.current = false;
        setDraft(shown);
        event.currentTarget.select();
      }}
      onChange={(event) => {
        const text = event.target.value;
        setDraft(text);
        if ((live ?? (() => false))(text) && read(text)) onValue(text, false);
      }}
      onBlur={() => {
        if (!dropped.current && draft !== null && draft !== shown && read(draft)) onValue(draft, true);
        dropped.current = false;
        setDraft(null);
      }}
      onKeyDown={onKeyDown}
    />
  );
}

/** A full six- or eight-digit hex — complete enough to apply while still typing. */
const FULL_HEX = /^#?(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function ColorField({ label, value, fallback, autoText, mixed, pickerLabel, title, disabled, onColor, opacity }: ColorFieldProps) {
  // Hex every time the field appears; the button is for this visit.
  const [format, setFormat] = useState<ColorFormat>("hex");
  const own = !mixed && !!value;
  const shown = own ? value! : fallback;
  // An unset colour shows the one in use, greyed, so its hex can still be read.
  const placeholder = mixed ? "Mixed" : (autoText ?? fallback);
  const next = nextColorFormat(format);

  const sendText = (text: string, final: boolean) => {
    const parsed = parseColorText(text);
    if (!parsed) return;
    onColor(parsed.hex, {
      ...(opacity && parsed.alpha !== undefined ? { alpha: parsed.alpha } : {}),
      continuous: !final,
    });
  };

  return (
    <span className={`as-colorfield${disabled ? " as-colorfield--off" : ""}`} role="group" aria-label={label}>
      <input
        className="as-swatch as-swatch--custom"
        type="color"
        value={shown}
        disabled={disabled}
        onChange={(event) => onColor(event.target.value.toLowerCase(), { continuous: true })}
        aria-label={pickerLabel ?? `${label} picker`}
        title={title ?? (mixed ? "Mixed — pick one colour for all" : "Pick a colour")}
      />
      <button
        type="button"
        className="as-colorfield__format"
        disabled={disabled}
        onClick={() => setFormat(next)}
        aria-label={`${label} format: ${COLOR_FORMAT_LABEL[format]}. Switch to ${COLOR_FORMAT_LABEL[next]}`}
        title={`Showing ${COLOR_FORMAT_LABEL[format]} — click for ${COLOR_FORMAT_LABEL[next]}`}
      >
        {COLOR_FORMAT_LABEL[format]}
      </button>
      {format === "hex" ? (
        <DraftInput
          className="as-input as-colorfield__hex"
          shown={own ? value! : ""}
          placeholder={placeholder}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          maxLength={32}
          aria-label={`${label} hex`}
          title="A hex colour: #rrggbb, #rgb, or #rrggbbaa with its opacity. An rgb() or hsl() pasted here is read too."
          read={(text) => parseColorText(text) !== null}
          live={(text) => FULL_HEX.test(text.trim())}
          onValue={sendText}
        />
      ) : (
        colorChannels(shown, format).map((channel, index) => (
          <DraftInput
            key={`${format}-${channel.name}`}
            className="as-input as-colorfield__channel"
            shown={own ? String(channel.value) : ""}
            placeholder={own ? undefined : mixed || autoText ? "–" : String(channel.value)}
            disabled={disabled}
            type="number"
            min={0}
            max={channel.max}
            step={1}
            inputMode="numeric"
            aria-label={`${label} ${channel.name.toLowerCase()}`}
            title={`${channel.name}, 0–${channel.max}`}
            read={(text) => Number.isFinite(Number.parseFloat(text))}
            live={() => true}
            onValue={(text, final) =>
              onColor(withChannel(shown, format, index, Number.parseFloat(text)), { continuous: !final })
            }
          />
        ))
      )}
      {opacity ? (
        <span className="as-colorfield__alpha">
          <DraftInput
            className="as-input as-colorfield__percent"
            shown={opacity.alpha === null || opacity.mixed ? "" : String(alphaToPercent(opacity.alpha))}
            placeholder={opacity.mixed || opacity.alpha === null ? "–" : undefined}
            disabled={disabled}
            type="number"
            min={0}
            max={100}
            step={1}
            inputMode="numeric"
            aria-label={`${label} opacity`}
            title={opacity.mixed ? "Mixed — type one opacity for all" : "Opacity, 0–100%"}
            read={(text) => parsePercent(text) !== null}
            live={() => true}
            onValue={(text, final) => {
              const alpha = parsePercent(text);
              if (alpha !== null) opacity.onAlpha(alpha, { continuous: !final });
            }}
          />
          <span className="as-colorfield__unit" aria-hidden="true">
            %
          </span>
        </span>
      ) : null}
    </span>
  );
}
