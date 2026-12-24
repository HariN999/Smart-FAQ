import assert from "node:assert/strict";
import test from "node:test";

import {
  FAQ_ANSWER_MAX,
  FAQ_QUESTION_MAX,
  PROJECT_NAME_MAX,
  lengthError,
  unicodeLength,
} from "./inputLimits.js";

test("counts Unicode code points identically to Python len()", () => {
  assert.equal(unicodeLength(""), 0);
  assert.equal(unicodeLength("IntelliFAQ"), 10);
  // Supplementary-plane emoji: 2 UTF-16 code units in JS .length, 1 Unicode code point.
  assert.equal("😀".length, 2);
  assert.equal(unicodeLength("😀"), 1);
  // Telugu word + emoji + ASCII mix.
  const mixed = "ప్రశ్న 😀 FAQ";
  assert.equal(unicodeLength(mixed), Array.from(mixed).length);
  assert.equal(mixed.length > unicodeLength(mixed), true);
});

test("validates exact limits without truncating user input", () => {
  const hundredEmoji = "😀".repeat(PROJECT_NAME_MAX);
  assert.equal(hundredEmoji.length, 200);
  assert.equal(lengthError(hundredEmoji, PROJECT_NAME_MAX, "Project name"), "");
  assert.match(
    lengthError(hundredEmoji + "😀", PROJECT_NAME_MAX, "Project name"),
    /100 characters or fewer \(currently 101\)/,
  );

  // Leading/trailing whitespace is trimmed just like Pydantic str_strip_whitespace=True.
  assert.equal(lengthError(`  ${hundredEmoji}  `, PROJECT_NAME_MAX, "Project name"), "");

  // Telugu question & answer exact boundary vs max + 1.
  const maxQuestion = "ప్రశ్న".repeat(Math.floor(FAQ_QUESTION_MAX / 6)) + "q".repeat(FAQ_QUESTION_MAX % 6);
  assert.equal(unicodeLength(maxQuestion), FAQ_QUESTION_MAX);
  assert.equal(lengthError(maxQuestion, FAQ_QUESTION_MAX, "FAQ question"), "");
  assert.match(
    lengthError(maxQuestion + "!", FAQ_QUESTION_MAX, "FAQ question"),
    /1000 characters or fewer \(currently 1001\)/,
  );

  const maxAnswer = "😀".repeat(FAQ_ANSWER_MAX);
  assert.equal(maxAnswer.length, 8000);
  assert.equal(lengthError(maxAnswer, FAQ_ANSWER_MAX, "FAQ answer"), "");
  assert.match(
    lengthError(maxAnswer + "x", FAQ_ANSWER_MAX, "FAQ answer"),
    /4000 characters or fewer \(currently 4001\)/,
  );
});
