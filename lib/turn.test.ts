import { test } from "node:test";
import assert from "node:assert/strict";
import type { Annotation } from "./feedback.ts";
import { closingOf } from "./close.ts";
import { settleTurn, type Cards } from "./turn.ts";

const EMPTY: Cards = { questions: [], replaced: [], closings: [] };
const noUserTexts = async () => [];
const fence = (language: string, body: string) => `\`\`\`${language}\n${body}\n\`\`\`\n`;
const action = fence("action", "Включи автоматизацию «Конкуренты elio»\nБез неё отчёт не придёт.");
const question = fence("question", "Which layout should the settings page use?\n\n- [ ] Tabs — one tab per section\n- [ ] One long page — one scroll");

async function asked(texts: string[]) {
  const settled = await settleTurn(EMPTY, texts.map((text, index) => ({ text, at: 10 + index, item: `i${index + 1}`, turn: "t1" })), [], 100, noUserTexts);
  assert.ok(settled);
  return settled;
}

test("a close block takes back an action item with no replacement", async () => {
  const before = await asked([action]);
  const after = await settleTurn(
    before,
    [{ text: fence("close", "Включи автоматизацию «Конкуренты elio»\nNo longer applies: она уже включена"), at: 200, item: "i7", turn: "t2" }],
    [],
    300,
    noUserTexts,
  );
  assert.ok(after);
  assert.equal(after.questions.length, 0);
  assert.deepEqual(after.closings, [
    { by: "i7", index: 0, card: "Включи автоматизацию «Конкуренты elio»", how: "withdrawn", text: "она уже включена", question: "Включи автоматизацию «Конкуренты elio»", item: "i1", turn: "t1" },
  ]);
});

test("a close block that names no card keeps every card open and says why", async () => {
  const before = await asked([action]);
  const after = await settleTurn(before, [{ text: fence("close", "Approve the deploy\nDone: Ready"), at: 200, item: "i7", turn: "t2" }], [], 300, noUserTexts);
  assert.ok(after);
  assert.equal(after.questions.length, 1);
  assert.equal(after.closings[0].failed, "no-card");
});

test("the same close blocks twice in one turn close the cards once, and the second copy is left as is", async () => {
  // As in the live run: the agent's reply with the close blocks, then the same reply written again.
  const before = await asked([action, question]);
  const closes = [
    fence("close", "Включи автоматизацию «Конкуренты elio»\nNo longer applies: она уже включена"),
    fence("close", "Which layout should the settings page use?\nAnswered: давай табы"),
  ].join("\n");
  const userTexts = async () => [{ text: "тест: давай табы", at: 150 }];
  const after = await settleTurn(
    before,
    [
      { text: `Закрываю.\n\n${closes}`, at: 200, item: "i9", turn: "t2" },
      { text: `Ниже ответ заново.\n\n${closes}`, at: 210, item: "i14", turn: "t2" },
    ],
    [],
    300,
    userTexts,
  );
  assert.ok(after);
  assert.equal(after.questions.length, 0);
  assert.deepEqual(
    after.closings.map(({ by, index, failed, question }) => ({ by, index, failed, question })),
    [
      { by: "i9", index: 0, failed: undefined, question: "Включи автоматизацию «Конкуренты elio»" },
      { by: "i9", index: 1, failed: undefined, question: "Which layout should the settings page use?" },
      { by: "i14", index: 0, failed: "not-open", question: undefined },
      { by: "i14", index: 1, failed: "not-open", question: undefined },
    ],
  );
});

test("a card with an answer sent is not open, so a close block does not close it", async () => {
  const before = await asked([question]);
  const answer: Annotation = { id: "a1", card: "k", question: "Which layout should the settings page use?", quote: "", messageSeq: null, picks: ["Tabs"], text: "", createdAt: 20, sentAt: 30 };
  const after = await settleTurn(before, [{ text: fence("close", "Which layout\nNo longer applies: moot"), at: 200, item: "i7", turn: "t2" }], [answer], 300, noUserTexts);
  assert.equal(after?.closings[0].failed, "not-open");
});

test("a card with an answer waiting in the draft closes, and its answer stays", async () => {
  const before = await asked([question]);
  const waiting: Annotation = { id: "a1", card: "k", question: "Which layout should the settings page use?", quote: "", messageSeq: null, picks: ["Tabs"], text: "", createdAt: 20 };
  const after = await settleTurn(before, [{ text: fence("close", "Which layout\nNo longer applies: moot"), at: 200, item: "i7", turn: "t2" }], [waiting], 300, noUserTexts);
  assert.equal(after?.closings[0].question, "Which layout should the settings page use?");
});

test("an answer in chat closes the card only with the user's own words", async () => {
  const before = await asked([question]);
  const since: number[] = [];
  const userTexts = async (from: number) => {
    since.push(from);
    return [{ text: "давай табы, остальное потом", at: 150 }];
  };
  const close = (quote: string, item: string) => ({ text: fence("close", `Which layout should the settings page use?\nAnswered: ${quote}`), at: 200, item, turn: "t2" });
  const wrong = await settleTurn(before, [close("one long page", "i7")], [], 300, userTexts);
  assert.equal(wrong?.closings[0].failed, "no-quote");
  assert.equal(wrong?.questions.length, 1);
  const right = await settleTurn(before, [close("давай табы", "i8")], [], 300, userTexts);
  assert.equal(right?.questions.length, 0);
  assert.equal(right?.closings[0].how, "answered");
  assert.deepEqual(since, [10, 10]);
});

test("a turn that ends twice records each close block once", async () => {
  const before = await asked([action]);
  const texts = [{ text: fence("close", "Включи автоматизацию\nDone: включена"), at: 200, item: "i7", turn: "t2" }];
  const once = await settleTurn(before, texts, [], 300, noUserTexts);
  assert.ok(once);
  const twice = await settleTurn(once, texts, [], 301, noUserTexts);
  assert.equal(twice, null);
});

test("Replaces: still closes the earlier card when a new one asks it again", async () => {
  const before = await asked([question]);
  const again = fence("question", "Which layout for settings?\n\nReplaces: Which layout should the settings page use?\n\n- [ ] Tabs — x\n- [ ] Page — y");
  const after = await settleTurn(before, [{ text: again, at: 200, item: "i7", turn: "t2" }], [], 300, noUserTexts);
  assert.deepEqual(after?.replaced, [{ question: "Which layout should the settings page use?", item: "i1" }]);
  assert.deepEqual(after?.questions.map(({ question }) => question), ["Which layout for settings?"]);
});

test("a card asked and closed in the same turn stays closed when the turn ends twice", async () => {
  const texts = [
    { text: action, at: 10, item: "i1", turn: "t1" },
    { text: fence("action", "Approve the deploy\nIt waits on you."), at: 15, item: "i2", turn: "t1" },
    { text: fence("close", "Approve the deploy\nDone: Ready"), at: 20, item: "i3", turn: "t1" },
  ];
  const once = await settleTurn(EMPTY, texts, [], 100, noUserTexts);
  assert.ok(once);
  assert.deepEqual(once.questions.map(({ question }) => question), ["Включи автоматизацию «Конкуренты elio»"]);
  assert.equal(await settleTurn(once, texts, [], 101, noUserTexts), null);
  const alone = [texts[1], texts[2]];
  const first = await settleTurn(EMPTY, alone, [], 100, noUserTexts);
  assert.ok(first);
  assert.equal(first.questions.length, 0);
  assert.equal(await settleTurn(first, alone, [], 101, noUserTexts), null);
});

test("a close block for a card closed by Replaces: is left as is", async () => {
  const before = await asked([question]);
  const again = fence("question", "Which layout for settings?\n\nReplaces: Which layout should the settings page use?\n\n- [ ] Tabs — x\n- [ ] Page — y");
  const close = fence("close", "Which layout should the settings page use?\nNo longer applies: moot");
  const after = await settleTurn(before, [{ text: `${again}\n${close}`, at: 200, item: "i7", turn: "t2" }], [], 300, noUserTexts);
  assert.equal(after?.closings[0].failed, "not-open");
  assert.equal(after?.questions.length, 1);
});

test("a closing of a card kept without its message stops naming the card once it is asked again", async () => {
  // Questions kept by version 0.1.0 have no message.
  const legacy: Cards = { questions: [{ question: "Approve the deploy", at: 5 }], replaced: [], closings: [] };
  const closed = await settleTurn(legacy, [{ text: fence("close", "Approve the deploy\nDone: Ready"), at: 10, item: "i1", turn: "t1" }], [], 20, noUserTexts);
  assert.ok(closed);
  assert.equal(closingOf(closed.closings, "Approve the deploy", "turn:t0:item:old"), closed.closings[0]);
  const again = await settleTurn(closed, [{ text: fence("action", "Approve the deploy\nIt waits again."), at: 30, item: "i2", turn: "t2" }], [], 40, noUserTexts);
  assert.ok(again);
  assert.equal(closingOf(again.closings, "Approve the deploy", "turn:t2:item:i2"), null);
  assert.deepEqual(again.closings.map(({ by, index, how }) => ({ by, index, how })), [{ by: "i1", index: 0, how: "done" }]);
  assert.equal(again.questions.length, 1);
});
