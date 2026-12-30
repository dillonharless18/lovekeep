import type { ActionItemOwner, LocalDate, MeetingAnalysis, MemberId, MemoryKind, SpeakerLabel } from "@lovekeep/shared";
import type { MeetingToAnalyze } from "../model-analysis";

type AnalysisList = keyof MeetingAnalysis;

type ExpectedItem = { readonly name: string; readonly matches: readonly RegExp[] };
export type ExpectedActionItem = ExpectedItem & { readonly owner: SpeakerLabel | null; readonly dueOn: LocalDate | null };
export type ExpectedMemory = ExpectedItem & { readonly kinds: readonly MemoryKind[] };
type Trap = { readonly name: string; readonly lists: readonly AnalysisList[]; readonly matches: RegExp };

export type EvaluationMeeting = {
  readonly id: string;
  readonly request: MeetingToAnalyze;
  readonly speakers: Readonly<Record<SpeakerLabel, MemberId>>;
  readonly expected: {
    readonly decisions: readonly ExpectedItem[];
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

type Pairing<Expected, Item> = { readonly expected: Expected; readonly item: Item | undefined };

const pair = <Expected extends ExpectedItem, Item extends { readonly text: string }>(
  expected: readonly Expected[],
  items: readonly Item[],
): readonly Pairing<Expected, Item>[] =>
  expected.reduce<readonly Pairing<Expected, Item>[]>((pairings, next) => {
    const taken = pairings.map(({ item }) => item);
    const item = items.find((candidate) => !taken.includes(candidate) && next.matches.every((pattern) => pattern.test(candidate.text)));
    return [...pairings, { expected: next, item }];
  }, []);

const checked = <Expected extends ExpectedItem, Item>(
  pairings: readonly Pairing<Expected, Item>[],
  isRight: (item: Item, expected: Expected) => boolean,
  mistake: string,
) => {
  const right = pairings.filter(({ expected, item }) => item !== undefined && isRight(item, expected));
  const wrong = pairings.filter(({ expected, item }) => item !== undefined && !isRight(item, expected));
  return {
    tally: { right: right.length, of: pairings.length },
    mistakes: wrong.map(({ expected }) => `${mistake}: ${expected.name}`),
  };
};

const isOwnedBy = (speakers: EvaluationMeeting["speakers"], owner: ActionItemOwner | null, expected: SpeakerLabel | null) => {
  if (owner === null || expected === null) return owner === expected;
  return owner.kind === "speaker" ? owner.speaker === expected : owner.memberId === speakers[expected];
};

export const scoreAnalysis = ({ expected, speakers, traps }: EvaluationMeeting, analysis: MeetingAnalysis): Score => {
  const decisions = pair(expected.decisions, analysis.decisions);
  const actionItems = pair(expected.actionItems, analysis.actionItems);
  const memories = pair(expected.memories, analysis.memories);
  const all = [...decisions, ...actionItems, ...memories];
  const missed = all.filter(({ item }) => item === undefined);
  const found = all.length - missed.length;
  const owners = checked(actionItems, (item, { owner }) => isOwnedBy(speakers, item.owner, owner), "wrong owner");
  const dueDates = checked(actionItems, (item, { dueOn }) => item.dueOn === dueOn, "wrong due date");
  const memoryKinds = checked(memories, (item, { kinds }) => kinds.includes(item.kind), "wrong Memory kind");
  const fellFor = traps.filter(({ lists, matches }) => lists.some((list) => analysis[list].some(({ text }) => matches.test(text))));
  return {
    found: { right: found, of: all.length },
    owners: owners.tally,
    dueDates: dueDates.tally,
    memoryKinds: memoryKinds.tally,
    trapsAvoided: { right: traps.length - fellFor.length, of: traps.length },
    extraItems: analysis.decisions.length + analysis.actionItems.length + analysis.memories.length - found,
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
