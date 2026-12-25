import { test } from "node:test";
import assert from "node:assert/strict";
import { openQuestions, type Annotation } from "./feedback.ts";
import { settleTurn, type Cards } from "./turn.ts";

const EMPTY: Cards = { questions: [], replaced: [], closings: [] };
// The answer key of the first card of message i1, as a card builds it.
const KEY_I1 = "thr_1:assistant:turn:t1|item:i1#question#0";
const fence = (language: string, body: string) => `\`\`\`${language}\n${body}\n\`\`\`\n`;
const action = fence("action", "Включи автоматизацию «Конкуренты elio»\nБез неё отчёт не придёт.");
const question = fence("question", "Which layout should the settings page use?\n\n- [ ] Tabs — one tab per section\n- [ ] One long page — one scroll");

function asked(texts: string[]) {
  const settled = settleTurn(EMPTY, texts.map((text, index) => ({ text, at: 10 + index, item: `i${index + 1}`, turn: "t1" })), [], 100);
  assert.ok(settled);
  return settled;
}

test("a close block takes back an action item with no replacement", () => {
  const before = asked([action]);
  const after = settleTurn(
    before,
    [{ text: fence("close", "Включи автоматизацию «Конкуренты elio»\nNo longer applies: она уже включена"), at: 200, item: "i7", turn: "t2" }],
    [],
    300
  );
  assert.ok(after);
  assert.equal(after.questions.length, 0);
  assert.deepEqual(after.closings, [
    { by: "i7", index: 0, card: "Включи автоматизацию «Конкуренты elio»", how: "withdrawn", text: "она уже включена", question: "Включи автоматизацию «Конкуренты elio»", item: "i1", turn: "t1" },
  ]);
});

test("a close block that names no card keeps every card open and says why", () => {
  const before = asked([action]);
  const after = settleTurn(before, [{ text: fence("close", "Approve the deploy\nDone: Ready"), at: 200, item: "i7", turn: "t2" }], [], 300);
  assert.ok(after);
  assert.equal(after.questions.length, 1);
  assert.equal(after.closings[0].failed, "no-card");
});

test("the same close blocks twice in one turn close the cards once, and the second copy is left as is", () => {
  // As in the live run: the agent's reply with the close blocks, then the same reply written again.
  const before = asked([action, question]);
  const closes = [
    fence("close", "Включи автоматизацию «Конкуренты elio»\nNo longer applies: она уже включена"),
    fence("close", "Which layout should the settings page use?\nAnswered: давай табы"),
  ].join("\n");
  const after = settleTurn(
    before,
    [
      { text: `Закрываю.\n\n${closes}`, at: 200, item: "i9", turn: "t2" },
      { text: `Ниже ответ заново.\n\n${closes}`, at: 210, item: "i14", turn: "t2" },
    ],
    [],
    300,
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

test("a card with an answer sent is not open, so a close block does not close it", () => {
  const before = asked([question]);
  const answer: Annotation = { id: "a1", card: KEY_I1, question: "Which layout should the settings page use?", quote: "", messageSeq: null, picks: ["Tabs"], text: "", createdAt: 20, sentAt: 30 };
  const after = settleTurn(before, [{ text: fence("close", "Which layout\nNo longer applies: moot"), at: 200, item: "i7", turn: "t2" }], [answer], 300);
  assert.equal(after?.closings[0].failed, "not-open");
});

test("a card with an answer waiting in the draft closes, and its answer stays", () => {
  const before = asked([question]);
  const waiting: Annotation = { id: "a1", card: KEY_I1, question: "Which layout should the settings page use?", quote: "", messageSeq: null, picks: ["Tabs"], text: "", createdAt: 20 };
  const after = settleTurn(before, [{ text: fence("close", "Which layout\nNo longer applies: moot"), at: 200, item: "i7", turn: "t2" }], [waiting], 300);
  assert.equal(after?.closings[0].question, "Which layout should the settings page use?");
});

test("an answer in chat closes the card with the agent's words, unchecked", () => {
  const before = asked([question]);
  const after = settleTurn(before, [{ text: fence("close", "Which layout should the settings page use?\nAnswered: tabs"), at: 200, item: "i7", turn: "t2" }], [], 300);
  assert.equal(after?.questions.length, 0);
  assert.deepEqual(after?.closings.map(({ how, text, question }) => ({ how, text, question })), [{ how: "answered", text: "tabs", question: "Which layout should the settings page use?" }]);
});

test("a turn that ends twice records each close block once", () => {
  const before = asked([action]);
  const texts = [{ text: fence("close", "Включи автоматизацию\nDone: включена"), at: 200, item: "i7", turn: "t2" }];
  const once = settleTurn(before, texts, [], 300);
  assert.ok(once);
  const twice = settleTurn(once, texts, [], 301);
  assert.equal(twice, null);
});

test("Replaces: still closes the earlier card when a new one asks it again", () => {
  const before = asked([question]);
  const again = fence("question", "Which layout for settings?\n\nReplaces: Which layout should the settings page use?\n\n- [ ] Tabs — x\n- [ ] Page — y");
  const after = settleTurn(before, [{ text: again, at: 200, item: "i7", turn: "t2" }], [], 300);
  assert.deepEqual(after?.replaced, [{ question: "Which layout should the settings page use?", item: "i1" }]);
  assert.deepEqual(after?.questions.map(({ question }) => question), ["Which layout for settings?"]);
});

test("a card asked and closed in the same turn stays closed when the turn ends twice", () => {
  const texts = [
    { text: action, at: 10, item: "i1", turn: "t1" },
    { text: fence("action", "Approve the deploy\nIt waits on you."), at: 15, item: "i2", turn: "t1" },
    { text: fence("close", "Approve the deploy\nDone: Ready"), at: 20, item: "i3", turn: "t1" },
  ];
  const once = settleTurn(EMPTY, texts, [], 100);
  assert.ok(once);
  assert.deepEqual(once.questions.map(({ question }) => question), ["Включи автоматизацию «Конкуренты elio»"]);
  assert.equal(settleTurn(once, texts, [], 101), null);
  const alone = [texts[1], texts[2]];
  const first = settleTurn(EMPTY, alone, [], 100);
  assert.ok(first);
  assert.equal(first.questions.length, 0);
  assert.equal(settleTurn(first, alone, [], 101), null);
});

test("a close block for a card closed by Replaces: is left as is", () => {
  const before = asked([question]);
  const again = fence("question", "Which layout for settings?\n\nReplaces: Which layout should the settings page use?\n\n- [ ] Tabs — x\n- [ ] Page — y");
  const close = fence("close", "Which layout should the settings page use?\nNo longer applies: moot");
  const after = settleTurn(before, [{ text: `${again}\n${close}`, at: 200, item: "i7", turn: "t2" }], [], 300);
  assert.equal(after?.closings[0].failed, "not-open");
  assert.equal(after?.questions.length, 1);
});

test("a card replaced and then closed in the same turn stays closed when the turn ends twice", () => {
  const first = { text: fence("action", "Approve the deploy\nIt waits on you."), at: 10, item: "i1", turn: "t1" };
  const close = { text: fence("close", "Promote the build\nDone: Ready"), at: 20, item: "i3", turn: "t1" };
  for (const again of [
    fence("action", "Promote the build\nIt waits on you.\n\nReplaces: Approve the deploy"),
    fence("action", "Approve the deploy\nIt still waits on you."),
  ]) {
    const texts = [first, { text: again, at: 15, item: "i2", turn: "t1" }, { ...close, text: again.includes("Promote") ? close.text : fence("close", "Approve the deploy\nDone: Ready") }];
    const once = settleTurn(EMPTY, texts, [], 100);
    assert.ok(once);
    assert.equal(once.questions.length, 0);
    assert.equal(settleTurn(once, texts, [], 101), null);
  }
});

test("an answer counts only for its own card, not for a card that asks the same again", () => {
  const before = asked([question, question]);
  assert.deepEqual(before.questions.map(({ item }) => item), ["i2"]);
  const onFirst: Annotation = { id: "a1", card: KEY_I1, question: "Which layout should the settings page use?", quote: "", messageSeq: null, picks: ["Tabs"], text: "", createdAt: 20, sentAt: 30 };
  assert.deepEqual(openQuestions(before.questions, [onFirst]).map(({ item }) => item), ["i2"]);
  const onSecond = { ...onFirst, card: KEY_I1.replace("item:i1#", "item:i2#") };
  assert.deepEqual(openQuestions(before.questions, [onSecond]), []);
});

test("a question kept without its message counts as closed", () => {
  // Questions kept by version 0.1.0 have no message, so no card to answer on.
  assert.deepEqual(openQuestions([{ question: "Approve the deploy", at: 5 }], []), []);
});
