/**
 * What of a built-in indicator a shared session passes on. The room server runs this file too, so it uses no DOM,
 * React or Node API, and no script is compiled here.
 */

import type { BuiltinIndicator, JailbreakInputDefinition } from '../indicators/builtinIndicators';

import { getIndicatorById } from '../indicators/builtinIndicators';

export type SharedInputValue = string | number | boolean;

/** A plot's changed look, as the layout has it (`PlotStyleOverride`). */
export interface SharedIndicatorStyle {
  plotId: string;
  display?: number;
  color?: string;
  linewidth?: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  opacity?: number;
}

/** Plain color values only, so that showing something never loads anything from an address. */
const COLOR = /^(?:#[0-9a-f]{3,8}|[a-z]{1,32}|(?:rgb|hsl)a?\([0-9a-z.,%/+\s-]{1,64}\))$/i;
export const isPlainColor = (value: unknown): value is string => typeof value === 'string' && COLOR.test(value);

/** For a script's number without a limit of its own, so a period cannot keep everybody's chart busy. */
const LARGEST_SCRIPT_NUMBER = 10_000;
/** The same for the ones drawn without a script, whose numbers can be a volume. */
const LARGEST_NUMBER = 1e12;
/** A list of numbers, the only text a built-in asks for that is not a choice. */
const NUMBER_LIST = /^[\d.,\s]{1,64}$/;

export interface SharedIndicatorFields {
  /** Inputs by id, in the order of the script. */
  inputs: ReadonlyMap<string, (value: unknown) => boolean>;
  plotIds: ReadonlySet<string>;
}

const isNumberBetween = (value: unknown, min = -LARGEST_NUMBER, max = LARGEST_NUMBER): boolean =>
  typeof value === 'number' && value >= min && value <= max;

type InputRules = Pick<JailbreakInputDefinition, 'type' | 'min' | 'max' | 'options'>;

const createInputCheck = ({ type, min, max, options }: InputRules): ((value: unknown) => boolean) => {
  switch (type) {
    case 'int':
      return (value) => Number.isInteger(value) && isNumberBetween(value, min, max);
    case 'float':
      return (value) => isNumberBetween(value, min, max);
    case 'bool':
      return (value) => typeof value === 'boolean';
    case 'color':
      return isPlainColor;
    case 'string':
      return (value) =>
        typeof value === 'string' && (options && options.length > 0 ? options.includes(value) : NUMBER_LIST.test(value));
  }
};

const INPUT_CALL = /\binput\.(\w+)\(\s*(?:"[^"]*"|[^,()]+),\s*"([^"]+)"([^\n]*)/g;
const OUTPUT_CALL = /\b(plot|hline|plotshape|plotchar|plotarrow|plotbar|plotcandle|bgcolor|barcolor)\(([^\n]*)/g;
const readNumber = (name: string, args: string): number | undefined => {
  const text = new RegExp(`\\b${name}=(-?[\\d.]+)`).exec(args)?.[1];
  return text === undefined ? undefined : Number(text);
};

/**
 * Reads the ids a script gives its inputs and plots from its text. This only has to work for the scripts in
 * `builtinIndicators.ts`; `sharedIndicators.test.ts` runs each of them and compares.
 */
const readScriptFields = (code: string): SharedIndicatorFields => {
  const inputs = new Map<string, (value: unknown) => boolean>();
  for (const [, type, title, args] of code.matchAll(INPUT_CALL)) {
    const options = /\boptions=\[([^\]]*)\]/.exec(args!)?.[1]?.match(/"[^"]*"/g);
    const rules = {
      type: type as JailbreakInputDefinition['type'],
      min: readNumber('minval', args!) ?? -LARGEST_SCRIPT_NUMBER,
      max: readNumber('maxval', args!) ?? LARGEST_SCRIPT_NUMBER,
      options: options?.map((option) => option.slice(1, -1)),
    };
    inputs.set(`input_${title}`, createInputCheck(rules));
  }
  const plotIds = new Set<string>();
  for (const [, kind, args] of code.matchAll(OUTPUT_CALL)) {
    const title = /"([^"]+)"/.exec(args!)?.[1];
    if (title) plotIds.add(`${kind}_${title}`);
  }
  return { inputs, plotIds };
};

const FIELDS = new WeakMap<BuiltinIndicator, SharedIndicatorFields>();

/** Null for an indicator that is not built in, or that does not say that it shows nothing of the user's account. */
export const getSharedIndicatorFields = (builtinId: string): SharedIndicatorFields | null => {
  const indicator = getIndicatorById(builtinId);
  if (!indicator || (indicator.jailbreak && indicator.jailbreak.showsAccount !== false)) return null;
  const known = FIELDS.get(indicator);
  if (known) return known;
  const { jailbreak } = indicator;
  const fields: SharedIndicatorFields = jailbreak
    ? {
        inputs: new Map([
          ...jailbreak.inputs.map((input) => [input.id, createInputCheck(input)] as const),
          ...Object.keys(jailbreak.palette ?? {}).map((key) => [`palette_${key}`, isPlainColor] as const),
        ]),
        plotIds: new Set(),
      }
    : readScriptFields(indicator.code);
  FIELDS.set(indicator, fields);
  return fields;
};

const STYLE_CHECKS: Record<Exclude<keyof SharedIndicatorStyle, 'plotId'>, (value: unknown) => boolean> = {
  display: (value) => Number.isInteger(value) && isNumberBetween(value, 0, 31),
  color: isPlainColor,
  linewidth: (value) => isNumberBetween(value, 0, 100),
  lineStyle: (value) => value === 'solid' || value === 'dashed' || value === 'dotted',
  opacity: (value) => isNumberBetween(value, 0, 1),
};

/** Only the inputs this built-in has, each with a value it can take. Null as `getSharedIndicatorFields`. */
export const cleanIndicatorInputs = (
  builtinId: string,
  inputs: Readonly<Record<string, unknown>>,
): Record<string, SharedInputValue> | null => {
  const fields = getSharedIndicatorFields(builtinId);
  if (!fields) return null;
  // By the indicator's own order, so the same settings always give the same text.
  const kept = [...fields.inputs].filter(([id, check]) => check(inputs[id]));
  return Object.fromEntries(kept.map(([id]) => [id, inputs[id] as SharedInputValue]));
};

/** Only the plots this built-in has, each once, with the looks a plot can have. */
export const cleanIndicatorStyles = (
  builtinId: string,
  styles: readonly Readonly<Partial<Record<keyof SharedIndicatorStyle, unknown>>>[],
): SharedIndicatorStyle[] | null => {
  const fields = getSharedIndicatorFields(builtinId);
  if (!fields) return null;
  return [...fields.plotIds].flatMap((plotId) => {
    const style = styles.find((candidate) => candidate.plotId === plotId);
    const keys = Object.keys(STYLE_CHECKS) as (keyof typeof STYLE_CHECKS)[];
    const kept = keys.filter((key) => style && STYLE_CHECKS[key](style[key]));
    return kept.length > 0 ? [{ plotId, ...Object.fromEntries(kept.map((key) => [key, style![key]])) }] : [];
  });
};
