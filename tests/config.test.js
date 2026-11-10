import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEVELS, SCHOOLS, paperPlan, printList } from '../server/config.js';

const sum = (list, key = 'points') => list.reduce((a, p) => a + p[key], 0);

test('80 papiers au total, 40 par école', () => {
  const plan = paperPlan();
  assert.equal(plan.length, 80);
  for (const school of SCHOOLS) {
    assert.equal(plan.filter((p) => p.school === school.key).length, 40, school.name);
  }
});

test('2 500 points en circulation, 1 250 par école', () => {
  const plan = paperPlan();
  assert.equal(sum(plan), 2500);
  for (const school of SCHOOLS) {
    assert.equal(sum(plan.filter((p) => p.school === school.key)), 1250, school.name);
  }
});

test('sous-totaux par niveau et par école : 14/270, 12/375, 14/605', () => {
  const expected = { facile: [14, 270], intermediaire: [12, 375], difficile: [14, 605] };
  for (const school of SCHOOLS) {
    for (const level of LEVELS) {
      const papers = paperPlan().filter((p) => p.school === school.key && p.level === level.key);
      assert.deepEqual([papers.length, sum(papers)], expected[level.key], `${school.name} / ${level.key}`);
    }
  }
});

test("liste d'impression (deux écoles) = tableau du BDA", () => {
  const rows = printList().map((r) => [r.level, r.points, r.quantity]);
  assert.deepEqual(rows, [
    ['facile', 10, 16],
    ['facile', 20, 8],
    ['facile', 55, 4],
    ['intermediaire', 15, 10],
    ['intermediaire', 30, 8],
    ['intermediaire', 60, 6],
    ['difficile', 30, 14],
    ['difficile', 45, 10],
    ['difficile', 85, 4],
  ]);
  assert.equal(sum(printList(), 'quantity'), 80);
});

test('valeurs moyennes annoncées : ≈19,3 / 31,3 / 43,2', () => {
  const avg = (key) => {
    const papers = paperPlan().filter((p) => p.level === key);
    return sum(papers) / papers.length;
  };
  assert.equal(avg('facile').toFixed(1), '19.3');
  assert.equal(avg('intermediaire').toFixed(1), '31.3');
  assert.equal(avg('difficile').toFixed(1), '43.2');
});
