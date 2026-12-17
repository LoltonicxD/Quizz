// Nettoie et valide un quiz envoyé par l'éditeur.
const MAX_QUESTIONS = 100;
const ALLOWED_TIMES = [5, 10, 20, 30, 45, 60, 90, 120];
const ALLOWED_POINTS = [0, 1, 2]; // 0 = sans points, 1 = normal, 2 = double

function str(v, max) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function image(v) {
  // Seules les images téléversées sur ce serveur sont acceptées.
  return typeof v === 'string' && /^\/uploads\/[a-f0-9]+\.(png|jpe?g|gif|webp)$/.test(v) ? v : null;
}

function cleanQuiz(input) {
  const errors = [];
  const title = str(input?.title, 120);
  if (!title) errors.push('Le quiz doit avoir un titre.');
  const rawQuestions = Array.isArray(input?.questions) ? input.questions.slice(0, MAX_QUESTIONS) : [];
  const questions = rawQuestions.map((q, i) => {
    const n = i + 1;
    const text = str(q?.text, 300);
    if (!text) errors.push(`Question ${n} : l'énoncé est vide.`);
    const answers = (Array.isArray(q?.answers) ? q.answers : [])
      .slice(0, 6)
      .map((a) => ({ text: str(a?.text, 120), correct: !!a?.correct }))
      .filter((a) => a.text);
    if (answers.length < 2) errors.push(`Question ${n} : il faut au moins 2 réponses remplies.`);
    if (!answers.some((a) => a.correct)) errors.push(`Question ${n} : coche au moins une bonne réponse.`);
    const time = ALLOWED_TIMES.includes(Number(q?.time)) ? Number(q.time) : 20;
    const points = ALLOWED_POINTS.includes(Number(q?.points)) ? Number(q.points) : 1;
    return { text, image: image(q?.image), answers, time, points };
  });
  if (!questions.length) errors.push('Ajoute au moins une question.');
  return {
    errors,
    quiz: { title, description: str(input?.description, 500), cover: image(input?.cover), questions },
  };
}

module.exports = { cleanQuiz, ALLOWED_TIMES };
