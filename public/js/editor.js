document.getElementById('brand').innerHTML = brandHtml('/tableau');
const $ = (id) => document.getElementById(id);
const TIMES = [5, 10, 20, 30, 45, 60, 90, 120];
$('q-time').innerHTML = TIMES.map((t) => `<option value="${t}">${t} secondes</option>`).join('');

let quizId = qs('id');
let quiz = { title: '', description: '', cover: null, questions: [] };
let current = 0;
let dirty = false;

const blankQuestion = () => ({
  text: '',
  image: null,
  time: 20,
  points: 1,
  answers: [0, 1, 2, 3].map(() => ({ text: '', correct: false })),
});

function questionErrors(q) {
  const errs = [];
  if (!q.text.trim()) errs.push("L'énoncé est vide.");
  const filled = q.answers.filter((a) => a.text.trim());
  if (filled.length < 2) errs.push('Il faut au moins 2 réponses remplies.');
  if (!filled.some((a) => a.correct)) errs.push('Coche au moins une bonne réponse.');
  return errs;
}

function markDirty() {
  dirty = true;
  $('save-state').textContent = 'Modifications non enregistrées';
}

// ---------- Images ----------
let pickTarget = null;
function imageBox(el, url, onChange) {
  el.innerHTML = url
    ? `<img src="${esc(url)}" alt="" /><button class="btn small danger remove" type="button">Retirer</button>`
    : '<div>🖼️<br/><b>Ajouter une image</b><br/><small>Clique ou glisse un fichier (5 Mo max)</small></div>';
  el.onclick = (e) => {
    if (e.target.closest('.remove')) {
      onChange(null);
      return;
    }
    pickTarget = onChange;
    $('file').click();
  };
  el.ondragover = (e) => e.preventDefault();
  el.ondrop = (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f) uploadImage(f, onChange);
  };
}
$('file').addEventListener('change', () => {
  const f = $('file').files[0];
  $('file').value = '';
  if (f && pickTarget) uploadImage(f, pickTarget);
});
async function uploadImage(file, onChange) {
  const fd = new FormData();
  fd.append('image', file);
  try {
    toast('Envoi de l’image…');
    const { url } = await api('/api/upload', { method: 'POST', body: fd });
    onChange(url);
    toast('Image ajoutée');
  } catch (err) {
    toast(err.message, true);
  }
}

// ---------- Rendu ----------
function renderList() {
  $('q-list').innerHTML = quiz.questions
    .map(
      (q, i) => `<div class="q-item ${i === current ? 'active' : ''} ${questionErrors(q).length ? 'invalid' : ''}" data-i="${i}">
        <span class="num">${i + 1}</span><span class="txt">${esc(q.text) || '<i class="muted">Sans énoncé</i>'}</span></div>`,
    )
    .join('');
}

function renderQuestion() {
  const q = quiz.questions[current];
  $('q-heading').textContent = `Question ${current + 1} / ${quiz.questions.length}`;
  $('q-text').value = q.text;
  $('q-time').value = q.time;
  $('q-points').value = q.points;
  imageBox($('q-image'), q.image, (url) => {
    q.image = url;
    markDirty();
    renderQuestion();
  });
  renderAnswers();
}

function renderAnswers() {
  const q = quiz.questions[current];
  $('answers').innerHTML = q.answers
    .map(
      (a, i) => `<div class="answer-edit c${i}">
        <span class="letter">${LETTERS[i]}</span>
        <input type="text" maxlength="120" data-i="${i}" placeholder="Réponse ${LETTERS[i]}${i < 2 ? '' : ' (facultatif)'}" value="${esc(a.text)}" />
        <button type="button" class="check ${a.correct ? 'on' : ''}" data-check="${i}" title="Bonne réponse">✓</button>
        ${q.answers.length > 2 ? `<button type="button" class="icon-btn" data-remove="${i}" title="Retirer">✕</button>` : ''}
      </div>`,
    )
    .join('');
  $('add-answer').classList.toggle('hidden', q.answers.length >= 6);
  const nCorrect = q.answers.filter((a) => a.correct && a.text.trim()).length;
  $('answer-hint').textContent =
    nCorrect > 1 ? `${nCorrect} bonnes réponses : les joueurs pourront en cocher plusieurs.` : '';
  $('q-errors').textContent = questionErrors(q).join('\n');
}

function renderAll() {
  if (!quiz.questions.length) quiz.questions.push(blankQuestion());
  current = Math.min(current, quiz.questions.length - 1);
  $('title').value = quiz.title;
  $('description').value = quiz.description || '';
  imageBox($('cover-drop'), quiz.cover, (url) => {
    quiz.cover = url;
    markDirty();
    renderAll();
  });
  renderList();
  renderQuestion();
}

// ---------- Événements ----------
$('title').addEventListener('input', (e) => { quiz.title = e.target.value; markDirty(); });
$('description').addEventListener('input', (e) => { quiz.description = e.target.value; markDirty(); });
$('q-text').addEventListener('input', (e) => {
  quiz.questions[current].text = e.target.value;
  markDirty();
  renderList();
  $('q-errors').textContent = questionErrors(quiz.questions[current]).join('\n');
});
$('q-time').addEventListener('change', (e) => { quiz.questions[current].time = Number(e.target.value); markDirty(); });
$('q-points').addEventListener('change', (e) => { quiz.questions[current].points = Number(e.target.value); markDirty(); });

$('answers').addEventListener('input', (e) => {
  const i = e.target.dataset.i;
  if (i === undefined) return;
  quiz.questions[current].answers[i].text = e.target.value;
  markDirty();
  renderList();
  const q = quiz.questions[current];
  $('q-errors').textContent = questionErrors(q).join('\n');
});
$('answers').addEventListener('click', (e) => {
  const q = quiz.questions[current];
  const check = e.target.closest('[data-check]');
  const remove = e.target.closest('[data-remove]');
  if (check) q.answers[check.dataset.check].correct = !q.answers[check.dataset.check].correct;
  else if (remove) q.answers.splice(Number(remove.dataset.remove), 1);
  else return;
  markDirty();
  renderAnswers();
  renderList();
});
$('add-answer').addEventListener('click', () => {
  quiz.questions[current].answers.push({ text: '', correct: false });
  markDirty();
  renderAnswers();
  $('answers').querySelector('.answer-edit:last-child input').focus();
});

$('q-list').addEventListener('click', (e) => {
  const item = e.target.closest('[data-i]');
  if (!item) return;
  current = Number(item.dataset.i);
  renderList();
  renderQuestion();
});
$('add-q').addEventListener('click', () => {
  quiz.questions.push(blankQuestion());
  current = quiz.questions.length - 1;
  markDirty();
  renderList();
  renderQuestion();
  $('q-text').focus();
});
$('q-dup').addEventListener('click', () => {
  quiz.questions.splice(current + 1, 0, JSON.parse(JSON.stringify(quiz.questions[current])));
  current++;
  markDirty();
  renderAll();
});
$('q-del').addEventListener('click', () => {
  if (quiz.questions.length === 1) {
    quiz.questions[0] = blankQuestion();
  } else {
    quiz.questions.splice(current, 1);
    current = Math.max(0, current - 1);
  }
  markDirty();
  renderAll();
});
function move(delta) {
  const j = current + delta;
  if (j < 0 || j >= quiz.questions.length) return;
  [quiz.questions[current], quiz.questions[j]] = [quiz.questions[j], quiz.questions[current]];
  current = j;
  markDirty();
  renderAll();
}
$('q-up').addEventListener('click', () => move(-1));
$('q-down').addEventListener('click', () => move(1));

// ---------- Enregistrement ----------
async function save() {
  if (!quiz.title.trim()) {
    toast('Donne un titre à ton quiz.', true);
    $('title').focus();
    return false;
  }
  $('save').disabled = true;
  try {
    const res = quizId
      ? await api(`/api/quizzes/${quizId}`, { method: 'PUT', body: quiz })
      : await api('/api/quizzes', { method: 'POST', body: quiz });
    if (!quizId) {
      quizId = res.quiz.id;
      history.replaceState(null, '', '/editeur?id=' + quizId);
    }
    dirty = false;
    $('save-state').textContent = 'Enregistré ✓';
    toast(res.warnings?.length ? 'Enregistré (brouillon : il reste des choses à compléter)' : 'Quiz enregistré !');
    return true;
  } catch (err) {
    toast(err.message, true);
    return false;
  } finally {
    $('save').disabled = false;
  }
}
$('save').addEventListener('click', save);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    save();
  }
});
window.addEventListener('beforeunload', (e) => {
  if (dirty) e.preventDefault();
});

$('launch').addEventListener('click', async () => {
  const bad = quiz.questions.findIndex((q) => questionErrors(q).length);
  if (bad >= 0) {
    current = bad;
    renderAll();
    return toast(`La question ${bad + 1} est incomplète.`, true);
  }
  if (!(await save())) return;
  try {
    const { pin } = await api(`/api/quizzes/${quizId}/launch`, { method: 'POST' });
    location.href = '/animer?pin=' + pin;
  } catch (err) {
    toast(err.message, true);
  }
});

// ---------- Chargement ----------
(async () => {
  await api('/api/me');
  if (quizId) {
    const { quiz: q } = await api(`/api/quizzes/${quizId}`);
    quiz = q;
    // Toujours au moins 4 cases de réponse à l'écran pour plus de confort.
    for (const qq of quiz.questions) while (qq.answers.length < 4) qq.answers.push({ text: '', correct: false });
  }
  renderAll();
})().catch((err) => toast(err.message, true));
