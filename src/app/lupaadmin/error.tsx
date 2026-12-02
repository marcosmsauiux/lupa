'use client'

import { useEffect } from 'react'

export default function LupaAdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error('[lupaadmin] page failed', error) }, [error])
  return <main style={{maxWidth:520,margin:'80px auto',padding:24,fontFamily:'system-ui',textAlign:'center'}}>
    <h1>O painel não conseguiu carregar</h1>
    <p>Seus dados não foram alterados. Confira a conexão e tente novamente.</p>
    <button type="button" onClick={reset} style={{border:0,borderRadius:10,padding:'12px 18px',background:'#12885d',color:'#fff',fontWeight:700}}>Tentar novamente</button>
  </main>
}
