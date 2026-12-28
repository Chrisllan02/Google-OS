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
  hasFormContentChanged,
  pickSyncedForm,
  removeQuestionFromForm,
  reorderQuestionsInForm,
  restoreSyncedForm,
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

  const requests = buildGoogleFormSyncRequests(forms[0], []);
  assert.ok(requests[0].updateFormInfo);
  const createCount = requests.filter((r) => Boolean(r.createItem)).length;
  assert.equal(createCount, forms[0].questions.length);
});

test('Forms sync diffs by itemId and never touches items the app does not model', () => {
  const text = (itemId: string, title: string) => ({
    itemId,
    title,
    questionItem: { question: { questionId: `q_${itemId}`, textQuestion: { paragraph: false } } },
  });
  const upload = { itemId: 'file', title: 'Anexo', questionItem: { question: { fileUploadQuestion: {} } } };
  const remote = [text('a', 'Nome'), upload, text('b', 'Cargo'), text('c', 'Time')];
  const question = (itemId: string, title: string) => ({
    id: `q_${itemId}`,
    itemId,
    title,
    type: 'short_text' as const,
    required: false,
  });

  const form = createEmptyForm('Cadastro');
  form.remoteItemIds = ['a', 'b', 'c'];
  // "b" removed, "c" moved before "a", "a" renamed, one question added.
  form.questions = [
    question('c', 'Time'),
    question('a', 'Nome completo'),
    { id: 'new', title: 'Telefone', type: 'short_text', required: false },
  ];

  const requests = buildGoogleFormSyncRequests(form, remote).slice(1);
  assert.deepEqual(requests[0], { deleteItem: { location: { index: 2 } } });
  assert.equal(requests.filter((r) => r.deleteItem).length, 1);
  const updates = requests.filter((r) => r.updateItem);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].updateItem?.item.itemId, 'a');
  assert.equal(requests.filter((r) => r.createItem).length, 1);

  // Replaying the requests on the remote list must keep the upload item and give the local order.
  const items: string[] = remote.map((i) => i.itemId);
  for (const r of requests) {
    if (r.deleteItem) items.splice(r.deleteItem.location.index, 1);
    if (r.createItem) items.splice((r.createItem.location as { index: number }).index, 0, 'new');
    if (r.moveItem) {
      const [moved] = items.splice(r.moveItem.originalLocation.index, 1);
      items.splice(r.moveItem.newLocation.index, 0, moved);
    }
    if (r.updateItem) assert.equal(items[r.updateItem.location.index], r.updateItem.item.itemId);
  }
  assert.deepEqual(items.filter((i) => i !== 'file'), ['c', 'a', 'new']);
  assert.ok(items.includes('file'));
});

test('sync keeps form edits that were saved locally and not sent to Google yet', () => {
  const remote = { ...createEmptyForm('No Google'), source: 'google' as const };
  const edited = { ...remote, title: 'Minha edição', localPending: true };
  assert.equal(hasFormContentChanged(remote, edited), true);
  assert.equal(pickSyncedForm(remote, edited).title, 'Minha edição');
  assert.equal(pickSyncedForm(remote, { ...edited, localPending: false }).title, 'No Google');
  assert.equal(pickSyncedForm({ ...remote, incomplete: true }, { ...remote, title: 'Completo' }).title, 'Completo');
});

test('restoreSyncedForm volta ao que está no Google e não perde conta nem respostas já baixadas', () => {
  const base = createEmptyForm('No Google', '');
  const answer = { id: 'r1', submittedAt: '2026-12-24T01:00:00.000Z', answers: {} };
  const local = { ...base, title: 'Minha edição', accountId: 'a@x.com', localPending: true, responses: [answer] };
  const restored = restoreSyncedForm(local, { ...base, responses: [] });
  assert.equal(restored.title, 'No Google');
  assert.equal(restored.localPending, false);
  assert.equal(restored.accountId, 'a@x.com');
  assert.equal(restored.responses.length, 1);
});
