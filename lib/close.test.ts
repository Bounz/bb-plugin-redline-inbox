import { test } from "node:test";
import assert from "node:assert/strict";
import { closeCard, closesIn, closingOf, parseClose } from "./close.ts";
import type { AskedQuestion, Closing } from "./feedback.ts";

test("parseClose reads the card, how it closes and the words", () => {
  assert.deepEqual(parseClose("Включи автоматизацию «Конкуренты elio»\nNo longer applies: она уже включена"), {
    card: "Включи автоматизацию «Конкуренты elio»",
    how: "withdrawn",
    text: "она уже включена",
  });
  assert.deepEqual(parseClose("Approve the deploy\nDone: the deploy shows Ready"), { card: "Approve the deploy", how: "done", text: "the deploy shows Ready" });
  assert.deepEqual(parseClose("Approve the deploy\nDone:"), { card: "Approve the deploy", how: "done", text: "" });
  assert.deepEqual(parseClose("Which layout?\n\nAnswered: давай табы,\nно без иконок\n"), { card: "Which layout?", how: "answered", text: "давай табы,\nно без иконок" });
});

test("parseClose refuses a block it cannot read", () => {
  assert.ok("error" in parseClose("Which layout?"));
  assert.ok("error" in parseClose("Done: the deploy"));
  assert.ok("error" in parseClose("Which layout?\nmore of the question\nAnswered: tabs"));
  assert.ok("error" in parseClose("Which layout?\nNo longer applies:"));
  assert.ok("error" in parseClose("Which layout?\nAnswered:   "));
});

test("closesIn keeps each block's place, with null for one that does not parse", () => {
  const text = "Text.\n\n```close\nA?\nDone: seen\n```\n\n```close\nbroken\n```\n\n```question\nQ?\n\n- [ ] a\n- [ ] b\n```\n\n```close\nB?\nNo longer applies: moot\n```\n";
  const closes = closesIn(text);
  assert.equal(closes.length, 3);
  assert.equal(closes[0]?.card, "A?");
  assert.equal(closes[1], null);
  assert.equal(closes[2]?.how, "withdrawn");
});

const asked = (question: string, at = 10, item?: string): AskedQuestion => ({ question, at, ...(item && { item }) });

test("closeCard picks the card with the same words, else the one that holds them", () => {
  const open = [asked("Approve the production deploy on Vercel", 10, "i1"), asked("Approve the deploy", 10, "i2")];
  const same = closeCard(open, { card: "approve the deploy", how: "done", text: "" }, [], []);
  assert.ok("card" in same && same.card.item === "i2");
  const part = closeCard(open, { card: "production deploy", how: "done", text: "" }, [], []);
  assert.ok("card" in part && part.card.item === "i1");
});

test("closeCard closes nothing when no card or several cards match", () => {
  const open = [asked("Approve the production deploy"), asked("Approve the staging deploy")];
  assert.deepEqual(closeCard(open, { card: "Sign in to Sentry", how: "withdrawn", text: "x" }, [], []), { failed: "no-card" });
  assert.deepEqual(closeCard(open, { card: "Approve the", how: "withdrawn", text: "x" }, [], []), { failed: "several-cards" });
});

test("closeCard leaves a card that is no longer open as it is", () => {
  const open = [asked("Approve the staging deploy")];
  const close = { card: "Approve the production deploy", how: "done" as const, text: "" };
  assert.deepEqual(closeCard(open, close, [], ["Approve the production deploy"]), { failed: "not-open" });
  assert.deepEqual(closeCard(open, close, [], []), { failed: "no-card" });
});

test("closeCard does not pass the exact name of a card that is no longer open on to another card holding its words", () => {
  const open = [asked("Approve the deploy to production")];
  const close = { card: "Approve the deploy", how: "done" as const, text: "" };
  assert.deepEqual(closeCard(open, close, [], ["Approve the deploy"]), { failed: "not-open" });
  assert.ok("card" in closeCard(open, close, [], []));
  assert.ok("card" in closeCard([...open, asked("Approve the deploy")], close, [], ["Approve the deploy"]));
});

test("closeCard takes an answer only from the user's words after the question", () => {
  const open = [asked("Which layout should the settings page use?", 100)];
  const close = { card: "Which layout", how: "answered" as const, text: "Давай табы!" };
  assert.deepEqual(closeCard(open, close, [{ text: "давай табы", at: 50 }], []), { failed: "no-quote" });
  assert.deepEqual(closeCard(open, close, [{ text: "ок, сделай так", at: 150 }], []), { failed: "no-quote" });
  assert.ok("card" in closeCard(open, close, [{ text: "Ну, давай табы. И ещё", at: 150 }], []));
});

test("closingOf finds the closing of this card's message only", () => {
  const closings: Closing[] = [
    { by: "i9", index: 0, card: "Q?", how: "withdrawn", text: "moot", question: "Q?", item: "i1" },
    { by: "i9", index: 1, card: "R?", how: "done", text: "", failed: "no-card" },
  ];
  assert.equal(closingOf(closings, "Q?", "turn:t1:item:i1")?.text, "moot");
  assert.equal(closingOf(closings, "Q?", "turn:t2:item:i5"), null);
  assert.equal(closingOf(closings, "R?", "turn:t1:item:i1"), null);
});
