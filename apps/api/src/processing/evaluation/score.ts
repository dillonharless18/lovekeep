import type { ActionItemOwner, LocalDate, MeetingAnalysis, MemberId, MemoryKind, SpeakerLabel } from "@lovekeep/shared";
import type { MeetingToAnalyze } from "../model-analysis";

type AnalysisList = keyof MeetingAnalysis;
type ActionItem = MeetingAnalysis["actionItems"][number];
type Memory = MeetingAnalysis["memories"][number];

type ExpectedItem = { readonly name: string; readonly matches: readonly RegExp[] };
type ExpectedDecision = ExpectedItem & { readonly splitsInto?: readonly RegExp[] };
export type ExpectedActionItem = ExpectedItem & { readonly owner: SpeakerLabel | null; readonly dueOn: LocalDate | null };
export type ExpectedMemory = ExpectedItem & { readonly kinds: readonly MemoryKind[] };
type Trap = { readonly name: string; readonly lists: readonly AnalysisList[]; readonly matches: RegExp; readonly unless?: RegExp };

export type EvaluationMeeting = {
  readonly id: string;
  readonly request: MeetingToAnalyze;
  readonly speakers: Readonly<Record<SpeakerLabel, MemberId>>;
  readonly expected: {
    readonly decisions: readonly ExpectedDecision[];
    readonly actionItems: readonly ExpectedActionItem[];
    readonly memories: readonly ExpectedMemory[];
  };
  readonly traps: readonly Trap[];
};

type Tally = { readonly right: number; readonly of: number };

export type Score = {
  readonly found: Tally;
  readonly owners: Tally;
  readonly dueDates: Tally;
  readonly memoryKinds: Tally;
  readonly trapsAvoided: Tally;
  readonly extraItems: number;
  readonly mistakes: readonly string[];
};

type Pairing<Expected, Item> = { readonly expected: Expected; readonly found: readonly Item[] };
type Texted = { readonly text: string };

const mostPointsFirst = <Item>(items: readonly Item[], pointsFor: (item: Item) => number) =>
  items.toSorted((one, other) => pointsFor(other) - pointsFor(one));

const partsOf = <Item extends Texted>(matches: readonly RegExp[], items: readonly Item[]): readonly Item[] => {
  const parts = matches.flatMap((pattern) => items.find(({ text }) => pattern.test(text)) ?? []);
  return new Set(parts).size === matches.length ? parts : [];
};

const pair = <Expected extends ExpectedItem, Item extends Texted>(
  expected: readonly Expected[],
  items: readonly Item[],
  pointsFor: (item: Item, expected: Expected) => number,
  halvesOf: (expected: Expected) => readonly RegExp[] = () => [],
): readonly Pairing<Expected, Item>[] => {
  const mostItemsUsed = expected.reduce((total, next) => total + Math.max(1, halvesOf(next).length), 0);

  const worthOf = (pairings: readonly Pairing<Expected, Item>[]) => ({
    finds: pairings.filter(({ found }) => found.length > 0).length,
    points: pairings.flatMap(({ expected: next, found }) => found.map((item) => pointsFor(item, next))).reduce((total, points) => total + points, 0),
  });

  const betterOf = (one: readonly Pairing<Expected, Item>[], other: readonly Pairing<Expected, Item>[]) => {
    const [first, second] = [worthOf(one), worthOf(other)];
    return second.finds > first.finds || (second.finds === first.finds && second.points > first.points) ? other : one;
  };

  const waysToFind = (next: Expected, left: readonly Item[]): readonly (readonly Item[])[] => {
    const whole = left.filter(({ text }) => next.matches.every((pattern) => pattern.test(text)));
    if (whole.length === 0) return [partsOf(halvesOf(next), left)];
    return mostPointsFirst(whole, (item) => pointsFor(item, next)).slice(0, mostItemsUsed).map((item) => [item]);
  };

  const bestPairing = ([next, ...rest]: readonly Expected[], left: readonly Item[]): readonly Pairing<Expected, Item>[] =>
    next === undefined
      ? []
      : [...waysToFind(next, left), []]
          .map((found): readonly Pairing<Expected, Item>[] => [
            { expected: next, found },
            ...bestPairing(
              rest,
              left.filter((item) => !found.includes(item)),
            ),
          ])
          .reduce(betterOf);

  return bestPairing(expected, items);
};

const checked = <Expected extends ExpectedItem, Item>(
  pairings: readonly Pairing<Expected, Item>[],
  isRight: (item: Item, expected: Expected) => boolean,
  mistake: string,
) => {
  const right = pairings.filter(({ expected, found }) => found.some((item) => isRight(item, expected)));
  const wrong = pairings.filter(({ expected, found }) => found.some((item) => !isRight(item, expected)));
  return {
    tally: { right: right.length, of: pairings.length },
    mistakes: wrong.map(({ expected }) => `${mistake}: ${expected.name}`),
  };
};

const isOwnedBy = (speakers: EvaluationMeeting["speakers"], owner: ActionItemOwner | null, expected: SpeakerLabel | null) => {
  if (owner === null || expected === null) return owner === expected;
  return owner.kind === "speaker" ? owner.speaker === expected : owner.memberId === speakers[expected];
};

const withStraightApostrophes = <Item extends Texted>(items: readonly Item[]): readonly Item[] =>
  items.map((item) => ({ ...item, text: item.text.replaceAll("\u2019", "'") }));

export const scoreAnalysis = ({ expected, speakers, traps }: EvaluationMeeting, written: MeetingAnalysis): Score => {
  const analysis = {
    decisions: withStraightApostrophes(written.decisions),
    actionItems: withStraightApostrophes(written.actionItems),
    memories: withStraightApostrophes(written.memories),
  };
  const hasRightOwner = (item: ActionItem, { owner }: ExpectedActionItem) => isOwnedBy(speakers, item.owner, owner);
  const hasRightDueDate = (item: ActionItem, { dueOn }: ExpectedActionItem) => item.dueOn === dueOn;
  const hasRightKind = (item: Memory, { kinds }: ExpectedMemory) => kinds.includes(item.kind);
  const decisions = pair(
    expected.decisions,
    analysis.decisions,
    () => 0,
    ({ splitsInto = [] }) => splitsInto,
  );
  const actionItems = pair(expected.actionItems, analysis.actionItems, (...both) => Number(hasRightOwner(...both)) + Number(hasRightDueDate(...both)));
  const memories = pair(expected.memories, analysis.memories, (...both) => Number(hasRightKind(...both)));
  const all = [...decisions, ...actionItems, ...memories];
  const missed = all.filter(({ found }) => found.length === 0);
  const itemsUsed = all.reduce((total, { found }) => total + found.length, 0);
  const owners = checked(actionItems, hasRightOwner, "wrong owner");
  const dueDates = checked(actionItems, hasRightDueDate, "wrong due date");
  const memoryKinds = checked(memories, hasRightKind, "wrong Memory kind");
  const fellFor = traps.filter(({ lists, matches, unless }) =>
    lists.some((list) => analysis[list].some(({ text }) => matches.test(text) && !unless?.test(text))),
  );
  return {
    found: { right: all.length - missed.length, of: all.length },
    owners: owners.tally,
    dueDates: dueDates.tally,
    memoryKinds: memoryKinds.tally,
    trapsAvoided: { right: traps.length - fellFor.length, of: traps.length },
    extraItems: analysis.decisions.length + analysis.actionItems.length + analysis.memories.length - itemsUsed,
    mistakes: [
      ...missed.map(({ expected: { name } }) => `missed: ${name}`),
      ...owners.mistakes,
      ...dueDates.mistakes,
      ...memoryKinds.mistakes,
      ...fellFor.map(({ name }) => `fell for: ${name}`),
    ],
  };
};

const NOTHING_FOUND: MeetingAnalysis = { decisions: [], actionItems: [], memories: [] };

export const scoreWithoutAnalysis = (meeting: EvaluationMeeting, reason: string): Score => ({
  ...scoreAnalysis(meeting, NOTHING_FOUND),
  trapsAvoided: { right: 0, of: meeting.traps.length },
  mistakes: [`no analysis: ${reason}`],
});

const sum = (tallies: readonly Tally[]): Tally => ({
  right: tallies.reduce((total, { right }) => total + right, 0),
  of: tallies.reduce((total, { of }) => total + of, 0),
});

export const totalOf = (scores: readonly Score[]): Score => ({
  found: sum(scores.map(({ found }) => found)),
  owners: sum(scores.map(({ owners }) => owners)),
  dueDates: sum(scores.map(({ dueDates }) => dueDates)),
  memoryKinds: sum(scores.map(({ memoryKinds }) => memoryKinds)),
  trapsAvoided: sum(scores.map(({ trapsAvoided }) => trapsAvoided)),
  extraItems: scores.reduce((total, { extraItems }) => total + extraItems, 0),
  mistakes: [],
});

const shown = ({ right, of }: Tally) => `${right} of ${of}`;

export const reportOn = (title: string, score: Score): readonly string[] => [
  `${title}: found ${shown(score.found)}, owners ${shown(score.owners)}, due dates ${shown(score.dueDates)}, Memory kinds ${shown(score.memoryKinds)}, traps avoided ${shown(score.trapsAvoided)}, extra items ${score.extraItems}`,
  ...score.mistakes.map((mistake) => `  ${mistake}`),
];
