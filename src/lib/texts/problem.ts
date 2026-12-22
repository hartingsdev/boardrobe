// An error as a code with values instead of a finished sentence, so that everybody can word it in their language.
import { problems } from './en/problems.js';
import type { pictureProblems } from './en/pictures.js';
import type { Problems } from './types.js';

export type ProblemCode = keyof Problems;
export type PictureProblem = keyof typeof pictureProblems;

type Parameter<Code extends ProblemCode> = Problems[Code] extends (values: infer Values) => string ? Values : undefined;
/** An error inside another one goes along as a problem of its own, under the name `problem`. */
type Values<Code extends ProblemCode> =
	Parameter<Code> extends infer Given
		? Given extends undefined
			? undefined
			: { [Name in keyof Given]: Name extends 'problem' ? Problem : Given[Name] }
		: never;

export interface Problem<Code extends ProblemCode = ProblemCode> {
	readonly code: Code;
	/** What the sentence names: numbers, names, days as `YYYY-MM-DD`; several of them as an object. */
	readonly values?: unknown;
}

/** `problem('playerNameTaken', { name })`; the type check knows which values belong to which code. */
export function problem<Code extends ProblemCode>(
	code: Code,
	...[values]: Values<Code> extends undefined ? [] : [values: Values<Code>]
): Problem<Code> {
	return values === undefined ? { code } : { code, values };
}

/** The sentence for a problem. */
export function problemText(texts: Problems, { code, values }: Problem): string {
	const entry = texts[code] as string | ((values: unknown) => string);
	if (typeof entry === 'string') return entry;
	if (typeof values !== 'object' || values === null || !('problem' in values)) return entry(values);
	return entry({ ...values, problem: problemText(texts, values.problem as Problem) });
}

/** The sentence in English, whatever language anybody has chosen: for REST, MCP and the log. */
export const englishText = (one: Problem): string => problemText(problems, one);
