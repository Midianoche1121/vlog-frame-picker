import assert from "node:assert/strict";
import test from "node:test";
import {
  displaySubjectProbabilities, filterSubjectGroups, finalModelVersion, shownSubject,
} from "../visual/display-subject.mjs";

const classes = ["city", "portrait", "food"];

test("ambiguous meals and portraits can receive the broad label as well as city scenes", () => {
  for (const subject of classes) {
    assert.equal(displaySubjectProbabilities(classes, [.45, .48, .50], subject).shown, "human_nature");
  }
  assert.equal(displaySubjectProbabilities(classes, [.48, .61, .49], "portrait").shown, "portrait");
});

test("the topic filter uses the displayed subject and preserves the album order", () => {
  const city = { genre: "city" };
  const uncertain = {
    genre: "food",
    editorial: { finalModel: finalModelVersion, finalCategoryOriginal: "food", finalDisplayGenre: "human_nature" },
  };
  const picks = [city, uncertain, { ...uncertain, detectedGenre: "food", genre: "portrait" }, city];
  const ranked = [[3], [1], [0], [2]];
  assert.deepEqual(filterSubjectGroups(ranked, picks, "city"), [[3], [0]]);
  assert.deepEqual(filterSubjectGroups(ranked, picks, "human_nature"), [[1]]);
  assert.deepEqual(filterSubjectGroups(ranked, picks, "portrait"), [[2]]);
  assert.equal(filterSubjectGroups(ranked, picks, "auto"), ranked);
  assert.equal(shownSubject(uncertain), "human_nature");
  assert.equal(uncertain.genre, "food");
});
