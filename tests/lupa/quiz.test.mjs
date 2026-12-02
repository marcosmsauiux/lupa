import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

test('quiz preserves supplied source and adapts it to the Lupa funnel',async()=>{
  const source=await readFile('assets/lupa/quiz.html','utf8');
  assert.equal(createHash('sha256').update(source).digest('hex'),'17224ee985716b8d197b675c630a16170abdaea4bdf034064b5c73c33d9b4822');
  assert.match(source,/6 perguntas e 2 testes rápidos/);
  assert.match(source,/Arraste e veja o yield/);
  const adapter=await readFile('src/lib/lupa/quiz.ts','utf8');
  assert.match(adapter,/\/conhecalupa#planos/);
  assert.match(adapter,/Pra entender seu momento/);
  assert.match(adapter,/pontos para investigar/);
  assert.match(adapter,/lupaTrackClick/);
  assert.match(adapter,/quiz_finish_click/);
  assert.match(adapter,/metaPixelMarkup/);
  assert.match(adapter,/nonce/);
});
