import { sanitizeCsvCell } from './sanitize';

export type FormQuestionType =
  | 'short_text'
  | 'paragraph'
  | 'multiple_choice'
  | 'checkboxes'
  | 'dropdown'
  | 'scale'
  | 'date';

export interface FormQuestion {
  id: string;
  itemId?: string;
  title: string;
  description?: string;
  type: FormQuestionType;
  required: boolean;
  options?: string[];
  scaleMin?: number;
  scaleMax?: number;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
}

export interface FormResponseItem {
  id: string;
  submittedAt: string;
  respondentEmail?: string;
  answers: Record<string, string | string[]>;
}

export interface WorkspaceFormItem {
  id: string;
  title: string;
  description: string;
  updatedAt: string;
  source: 'local' | 'google';
  responderUri?: string;
  linkedSheetId?: string;
  accountId?: string;
  accountEmail?: string;
  questions: FormQuestion[];
  responses: FormResponseItem[];
  /** Item ids this copy was loaded with; only these can be deleted remotely. */
  remoteItemIds?: string[];
  incomplete?: boolean;
  /** Edits saved on this device that were not sent to Google Forms yet. */
  localPending?: boolean;
}

/** A sync must not replace unsent edits (or a complete copy) with what Google returned. */
export function pickSyncedForm(fresh: WorkspaceFormItem, previous?: WorkspaceFormItem): WorkspaceFormItem {
  if (!previous) return fresh;
  if (previous.localPending) return { ...previous, responses: fresh.incomplete ? previous.responses : fresh.responses };
  return fresh.incomplete && !previous.incomplete ? previous : fresh;
}

/** Versão do Google no lugar das edições locais. Respostas que não vieram continuam as que já estavam aqui. */
export function restoreSyncedForm(local: WorkspaceFormItem, remote: WorkspaceFormItem): WorkspaceFormItem {
  return {
    ...local,
    ...remote,
    accountId: local.accountId,
    accountEmail: local.accountEmail,
    responses: remote.responses.length > 0 ? remote.responses : local.responses,
    localPending: false,
    incomplete: false,
  };
}

export function hasFormContentChanged(a: WorkspaceFormItem, b: WorkspaceFormItem): boolean {
  const content = (f: WorkspaceFormItem) => JSON.stringify([f.title, f.description, f.questions]);
  return content(a) !== content(b);
}

export interface FormQuestionAnalytics {
  questionId: string;
  title: string;
  type: FormQuestionType;
  totalAnswers: number;
  optionCounts?: { label: string; count: number; percentage: number }[];
  averageScale?: number | null;
  textSamples?: { value: string; submittedAt: string; respondentEmail?: string }[];
}

export interface FormBatchUpdateRequest {
  updateFormInfo?: {
    info: { title: string; description: string };
    updateMask: string;
  };
  createItem?: {
    item: Record<string, unknown>;
    location: { index: number };
  };
  deleteItem?: {
    location: { index: number };
  };
  moveItem?: {
    originalLocation: { index: number };
    newLocation: { index: number };
  };
  updateItem?: {
    item: Record<string, unknown>;
    location: { index: number };
    updateMask: string;
  };
}

export interface RemoteFormItemRef {
  itemId?: string;
  title?: string;
  description?: string;
  questionItem?: { question?: object; image?: unknown };
}

type RemoteQuestionShape = {
  questionId?: string;
  required?: boolean;
  textQuestion?: { paragraph?: boolean };
  choiceQuestion?: { type?: string; options?: Array<{ value?: string; isOther?: boolean }> };
  scaleQuestion?: { low?: number; high?: number; lowLabel?: string; highLabel?: string };
  dateQuestion?: object;
};

function isModelledQuestion(q: RemoteQuestionShape | undefined): boolean {
  return Boolean(q && (q.textQuestion || q.choiceQuestion || q.scaleQuestion || q.dateQuestion));
}

/** Comparable view of the fields the app can edit. */
function questionSignature(title: string, description: string, q: RemoteQuestionShape): string {
  return JSON.stringify([
    title,
    description,
    Boolean(q.required),
    q.textQuestion ? Boolean(q.textQuestion.paragraph) : null,
    q.choiceQuestion
      ? [q.choiceQuestion.type, (q.choiceQuestion.options || []).map((o) => (o.value || '').trim()).filter(Boolean)]
      : null,
    q.scaleQuestion
      ? [q.scaleQuestion.low ?? 0, q.scaleQuestion.high ?? 5, q.scaleQuestion.lowLabel || '', q.scaleQuestion.highLabel || '']
      : null,
    Boolean(q.dateQuestion),
  ]);
}

export const QUESTION_TYPE_LABELS: Record<FormQuestionType, string> = {
  short_text: 'Resposta curta',
  paragraph: 'Parágrafo',
  multiple_choice: 'Múltipla escolha',
  checkboxes: 'Caixas de seleção',
  dropdown: 'Lista suspensa',
  scale: 'Escala linear (1–5)',
  date: 'Data',
};

export function questionHasOptions(type: FormQuestionType): boolean {
  return type === 'multiple_choice' || type === 'checkboxes' || type === 'dropdown';
}

export function createQuestion(
  type: FormQuestionType = 'multiple_choice',
  title = 'Nova pergunta',
): FormQuestion {
  const id = `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const base: FormQuestion = {
    id,
    title,
    type,
    required: false,
  };
  if (questionHasOptions(type)) {
    base.options = ['Opção 1', 'Opção 2'];
  }
  if (type === 'scale') {
    base.scaleMin = 1;
    base.scaleMax = 5;
    base.scaleMinLabel = 'Discordo totalmente';
    base.scaleMaxLabel = 'Concordo totalmente';
  }
  return base;
}

export function createEmptyForm(
  title = 'Formulário sem título',
  description = '',
): WorkspaceFormItem {
  return {
    id: `form_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: title.trim() || 'Formulário sem título',
    description: description.trim(),
    updatedAt: new Date().toISOString(),
    source: 'local',
    questions: [createQuestion('multiple_choice', 'Pergunta sem título')],
    responses: [],
  };
}

export function createSeedForms(): WorkspaceFormItem[] {
  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString();

  return [
    {
      id: 'demo_form_nps_q4',
      title: 'Pesquisa de Satisfação — Produto Q4',
      description: 'Coleta rápida de percepção dos clientes sobre a nova experiência do Workspace.',
      updatedAt: hoursAgo(2),
      source: 'local',
      questions: [
        {
          id: 'q_nps_score',
          title: 'De 1 a 5, qual sua satisfação geral com o Google OS?',
          type: 'scale',
          required: true,
          scaleMin: 1,
          scaleMax: 5,
          scaleMinLabel: 'Muito insatisfeito',
          scaleMaxLabel: 'Muito satisfeito',
        },
        {
          id: 'q_top_module',
          title: 'Qual módulo você mais utiliza no dia a dia?',
          type: 'multiple_choice',
          required: true,
          options: ['Gmail', 'Agenda', 'Google Drive', 'Central Multi-Contas'],
        },
        {
          id: 'q_next_priorities',
          title: 'Quais melhorias devemos priorizar na próxima entrega?',
          type: 'checkboxes',
          required: false,
          options: ['Atalhos de teclado', 'Modo offline avançado', 'Relatórios automáticos', 'Mais modelos prontos'],
        },
        {
          id: 'q_open_feedback',
          title: 'Deixe uma sugestão ou comentário aberto',
          type: 'paragraph',
          required: false,
        },
      ],
      responses: [
        {
          id: 'resp_1',
          submittedAt: hoursAgo(1),
          respondentEmail: 'ana.costa@empresa.com',
          answers: {
            q_nps_score: '5',
            q_top_module: 'Central Multi-Contas',
            q_next_priorities: ['Atalhos de teclado', 'Relatórios automáticos'],
            q_open_feedback: 'A visão unificada economizou muito tempo na troca de contas.',
          },
        },
        {
          id: 'resp_2',
          submittedAt: hoursAgo(3),
          respondentEmail: 'rafael.lima@studio.dev',
          answers: {
            q_nps_score: '4',
            q_top_module: 'Gmail',
            q_next_priorities: ['Modo offline avançado'],
            q_open_feedback: 'Muito rápido no celular e fácil de navegar.',
          },
        },
        {
          id: 'resp_3',
          submittedAt: hoursAgo(5),
          respondentEmail: 'juliana.melo@empresa.com',
          answers: {
            q_nps_score: '5',
            q_top_module: 'Agenda',
            q_next_priorities: ['Atalhos de teclado', 'Mais modelos prontos'],
            q_open_feedback: 'Adorei o filtro por organização na tela inicial.',
          },
        },
        {
          id: 'resp_4',
          submittedAt: hoursAgo(8),
          respondentEmail: 'marcos.silva@studio.dev',
          answers: {
            q_nps_score: '4',
            q_top_module: 'Central Multi-Contas',
            q_next_priorities: ['Relatórios automáticos'],
            q_open_feedback: 'Exportar respostas direto para CSV ajuda bastante.',
          },
        },
      ],
    },
    {
      id: 'demo_form_onboarding',
      title: 'Solicitação de Acesso & Onboarding',
      description: 'Pedido padronizado para entrada de novos integrantes na equipe.',
      updatedAt: hoursAgo(18),
      source: 'local',
      questions: [
        {
          id: 'q_full_name',
          title: 'Nome completo do integrante',
          type: 'short_text',
          required: true,
        },
        {
          id: 'q_department',
          title: 'Área / Squad',
          type: 'dropdown',
          required: true,
          options: ['Produto', 'Design', 'Engenharia', 'Operações'],
        },
        {
          id: 'q_start_date',
          title: 'Data prevista de início',
          type: 'date',
          required: true,
        },
      ],
      responses: [
        {
          id: 'resp_onb_1',
          submittedAt: hoursAgo(12),
          respondentEmail: 'rh@empresa.com',
          answers: {
            q_full_name: 'Camila Duarte',
            q_department: 'Design',
            q_start_date: '2026-12-15',
          },
        },
      ],
    },
  ];
}

export function addQuestionToForm(
  form: WorkspaceFormItem,
  type: FormQuestionType = 'multiple_choice',
): WorkspaceFormItem {
  return {
    ...form,
    updatedAt: new Date().toISOString(),
    questions: [...form.questions, createQuestion(type)],
  };
}

export function updateQuestionInForm(
  form: WorkspaceFormItem,
  questionId: string,
  patch: Partial<FormQuestion>,
): WorkspaceFormItem {
  return {
    ...form,
    updatedAt: new Date().toISOString(),
    questions: form.questions.map((q) => {
      if (q.id !== questionId) return q;
      const nextType = patch.type ?? q.type;
      const updated: FormQuestion = { ...q, ...patch, type: nextType };
      if (questionHasOptions(nextType) && (!updated.options || updated.options.length === 0)) {
        updated.options = ['Opção 1', 'Opção 2'];
      }
      if (nextType === 'scale') {
        updated.scaleMin = updated.scaleMin ?? 1;
        updated.scaleMax = updated.scaleMax ?? 5;
      }
      return updated;
    }),
  };
}

export function removeQuestionFromForm(
  form: WorkspaceFormItem,
  questionId: string,
): WorkspaceFormItem {
  return {
    ...form,
    updatedAt: new Date().toISOString(),
    questions: form.questions.filter((q) => q.id !== questionId),
  };
}

export function duplicateQuestionInForm(
  form: WorkspaceFormItem,
  questionId: string,
): WorkspaceFormItem {
  const index = form.questions.findIndex((q) => q.id === questionId);
  if (index === -1) return form;
  const orig = form.questions[index];
  const copy: FormQuestion = {
    ...orig,
    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    itemId: undefined,
    title: `${orig.title} (cópia)`,
    options: orig.options ? [...orig.options] : undefined,
  };
  const next = [...form.questions];
  next.splice(index + 1, 0, copy);
  return {
    ...form,
    updatedAt: new Date().toISOString(),
    questions: next,
  };
}

export function reorderQuestionsInForm(
  form: WorkspaceFormItem,
  questionId: string,
  direction: 'up' | 'down',
): WorkspaceFormItem {
  const idx = form.questions.findIndex((q) => q.id === questionId);
  if (idx === -1) return form;
  const target = direction === 'up' ? idx - 1 : idx + 1;
  if (target < 0 || target >= form.questions.length) return form;
  const next = [...form.questions];
  const [moved] = next.splice(idx, 1);
  next.splice(target, 0, moved);
  return {
    ...form,
    updatedAt: new Date().toISOString(),
    questions: next,
  };
}

export function validateFormSubmission(
  form: WorkspaceFormItem,
  answers: Record<string, string | string[]>,
): string[] {
  const missingIds: string[] = [];
  for (const q of form.questions) {
    if (!q.required) continue;
    const raw = answers[q.id];
    if (Array.isArray(raw)) {
      if (raw.filter((v) => v.trim().length > 0).length === 0) {
        missingIds.push(q.id);
      }
    } else if (!raw || !String(raw).trim()) {
      missingIds.push(q.id);
    }
  }
  return missingIds;
}

export function buildFormResponse(
  form: WorkspaceFormItem,
  answers: Record<string, string | string[]>,
  respondentEmail?: string,
): FormResponseItem {
  const cleanAnswers: Record<string, string | string[]> = {};
  for (const q of form.questions) {
    const val = answers[q.id];
    if (Array.isArray(val)) {
      const cleaned = val.map((v) => v.trim()).filter(Boolean);
      if (cleaned.length > 0) cleanAnswers[q.id] = cleaned;
    } else if (typeof val === 'string' && val.trim()) {
      cleanAnswers[q.id] = val.trim();
    }
  }
  return {
    id: `resp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    submittedAt: new Date().toISOString(),
    respondentEmail: respondentEmail?.trim() || undefined,
    answers: cleanAnswers,
  };
}

export function computeFormAnalytics(form: WorkspaceFormItem): FormQuestionAnalytics[] {
  const responses = form.responses || [];
  return form.questions.map((q) => {
    const answered = responses
      .map((r) => ({
        value: r.answers[q.id],
        submittedAt: r.submittedAt,
        respondentEmail: r.respondentEmail,
      }))
      .filter((entry) => {
        if (Array.isArray(entry.value)) return entry.value.length > 0;
        return typeof entry.value === 'string' && entry.value.trim().length > 0;
      });

    if (questionHasOptions(q.type)) {
      const labels = q.options && q.options.length > 0 ? q.options : [];
      const counts = new Map<string, number>();
      for (const lbl of labels) counts.set(lbl, 0);

      for (const entry of answered) {
        const vals = Array.isArray(entry.value) ? entry.value : [String(entry.value)];
        for (const v of vals) {
          counts.set(v, (counts.get(v) || 0) + 1);
        }
      }

      const denom = Math.max(1, answered.length);
      const optionCounts = Array.from(counts.entries()).map(([label, count]) => ({
        label,
        count,
        percentage: answered.length > 0 ? Math.round((count / denom) * 100) : 0,
      }));

      return {
        questionId: q.id,
        title: q.title,
        type: q.type,
        totalAnswers: answered.length,
        optionCounts,
      };
    }

    if (q.type === 'scale') {
      const min = q.scaleMin ?? 1;
      const max = q.scaleMax ?? 5;
      const counts = new Map<string, number>();
      for (let v = min; v <= max; v += 1) counts.set(String(v), 0);

      let sum = 0;
      let numericCount = 0;
      for (const entry of answered) {
        const str = Array.isArray(entry.value) ? entry.value[0] || '' : String(entry.value);
        const num = Number(str);
        if (Number.isFinite(num)) {
          sum += num;
          numericCount += 1;
          counts.set(String(num), (counts.get(String(num)) || 0) + 1);
        }
      }

      const denom = Math.max(1, numericCount);
      const optionCounts = Array.from(counts.entries()).map(([label, count]) => ({
        label,
        count,
        percentage: numericCount > 0 ? Math.round((count / denom) * 100) : 0,
      }));

      return {
        questionId: q.id,
        title: q.title,
        type: q.type,
        totalAnswers: numericCount,
        optionCounts,
        averageScale: numericCount > 0 ? Number((sum / numericCount).toFixed(2)) : null,
      };
    }

    return {
      questionId: q.id,
      title: q.title,
      type: q.type,
      totalAnswers: answered.length,
      textSamples: answered.map((entry) => ({
        value: Array.isArray(entry.value) ? entry.value.join(', ') : String(entry.value),
        submittedAt: entry.submittedAt,
        respondentEmail: entry.respondentEmail,
      })),
    };
  });
}

export function exportFormResponsesToCsv(form: WorkspaceFormItem): string {
  const headers = [
    'Data/Hora',
    'E-mail',
    ...form.questions.map((q) => q.title || 'Pergunta'),
  ];
  const rows = (form.responses || []).map((resp) => [
    resp.submittedAt,
    resp.respondentEmail || '',
    ...form.questions.map((q) => {
      const val = resp.answers[q.id];
      return Array.isArray(val) ? val.join('; ') : String(val ?? '');
    }),
  ]);
  return [headers, ...rows]
    .map((row) =>
      row
        .map((cell) => {
          const neutralized = sanitizeCsvCell(cell, { allowNegativeNumbers: true });
          return `"${neutralized.replace(/"/g, '""')}"`;
        })
        .join(','),
    )
    .join('\n');
}

export function filterForms(forms: WorkspaceFormItem[], query: string): WorkspaceFormItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return forms;
  return forms.filter(
    (f) =>
      f.title.toLowerCase().includes(q) ||
      f.description.toLowerCase().includes(q) ||
      f.questions.some((item) => item.title.toLowerCase().includes(q)),
  );
}

export function buildGoogleFormQuestionPayload(question: FormQuestion): Record<string, unknown> {
  const baseQuestion: Record<string, unknown> = {
    required: Boolean(question.required),
  };

  switch (question.type) {
    case 'short_text':
      baseQuestion.textQuestion = { paragraph: false };
      break;
    case 'paragraph':
      baseQuestion.textQuestion = { paragraph: true };
      break;
    case 'multiple_choice':
    case 'checkboxes':
    case 'dropdown': {
      const choiceType =
        question.type === 'multiple_choice'
          ? 'RADIO'
          : question.type === 'checkboxes'
          ? 'CHECKBOX'
          : 'DROP_DOWN';
      const opts = (question.options || ['Opção 1'])
        .map((o) => o.trim())
        .filter(Boolean);
      baseQuestion.choiceQuestion = {
        type: choiceType,
        options: (opts.length > 0 ? opts : ['Opção 1']).map((value) => ({ value })),
      };
      break;
    }
    case 'scale':
      baseQuestion.scaleQuestion = {
        low: question.scaleMin ?? 1,
        high: question.scaleMax ?? 5,
        lowLabel: question.scaleMinLabel || undefined,
        highLabel: question.scaleMaxLabel || undefined,
      };
      break;
    case 'date':
      baseQuestion.dateQuestion = { includeTime: false, includeYear: true };
      break;
  }

  return {
    title: question.title.trim() || 'Pergunta sem título',
    description: question.description?.trim() || undefined,
    questionItem: {
      question: baseQuestion,
    },
  };
}

export function buildGoogleFormSyncRequests(
  form: WorkspaceFormItem,
  remoteItems: RemoteFormItemRef[],
): FormBatchUpdateRequest[] {
  const requests: FormBatchUpdateRequest[] = [
    {
      updateFormInfo: {
        info: {
          title: form.title.trim() || 'Formulário sem título',
          description: form.description.trim(),
        },
        updateMask: 'title,description',
      },
    },
  ];

  const known = new Set(form.remoteItemIds ?? form.questions.map((q) => q.itemId).filter(Boolean));
  const kept = new Set(form.questions.map((q) => q.itemId).filter(Boolean));
  const working: Array<RemoteFormItemRef | null> = [...remoteItems];

  for (let i = working.length - 1; i >= 0; i -= 1) {
    const item = working[i]!;
    const modelled = isModelledQuestion(item.questionItem?.question as RemoteQuestionShape | undefined);
    if (modelled && item.itemId && known.has(item.itemId) && !kept.has(item.itemId)) {
      requests.push({ deleteItem: { location: { index: i } } });
      working.splice(i, 1);
    }
  }

  let previous = -1;
  const used = new Set<string>();
  for (const q of form.questions) {
    let index = q.itemId && !used.has(q.itemId) ? working.findIndex((it) => it?.itemId === q.itemId) : -1;
    const payload = buildGoogleFormQuestionPayload(q);

    if (index < 0) {
      previous += 1;
      requests.push({ createItem: { item: payload, location: { index: previous } } });
      working.splice(previous, 0, null);
      continue;
    }

    used.add(q.itemId!);
    const remote = working[index]!;
    if (index < previous) {
      requests.push({ moveItem: { originalLocation: { index }, newLocation: { index: previous } } });
      working.splice(index, 1);
      working.splice(previous, 0, remote);
      index = previous;
    }
    previous = index;

    const remoteQ = remote.questionItem?.question as RemoteQuestionShape | undefined;
    if (!isModelledQuestion(remoteQ)) continue;
    const nextQ = (payload.questionItem as { question: RemoteQuestionShape }).question;
    const title = payload.title as string;
    const description = (payload.description as string) || '';
    const before = questionSignature(remote.title || '', remote.description || '', remoteQ!);
    if (before === questionSignature(title, description, nextQ)) continue;

    if (nextQ.choiceQuestion) {
      // Keep per-option extras (images, branching) and the "Other" option.
      const old = remoteQ!.choiceQuestion?.options || [];
      nextQ.choiceQuestion = {
        ...remoteQ!.choiceQuestion,
        type: nextQ.choiceQuestion.type,
        options: [
          ...(nextQ.choiceQuestion.options || []).map((o) => old.find((p) => p.value === o.value) ?? o),
          ...(nextQ.choiceQuestion.type === 'DROP_DOWN' ? [] : old.filter((o) => o.isOther)),
        ],
      };
    }
    if (nextQ.dateQuestion && remoteQ!.dateQuestion) nextQ.dateQuestion = remoteQ!.dateQuestion;
    const { textQuestion, choiceQuestion, scaleQuestion, dateQuestion, ...base } = remoteQ!;
    requests.push({
      updateItem: {
        item: {
          itemId: remote.itemId,
          title,
          description,
          questionItem: { ...remote.questionItem, question: { ...base, ...nextQ } },
        },
        location: { index },
        updateMask: 'title,description,questionItem',
      },
    });
  }

  return requests;
}
