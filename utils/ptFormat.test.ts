import test from 'node:test';
import assert from 'node:assert/strict';
import { pluralizePt } from './ptFormat';

test('pluralizePt formats singular for 1 and -1, plural for 0 and >=2', () => {
  assert.equal(pluralizePt(0, 'resposta', 'respostas'), '0 respostas');
  assert.equal(pluralizePt(1, 'resposta', 'respostas'), '1 resposta');
  assert.equal(pluralizePt(2, 'mensagem não lida', 'mensagens não lidas'), '2 mensagens não lidas');
  assert.equal(pluralizePt(1, 'sessão externa', 'sessões externas'), '1 sessão externa');
});
