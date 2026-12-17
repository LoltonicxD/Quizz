const test = require('node:test');
const assert = require('node:assert');
const { generateQuiz, toQuiz, GenerationError } = require('../src/ai');
const Mascot = require('../public/js/mascot.js');

const fakeClient = (reply, seen = {}) => ({
  beta: {
    messages: {
      stream(params) {
        seen.params = params;
        return { finalMessage: async () => reply };
      },
    },
  },
});

const sample = {
  title: 'Le système solaire',
  description: 'Planètes et compagnie',
  questions: [
    { text: 'Plus grosse planète ?', answers: [{ text: 'Mars', correct: false }, { text: 'Jupiter', correct: true }, { text: 'Vénus', correct: false }, { text: 'Terre', correct: false }] },
    { text: 'Planètes gazeuses ?', answers: [{ text: 'Saturne', correct: true }, { text: 'Mercure', correct: false }, { text: 'Neptune', correct: true }, { text: 'Mars', correct: false }] },
    { text: 'Sans bonne réponse', answers: [{ text: 'a', correct: false }, { text: 'b', correct: false }] },
  ],
};

test('IA : le PDF est envoyé et la réponse devient un quiz', async () => {
  const seen = {};
  const quiz = await generateQuiz(
    { theme: '', pdf: Buffer.from('%PDF-1.4'), count: 10, answers: 4, difficulty: 'moyen', multiple: true, time: 30 },
    fakeClient({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(sample) }] }, seen),
  );
  assert.strictEqual(seen.params.model, 'claude-opus-5-5');
  assert.strictEqual(seen.params.messages[0].content[0].type, 'document');
  assert.strictEqual(seen.params.output_config.format.type, 'json_schema');
  assert.strictEqual(quiz.title, 'Le système solaire');
  assert.strictEqual(quiz.questions.length, 2, 'la question sans bonne réponse est écartée');
  assert.strictEqual(quiz.questions[0].time, 30);
  assert.strictEqual(quiz.questions[1].answers.filter((a) => a.correct).length, 2);
});

test('IA : refus et réponse vide donnent un message clair', async () => {
  const opts = { theme: 'x', count: 5, answers: 4, difficulty: 'moyen', time: 20 };
  await assert.rejects(generateQuiz(opts, fakeClient({ stop_reason: 'refusal', content: [] })), GenerationError);
  await assert.rejects(
    generateQuiz(opts, fakeClient({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"title":"t","description":"","questions":[]}' }] })),
    GenerationError,
  );
});

test('IA : le nombre de questions et de réponses est respecté', () => {
  const many = { ...sample, questions: Array(20).fill(sample.questions[0]) };
  const quiz = toQuiz(many, { count: 5, answers: 3, time: 20 });
  assert.strictEqual(quiz.questions.length, 5);
  assert.ok(quiz.questions.every((q) => q.answers.length === 3));
});

test('mascottes : valeurs nettoyées et SVG généré', () => {
  assert.deepStrictEqual(Mascot.clean({ color: 99, hat: -1, eyes: '2', body: 'x' }), { color: 0, body: 0, eyes: 2, mouth: 0, hat: 0, face: 0, neck: 0 });
  for (let i = 0; i < 50; i++) assert.match(Mascot.svg(Mascot.random()), /^<svg/);
});
