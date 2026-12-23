const STORAGE_KEY = 'vekas-qa-progress-v1';
const lessons = COURSE.sections.flatMap(section => section.lessons);
const requiredLessons = lessons.filter(lesson => lesson.type !== 'Отдых');
const lessonById = new Map(lessons.map(lesson => [lesson.id, lesson]));
const app = document.getElementById('app');
const modal = document.getElementById('modal');
const modalBody = document.getElementById('modal-body');
const importFile = document.getElementById('import-file');
const notification = document.getElementById('notification');
let filter = 'all';
let noticeTimer;
let storageAvailable = true;

const iconCheck = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="m5 12 4 4 10-10" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const iconEmpty = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.5"/></svg>';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function initialState() {
  const marks = Object.create(null);
  for (const lesson of lessons) {
    if (lesson.completed) marks[lesson.id] = { done: true, updatedAt: `${lesson.date}T12:00:00.000Z` };
  }
  return { schemaVersion: 1, marks, attempts: [] };
}

function validDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function normalizeState(data) {
  if (!data || data.schemaVersion !== 1 || !data.marks || typeof data.marks !== 'object' || Array.isArray(data.marks) || !Array.isArray(data.attempts)) {
    throw new Error('Файл не соответствует формату прогресса Vekas QA.');
  }
  const normalized = initialState();
  for (const [id, mark] of Object.entries(data.marks)) {
    if (!lessonById.has(id)) continue;
    if (!mark || typeof mark.done !== 'boolean' || !validDate(mark.updatedAt)) throw new Error('В файле есть некорректная отметка занятия.');
    normalized.marks[id] = { done: mark.done, updatedAt: mark.updatedAt };
  }
  const ids = new Set();
  for (const attempt of data.attempts) {
    if (!attempt || typeof attempt.id !== 'string' || typeof attempt.quizId !== 'string' || typeof attempt.lessonId !== 'string' || typeof attempt.title !== 'string' || !validDate(attempt.submittedAt) || !Array.isArray(attempt.items) || !attempt.items.length) {
      throw new Error('В файле есть некорректная попытка теста.');
    }
    if (ids.has(attempt.id)) continue;
    for (const item of attempt.items) {
      if (!item || typeof item.prompt !== 'string' || typeof item.answer !== 'string' || typeof item.review !== 'string' || ![true, false, null].includes(item.correct)) {
        throw new Error('В файле есть некорректный ответ на вопрос.');
      }
    }
    normalized.attempts.push({ id: attempt.id, quizId: attempt.quizId, lessonId: attempt.lessonId, title: attempt.title, submittedAt: attempt.submittedAt, items: attempt.items.map(({ prompt, answer, review, correct }) => ({ prompt, answer, review, correct })) });
    ids.add(attempt.id);
  }
  return normalized;
}

function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? normalizeState(JSON.parse(saved)) : initialState();
  } catch (error) {
    storageAvailable = false;
    return initialState();
  }
}

let state = loadState();

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    storageAvailable = true;
  } catch (error) {
    storageAvailable = false;
    notify('Браузер не сохранил прогресс. Скачай файл прогресса перед закрытием страницы.', true);
  }
}

function notify(message, warning = false) {
  clearTimeout(noticeTimer);
  notification.textContent = message;
  notification.className = `notification visible${warning ? ' warning' : ''}`;
  noticeTimer = setTimeout(() => { notification.classList.remove('visible'); }, 3600);
}

function currentDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function parseDay(date) {
  return new Date(`${date}T12:00:00`);
}

function dateLabel(date, end = date) {
  const start = parseDay(date);
  const finish = parseDay(end);
  const month = new Intl.DateTimeFormat('ru', { month: 'long', day: 'numeric' });
  if (date === end) return month.format(start);
  if (start.getMonth() === finish.getMonth()) return `${start.getDate()}–${month.format(finish)}`;
  return `${month.format(start)} – ${month.format(finish)}`;
}

function dateParts(lesson) {
  const start = parseDay(lesson.date);
  const end = parseDay(lesson.end || lesson.date);
  const monthNames = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const days = lesson.end ? `${start.getDate()}–${end.getDate()}` : String(start.getDate());
  const month = start.getMonth() === end.getMonth() ? monthNames[start.getMonth()] : `${monthNames[start.getMonth()]}–${monthNames[end.getMonth()]}`;
  return { days, month };
}

function isDone(id) { return Boolean(state.marks[id]?.done); }

function activeLesson(lesson) {
  const today = currentDate();
  return lesson.date <= today && today <= (lesson.end || lesson.date);
}

function quizFor(lesson) { return lesson.quiz && QUIZZES[lesson.quiz]; }

function attemptsFor(lesson) {
  return state.attempts.filter(attempt => attempt.lessonId === lesson.id).sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt));
}

function score(attempt) {
  const total = attempt.items.filter(item => item.correct !== null).length;
  const correct = attempt.items.filter(item => item.correct === true).length;
  const open = attempt.items.length - total;
  return { correct, total, open, percent: total ? Math.round(correct / total * 100) : null };
}

function scoreText(attempt) {
  const value = score(attempt);
  return value.total ? `${value.correct} из ${value.total}` : 'На проверку';
}

function status(lesson) {
  if (lesson.type === 'Отдых') return 'Отдых';
  if (isDone(lesson.id)) return 'Выполнено';
  if (activeLesson(lesson)) return 'По плану сегодня';
  if ((lesson.end || lesson.date) < currentDate()) return 'Срок прошёл';
  return 'Запланировано';
}

function stats() {
  const done = requiredLessons.filter(lesson => isDone(lesson.id)).length;
  const tested = new Set(state.attempts.map(attempt => attempt.lessonId)).size;
  const deadline = Math.max(0, Math.round((parseDay(COURSE.end) - parseDay(currentDate())) / 86400000));
  return { done, total: requiredLessons.length, tested, deadline, percent: Math.round(done / requiredLessons.length * 100) };
}

function typeTag(lesson) {
  const styles = { 'Теория': '', 'Практика': 'practice', 'Проверка': 'check', 'Отдых': '' };
  return `<span class="tag ${styles[lesson.type] || ''}">${escapeHtml(lesson.type)}</span>`;
}

function button(action, label, style = 'secondary', id = '') {
  return `<button type="button" class="button button-${style}" data-action="${action}"${id ? ` data-id="${escapeHtml(id)}"` : ''}>${escapeHtml(label)}</button>`;
}

function pageHeading(title, description) {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${description}</p></div><div class="date-range">23 дек. 2026 — 20 янв. 2027</div></div>`;
}

function sidebar() {
  const next = requiredLessons.find(lesson => !isDone(lesson.id));
  const upcoming = requiredLessons.filter(lesson => lesson.type === 'Проверка' && !isDone(lesson.id)).slice(0, 3);
  return `<aside class="sidebar" aria-label="Предстоящие занятия и данные">
    <section class="card side-card next-card">
      <div class="eyebrow">Следующее занятие</div>
      ${next ? `<h2>${escapeHtml(next.title)}</h2><p>${dateLabel(next.date, next.end)} · ${escapeHtml(next.type)}</p>${button('lesson', 'Открыть занятие', 'primary', next.id)}` : '<h2>План выполнен</h2><p>Все занятия отмечены выполненными.</p>'}
    </section>
    <section class="card side-card"><h2>Контроль знаний</h2><p>Проверки с ментором по мере изучения тем.</p>
      ${upcoming.length ? upcoming.map(lesson => `<div class="note"><span class="note-dot"></span><div><div class="note-title">${escapeHtml(lesson.title)}</div><p>${dateLabel(lesson.date, lesson.end)}</p></div></div>`).join('') : '<div class="note"><p>Все собеседования выполнены.</p></div>'}
    </section>
    <section class="card side-card"><h2>Мой прогресс</h2><p>${storageAvailable ? 'Данные сохраняются автоматически в этом браузере.' : 'Автосохранение недоступно. Скачивай файл прогресса.'} Перенеси их на другое устройство или отправь отчёт ментору.</p><div class="side-actions">${button('copy-report', 'Скопировать отчёт', 'primary')}${button('export', 'Скачать JSON')}${button('import', 'Импортировать JSON')}</div></section>
  </aside>`;
}

function lessonRow(lesson) {
  const done = isDone(lesson.id);
  const parts = dateParts(lesson);
  const recent = attemptsFor(lesson)[0];
  const quizTag = recent ? `Тест: ${escapeHtml(scoreText(recent))}` : quizFor(lesson) ? 'Тест доступен' : '';
  const currentTag = activeLesson(lesson) && !done && lesson.type !== 'Отдых' ? '<span class="tag now">Сегодня</span>' : '';
  return `<div class="lesson${activeLesson(lesson) && !done && lesson.type !== 'Отдых' ? ' active' : ''}">
    <div class="lesson-date"><strong>${parts.days}</strong><span>${parts.month}</span></div>
    <div class="lesson-main"><button type="button" data-action="lesson" data-id="${lesson.id}">${escapeHtml(lesson.title)}</button><div class="lesson-meta">${typeTag(lesson)}${currentTag}${quizTag ? `<span>${quizTag}</span>` : ''}${done ? '<span class="tag done">Готово</span>' : ''}</div></div>
    <div class="lesson-side">${lesson.type !== 'Отдых' ? `<button type="button" class="status-button" data-action="toggle" data-id="${lesson.id}" aria-pressed="${done}" aria-label="${done ? 'Снять отметку' : 'Отметить выполненным'}: ${escapeHtml(lesson.title)}" title="${done ? 'Снять отметку' : 'Отметить выполненным'}">${done ? iconCheck : iconEmpty}</button>` : ''}<button type="button" class="lesson-arrow" data-action="lesson" data-id="${lesson.id}" aria-label="Открыть ${escapeHtml(lesson.title)}">›</button></div>
  </div>`;
}

function renderPlan() {
  const metrics = stats();
  const groups = COURSE.sections.map(section => {
    const visible = section.lessons.filter(lesson => filter === 'all' || (lesson.type !== 'Отдых' && (filter === 'done' ? isDone(lesson.id) : !isDone(lesson.id))));
    if (!visible.length) return '';
    return `<section class="group"><div class="group-caption"><strong>${escapeHtml(section.title)}</strong><span>${escapeHtml(section.subtitle)}</span></div><div class="card lesson-card">${visible.map(lessonRow).join('')}</div></section>`;
  }).join('');
  return `${pageHeading('План подготовки', 'Производственная практика · QA-тестирование')}
    <section class="hero" aria-label="Общий прогресс"><div><div class="hero-label">Прогресс обучения</div><div class="hero-numbers"><strong>${metrics.percent}%</strong><span>${metrics.done} из ${metrics.total} занятий</span></div><div class="progress-track" role="progressbar" aria-label="Прогресс курса" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${metrics.percent}"><div class="progress-fill" style="width:${metrics.percent}%"></div></div></div><div class="hero-stats"><div><strong>${metrics.tested}</strong><span>Тестов пройдено</span></div><div><strong>${metrics.deadline}</strong><span>Дней до сдачи</span></div></div></section>
    <div class="content-grid"><div class="main-column"><div class="section-heading"><h2>Расписание</h2><div class="filters" aria-label="Фильтр занятий">${[['all', 'Все'], ['todo', 'Осталось'], ['done', 'Готово']].map(([value, name]) => `<button type="button" class="filter" data-action="filter" data-id="${value}" aria-pressed="${filter === value}">${name}</button>`).join('')}</div></div>${groups || '<div class="card empty">Нет занятий с выбранным статусом.</div>'}</div>${sidebar()}</div>`;
}

function renderTests() {
  const testLessons = requiredLessons.filter(lesson => lesson.type === 'Теория' || quizFor(lesson));
  const available = testLessons.filter(lesson => quizFor(lesson));
  const pending = testLessons.filter(lesson => !quizFor(lesson));
  return `${pageHeading('Тесты по темам', 'Проверяй знания после изучения материала. Открытые ответы разбираем с ментором.')}
    <div class="content-grid"><div class="main-column"><div class="section-heading"><h2>Доступные тесты</h2><span class="muted">${available.length}</span></div><div class="quiz-group">${available.map(lesson => {
      const quiz = quizFor(lesson);
      const last = attemptsFor(lesson)[0];
      return `<article class="card test-card"><div><span class="tag ${last ? 'done' : 'now'}">${last ? 'Пройден' : 'Доступен'}</span><h3>${escapeHtml(quiz.title)}</h3><p>${quiz.questions.length} вопросов · ${last ? `Последний результат: ${scoreText(last)}` : dateLabel(lesson.date, lesson.end)}</p></div><div>${isDone(lesson.id) ? button('quiz', last ? 'Пройти снова' : 'Начать тест', 'primary', lesson.id) : button('lesson', 'Изучить тему', 'primary', lesson.id)}</div></article>`;
    }).join('') || '<div class="card empty">Тесты появятся после добавления ментором.</div>'}</div>
    <div class="section-heading" style="margin-top:27px"><h2>Следующие темы</h2></div><div class="quiz-group">${pending.map(lesson => `<article class="card test-card pending"><div><span class="tag">Ожидает теста</span><h3>${escapeHtml(lesson.title)}</h3><p>${dateLabel(lesson.date, lesson.end)}${isDone(lesson.id) ? ' · Изучено' : ''}</p></div><div>${isDone(lesson.id) ? button('request-quiz', 'Запросить тест', 'secondary', lesson.id) : button('lesson', 'Открыть тему', 'secondary', lesson.id)}</div></article>`).join('')}</div></div>${sidebar()}</div>`;
}

function renderResults() {
  const metrics = stats();
  const sorted = [...state.attempts].sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt));
  const last = sorted[0];
  const lastScore = last ? score(last).percent : null;
  return `${pageHeading('Результаты', 'История тестов и отчёты для ментора.')}
    <div class="results-grid"><div class="card metric"><strong>${metrics.done}/${metrics.total}</strong><p>Занятия выполнены</p></div><div class="card metric"><strong>${sorted.length}</strong><p>Попыток тестов</p></div><div class="card metric"><strong>${lastScore === null ? '—' : `${lastScore}%`}</strong><p>Последний результат*</p></div></div>
    <div class="content-grid"><section class="main-column"><div class="section-heading"><h2>История попыток</h2></div><div class="card">${sorted.length ? sorted.map(attempt => `<div class="result-row"><div><h3>${escapeHtml(attempt.title)}</h3><p>${new Date(attempt.submittedAt).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })} · ${score(attempt).open} открытых ответов</p></div><div class="score">${escapeHtml(scoreText(attempt))}</div>${button('result', 'Открыть', 'secondary', attempt.id)}</div>`).join('') : '<div class="empty">Здесь появятся результаты после первого теста.</div>'}</div><p class="muted" style="font-size:12px;margin-top:12px">* Процент считается по вопросам с автоматической проверкой. Открытые ответы проверяются ментором.</p></section>${sidebar()}</div>`;
}

function route() {
  const hash = location.hash.slice(1);
  return ['plan', 'tests', 'results'].includes(hash) ? hash : 'plan';
}

function render() {
  const page = route();
  document.querySelectorAll('[data-page]').forEach(link => {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  app.innerHTML = { plan: renderPlan, tests: renderTests, results: renderResults }[page]();
}

function openModal(title, content) {
  modalBody.innerHTML = `<div class="modal-header"><h2 id="modal-title">${escapeHtml(title)}</h2><button class="modal-close" type="button" aria-label="Закрыть" data-action="close">×</button></div><div class="modal-body">${content}</div>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}

function openLesson(id) {
  const lesson = lessonById.get(id);
  if (!lesson) return;
  const done = isDone(id);
  const quiz = quizFor(lesson);
  const last = attemptsFor(lesson)[0];
  const materials = (lesson.sources || []).map(source => `<a class="source-link" href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.label)} <span aria-hidden="true">↗</span></a>`).join('');
  const quizAction = quiz ? (done ? button('quiz', last ? 'Пройти тест снова' : 'Пройти тест', 'primary', id) : '<p>После выполнения занятия откроется тест.</p>') : lesson.type === 'Теория' ? (done ? button('request-quiz', 'Запросить тест', 'secondary', id) : '<p>После изучения темы можно запросить тест у ментора.</p>') : '';
  openModal(lesson.title, `<div class="lesson-meta" style="margin:0 0 20px">${typeTag(lesson)}<span>${dateLabel(lesson.date, lesson.end)}</span><span class="tag ${done ? 'done' : ''}">${status(lesson)}</span></div><h3>Что сделать</h3><ul>${lesson.tasks.map(task => `<li>${escapeHtml(task)}</li>`).join('')}</ul>${materials ? `<h3>Материалы</h3><div class="source-list">${materials}</div>` : ''}${quizAction}${last ? `<p style="margin-top:10px">Последний тест: ${scoreText(last)}. ${button('result', 'Посмотреть ответы', 'secondary', last.id)}</p>` : ''}${lesson.type !== 'Отдых' ? `<div class="modal-actions">${button('toggle-modal', done ? 'Снять отметку' : 'Отметить выполненным', done ? 'secondary' : 'primary', id)}${button('close', 'Закрыть')}</div>` : ''}`);
}

function toggleLesson(id, reopen = false) {
  const lesson = lessonById.get(id);
  if (!lesson || lesson.type === 'Отдых') return;
  state.marks[id] = { done: !isDone(id), updatedAt: new Date().toISOString() };
  saveState();
  render();
  if (reopen) openLesson(id);
  if (storageAvailable) notify(isDone(id) ? 'Занятие выполнено.' : 'Отметка снята.');
}

function openQuiz(id) {
  const lesson = lessonById.get(id);
  const quiz = lesson && quizFor(lesson);
  if (!quiz) return;
  if (!isDone(id)) { openLesson(id); return; }
  const fields = quiz.questions.map((question, index) => {
    const label = `${index + 1}. ${escapeHtml(question.prompt)}`;
    let input;
    if (question.type === 'text') {
      input = `<textarea name="${question.id}" rows="4" aria-label="${label}" placeholder="Ответ своими словами"></textarea>`;
    } else {
      const type = question.type === 'multiple' ? 'checkbox' : 'radio';
      input = question.options.map((option, optionIndex) => `<label class="answer-option"><input type="${type}" name="${question.id}" value="${optionIndex}"><span>${escapeHtml(option)}</span></label>`).join('');
      if (question.type === 'multiple') input = `<p style="margin-bottom:8px;font-size:12px">Выбери все подходящие варианты.</p>${input}`;
    }
    return `<fieldset class="question" data-question="${question.id}"><legend>${label}</legend>${input}</fieldset>`;
  }).join('');
  openModal(quiz.title, `<p class="quiz-intro">Отвечай самостоятельно. Результат закрытых вопросов появится после отправки, открытые ответы передай ментору.</p><form id="quiz-form" data-lesson="${id}"><div class="quiz-progress" aria-live="polite">0 из ${quiz.questions.length} вопросов</div>${fields}<div id="form-error" class="form-error" role="alert"></div><button class="button button-primary full-width" type="submit">Завершить тест</button></form>`);
}

function collectAnswers(form, quiz) {
  const data = new FormData(form);
  return quiz.questions.map(question => question.type === 'text' ? String(data.get(question.id) || '').trim() : data.getAll(question.id).map(Number));
}

function quizProgress(form) {
  const quiz = quizFor(lessonById.get(form.dataset.lesson));
  const answered = collectAnswers(form, quiz).filter(answer => answer.length > 0).length;
  form.querySelector('.quiz-progress').textContent = `${answered} из ${quiz.questions.length} вопросов`;
}

function submitQuiz(form) {
  const lesson = lessonById.get(form.dataset.lesson);
  const quiz = quizFor(lesson);
  const answers = collectAnswers(form, quiz);
  let firstMissing = null;
  answers.forEach((answer, index) => {
    const field = form.querySelectorAll('.question')[index];
    const missing = !answer.length;
    field.classList.toggle('error', missing);
    if (missing && !firstMissing) firstMissing = field;
  });
  if (firstMissing) {
    form.querySelector('#form-error').textContent = 'Ответь на все вопросы перед завершением теста.';
    firstMissing.scrollIntoView({ block: 'center', behavior: 'smooth' });
    firstMissing.querySelector('input, textarea')?.focus({ preventScroll: true });
    return;
  }
  const items = quiz.questions.map((question, index) => {
    const answer = answers[index];
    if (question.type === 'text') return { prompt: question.prompt, answer, review: question.review, correct: null };
    const expected = question.correct;
    const correct = answer.length === expected.length && answer.every(value => expected.includes(value));
    return { prompt: question.prompt, answer: answer.map(value => question.options[value]).join('\n'), review: question.review, correct };
  });
  const attempt = { id: globalThis.crypto?.randomUUID?.() || `attempt-${Date.now()}-${Math.random().toString(36).slice(2)}`, lessonId: lesson.id, quizId: lesson.quiz, title: quiz.title, submittedAt: new Date().toISOString(), items };
  state.attempts.push(attempt);
  saveState();
  render();
  openResult(attempt.id);
  if (storageAvailable) notify('Результат сохранён.');
}

function openResult(id) {
  const attempt = state.attempts.find(entry => entry.id === id);
  if (!attempt) return;
  const result = score(attempt);
  const details = attempt.items.map((item, index) => `<div class="review-item"><h3>${index + 1}. ${escapeHtml(item.prompt)}</h3><p class="answered">${escapeHtml(item.answer)}</p><span class="tag ${item.correct === true ? 'done' : item.correct === false ? 'check' : ''}">${item.correct === null ? 'Проверит ментор' : item.correct ? 'Верно' : 'Нужно повторить'}</span>${item.correct === false ? `<p>Повтори тему: ${escapeHtml(item.review)}</p>` : ''}</div>`).join('');
  openModal(attempt.title, `<div class="result-summary"><strong>${result.total ? `${result.correct} / ${result.total}` : 'Ответы записаны'}</strong><p>${result.total ? `${result.percent}% по автоматически проверяемым вопросам.` : ''} ${result.open ? `Открытых ответов для ментора: ${result.open}.` : ''}</p></div>${details}<div class="modal-actions">${button('copy-attempt', 'Скопировать результаты', 'primary', id)}${button('close', 'Закрыть')}</div>`);
}

function attemptReport(attempt) {
  const value = score(attempt);
  const info = [`Тест: ${attempt.title}`, `Дата: ${new Date(attempt.submittedAt).toLocaleString('ru-RU')}`, `Закрытые вопросы: ${value.correct}/${value.total}; открытые: ${value.open}`];
  attempt.items.forEach((item, index) => {
    info.push(`${index + 1}. ${item.prompt}\nОтвет: ${item.answer}\nРезультат: ${item.correct === null ? 'требует проверки ментора' : item.correct ? 'верно' : 'неверно'}${item.correct === false ? ` (повторить: ${item.review})` : ''}`);
  });
  return info.join('\n\n');
}

function fullReport() {
  const metrics = stats();
  const completed = requiredLessons.filter(lesson => isDone(lesson.id));
  const sorted = [...state.attempts].sort((a, b) => Date.parse(a.submittedAt) - Date.parse(b.submittedAt));
  return [`Отчёт по подготовке к практике в «Векас»`, `Занятия выполнены: ${metrics.done} из ${metrics.total} (${metrics.percent}%)`, `Выполненные занятия:\n${completed.map(lesson => `- ${lesson.title}`).join('\n') || 'Пока нет'}`, `Следующее занятие: ${requiredLessons.find(lesson => !isDone(lesson.id))?.title || 'Все занятия выполнены'}`, `Попытки тестов: ${sorted.length}`, ...sorted.map(attemptReport)].join('\n\n');
}

async function copyText(text, title = 'Отчёт для ментора') {
  try {
    await navigator.clipboard.writeText(text);
    notify('Скопировано. Вставь текст в чат с ментором.');
  } catch (error) {
    openModal(title, '<p style="margin-bottom:12px">Скопируй этот текст и вставь его в чат с ментором.</p><textarea id="copy-text" rows="12" readonly aria-label="Текст для копирования"></textarea><div class="modal-actions">' + button('close', 'Закрыть') + '</div>');
    const field = modalBody.querySelector('#copy-text');
    field.value = text;
    field.focus();
    field.select();
  }
}

function exportProgress() {
  const data = { ...state, course: COURSE.title, exportedAt: new Date().toISOString() };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `vekas-progress-${currentDate()}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('Файл прогресса подготовлен.');
}

async function readImport(file) {
  if (!file) return;
  try {
    const imported = normalizeState(JSON.parse(await file.text()));
    for (const [id, mark] of Object.entries(imported.marks)) {
      if (!state.marks[id] || Date.parse(mark.updatedAt) > Date.parse(state.marks[id].updatedAt)) state.marks[id] = mark;
    }
    const ids = new Set(state.attempts.map(attempt => attempt.id));
    for (const attempt of imported.attempts) {
      if (!ids.has(attempt.id)) { state.attempts.push(attempt); ids.add(attempt.id); }
    }
    saveState();
    render();
    if (storageAvailable) notify('Прогресс и результаты объединены.');
  } catch (error) {
    notify(error instanceof SyntaxError ? 'Не удалось прочитать JSON-файл.' : error.message, true);
  } finally {
    importFile.value = '';
  }
}

document.addEventListener('click', event => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const { action, id } = target.dataset;
  switch (action) {
    case 'lesson': openLesson(id); break;
    case 'toggle': toggleLesson(id); break;
    case 'toggle-modal': toggleLesson(id, true); break;
    case 'filter': filter = id; render(); break;
    case 'close': modal.close(); break;
    case 'quiz': openQuiz(id); break;
    case 'result': openResult(id); break;
    case 'copy-report': copyText(fullReport()); break;
    case 'copy-attempt': {
      const attempt = state.attempts.find(entry => entry.id === id);
      if (attempt) copyText(attemptReport(attempt));
      break;
    }
    case 'request-quiz': {
      const lesson = lessonById.get(id);
      if (lesson) copyText(`Я закончил изучение темы «${lesson.title}» (${dateLabel(lesson.date, lesson.end)}). Добавь, пожалуйста, тест по этой теме в приложение подготовки к «Векас».`, 'Запрос на тест');
      break;
    }
    case 'export': exportProgress(); break;
    case 'import': importFile.click(); break;
  }
});

modal.addEventListener('input', event => {
  const form = event.target.closest('#quiz-form');
  if (form) { event.target.closest('.question')?.classList.remove('error'); quizProgress(form); }
});
modal.addEventListener('submit', event => {
  if (event.target.id !== 'quiz-form') return;
  event.preventDefault();
  submitQuiz(event.target);
});
importFile.addEventListener('change', () => readImport(importFile.files[0]));
window.addEventListener('hashchange', () => { if (modal.open) modal.close(); render(); window.scrollTo(0, 0); });
window.addEventListener('storage', event => { if (event.key === STORAGE_KEY && !modal.open) { state = loadState(); render(); } });
render();
