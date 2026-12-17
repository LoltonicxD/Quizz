// Génération automatique de QCM avec l'API Claude (Anthropic).
const Anthropic = require('@anthropic-ai/sdk');

const MODEL = 'claude-opus-5-5';

const QUIZ_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'description', 'questions'],
  properties: {
    title: { type: 'string', description: 'Titre court et accrocheur du quiz' },
    description: { type: 'string', description: 'Une phrase qui présente le quiz' },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'answers'],
        properties: {
          text: { type: 'string', description: 'Énoncé de la question (300 caractères maximum)' },
          answers: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['text', 'correct'],
              properties: {
                text: { type: 'string', description: 'Réponse courte (120 caractères maximum)' },
                correct: { type: 'boolean' },
              },
            },
          },
        },
      },
    },
  },
};

const DIFFICULTY = {
  facile: 'facile : des questions accessibles qui vérifient les notions principales',
  moyen: 'moyenne : un mélange de notions principales et de détails',
  difficile: 'difficile : des questions précises qui demandent une vraie maîtrise, avec des mauvaises réponses plausibles',
};

function buildPrompt({ theme, count, answers, difficulty, multiple, hasPdf }) {
  const source = hasPdf
    ? `Base-toi uniquement sur le contenu du document PDF joint (un cours)${theme ? `, en te concentrant sur : ${theme}` : ''}.`
    : `Le thème du quiz est : ${theme}.`;
  return [
    `Crée un QCM en français pour un quiz en direct, joué sur téléphone avec un temps limité.`,
    source,
    `- Exactement ${count} questions, variées, sans doublon, dans un ordre progressif.`,
    `- Exactement ${answers} réponses par question.`,
    multiple
      ? `- La plupart des questions ont une seule bonne réponse, mais environ un quart en ont deux ou plus (mets alors "correct": true sur chacune).`
      : `- Une seule bonne réponse par question.`,
    `- Difficulté ${DIFFICULTY[difficulty] || DIFFICULTY.moyen}.`,
    `- Énoncés courts et clairs (lisibles en quelques secondes), réponses très courtes. Pas de « toutes les réponses » ni « aucune de ces réponses ».`,
    `- Les mauvaises réponses doivent être crédibles. Varie la position de la bonne réponse.`,
    `- Les faits doivent être exacts. Si le document ne permet pas de faire assez de questions, fais-en moins plutôt que d'inventer.`,
  ].join('\n');
}

/** Transforme la réponse du modèle en quiz au format de l'éditeur. */
function toQuiz(data, { count, answers, time }) {
  const questions = (Array.isArray(data?.questions) ? data.questions : [])
    .slice(0, count)
    .map((q) => {
      const list = (Array.isArray(q?.answers) ? q.answers : [])
        .filter((a) => typeof a?.text === 'string' && a.text.trim())
        .slice(0, Math.max(answers, 2))
        .map((a) => ({ text: a.text.trim().slice(0, 120), correct: a.correct === true }));
      return { text: String(q?.text || '').trim().slice(0, 300), image: null, time, points: 1, answers: list };
    })
    .filter((q) => q.text && q.answers.length >= 2 && q.answers.some((a) => a.correct));
  return {
    title: String(data?.title || 'Quiz généré').trim().slice(0, 120),
    description: String(data?.description || '').trim().slice(0, 500),
    cover: null,
    questions,
  };
}

class GenerationError extends Error {}

async function generateQuiz({ apiKey, theme, pdf, count, answers, difficulty, multiple, time }, client) {
  client ||= new Anthropic({ apiKey, timeout: 5 * 60 * 1000 });
  const content = [];
  if (pdf) {
    content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf.toString('base64') } });
  }
  content.push({ type: 'text', text: buildPrompt({ theme, count, answers, difficulty, multiple, hasPdf: !!pdf }) });

  let message;
  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: QUIZ_SCHEMA } },
      system: 'Tu es un professeur qui écrit des QCM justes, clairs et amusants pour des quiz en direct.',
      messages: [{ role: 'user', content }],
    });
    message = await stream.finalMessage();
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new GenerationError('Clé API refusée : vérifie-la dans les réglages.');
    if (err instanceof Anthropic.PermissionDeniedError) throw new GenerationError("Ta clé API n'a pas accès à ce modèle.");
    if (err instanceof Anthropic.RateLimitError) throw new GenerationError('Trop de demandes en même temps : réessaie dans une minute.');
    if (err instanceof Anthropic.BadRequestError) throw new GenerationError(`Demande refusée par l'API : ${err.message}`);
    if (err instanceof Anthropic.APIConnectionError) throw new GenerationError("Impossible de joindre l'API Claude : vérifie ta connexion Internet.");
    if (err instanceof Anthropic.APIError) throw new GenerationError(`Erreur de l'API Claude (${err.status}).`);
    throw err;
  }
  if (message.stop_reason === 'refusal') throw new GenerationError("Claude a refusé de générer ce quiz. Essaie avec un autre thème ou document.");
  if (message.stop_reason === 'max_tokens') throw new GenerationError('Le quiz demandé est trop long : réduis le nombre de questions.');
  const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new GenerationError('Réponse illisible, réessaie.');
  }
  const quiz = toQuiz(data, { count, answers, time });
  if (!quiz.questions.length) throw new GenerationError("Aucune question exploitable n'a été générée, réessaie.");
  return quiz;
}

module.exports = { generateQuiz, toQuiz, buildPrompt, GenerationError, MODEL };
