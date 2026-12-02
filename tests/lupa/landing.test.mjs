import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

test('sales landing preserves supplied source and connects real product routes',async()=>{
  const source=await readFile('assets/lupa/landing.html','utf8');
  assert.equal(createHash('sha256').update(source).digest('hex'),'cafe5c9c965a99f07969dc06749d3b7aa15b55dcd6083ea0a6aa4e34a1cad46c');
  assert.match(source,/Antes de investir/);
  assert.match(source,/R\$ 9,97/);
  const adapter=await readFile('src/lib/lupa/landing.ts','utf8');
  assert.match(adapter,/\/lupaapp\/assinatura/);
  assert.match(adapter,/Assinar mensal/);
  assert.match(adapter,/Assinar anual/);
  assert.match(adapter,/R\$ 99,70/);
  assert.match(adapter,/checkout\/start\?plano=anual/);
  assert.match(adapter,/href="#planos">Quero conhecer a Lupa/);
  assert.match(adapter,/Assinar a Lupa/);
  assert.match(adapter,/\/lupaapp\/entrar/);
  assert.match(adapter,/\/conhecalupa\/quiz/);
  assert.match(adapter,/vídeos de profissionais do mercado no YouTube/);
  assert.doesNotMatch(adapter,/conteúdos de terceiros/);
  assert.match(adapter,/Assinar a Lupa[^`]+lupa-quiz-prompt/);
  assert.doesNotMatch(adapter,/lupa-hero-spacer/);
  assert.match(adapter,/metaPixelMarkup/);
  assert.match(adapter,/\/termos/);
  assert.match(adapter,/\/privacidade/);
  assert.match(adapter,/nonce/);
});
