import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addQuestionToForm,
  buildFormResponse,
  buildGoogleFormSyncRequests,
  computeFormAnalytics,
  createEmptyForm,
  createSeedForms,
  duplicateQuestionInForm,
  exportFormResponsesToCsv,
  filterForms,
  removeQuestionFromForm,
  reorderQuestionsInForm,
  updateQuestionInForm,
  validateFormSubmission,
} from './formsLogic';

test('form question CRUD, duplication, and reordering preserve immutability and defaults', () => {
  let form = createEmptyForm('Feedback Sprint', 'Resumo semanal');
  assert.equal(form.questions.length, 1);

  form = addQuestionToForm(form, 'scale');
  assert.equal(form.questions.length, 2);
  assert.equal(form.questions[1].scaleMin, 1);
  assert.equal(form.questions[1].scaleMax, 5);

  const firstId = form.questions[0].id;
  form = updateQuestionInForm(form, firstId, {
    title: 'Como avalia o ritmo?',
    type: 'checkboxes',
    required: true,
    options: ['Ótimo', 'Bom', 'Ajustar'],
  });
  assert.equal(form.questions[0].required, true);
  assert.deepEqual(form.questions[0].options, ['Ótimo', 'Bom', 'Ajustar']);

  form = duplicateQuestionInForm(form, firstId);
  assert.equal(form.questions.length, 3);
  assert.ok(form.questions[1].title.includes('(cópia)'));

  const movedId = form.questions[2].id;
  form = reorderQuestionsInForm(form, movedId, 'up');
  assert.equal(form.questions[1].id, movedId);

  form = removeQuestionFromForm(form, movedId);
  assert.equal(form.questions.length, 2);
});

test('validateFormSubmission flags missing required answers and buildFormResponse cleans values', () => {
  const [npsForm] = createSeedForms();
  const missing = validateFormSubmission(npsForm, {
    q_nps_score: '5',
    q_top_module: '',
  });
  assert.deepEqual(missing, ['q_top_module']);

  const ok = validateFormSubmission(npsForm, {
    q_nps_score: '5',
    q_top_module: 'Gmail',
  });
  assert.deepEqual(ok, []);

  const built = buildFormResponse(
    npsForm,
    {
      q_nps_score: ' 5 ',
      q_top_module: 'Gmail',
      q_next_priorities: ['Atalhos de teclado', '   '],
    },
    '  dev@empresa.com ',
  );
  assert.equal(built.respondentEmail, 'dev@empresa.com');
  assert.equal(built.answers.q_nps_score, '5');
  assert.deepEqual(built.answers.q_next_priorities, ['Atalhos de teclado']);
});

test('computeFormAnalytics calculates option counts, percentages, and scale averages accurately', () => {
  const [npsForm] = createSeedForms();
  const analytics = computeFormAnalytics(npsForm);

  const scaleMetric = analytics.find((a) => a.questionId === 'q_nps_score');
  assert.ok(scaleMetric);
  assert.equal(scaleMetric.totalAnswers, 4);
  assert.equal(scaleMetric.averageScale, 4.5);

  const choiceMetric = analytics.find((a) => a.questionId === 'q_top_module');
  assert.ok(choiceMetric?.optionCounts);
  const central = choiceMetric.optionCounts.find((o) => o.label === 'Central Multi-Contas');
  assert.equal(central?.count, 2);
  assert.equal(central?.percentage, 50);
});

test('exportFormResponsesToCsv neutralizes spreadsheet formula injection', () => {
  const form = createEmptyForm('Exportação Segura');
  const qId = form.questions[0].id;
  form.questions[0].type = 'short_text';
  form.questions[0].title = 'Comentário';
  form.responses = [
    {
      id: 'r1',
      submittedAt: '2026-12-09T12:00:00Z',
      respondentEmail: 'user@empresa.com',
      answers: {
        [qId]: '=HYPERLINK("http://evil.test","click")',
      },
    },
  ];
  const csv = exportFormResponsesToCsv(form);
  assert.ok(csv.includes('"\'=HYPERLINK(""http://evil.test"",""click"")"'));
});

test('filterForms and buildGoogleFormSyncRequests produce valid Google Forms API batchUpdate payloads', () => {
  const forms = createSeedForms();
  assert.equal(filterForms(forms, 'onboarding').length, 1);
  assert.equal(filterForms(forms, '').length, forms.length);

  const requests = buildGoogleFormSyncRequests(forms[0], 2);
  assert.ok(requests[0].updateFormInfo);
  assert.equal(requests[1].deleteItem?.location.index, 1);
  assert.equal(requests[2].deleteItem?.location.index, 0);
  const createCount = requests.filter((r) => Boolean(r.createItem)).length;
  assert.equal(createCount, forms[0].questions.length);
});
